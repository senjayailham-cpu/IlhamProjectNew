import React, { useState } from 'react';
import { TimesheetEntry, Employee, Project, User } from '../types';
import { esc } from '../utils/projectUtils';
import { csvSafeCell, getLocalDateStr } from '../utils/helpers';
import {
  FolderKanban,
  FileSpreadsheet,
  TrendingUp,
} from 'lucide-react';
import { DailyTimesheetTab } from './timesheet/DailyTimesheetTab';
import { PerformanceReportTab } from './timesheet/PerformanceReportTab';
import { ProjectHoursAllTimeTab } from './timesheet/ProjectHoursAllTimeTab';
import { CrewProductivityTab } from './timesheet/CrewProductivityTab';
import { useAppStore } from '../store';
import { matchesProjectEntry, summarizeDailyAttendance } from '../utils/timesheetHelpers';
import { LoadOlderBar } from './common/LoadOlderBar';
import { loadRecordsByDateRange, usePaginationStore } from '../services/collectionPagination';

interface TimesheetViewProps {
  mode?: 'daily' | 'reports';
  timesheets?: TimesheetEntry[];
  employees?: Employee[];
  projects?: Project[];
  timesheetDate?: string;
  setTimesheetDate?: (date: string) => void;
  openAddTimesheet?: () => void;
  openEditTimesheet?: (id: string) => void;
  deleteTsEntry?: (id: string) => void;
  exportTimesheetDaily?: () => void;
  openSpotlight?: (pid: string) => void;
  currentUser?: User | null;
  onNavigateToDaily?: (date?: string) => void;
}

