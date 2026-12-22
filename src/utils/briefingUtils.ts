import {
  Employee,
  Project,
  TimesheetEntry,
  WireLog,
} from '../types';
import {
  calculateTimesheetEntryCost,
  DEFAULT_WIRE_COST_PER_KG,
  isWireLogForProject,
} from './costEngine';
import { detectPositionGroup } from './timesheetCategories';
import { matchesProjectEntry } from './timesheetHelpers';
import {
  normalizeLocationKey,
  PulseWorkOrderRow,
  WorkshopLocationFilter,
  WorkshopPulseData,
} from './workshopPulseUtils';

export interface BayWorkOrderCard {
  row: PulseWorkOrderRow;
  bayName: string;
  todayHours: number;
  tradeCounts: {
    Welder: number;
    Fitter: number;
    Grinder: number;
    Other: number;
  };
}

export interface BayGroup {
  bayKey: string;
  bayLabel: string;
  isUnassigned: boolean;
  items: BayWorkOrderCard[];
  totalActiveCrew: number;
  totalTodayHours: number;
  hasBlocker: boolean;
}

export interface ReworkWireWoRow {
  project: Project;
  woCode: string;
  totalHours: number;
  weldingHours: number;
  reworkHours: number;
  reworkSharePct: number;
  reworkLaborCost: number;
  wireKg: number;
  wireCost: number;
  wireKgPerWeldHour: number | null;
  anomalyLevel: 'normal' | 'watch' | 'high';
  anomalyReason: string | null;
}

export interface ReworkWireSnapshot {
  periodLabel: string;
  totalHours: number;
  totalWeldingHours: number;
  totalReworkHours: number;
  overallReworkSharePct: number;
  totalReworkLaborCost: number;
  totalWireKg: number;
  totalWireCost: number;
  avgWireKgPerWeldHour: number | null;
  flaggedCount: number;
  rows: ReworkWireWoRow[];
}

export interface WhatsAppDigestOptions {
  includeCrew: boolean;
  includeBays: boolean;
  includePriorityWos: boolean;
  includeReworkWire: boolean;
  includeBlockers: boolean;
  companyName?: string;
}

const DEFAULT_BAY_PRESETS = [
  'Bay 1',
  'Bay 2',
  'Bay 3',
  'Bay 4',
  'Bay 5',
  'Bay 6',
  'Bay 7',
  'Bay 8',
];

function isReworkCat(category?: string | null): boolean {
  const norm = (category || '').trim().toLowerCase();
  if (!norm) return false;
  return norm.includes('repair') || norm.includes('rework');
}

