import React, { useState, useMemo } from 'react';
import { 
  WireLog, 
  Employee, 
  Project, 
  User, 
  MaterialConsumptionLog,
  TimesheetEntry
} from '../types';
import { csvSafeCell, getLocalDateStr } from '../utils/helpers';
import { 
  Flame, 
  ShieldAlert, 
  Wrench, 
  Trophy, 
  Search, 
  Calendar, 
  ChevronDown, 
  ChevronUp, 
  Download,
  Briefcase,
  TrendingUp,
  Award,
  Clock
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell, 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  Tooltip, 
  Legend 
} from 'recharts';

interface KPIViewProps {
  wireLogs: WireLog[];
  consumptionLogs: MaterialConsumptionLog[];
  employees: Employee[];
  projects: Project[];
  currentUser: User;
  timesheets: TimesheetEntry[];
}

const getPositionColorClass = (position?: string) => {
  const pos = (position || '').toLowerCase();
  if (pos.includes('welder')) return 'bg-blue-500/10 text-blue-500 border border-blue-500/20';
  if (pos.includes('fitter')) return 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20';
  if (pos.includes('grinder')) return 'bg-amber-500/10 text-amber-500 border border-amber-500/20';
  if (pos.includes('coordinator')) return 'bg-purple-500/10 text-purple-500 border border-purple-500/20';
  if (pos.includes('supervisor')) return 'bg-teal-500/10 text-teal-500 border border-teal-500/20';
  return 'bg-base-surface2 text-base-muted border border-base-border';
};

const getPositionHexColor = (position: string) => {
  const pos = position.toLowerCase();
  if (pos.includes('welder')) return '#3b82f6'; // blue
  if (pos.includes('fitter')) return '#10b981'; // emerald
  if (pos.includes('grinder')) return '#f59e0b'; // amber
  if (pos.includes('coordinator')) return '#a855f7'; // purple
  if (pos.includes('supervisor')) return '#14b8a6'; // teal
  return '#6b7280'; // gray
};