export default function TimesheetView({
  mode = 'daily',
  timesheets: propTimesheets,
  employees: propEmployees,
  projects: propProjects,
  timesheetDate: propTimesheetDate,
  setTimesheetDate = () => {},
  openAddTimesheet = () => {},
  openEditTimesheet = () => {},
  deleteTsEntry = () => {},
  openSpotlight,
  currentUser: propUser,
  onNavigateToDaily,
}: TimesheetViewProps) {
  const storeTimesheets = useAppStore((s) => s.timesheets);
  const storeEmployees = useAppStore((s) => s.employees);
  const storeProjects = useAppStore((s) => s.projects);
  const storeCurrentUser = useAppStore((s) => s.currentUser);

  const timesheets = propTimesheets?.length ? propTimesheets : storeTimesheets;
  const employees = propEmployees?.length ? propEmployees : storeEmployees;
  const projects = propProjects?.length ? propProjects : storeProjects;
  const currentUser = propUser || storeCurrentUser;
  const timesheetDate = propTimesheetDate || getLocalDateStr();
  const tsPagination = usePaginationStore((s) => s.collections.timesheets);
  const isViewingOlderThanLoaded =
    mode === 'daily' &&
    Boolean(tsPagination.oldestDate) &&
    tsPagination.hasMore &&
    timesheetDate < (tsPagination.oldestDate || '');

  // Report sub-view when in 'reports' mode
  const [reportView, setReportView] = useState<'alltime' | 'reporting' | 'productivity'>('alltime');

  // Search & Filter states for daily log
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [auditFilter, setAuditFilter] = useState<'all' | 'overtime' | 'issues'>('all');
  const [tsGroupCollapsed, setTsGroupCollapsed] = useState<Record<string, boolean>>({});

  React.useEffect(() => {
    setSearchQuery('');
    setProjectFilter('');
    setEmployeeFilter('');
    setAuditFilter('all');
  }, [timesheetDate, mode]);

  const shiftDate = (d: number) => {
    const dt = new Date(timesheetDate + 'T12:00:00');
    dt.setDate(dt.getDate() + d);
    setTimesheetDate(getLocalDateStr(dt));
  };

  const jumpToday = () => {
    setTimesheetDate(getLocalDateStr());
  };

  const currentDateObj = new Date(timesheetDate + 'T12:00:00');
  const curYear = currentDateObj.getFullYear();
  const curMonth = currentDateObj.getMonth();

  const MONTHS_LIST = [
    { value: 0, label: 'Jan' },
    { value: 1, label: 'Feb' },
    { value: 2, label: 'Mar' },
    { value: 3, label: 'Apr' },
    { value: 4, label: 'May' },
    { value: 5, label: 'Jun' },
    { value: 6, label: 'Jul' },
    { value: 7, label: 'Aug' },
    { value: 8, label: 'Sep' },
    { value: 9, label: 'Oct' },
    { value: 10, label: 'Nov' },
    { value: 11, label: 'Dec' },
  ];
  const yearsArray = Array.from({ length: 11 }, (_, i) => 2024 + i);

  const dayEntries = timesheets.filter(e => e.date === timesheetDate);

  const empDailyTotalMap = new Map<string, number>();
  dayEntries.forEach(e => {
    const prev = empDailyTotalMap.get(e.empId) || 0;
    empDailyTotalMap.set(e.empId, Math.round((prev + (e.totalHours || 0)) * 10) / 10);
  });

  const auditCounts = {
    all: dayEntries.length,
    overtime: dayEntries.filter(e => (empDailyTotalMap.get(e.empId) || 0) > 8).length,
    issues: dayEntries.filter(e => e.status === 'late' || e.status === 'absent' || e.status === 'leave').length,
  };

  const targetFilterProj = projectFilter ? projects.find(p => p.id === projectFilter) : undefined;

  const filteredDayEntries = dayEntries.filter(e => {
    const matchesSearch = searchQuery === '' ||
      e.empName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.workOrder || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.category || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.taskName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.assemblyName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.desc || '').toLowerCase().includes(searchQuery.toLowerCase());

    const matchesProject = projectFilter === '' || (
      targetFilterProj
        ? matchesProjectEntry(e, targetFilterProj)
        : (e.workOrder || '').trim().toLowerCase() === projectFilter.trim().toLowerCase()
    );

    const matchesEmployee = employeeFilter === '' || e.empId === employeeFilter;
    const empDayTotal = empDailyTotalMap.get(e.empId) || 0;
    const matchesAudit =
      auditFilter === 'all' ||
      (auditFilter === 'overtime' && empDayTotal > 8) ||
      (auditFilter === 'issues' && (e.status === 'late' || e.status === 'absent' || e.status === 'leave'));

    return matchesSearch && matchesProject && matchesEmployee && matchesAudit;
  });

  const filteredSummary = summarizeDailyAttendance(filteredDayEntries);
  const counts = {
    present: filteredSummary.presentCount,
    late: filteredSummary.lateCount,
    absent: filteredSummary.absentCount,
    leave: filteredSummary.leaveCount,
  };

  const totalHrsToday = filteredSummary.totalHours;

  const coordGroups: Record<string, TimesheetEntry[]> = {};
  filteredDayEntries.forEach(e => {
    const emp = employees.find(x => x.id === e.empId);
    const coord = (emp?.coordinator || '').trim() || '— No coordinator —';
    if (!coordGroups[coord]) {
      coordGroups[coord] = [];
    }
    coordGroups[coord].push(e);
  });

  const coordNames = Object.keys(coordGroups).sort((a, b) => {
    if (a === '— No coordinator —') return 1;
    if (b === '— No coordinator —') return -1;
    return a.localeCompare(b);
  });

  const toggleGroup = (coord: string) => {
    setTsGroupCollapsed(prev => ({ ...prev, [coord]: !prev[coord] }));
  };

  // Unique WO count for badge
  const uniqueWoCount = React.useMemo(() => {
    const set = new Set<string>();
    timesheets.forEach(e => {
      if (e.workOrder) set.add(e.workOrder);
    });
    return set.size;
  }, [timesheets]);

  // Performance report states
  const [reportRangeType, setReportRangeType] = useState<'monthly' | 'weekly' | 'custom'>('monthly');
  const [repMonth, setRepMonth] = useState<number>(curMonth);
  const [repYear, setRepYear] = useState<number>(curYear);
  const [repWeekAnchor, setRepWeekAnchor] = useState<string>(timesheetDate);
  const [repCustomStart, setRepCustomStart] = useState<string>(timesheetDate);
  const [repCustomEnd, setRepCustomEnd] = useState<string>(timesheetDate);

  const getReportingPeriod = () => {
    let startStr = '';
    let endStr = '';
    let label = '';

    if (reportRangeType === 'monthly') {
      const eDate = new Date(repYear, repMonth + 1, 0);
      const pad = (n: number) => String(n).padStart(2, '0');
      startStr = `${repYear}-${pad(repMonth + 1)}-01`;
      endStr = `${repYear}-${pad(repMonth + 1)}-${pad(eDate.getDate())}`;

      const sDateObj = new Date(repYear, repMonth, 1);
      label = sDateObj.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }).toUpperCase();
    } else if (reportRangeType === 'weekly') {
      const dt = new Date(repWeekAnchor + 'T12:00:00');
      const day = dt.getDay();
      const diff = dt.getDate() - day + (day === 0 ? -6 : 1);

      const sDate = new Date(dt);
      sDate.setDate(diff);
      const eDate = new Date(sDate);
      eDate.setDate(sDate.getDate() + 6);

      const pad = (n: number) => String(n).padStart(2, '0');
      startStr = `${sDate.getFullYear()}-${pad(sDate.getMonth() + 1)}-${pad(sDate.getDate())}`;
      endStr = `${eDate.getFullYear()}-${pad(eDate.getMonth() + 1)}-${pad(eDate.getDate())}`;

      label = `WEEK OF ${sDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} - ${eDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`.toUpperCase();
    } else {
      startStr = repCustomStart;
      endStr = repCustomEnd;
      const sDate = new Date(repCustomStart + 'T12:00:00');
      const eDate = new Date(repCustomEnd + 'T12:00:00');
      label = `${sDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} TO ${eDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`.toUpperCase();
    }

    return { startStr, endStr, label };
  };

  const activePeriod = getReportingPeriod();
  const rangeEntries = timesheets.filter(e => e.date >= activePeriod.startStr && e.date <= activePeriod.endStr);
  const rangeTotalHours = rangeEntries.reduce((sum, e) => sum + (e.totalHours || 0), 0);
  const rangeActivePersonnel = new Set(rangeEntries.map(e => e.empId)).size;

  const reportProjectsData = projects
    .map(p => {
      const cumulativeHrs = timesheets
        .filter(e => matchesProjectEntry(e, p))
        .reduce((sum, e) => sum + (e.totalHours || 0), 0);

      const periodEntries = rangeEntries.filter(e => matchesProjectEntry(e, p));
      const periodHrs = periodEntries.reduce((sum, e) => sum + (e.totalHours || 0), 0);
      const crewNames = Array.from(new Set(periodEntries.map(e => e.empName)));

      const budget = p.budgetHours || 0;
      const variance = budget - cumulativeHrs;
      const utilizationRate = budget > 0 ? (cumulativeHrs / budget) * 100 : 0;

      let statusGroup: 'healthy' | 'warning' | 'danger' | 'nobudget' = 'nobudget';
      if (budget > 0) {
        if (cumulativeHrs > budget) statusGroup = 'danger';
        else if (utilizationRate >= 85) statusGroup = 'warning';
        else statusGroup = 'healthy';
      }

      return {
        project: p,
        budget,
        periodHrs,
        cumulativeHrs,
        variance,
        utilizationRate,
        statusGroup,
        crewNames,
      };
    })
    .filter(item => item.periodHrs > 0 || item.cumulativeHrs > 0);

  const dangerProjectsCount = reportProjectsData.filter(i => i.statusGroup === 'danger').length;
  const warningProjectsCount = reportProjectsData.filter(i => i.statusGroup === 'warning').length;
  const healthyProjectsCount = reportProjectsData.filter(i => i.statusGroup === 'healthy').length;

  const downloadExcelSheet = () => {
    const headers = [
      'Work Order No.',
      'Project Name',
      'Location',
      'Project Status',
      'Budget Hours',
      `Period Hours (${activePeriod.label})`,
      'Cumulative Logged Hours (All-Time)',
      'Remaining Budget Variance',
      'Utilization Rate (%)',
      'Budget Health Status',
      'Active crew list',
    ];

    const dataRows = reportProjectsData.map(d => [
      d.project.client,
      d.project.name,
      d.project.location === 'workshop1' ? 'Workshop 1' : 'Workshop 2',
      d.project.status.toUpperCase(),
      d.budget ? d.budget.toString() : 'N/A',
      d.periodHrs.toString(),
      d.cumulativeHrs.toString(),
      d.budget ? d.variance.toString() : 'N/A',
      d.budget ? `${d.utilizationRate.toFixed(1)}%` : 'N/A',
      d.statusGroup.toUpperCase(),
      d.crewNames.join('; '),
    ]);

    const nestedRows = [
      [`PROJECT PERFORMANCE EXECUTIVE REPORT - ${activePeriod.label}`],
      [`Generated: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}`],
      [],
      headers,
      ...dataRows,
    ];

    const csvContentString = nestedRows.map(row =>
      row.map(val => csvSafeCell(val, false)).join(',')
    ).join('\n');

    const fileBlob = new Blob([csvContentString], { type: 'text/csv;charset=utf-8;' });
    const fileUrl = URL.createObjectURL(fileBlob);
    const linkObj = document.createElement('a');
    linkObj.setAttribute('href', fileUrl);
    linkObj.setAttribute('download', `Manhours_Performance_Report_${activePeriod.label.replace(/\s+/g, '_')}.csv`);
    linkObj.style.visibility = 'hidden';
    document.body.appendChild(linkObj);
    linkObj.click();
    document.body.removeChild(linkObj);
    URL.revokeObjectURL(fileUrl);
  };

  const handlePrintPDF = () => {
    const tableRowsHtml = reportProjectsData.map(d => {
      let statusLabel = 'No Budget';
      let statusClass = 'badge-gray';
      if (d.statusGroup === 'healthy') { statusLabel = 'On Track'; statusClass = 'badge-success'; }
      if (d.statusGroup === 'warning') { statusLabel = 'Warning 85%'; statusClass = 'badge-warning'; }
      if (d.statusGroup === 'danger') { statusLabel = 'Over Budget'; statusClass = 'badge-danger'; }

      const vtext = d.budget > 0
        ? d.variance < 0
          ? `<span style="color:#b91c1c;font-weight:bold">${d.variance.toFixed(1)}h over</span>`
          : `<span style="color:#166534;font-weight:bold">${d.variance.toFixed(1)}h remaining</span>`
        : '—';

      return `
        <tr>
          <td style="font-weight:bold;color:#0f172a">${esc(d.project.client || d.project.gaNumber || '—')}</td>
          <td>
            <div style="font-weight:600">${esc(d.project.name)}</div>
            <div style="font-size:9px;color:#64748b">${d.project.location === 'workshop1' ? 'Workshop 1' : 'Workshop 2'}</div>
          </td>
          <td>${d.budget > 0 ? d.budget + 'h' : '—'}</td>
          <td style="font-weight:bold;color:#2563eb">${d.periodHrs.toFixed(1)}h</td>
          <td style="font-weight:bold">${d.cumulativeHrs.toFixed(1)}h</td>
          <td>${vtext}</td>
          <td>
            <div style="font-weight:600">${d.budget > 0 ? d.utilizationRate.toFixed(1) + '%' : '—'}</div>
            ${d.budget > 0 ? `
              <div class="bar-bg">
                <div class="bar-fg" style="width:${Math.min(100, d.utilizationRate)}%;background-color:${d.statusGroup === 'danger' ? '#b91c1c' : d.statusGroup === 'warning' ? '#d97706' : '#10b981'}"></div>
              </div>
            ` : ''}
          </td>
          <td><span class="badge ${statusClass}">${statusLabel}</span></td>
          <td class="crew">${esc(d.crewNames.join(', ') || '—')}</td>
        </tr>
      `;
    }).join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Executive Man-hours Performance Report — ${esc(activePeriod.label)}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 32px; color: #1e293b; background: #fff; }
            .header-wrap { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 20px; margin-bottom: 25px; }
            .title { font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #0f172a; margin: 0; }
            .sub { font-size: 11px; color: #64748b; margin-top: 4px; font-weight: bold; }
            .logo-placeholder { font-size: 18px; font-weight: 900; letter-spacing: 0.05em; color: #f59e0b; }
            .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 30px; }
            .card { border: 1px solid #e2e8f0; padding: 12px; border-radius: 8px; text-align: center; background: #f8fafc; }
            .card-val { font-size: 20px; font-weight: 800; color: #0f172a; margin-bottom: 4px; }
            .card-lbl { font-size: 9px; font-weight: 700; text-transform: uppercase; color: #64748b; letter-spacing: 0.05em; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 40px; font-size: 11px; }
            th { background: #f1f5f9; border-bottom: 2px solid #cbd5e1; padding: 10px; text-align: left; font-weight: 700; text-transform: uppercase; color: #475569; font-size: 10px; }
            td { border-bottom: 1px solid #e2e8f0; padding: 10px; vertical-align: middle; color: #334155; }
            .badge { display: inline-block; padding: 3px 8px; border-radius: 4px; font-weight: 700; font-size: 8px; text-transform: uppercase; }
            .badge-danger { background: #fef2f2; color: #991b1b; border: 1px solid #fee2e2; }
            .badge-warning { background: #fffbeb; color: #92400e; border: 1px solid #fef3c7; }
            .badge-success { background: #f0fdf4; color: #166534; border: 1px solid #dcfce7; }
            .badge-gray { background: #f8fafc; color: #64748b; border: 1px solid #cbd5e1; }
            .crew { font-size: 9px; color: #64748b; max-width: 200px; word-wrap: break-word; }
            .bar-bg { background: #e2e8f0; height: 5px; border-radius: 3px; overflow: hidden; width: 60px; margin-top: 4px; }
            .bar-fg { height: 100%; border-radius: 3px; }
            @media print {
              body { padding: 10px; }
              table { page-break-inside: auto; }
              tr { page-break-inside: avoid; page-break-after: auto; }
            }
          </style>
        </head>
        <body>
          <div class="header-wrap">
            <div>
              <h1 class="title">EPC Control System Performance</h1>
              <div class="sub">PROJECT-LEVEL MAN-HOURS AUDIT LOG — ${esc(activePeriod.label)}</div>
            </div>
            <img src="/assets/aistudio/austin-logo-light.png" alt="Austin" style="height:34px;width:auto;object-fit:contain;" />
          </div>
          <div class="meta-grid">
            <div class="card"><div class="card-val">${rangeTotalHours.toFixed(1)}h</div><div class="card-lbl">Total Period Hours</div></div>
            <div class="card"><div class="card-val">${rangeActivePersonnel}</div><div class="card-lbl">Active Labor Crew</div></div>
            <div class="card" style="border-bottom: 3px solid #10b981"><div class="card-val">${healthyProjectsCount}</div><div class="card-lbl">On Track Projects</div></div>
            <div class="card" style="border-bottom: 3px solid #ef4444"><div class="card-val">${dangerProjectsCount}</div><div class="card-lbl">Over Budget Alarms</div></div>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:12%">Work Order</th>
                <th style="width:23%">Project Name</th>
                <th style="width:10%">Budget Hrs</th>
                <th style="width:12%">Period Hours</th>
                <th style="width:12%">All-Time Cum.</th>
                <th style="width:15%">Remaining Budget</th>
                <th style="width:10%">Utilization</th>
                <th style="width:10%">Status</th>
                <th style="width:16%">Crew (Period)</th>
              </tr>
            </thead>
            <tbody>
              ${tableRowsHtml || '<tr><td colspan="9" style="text-align:center;color:#64748b">No active labor entries found in this selection.</td></tr>'}
            </tbody>
          </table>
          <div style="font-size:10px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:15px;display:flex;justify-content:space-between">
            <span>Report generated automatically by EPC Control System on: ${esc(new Date().toLocaleString())}</span>
            <span>Signature Verified PPC</span>
          </div>
        </body>
      </html>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(htmlContent);
      frameDoc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }, 250);
    } else if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  if (mode === 'daily') {
    return (
      <div className="space-y-3">
        {isViewingOlderThanLoaded && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="text-base-text">
              Selected date <strong className="font-mono">{timesheetDate}</strong> is older than the currently loaded history (oldest:{' '}
              <span className="font-mono">{tsPagination.oldestDate}</span>).
            </span>
            <button
              type="button"
              disabled={tsPagination.isRangeLoading}
              onClick={() => {
                const monthStart = `${timesheetDate.slice(0, 7)}-01`;
                const dt = new Date(`${monthStart}T12:00:00`);
                dt.setMonth(dt.getMonth() + 1);
                dt.setDate(0);
                const monthEnd = getLocalDateStr(dt);
                void loadRecordsByDateRange('timesheets', monthStart, monthEnd);
              }}
              className="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-condensed font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {tsPagination.isRangeLoading ? 'Loading Month...' : `Load ${timesheetDate.slice(0, 7)}`}
            </button>
          </div>
        )}
        <DailyTimesheetTab
          timesheets={timesheets}
          employees={employees}
          projects={projects}
          timesheetDate={timesheetDate}
          setTimesheetDate={setTimesheetDate}
          dayEntries={filteredDayEntries}
          unfilteredDayEntriesCount={dayEntries.length}
          counts={counts}
          totalHrsToday={totalHrsToday}
          coordNames={coordNames}
          coordGroups={coordGroups}
          tsGroupCollapsed={tsGroupCollapsed}
          shiftDate={shiftDate}
          jumpToday={jumpToday}
          openAddTimesheet={openAddTimesheet}
          openEditTimesheet={openEditTimesheet}
          deleteTsEntry={deleteTsEntry}
          toggleGroup={toggleGroup}
          openSpotlight={openSpotlight}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          projectFilter={projectFilter}
          setProjectFilter={setProjectFilter}
          employeeFilter={employeeFilter}
          setEmployeeFilter={setEmployeeFilter}
          auditFilter={auditFilter}
          setAuditFilter={setAuditFilter}
          auditCounts={auditCounts}
          empDailyTotalMap={empDailyTotalMap}
          currentUser={currentUser}
        />
        <LoadOlderBar
          collection="timesheets"
          onApplyDateRange={(from) => {
            if (from) setTimesheetDate(from);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Unified Reports Switcher */}
      <div className="bg-base-surface border border-base-border rounded-xl p-1.5 inline-flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setReportView('alltime')}
          className={`px-3 py-1.5 rounded-lg font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums ${
            reportView === 'alltime'
              ? 'bg-base-accent text-base-accent-fg'
              : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
          }`}
        >
          <FolderKanban className="w-3.5 h-3.5" />
          <span>Work Order Hours ({uniqueWoCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setReportView('reporting')}
          className={`px-3 py-1.5 rounded-lg font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            reportView === 'reporting'
              ? 'bg-base-accent text-base-accent-fg'
              : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Budget Performance &amp; PDF</span>
        </button>

        <button
          type="button"
          onClick={() => setReportView('productivity')}
          className={`px-3 py-1.5 rounded-lg font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            reportView === 'productivity'
              ? 'bg-base-accent text-base-accent-fg'
              : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5" />
          <span>Crew Productivity</span>
        </button>
      </div>

      {reportView === 'alltime' ? (
        <ProjectHoursAllTimeTab
          timesheets={timesheets}
          employees={employees}
          projects={projects}
          currentUser={currentUser}
          openSpotlight={openSpotlight}
          openEditTimesheet={openEditTimesheet}
          onNavigateToDaily={(date) => {
            if (onNavigateToDaily) onNavigateToDaily(date);
            else setTimesheetDate(date);
          }}
        />
      ) : reportView === 'reporting' ? (
        <PerformanceReportTab
          reportRangeType={reportRangeType}
          setReportRangeType={setReportRangeType}
          repMonth={repMonth}
          setRepMonth={setRepMonth}
          repYear={repYear}
          setRepYear={setRepYear}
          repWeekAnchor={repWeekAnchor}
          setRepWeekAnchor={setRepWeekAnchor}
          repCustomStart={repCustomStart}
          setRepCustomStart={setRepCustomStart}
          repCustomEnd={repCustomEnd}
          setRepCustomEnd={setRepCustomEnd}
          MONTHS_LIST={MONTHS_LIST}
          yearsArray={yearsArray}
          activePeriod={activePeriod}
          rangeTotalHours={rangeTotalHours}
          healthyProjectsCount={healthyProjectsCount}
          warningProjectsCount={warningProjectsCount}
          dangerProjectsCount={dangerProjectsCount}
          reportProjectsData={reportProjectsData}
          downloadExcelSheet={downloadExcelSheet}
          handlePrintPDF={handlePrintPDF}
          openSpotlight={openSpotlight}
        />
      ) : (
        <CrewProductivityTab
          timesheets={timesheets}
          employees={employees}
          projects={projects}
          anchorDate={timesheetDate}
        />
      )}

      <LoadOlderBar
        collection="timesheets"
        onApplyDateRange={(from, to) => {
          setReportRangeType('custom');
          setRepCustomStart(from);
          setRepCustomEnd(to);
        }}
      />
    </div>
  );
}