function compareBayLabels(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function getSuggestedBayOptions(projects: Project[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const add = (raw?: string | null) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  DEFAULT_BAY_PRESETS.forEach(add);
  projects.forEach((p) => {
    if (!p.isArchived) add(p.bay);
  });

  return out.sort(compareBayLabels);
}

export function buildBayBoardData(
  pulse: WorkshopPulseData,
  employees: Employee[],
  todayTimesheets: TimesheetEntry[]
): BayGroup[] {
  const employeeById = new Map(employees.map((e) => [e.id, e]));
  const groups = new Map<string, BayGroup>();

  for (const row of pulse.workOrders.rows) {
    const cleanBay = (row.project.bay || '').trim();
    const isUnassigned = cleanBay.length === 0;
    const bayKey = isUnassigned ? '__unassigned__' : cleanBay.toLowerCase();
    const bayLabel = isUnassigned ? 'Unassigned Bay' : cleanBay;

    // Aggregate today's crew & hours assigned to this WO
    const seenCrew = new Map<string, 'Welder' | 'Fitter' | 'Grinder' | 'Other'>();
    let todayHours = 0;

    for (const ts of todayTimesheets) {
      if (ts.status === 'absent' || ts.status === 'leave') continue;
      if (!matchesProjectEntry(ts, row.project)) continue;
      todayHours += Math.max(0, Number(ts.totalHours) || 0);
      if (!seenCrew.has(ts.empId)) {
        const emp = employeeById.get(ts.empId);
        const grp = detectPositionGroup(emp?.position || ts.position);
        const trade =
          grp === 'Welder' || grp === 'Fitter' || grp === 'Grinder'
            ? grp
            : 'Other';
        seenCrew.set(ts.empId, trade);
      }
    }

    const tradeCounts = { Welder: 0, Fitter: 0, Grinder: 0, Other: 0 };
    seenCrew.forEach((trade) => {
      tradeCounts[trade] += 1;
    });

    const card: BayWorkOrderCard = {
      row,
      bayName: bayLabel,
      todayHours: Math.round(todayHours * 10) / 10,
      tradeCounts,
    };

    const existing = groups.get(bayKey);
    const cardHasBlocker =
      row.isOverdue || row.openPunchlistCount > 0 || row.openProblemsCount > 0;

    if (existing) {
      existing.items.push(card);
      existing.totalActiveCrew += seenCrew.size;
      existing.totalTodayHours = Math.round((existing.totalTodayHours + card.todayHours) * 10) / 10;
      existing.hasBlocker = existing.hasBlocker || cardHasBlocker;
    } else {
      groups.set(bayKey, {
        bayKey,
        bayLabel,
        isUnassigned,
        items: [card],
        totalActiveCrew: seenCrew.size,
        totalTodayHours: card.todayHours,
        hasBlocker: cardHasBlocker,
      });
    }
  }

  return Array.from(groups.values()).sort((a, b) => {
    if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
    return compareBayLabels(a.bayLabel, b.bayLabel);
  });
}

export function buildReworkAndWireSnapshot(input: {
  projects: Project[];
  timesheets: TimesheetEntry[];
  wireLogs: WireLog[];
  employees: Employee[];
  monthStr?: string | null; // null/empty => all-time
  locationFilter?: WorkshopLocationFilter;
}): ReworkWireSnapshot {
  const {
    projects = [],
    timesheets = [],
    wireLogs = [],
    employees = [],
    monthStr = null,
    locationFilter = 'all',
  } = input;

  const activeProjects = projects.filter((p) => {
    if (p.isArchived || p.status === 'completed') return false;
    if (locationFilter === 'all') return true;
    return normalizeLocationKey(p.location) === locationFilter;
  });

  const periodTimesheets = timesheets.filter((ts) => {
    if (ts.status === 'absent' || ts.status === 'leave') return false;
    if (monthStr && (!ts.date || ts.date.slice(0, 7) !== monthStr)) return false;
    return true;
  });

  const periodWireLogs = wireLogs.filter((wl) => {
    if (monthStr && (!wl.date || wl.date.slice(0, 7) !== monthStr)) return false;
    return true;
  });

  let portfolioTotalHours = 0;
  let portfolioWeldingHours = 0;
  let portfolioReworkHours = 0;
  let portfolioReworkLaborCost = 0;
  let portfolioWireKg = 0;
  let portfolioWireCost = 0;

  const baseRows = activeProjects.map((project) => {
    let totalHours = 0;
    let weldingHours = 0;
    let reworkHours = 0;
    let reworkLaborCost = 0;

    for (const ts of periodTimesheets) {
      if (!matchesProjectEntry(ts, project)) continue;
      const hrs = Math.max(0, Number(ts.totalHours) || 0);
      totalHours += hrs;

      const emp = employees.find((e) => e.id === ts.empId);
      const trade = detectPositionGroup(emp?.position || ts.position);
      if (trade === 'Welder') {
        weldingHours += hrs;
      }

      if (isReworkCat(ts.category)) {
        reworkHours += hrs;
        const costInfo = calculateTimesheetEntryCost(ts, employees);
        // If entry is a split row under 8h, use proportional hourlyRate cost
        const computedCost =
          ts.totalCost && ts.totalCost > 0
            ? ts.totalCost
            : Math.round(hrs * costInfo.hourlyRate);
        reworkLaborCost += computedCost;
      }
    }

    let wireKg = 0;
    let wireCost = 0;
    for (const wl of periodWireLogs) {
      if (!isWireLogForProject(wl, project)) continue;
      const kg = Math.max(0, Number(wl.amountKg) || 0);
      const unitCost = wl.unitCost && wl.unitCost > 0 ? wl.unitCost : DEFAULT_WIRE_COST_PER_KG;
      wireKg += kg;
      wireCost += wl.totalCost && wl.totalCost > 0 ? wl.totalCost : kg * unitCost;
    }

    totalHours = Math.round(totalHours * 10) / 10;
    weldingHours = Math.round(weldingHours * 10) / 10;
    reworkHours = Math.round(reworkHours * 10) / 10;
    reworkLaborCost = Math.round(reworkLaborCost);
    wireKg = Math.round(wireKg * 10) / 10;
    wireCost = Math.round(wireCost);

    const reworkSharePct =
      totalHours > 0 ? Math.round((reworkHours / totalHours) * 1000) / 10 : 0;
    const wireKgPerWeldHour =
      weldingHours > 0 && wireKg > 0
        ? Math.round((wireKg / weldingHours) * 100) / 100
        : null;

    portfolioTotalHours += totalHours;
    portfolioWeldingHours += weldingHours;
    portfolioReworkHours += reworkHours;
    portfolioReworkLaborCost += reworkLaborCost;
    portfolioWireKg += wireKg;
    portfolioWireCost += wireCost;

    return {
      project,
      woCode: (project.client || project.gaNumber || project.name).trim(),
      totalHours,
      weldingHours,
      reworkHours,
      reworkSharePct,
      reworkLaborCost,
      wireKg,
      wireCost,
      wireKgPerWeldHour,
    };
  });

  const avgWireKgPerWeldHour =
    portfolioWeldingHours > 0 && portfolioWireKg > 0
      ? Math.round((portfolioWireKg / portfolioWeldingHours) * 100) / 100
      : null;

  const rows: ReworkWireWoRow[] = baseRows
    .filter((r) => r.totalHours > 0 || r.wireKg > 0)
    .map((r) => {
      let anomalyLevel: 'normal' | 'watch' | 'high' = 'normal';
      const reasons: string[] = [];

      if (r.reworkSharePct >= 15) {
        anomalyLevel = 'high';
        reasons.push(`Rework ${r.reworkSharePct}% of hours`);
      } else if (r.reworkSharePct >= 8) {
        anomalyLevel = 'watch';
        reasons.push(`Rework ${r.reworkSharePct}%`);
      }

      if (
        r.wireKgPerWeldHour !== null &&
        avgWireKgPerWeldHour !== null &&
        r.weldingHours >= 10
      ) {
        if (r.wireKgPerWeldHour > avgWireKgPerWeldHour * 1.6) {
          anomalyLevel = 'high';
          reasons.push(`Wire ratio ${r.wireKgPerWeldHour} kg/h (avg ${avgWireKgPerWeldHour})`);
        } else if (r.wireKgPerWeldHour > avgWireKgPerWeldHour * 1.3 && anomalyLevel === 'normal') {
          anomalyLevel = 'watch';
          reasons.push(`Wire ratio ${r.wireKgPerWeldHour} kg/h`);
        }
      }

      return {
        ...r,
        anomalyLevel,
        anomalyReason: reasons.length > 0 ? reasons.join(' · ') : null,
      };
    })
    .sort((a, b) => {
      const rank = { high: 0, watch: 1, normal: 2 };
      if (rank[a.anomalyLevel] !== rank[b.anomalyLevel]) {
        return rank[a.anomalyLevel] - rank[b.anomalyLevel];
      }
      if (b.reworkLaborCost !== a.reworkLaborCost) return b.reworkLaborCost - a.reworkLaborCost;
      return b.wireKg - a.wireKg;
    });

  return {
    periodLabel: monthStr || 'All Active Periods',
    totalHours: Math.round(portfolioTotalHours * 10) / 10,
    totalWeldingHours: Math.round(portfolioWeldingHours * 10) / 10,
    totalReworkHours: Math.round(portfolioReworkHours * 10) / 10,
    overallReworkSharePct:
      portfolioTotalHours > 0
        ? Math.round((portfolioReworkHours / portfolioTotalHours) * 1000) / 10
        : 0,
    totalReworkLaborCost: Math.round(portfolioReworkLaborCost),
    totalWireKg: Math.round(portfolioWireKg * 10) / 10,
    totalWireCost: Math.round(portfolioWireCost),
    avgWireKgPerWeldHour,
    flaggedCount: rows.filter((r) => r.anomalyLevel !== 'normal').length,
    rows,
  };
}

export function formatWhatsAppDigest(
  pulse: WorkshopPulseData,
  bayGroups: BayGroup[],
  reworkSnapshot: ReworkWireSnapshot,
  options: WhatsAppDigestOptions
): string {
  const locTitle =
    pulse.locationFilter === 'all'
      ? 'All Workshops'
      : pulse.locationFilter === 'workshop1'
        ? 'Workshop 1'
        : 'Workshop 2';
  const company = options.companyName?.trim() || 'Workshop';

  const lines: string[] = [];
  lines.push(`*${company.toUpperCase()} — DAILY BRIEFING*`);
  lines.push(`Tanggal: ${pulse.todayStr} | Lokasi: ${locTitle}`);
  lines.push('');

  if (options.includeCrew) {
    lines.push('*1. KRU & JAM KERJA HARI INI*');
    lines.push(
      `- Hadir: ${pulse.crew.activeCrewCount}/${pulse.crew.rosterCount} kru (${pulse.crew.attendancePct}%) | Terlambat: ${pulse.crew.lateCount}`
    );
    lines.push(
      `- Absen/Cuti: ${pulse.crew.absentCount + pulse.crew.leaveCount} | Belum input: ${pulse.crew.unloggedCount}`
    );
    const tradeText = pulse.crew.tradeBreakdown
      .slice(0, 4)
      .map((t) => `${t.trade} ${t.activeToday}/${t.rosterTotal}`)
      .join(', ');
    lines.push(`- Posisi: ${tradeText}`);
    lines.push(
      `- Total Jam: ${pulse.crew.todayTotalHours}h (${pulse.crew.todayRegularHours}h Reg + ${pulse.crew.todayOvertimeHours}h OT | ${pulse.crew.overtimeWorkersCount} kru lembur)`
    );
    lines.push('');
  }

  if (options.includeBays) {
    const assignedBays = bayGroups.filter((g) => !g.isUnassigned);
    lines.push('*2. STATUS BAY PRODUKSI*');
    if (assignedBays.length === 0) {
      lines.push('- Belum ada WO yang ditempatkan ke Bay.');
    } else {
      assignedBays.slice(0, 10).forEach((grp) => {
        const woSummary = grp.items
          .map((item) => `${item.row.woCode} (${item.row.progressPct}%)`)
          .join(', ');
        const flag = grp.hasBlocker ? ' [PERHATIAN]' : '';
        lines.push(`- ${grp.bayLabel}: ${woSummary} | ${grp.totalActiveCrew} kru${flag}`);
      });
    }
    const unassigned = bayGroups.find((g) => g.isUnassigned);
    if (unassigned && unassigned.items.length > 0) {
      lines.push(`- Unassigned Bay: ${unassigned.items.length} WO aktif`);
    }
    lines.push('');
  }

  if (options.includePriorityWos) {
    lines.push(
      `*3. WORK ORDER PRIORITAS (${pulse.workOrders.activeCount} Aktif | ${pulse.workOrders.overdueCount} Overdue | ${pulse.workOrders.dueSoonCount} Due <=7h)*`
    );
    const topWos = pulse.workOrders.rows.slice(0, 5);
    if (topWos.length === 0) {
      lines.push('- Tidak ada WO aktif.');
    } else {
      topWos.forEach((r) => {
        const dueNote =
          r.isOverdue && r.daysDelta !== null
            ? `OVERDUE ${Math.abs(r.daysDelta)}h`
            : r.daysDelta !== null
              ? `Due ${r.daysDelta}h`
              : 'No due';
        lines.push(
          `- ${r.woCode} ${r.project.name}: ${r.progressPct}% | ${dueNote} | ${r.usedHours}${r.budgetHours > 0 ? `/${r.budgetHours}` : ''}h`
        );
      });
    }
    lines.push('');
  }

  if (options.includeReworkWire) {
    lines.push(`*4. REWORK & KAWAT LAS (${reworkSnapshot.periodLabel})*`);
    lines.push(
      `- Rework: ${reworkSnapshot.totalReworkHours}h (${reworkSnapshot.overallReworkSharePct}%) | Est. Biaya: Rp ${reworkSnapshot.totalReworkLaborCost.toLocaleString('id-ID')}`
    );
    lines.push(
      `- Kawat Las: ${reworkSnapshot.totalWireKg} kg${reworkSnapshot.avgWireKgPerWeldHour !== null ? ` (rata-rata ${reworkSnapshot.avgWireKgPerWeldHour} kg/jam las)` : ''}`
    );
    if (reworkSnapshot.flaggedCount > 0) {
      const flaggedNames = reworkSnapshot.rows
        .filter((r) => r.anomalyLevel !== 'normal')
        .slice(0, 3)
        .map((r) => `${r.woCode} (${r.anomalyReason})`)
        .join('; ');
      lines.push(`- Anomali: ${flaggedNames}`);
    }
    lines.push('');
  }

  if (options.includeBlockers) {
    lines.push(`*5. KENDALA & TINDAK LANJUT (${pulse.totalActiveProblems} Total)*`);
    lines.push(
      `- Mat. Processing Macet (>7h): ${pulse.pipeline.stalledOver7dCount} batch`
    );
    lines.push(
      `- QC: ${pulse.qualityAndSupply.requestedInspectionsCount} RFI diminta | ${pulse.qualityAndSupply.punchlistInspections.length} Punchlist terbuka`
    );
    lines.push(
      `- Material: ${pulse.qualityAndSupply.outOfStockItems.length} Habis | ${pulse.qualityAndSupply.lowStockItems.length} Menipis | ${pulse.qualityAndSupply.pendingMrCount} MR menunggu`
    );
    if (pulse.qualityAndSupply.openProblemReports.length > 0) {
      lines.push(
        `- Problem Report Terbuka: ${pulse.qualityAndSupply.openProblemReports.length}`
      );
    }
    const topCritical = pulse.actionQueue.slice(0, 3);
    if (topCritical.length > 0) {
      lines.push('- Prioritas hari ini:');
      topCritical.forEach((act) => {
        lines.push(`  • [${act.badgeText}] ${act.title}`);
      });
    }
  }

  return lines.join('\n').trim();
}