export default function KPIView({
  wireLogs = [],
  consumptionLogs = [],
  employees = [],
  projects = [],
  currentUser,
  timesheets = []
}: KPIViewProps) {

  // ========================================================
  // 1. DATE RANGE FILTER STATE & HELPERS
  // ========================================================
  type DatePill = 'week' | 'month' | '3months' | 'year' | 'all' | 'custom';
  const [activeDatePill, setActiveDatePill] = useState<DatePill>('month');

  const getLocalTodayString = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const getBeginningOfMonthString = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  };

  const [customFrom, setCustomFrom] = useState(getBeginningOfMonthString());
  const [customTo, setCustomTo] = useState(getLocalTodayString());

  const activeRange = useMemo(() => {
    const today = new Date();
    const end = getLocalTodayString();

    switch (activeDatePill) {
      case 'week': {
        const day = today.getDay();
        const diff = today.getDate() - day + (day === 0 ? -6 : 1);
        const monday = new Date(today.setDate(diff));
        return {
          start: getLocalDateStr(monday),
          end
        };
      }
      case 'month': {
        return {
          start: getBeginningOfMonthString(),
          end
        };
      }
      case '3months': {
        const d = new Date();
        d.setMonth(d.getMonth() - 2);
        return {
          start: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`,
          end
        };
      }
      case 'year': {
        return {
          start: `${today.getFullYear()}-01-01`,
          end
        };
      }
      case 'all': {
        return {
          start: '1970-01-01',
          end: '9999-12-31'
        };
      }
      case 'custom': {
        return {
          start: customFrom,
          end: customTo
        };
      }
      default:
        return null;
    }
  }, [activeDatePill, customFrom, customTo]);

  // ========================================================
  // 2. POSITION FILTER STATE
  // ========================================================
  type PositionPill = 'all' | 'welder' | 'fitter' | 'grinder' | 'coordinator' | 'supervisor';
  const [activePositionPill, setActivePositionPill] = useState<PositionPill>('all');

  // ========================================================
  // 3. TABLE FILTER, SORT, EXPAND STATES
  // ========================================================
  const [kpiSearchQuery, setKpiSearchQuery] = useState('');
  const [kpiSortField, setKpiSortField] = useState<'name' | 'wire' | 'ppe' | 'accessory' | 'total' | 'hours'>('total');
  const [kpiSortOrder, setKpiSortOrder] = useState<'asc' | 'desc'>('desc');
  const [expandedEmployeeId, setExpandedEmployeeId] = useState<string | null>(null);

  // ========================================================
  // 4. DATE-FILTERED LOGS
  // ========================================================
  const filteredWireLogs = useMemo(() => {
    return wireLogs.filter(w => {
      if (!activeRange) return true;
      return w.date >= activeRange.start && w.date <= activeRange.end;
    });
  }, [wireLogs, activeRange]);

  const filteredConsumptionLogs = useMemo(() => {
    return consumptionLogs.filter(c => {
      if (!activeRange) return true;
      return c.date >= activeRange.start && c.date <= activeRange.end;
    });
  }, [consumptionLogs, activeRange]);

  const filteredTimesheets = useMemo(() => {
    return timesheets.filter(t => {
      if (!activeRange) return true;
      return t.date >= activeRange.start && t.date <= activeRange.end;
    });
  }, [timesheets, activeRange]);

  // ========================================================
  // 5. EMPLOYEE KPI CALCULATIONS
  // ========================================================
  const get4WeekUsage = (empId: string) => {
    const now = new Date();
    const buckets: number[] = [];
    for (let i = 0; i < 4; i++) {
      const end = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000);
      const start = new Date(now.getTime() - (i + 1) * 7 * 24 * 60 * 60 * 1000 + 1000);
      const sStr = getLocalDateStr(start);
      const eStr = getLocalDateStr(end);

      const wLogs = wireLogs.filter(w => w.welderId === empId && w.date >= sStr && w.date <= eStr);
      const cLogs = consumptionLogs.filter(c => c.employeeId === empId && c.date >= sStr && c.date <= eStr);

      const wireSum = wLogs.reduce((sum, w) => sum + w.amountKg, 0);
      const ppeSum = cLogs.filter(c => c.category === 'PPE').reduce((sum, c) => sum + c.qtyUsed, 0);
      const accSum = cLogs.filter(c => c.category === 'Welding Consumable').reduce((sum, c) => sum + c.qtyUsed, 0);
      buckets.unshift(wireSum + ppeSum + accSum); // chronologically oldest to newest
    }
    return buckets;
  };

  const employeeKPIs = useMemo(() => {
    return employees.map(emp => {
      // 1. Calculate Wire kilograms
      const empWireLogs = filteredWireLogs.filter(w => w.welderId === emp.id);
      const totalWireKg = empWireLogs.reduce((sum, w) => sum + w.amountKg, 0);

      // 2. Calculate PPE pieces
      const empPpeLogs = filteredConsumptionLogs.filter(c => c.employeeId === emp.id && c.category === 'PPE');
      const totalPpePcs = empPpeLogs.reduce((sum, c) => sum + c.qtyUsed, 0);

      // 3. Calculate Welding accessory pieces
      const empAccLogs = filteredConsumptionLogs.filter(c => c.employeeId === emp.id && c.category === 'Welding Consumable');
      const totalAccessoryPcs = empAccLogs.reduce((sum, c) => sum + c.qtyUsed, 0);

      // 4. Calculate total Hours
      const empTimesheets = filteredTimesheets.filter(t => t.empId === emp.id);
      const totalHours = empTimesheets.reduce((sum, t) => sum + (t.totalHours || 0), 0);

      const totalLogsCount = empWireLogs.length + empPpeLogs.length + empAccLogs.length;
      const combinedTotal = totalWireKg + totalPpePcs + totalAccessoryPcs;

      return {
        employee: emp,
        totalWireKg,
        totalPpePcs,
        totalAccessoryPcs,
        totalLogsCount,
        combinedTotal,
        totalHours,
        weeklyTrend: get4WeekUsage(emp.id)
      };
    });
  }, [employees, filteredWireLogs, filteredConsumptionLogs, filteredTimesheets, wireLogs, consumptionLogs]);

  // ========================================================
  // 6. OVERALL TOTALS & SUMMARY CARDS
  // ========================================================
  const overallTotals = useMemo(() => {
    const totalWire = filteredWireLogs.reduce((s, w) => s + w.amountKg, 0);
    const totalPpe = filteredConsumptionLogs.filter(c => c.category === 'PPE').reduce((s, c) => s + c.qtyUsed, 0);
    const totalAcc = filteredConsumptionLogs.filter(c => c.category === 'Welding Consumable').reduce((s, c) => s + c.qtyUsed, 0);
    const totalHoursAll = filteredTimesheets.reduce((s, t) => s + (t.totalHours || 0), 0);

    // Find most active employee in this period
    let mostActiveEmp: typeof employeeKPIs[0] | null = null;
    let maxTotal = 0;
    employeeKPIs.forEach(k => {
      if (k.combinedTotal > maxTotal) {
        maxTotal = k.combinedTotal;
        mostActiveEmp = k;
      }
    });

    return {
      totalWire,
      totalPpe,
      totalAcc,
      totalHoursAll,
      mostActive: mostActiveEmp ? {
        name: mostActiveEmp.employee.name,
        position: mostActiveEmp.employee.position || 'Manpower',
        total: mostActiveEmp.combinedTotal
      } : null
    };
  }, [filteredWireLogs, filteredConsumptionLogs, filteredTimesheets, employeeKPIs]);

  // ========================================================
  // 7. LEADERBOARD RENDERING PIPELINE (Position + Search + Sort)
  // ========================================================
  const filteredEmployeeKPIs = useMemo(() => {
    let result = employeeKPIs;

    // Filter by position group pill
    if (activePositionPill !== 'all') {
      result = result.filter(k => {
        const pos = (k.employee.position || '').toLowerCase();
        return pos.includes(activePositionPill);
      });
    }

    // Filter by search query
    if (kpiSearchQuery.trim()) {
      const q = kpiSearchQuery.toLowerCase().trim();
      result = result.filter(k => 
        k.employee.name.toLowerCase().includes(q) ||
        (k.employee.position && k.employee.position.toLowerCase().includes(q))
      );
    }

    // Sort leaderboard
    return [...result].sort((a, b) => {
      let valA: any;
      let valB: any;

      if (kpiSortField === 'name') {
        valA = a.employee.name;
        valB = b.employee.name;
      } else if (kpiSortField === 'wire') {
        valA = a.totalWireKg;
        valB = b.totalWireKg;
      } else if (kpiSortField === 'ppe') {
        valA = a.totalPpePcs;
        valB = b.totalPpePcs;
      } else if (kpiSortField === 'accessory') {
        valA = a.totalAccessoryPcs;
        valB = b.totalAccessoryPcs;
      } else if (kpiSortField === 'hours') {
        valA = a.totalHours;
        valB = b.totalHours;
      } else {
        valA = a.combinedTotal;
        valB = b.combinedTotal;
      }

      if (valA < valB) return kpiSortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return kpiSortOrder === 'asc' ? 1 : -1;
      return 0;
    });
  }, [employeeKPIs, activePositionPill, kpiSearchQuery, kpiSortField, kpiSortOrder]);

  const handleToggleSort = (field: typeof kpiSortField) => {
    if (kpiSortField === field) {
      setKpiSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setKpiSortField(field);
      setKpiSortOrder('desc');
    }
  };

  // Inline project-level breakdown for expanded employee
  const expandedProjectStats = useMemo(() => {
    if (!expandedEmployeeId) return [];
    
    const empWireLogs = filteredWireLogs.filter(w => w.welderId === expandedEmployeeId);
    const empConsLogs = filteredConsumptionLogs.filter(c => c.employeeId === expandedEmployeeId);
    
    const projectStats: Record<string, { projectName: string; wire: number; ppe: number; acc: number; total: number }> = {};
    
    empWireLogs.forEach(w => {
      if (!projectStats[w.projectId]) {
        projectStats[w.projectId] = { projectName: w.projectName, wire: 0, ppe: 0, acc: 0, total: 0 };
      }
      projectStats[w.projectId].wire += w.amountKg;
      projectStats[w.projectId].total += w.amountKg;
    });
    
    empConsLogs.forEach(c => {
      if (!projectStats[c.projectId]) {
        projectStats[c.projectId] = { projectName: c.projectName, wire: 0, ppe: 0, acc: 0, total: 0 };
      }
      if (c.category === 'PPE') {
        projectStats[c.projectId].ppe += c.qtyUsed;
        projectStats[c.projectId].total += c.qtyUsed;
      } else {
        projectStats[c.projectId].acc += c.qtyUsed;
        projectStats[c.projectId].total += c.qtyUsed;
      }
    });
    
    return Object.values(projectStats).sort((a, b) => b.total - a.total);
  }, [expandedEmployeeId, filteredWireLogs, filteredConsumptionLogs]);

  // ========================================================
  // 8. CHARTS PREPARATION
  // ========================================================
  
  // CHART A: Usage by Position Group (Pie/Donut)
  const positionChartData = useMemo(() => {
    const totalsMap: Record<string, number> = {
      'Welder': 0,
      'Fitter': 0,
      'Grinder': 0,
      'Coordinator': 0,
      'Supervisor': 0,
      'Other': 0
    };

    let totalEntriesCount = filteredWireLogs.length + filteredConsumptionLogs.length;

    employeeKPIs.forEach(k => {
      const pos = (k.employee.position || '').toLowerCase();
      let groupKey = 'Other';
      if (pos.includes('welder')) groupKey = 'Welder';
      else if (pos.includes('fitter')) groupKey = 'Fitter';
      else if (pos.includes('grinder')) groupKey = 'Grinder';
      else if (pos.includes('coordinator')) groupKey = 'Coordinator';
      else if (pos.includes('supervisor')) groupKey = 'Supervisor';

      totalsMap[groupKey] += k.combinedTotal;
    });

    const data = Object.keys(totalsMap)
      .map(name => ({
        name,
        value: Math.round(totalsMap[name] * 10) / 10,
        color: getPositionHexColor(name)
      }))
      .filter(item => item.value > 0);

    return {
      data,
      totalEntriesCount
    };
  }, [employeeKPIs, filteredWireLogs, filteredConsumptionLogs]);

  // CHART B: Monthly Trend for last 6 months (Line)
  const monthlyTrendData = useMemo(() => {
    const list: { label: string; yearMonth: string }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      const yearMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      list.push({ label, yearMonth });
    }

    return list.map(m => {
      const mWire = wireLogs.filter(w => w.date.startsWith(m.yearMonth));
      const mCons = consumptionLogs.filter(c => c.date.startsWith(m.yearMonth));

      const wireVal = mWire.reduce((sum, w) => sum + w.amountKg, 0);
      const ppeVal = mCons.filter(c => c.category === 'PPE').reduce((sum, c) => sum + c.qtyUsed, 0);
      const accVal = mCons.filter(c => c.category === 'Welding Consumable').reduce((sum, c) => sum + c.qtyUsed, 0);

      return {
        month: m.label,
        'Wire (kg)': Math.round(wireVal * 10) / 10,
        'PPE (pcs)': ppeVal,
        'Accessories (pcs)': accVal
      };
    });
  }, [wireLogs, consumptionLogs]);

  // ========================================================
  // 9. CSV EXPORT HANDLER
  // ========================================================
  const handleExportCSV = () => {
    const headers = [
      'Employee Name',
      'Position',
      'Total Work Hours',
      'Wire kg',
      'PPE pcs',
      'Welding Consumable pcs',
      'Total',
      'Period Start',
      'Period End'
    ];

    const startStr = activeRange?.start || 'All Time';
    const endStr = activeRange?.end || 'All Time';

    const rows = filteredEmployeeKPIs.map(k => [
      csvSafeCell(k.employee.name, true),
      csvSafeCell(k.employee.position || 'Manpower', true),
      k.totalHours.toFixed(1),
      k.totalWireKg.toFixed(1),
      k.totalPpePcs,
      k.totalAccessoryPcs,
      k.combinedTotal.toFixed(1),
      csvSafeCell(startStr, false),
      csvSafeCell(endStr, false)
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `epc_consumables_kpi_report_${startStr}_to_${endStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto px-4 md:px-0">
      {/* FILTERS PANEL: TIME RANGE, POSITION & EXPORT */}
      <div className="bg-base-surface border border-base-border p-4 rounded-xl space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base-muted flex items-center gap-1.5 uppercase font-bold text-[11px] font-condensed tracking-wider mr-1">
              <Calendar className="h-3.5 w-3.5 text-amber-500" />
              <span>Period:</span>
            </span>
            <div className="inline-flex flex-wrap gap-1 bg-base-surface2 border border-base-border p-1 rounded-xl">
              {(['week', 'month', '3months', 'year', 'all', 'custom'] as const).map(
                (pill) => {
                  const labelMap: Record<DatePill, string> = {
                    week: 'This Week',
                    month: 'This Month',
                    '3months': 'Last 3 Months',
                    year: 'This Year',
                    all: 'All Time',
                    custom: 'Custom',
                  };
                  return (
                    <button
                      key={pill}
                      type="button"
                      onClick={() => setActiveDatePill(pill)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        activeDatePill === pill
                          ? 'bg-amber-500 text-slate-950 font-black'
                          : 'text-base-muted hover:text-base-text'
                      }`}
                    >
                      {labelMap[pill]}
                    </button>
                  );
                }
              )}
            </div>

            {activeDatePill === 'custom' && (
              <div className="flex items-center gap-2 bg-base-surface2 border border-base-border px-2.5 py-1 rounded-lg">
                <input
                  type="date"
                  aria-label="From date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="bg-transparent text-xs font-mono font-semibold text-base-text outline-none"
                />
                <span className="text-xs text-base-muted">–</span>
                <input
                  type="date"
                  aria-label="To date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="bg-transparent text-xs font-mono font-semibold text-base-text outline-none"
                />
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredEmployeeKPIs.length === 0}
            className="self-start lg:self-auto px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors cursor-pointer font-condensed font-bold text-xs rounded-lg uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export KPI CSV</span>
          </button>
        </div>

        {/* POSITION GROUP FILTER */}
        <div className="flex flex-wrap items-center gap-2 border-t border-base-border pt-3">
          <span className="text-base-muted flex items-center gap-1.5 uppercase font-bold text-[11px] font-condensed tracking-wider mr-1">
            <Briefcase className="h-3.5 w-3.5 text-amber-500" />
            <span>Role:</span>
          </span>
          {(
            ['all', 'welder', 'fitter', 'grinder', 'coordinator', 'supervisor'] as const
          ).map((pill) => {
            const isActive = activePositionPill === pill;
            let activeColorClass = 'bg-amber-500 text-slate-950 border-amber-500 font-black';
            if (isActive) {
              if (pill === 'welder') activeColorClass = 'bg-blue-600 text-white border-blue-600';
              if (pill === 'fitter') activeColorClass = 'bg-emerald-600 text-white border-emerald-600';
              if (pill === 'grinder') activeColorClass = 'bg-amber-500 text-slate-950 border-amber-500';
              if (pill === 'coordinator') activeColorClass = 'bg-purple-600 text-white border-purple-600';
              if (pill === 'supervisor') activeColorClass = 'bg-teal-600 text-white border-teal-600';
            }

            return (
              <button
                key={pill}
                type="button"
                onClick={() => setActivePositionPill(pill)}
                className={`px-3 py-1 rounded-lg text-[11px] font-condensed font-bold uppercase tracking-wider transition-colors border cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? activeColorClass
                    : 'bg-base-surface2 border-base-border text-base-muted hover:text-base-text'
                }`}
              >
                {pill}
              </button>
            );
          })}
        </div>
      </div>

      {/* TOP SUMMARY STRIP (5 CARDS) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-base-surface border border-base-border p-4 rounded-xl flex items-center gap-3.5">
          <div className="h-10 w-10 shrink-0 rounded-lg bg-blue-500/10 flex items-center justify-center">
            <Flame className="h-5 w-5 text-blue-500" />
          </div>
          <div className="min-w-0">
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Total Wire Issued
            </span>
            <span className="text-lg font-mono font-black tabular-nums text-blue-600 dark:text-blue-400 block mt-0.5">
              {overallTotals.totalWire.toFixed(1)}{' '}
              <span className="font-sans text-xs font-normal text-base-muted">
                kg
              </span>
            </span>
          </div>
        </div>

        <div className="bg-base-surface border border-base-border p-4 rounded-xl flex items-center gap-3.5">
          <div className="h-10 w-10 shrink-0 rounded-lg bg-emerald-500/10 flex items-center justify-center">
            <ShieldAlert className="h-5 w-5 text-emerald-500" />
          </div>
          <div className="min-w-0">
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Total PPE Issued
            </span>
            <span className="text-lg font-mono font-black tabular-nums text-emerald-600 dark:text-emerald-400 block mt-0.5">
              {overallTotals.totalPpe}{' '}
              <span className="font-sans text-xs font-normal text-base-muted">
                pcs
              </span>
            </span>
          </div>
        </div>

        <div className="bg-base-surface border border-base-border p-4 rounded-xl flex items-center gap-3.5">
          <div className="h-10 w-10 shrink-0 rounded-lg bg-amber-500/10 flex items-center justify-center">
            <Wrench className="h-5 w-5 text-amber-500" />
          </div>
          <div className="min-w-0">
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Accessories Issued
            </span>
            <span className="text-lg font-mono font-black tabular-nums text-amber-600 dark:text-amber-400 block mt-0.5">
              {overallTotals.totalAcc}{' '}
              <span className="font-sans text-xs font-normal text-base-muted">
                pcs
              </span>
            </span>
          </div>
        </div>

        <div className="bg-base-surface border border-base-border p-4 rounded-xl flex items-center gap-3.5">
          <div className="h-10 w-10 shrink-0 rounded-lg bg-indigo-500/10 flex items-center justify-center">
            <Clock className="h-5 w-5 text-indigo-500" />
          </div>
          <div className="min-w-0">
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Total Work Hours
            </span>
            <span className="text-lg font-mono font-black tabular-nums text-indigo-600 dark:text-indigo-400 block mt-0.5">
              {overallTotals.totalHoursAll.toFixed(1)}{' '}
              <span className="font-sans text-xs font-normal text-base-muted">
                hrs
              </span>
            </span>
          </div>
        </div>

        <div className="bg-base-surface border border-base-border p-4 rounded-xl flex items-center gap-3.5">
          <div className="h-10 w-10 shrink-0 rounded-lg bg-purple-500/10 flex items-center justify-center">
            <Trophy className="h-5 w-5 text-purple-500" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
              Most Active
            </span>
            {overallTotals.mostActive ? (
              <div className="mt-0.5 min-w-0">
                <span className="block text-sm font-bold truncate text-base-text">
                  {overallTotals.mostActive.name}
                </span>
                <span className="block text-[11px] font-medium text-purple-600 dark:text-purple-400 truncate">
                  {overallTotals.mostActive.position}
                </span>
              </div>
            ) : (
              <span className="text-xs text-base-muted block mt-0.5">
                No issued orders
              </span>
            )}
          </div>
        </div>
      </div>

      {/* PERSONNEL LEADERBOARD */}
      <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-base-border pb-3.5">
          <div className="flex items-center gap-2">
            <Award className="h-4.5 w-4.5 text-amber-500 shrink-0" />
            <span className="font-condensed font-extrabold uppercase text-xs text-base-text tracking-wider">
              Personnel Consumption Rankings
            </span>
            <span className="text-xs font-mono tabular-nums text-base-muted">
              ({filteredEmployeeKPIs.length})
            </span>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-base-muted pointer-events-none" />
            <input
              type="text"
              placeholder="Search employee or role..."
              value={kpiSearchQuery}
              onChange={(e) => setKpiSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-medium"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-base-border bg-base-surface">
          <table className="w-full text-left border-collapse text-xs min-w-[880px]">
            <thead>
              <tr className="bg-base-surface2 text-base-muted font-condensed font-bold uppercase tracking-wider border-b border-base-border text-[11px] select-none">
                <th className="px-3.5 py-2.5 text-center w-14">Rank</th>
                <th
                  onClick={() => handleToggleSort('name')}
                  className="px-3.5 py-2.5 cursor-pointer hover:text-base-text transition-colors"
                >
                  <div className="flex items-center gap-1">
                    <span>Employee</span>
                    {kpiSortField === 'name' &&
                      (kpiSortOrder === 'asc' ? (
                        <ChevronUp className="h-3 w-3 text-amber-500" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-amber-500" />
                      ))}
                  </div>
                </th>
                <th className="px-3.5 py-2.5">Position</th>
                <th
                  onClick={() => handleToggleSort('hours')}
                  className="px-3.5 py-2.5 text-right cursor-pointer hover:text-base-text transition-colors"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Work Hours</span>
                    {kpiSortField === 'hours' &&
                      (kpiSortOrder === 'asc' ? (
                        <ChevronUp className="h-3 w-3 text-amber-500" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-amber-500" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('wire')}
                  className="px-3.5 py-2.5 text-right cursor-pointer hover:text-base-text transition-colors"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Wire (kg)</span>
                    {kpiSortField === 'wire' &&
                      (kpiSortOrder === 'asc' ? (
                        <ChevronUp className="h-3 w-3 text-amber-500" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-amber-500" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('ppe')}
                  className="px-3.5 py-2.5 text-right cursor-pointer hover:text-base-text transition-colors"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>PPE (pcs)</span>
                    {kpiSortField === 'ppe' &&
                      (kpiSortOrder === 'asc' ? (
                        <ChevronUp className="h-3 w-3 text-amber-500" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-amber-500" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('accessory')}
                  className="px-3.5 py-2.5 text-right cursor-pointer hover:text-base-text transition-colors"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Accessories</span>
                    {kpiSortField === 'accessory' &&
                      (kpiSortOrder === 'asc' ? (
                        <ChevronUp className="h-3 w-3 text-amber-500" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-amber-500" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleToggleSort('total')}
                  className="px-3.5 py-2.5 text-right cursor-pointer hover:text-base-text transition-colors"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Total</span>
                    {kpiSortField === 'total' &&
                      (kpiSortOrder === 'asc' ? (
                        <ChevronUp className="h-3 w-3 text-amber-500" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-amber-500" />
                      ))}
                  </div>
                </th>
                <th className="px-3.5 py-2.5 text-center w-24">4W Trend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-base-border text-base-text">
              {filteredEmployeeKPIs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-8 text-center text-base-muted">
                    No matching employee consumption KPIs found.
                  </td>
                </tr>
              ) : (
                filteredEmployeeKPIs.map((kpi, idx) => {
                  const isExpanded = expandedEmployeeId === kpi.employee.id;
                  const maxWeeklyVal = Math.max(...kpi.weeklyTrend);
                  const sparklineHeight = 18;
                  const sparklineWidth = 36;
                  const barWidth = 6;
                  const gap = 3;

                  return (
                    <React.Fragment key={kpi.employee.id}>
                      <tr
                        onClick={() =>
                          setExpandedEmployeeId(isExpanded ? null : kpi.employee.id)
                        }
                        className={`hover:bg-base-surface2/50 transition-colors cursor-pointer ${
                          isExpanded
                            ? 'bg-amber-500/5 ring-1 ring-inset ring-amber-500/35'
                            : ''
                        }`}
                        title="Click to inspect project consumption breakdown"
                      >
                        <td className="px-3.5 py-3 text-center font-mono font-bold tabular-nums text-base-muted">
                          #{idx + 1}
                        </td>
                        <td className="px-3.5 py-3">
                          <span className="font-semibold text-base-text">
                            {kpi.employee.name}
                          </span>
                          <span className="ml-2 text-[11px] font-mono tabular-nums text-base-muted">
                            · {kpi.totalLogsCount} issued
                          </span>
                        </td>
                        <td className="px-3.5 py-3">
                          {kpi.employee.position ? (
                            <span
                              className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md ${getPositionColorClass(
                                kpi.employee.position
                              )}`}
                            >
                              {kpi.employee.position}
                            </span>
                          ) : (
                            <span className="text-base-muted">—</span>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                          {kpi.totalHours > 0 ? `${kpi.totalHours.toFixed(1)} h` : '—'}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                          {kpi.totalWireKg > 0
                            ? `${kpi.totalWireKg.toFixed(1)} kg`
                            : '—'}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {kpi.totalPpePcs > 0 ? `${kpi.totalPpePcs}` : '—'}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                          {kpi.totalAccessoryPcs > 0 ? `${kpi.totalAccessoryPcs}` : '—'}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono font-black tabular-nums text-base-text">
                          {kpi.combinedTotal > 0 ? kpi.combinedTotal.toFixed(1) : '—'}
                        </td>
                        <td className="px-3.5 py-3 text-center">
                          <div className="inline-flex items-center justify-center">
                            <svg
                              width={sparklineWidth}
                              height={sparklineHeight}
                              className="overflow-visible"
                            >
                              {kpi.weeklyTrend.map((val, bIdx) => {
                                const height =
                                  maxWeeklyVal > 0
                                    ? (val / maxWeeklyVal) * (sparklineHeight - 3) + 3
                                    : 2;
                                const y = sparklineHeight - height;
                                const x = bIdx * (barWidth + gap);
                                return (
                                  <rect
                                    key={bIdx}
                                    x={x}
                                    y={y}
                                    width={barWidth}
                                    height={height}
                                    fill={val > 0 ? '#f59e0b' : '#475569'}
                                    rx={1}
                                  >
                                    <title>{`Week ${bIdx + 1}: ${val.toFixed(1)} units`}</title>
                                  </rect>
                                );
                              })}
                            </svg>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td
                            colSpan={9}
                            className="bg-base-surface2/50 px-5 py-4 border-y border-base-border"
                          >
                            <div className="space-y-3">
                              <div className="text-[11px] font-condensed font-extrabold uppercase text-base-text tracking-wider flex items-center gap-1.5">
                                <TrendingUp className="h-3.5 w-3.5 text-amber-500" />
                                <span>
                                  Project Breakdown · {kpi.employee.name} (
                                  {activeRange?.start} to {activeRange?.end})
                                </span>
                              </div>

                              {expandedProjectStats.length === 0 ? (
                                <p className="text-xs text-base-muted pl-5">
                                  No project orders issued for this period.
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                  {expandedProjectStats.map((pStat, sIdx) => (
                                    <div
                                      key={sIdx}
                                      className="bg-base-surface border border-base-border p-3 rounded-lg space-y-2"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold text-xs text-base-text truncate">
                                          {pStat.projectName}
                                        </span>
                                        <span className="font-mono font-bold tabular-nums text-xs text-amber-600 dark:text-amber-400 shrink-0">
                                          {pStat.total.toFixed(1)}
                                        </span>
                                      </div>

                                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-base-muted border-t border-base-border/60 pt-1.5">
                                        <span>
                                          Wire:{' '}
                                          <strong className="text-blue-600 dark:text-blue-400">
                                            {pStat.wire > 0
                                              ? `${pStat.wire.toFixed(1)} kg`
                                              : '—'}
                                          </strong>
                                        </span>
                                        <span>
                                          PPE:{' '}
                                          <strong className="text-emerald-600 dark:text-emerald-400">
                                            {pStat.ppe > 0 ? pStat.ppe : '—'}
                                          </strong>
                                        </span>
                                        <span>
                                          Acc:{' '}
                                          <strong className="text-amber-600 dark:text-amber-400">
                                            {pStat.acc > 0 ? pStat.acc : '—'}
                                          </strong>
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CHARTS SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-base-surface border border-base-border p-5 rounded-xl space-y-4">
          <div className="border-b border-base-border pb-3">
            <span className="font-condensed font-extrabold uppercase text-xs text-base-text tracking-wider block">
              Cumulative Usage by Position Group
            </span>
            <span className="text-[11px] text-base-muted">
              Share of consumable allocations in selected period
            </span>
          </div>

          <div
            className="h-64 w-full min-h-[256px] min-w-0 flex items-center justify-center"
            style={{ width: '100%', height: 256 }}
          >
            {positionChartData.data.length === 0 ? (
              <div className="text-xs text-base-muted">
                No consumption records found for selected filters.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minHeight={256}>
                <PieChart>
                  <Pie
                    data={positionChartData.data}
                    nameKey="name"
                    dataKey="value"
                    innerRadius={65}
                    outerRadius={85}
                    paddingAngle={3}
                  >
                    {positionChartData.data.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1e293b',
                      border: '1px solid #475569',
                      borderRadius: '8px',
                    }}
                    itemStyle={{ color: '#fff', fontSize: '11px' }}
                    labelStyle={{ fontSize: '11px', fontWeight: 'bold' }}
                    formatter={(val) => [`${val} Units`, 'Allocation']}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={36}
                    iconType="circle"
                    wrapperStyle={{ fontSize: '11px' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-base-surface border border-base-border p-5 rounded-xl space-y-4">
          <div className="border-b border-base-border pb-3">
            <span className="font-condensed font-extrabold uppercase text-xs text-base-text tracking-wider block">
              Monthly Consumption Trend
            </span>
            <span className="text-[11px] text-base-muted">
              Historical breakdown over the last 6 months
            </span>
          </div>

          <div
            className="h-64 w-full min-h-[256px] min-w-0"
            style={{ width: '100%', height: 256 }}
          >
            <ResponsiveContainer width="100%" height="100%" minHeight={256}>
              <LineChart
                data={monthlyTrendData}
                margin={{ top: 10, right: 10, left: -25, bottom: 0 }}
              >
                <XAxis
                  dataKey="month"
                  stroke="currentColor"
                  className="text-[11px] text-base-muted"
                  tickLine={false}
                />
                <YAxis
                  stroke="currentColor"
                  className="text-[11px] text-base-muted"
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1e293b',
                    border: '1px solid #475569',
                    borderRadius: '8px',
                  }}
                  itemStyle={{ fontSize: '11px', color: '#fff' }}
                  labelStyle={{ fontSize: '11px', fontWeight: 'bold', color: '#fff' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} iconType="plainline" />
                <Line
                  type="monotone"
                  dataKey="Wire (kg)"
                  stroke="#3b82f6"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="PPE (pcs)"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="Accessories (pcs)"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
