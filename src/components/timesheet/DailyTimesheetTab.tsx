import React, { useState } from 'react';
import { TimesheetEntry, Employee, Project, User } from '../../types';
import { can } from '../../utils/permissions';
import { fmtHrs } from '../../utils/projectUtils';
import { useAppStore } from '../../store';
import { getCategoryBadgeClass } from '../../utils/timesheetCategories';
import { findProjectForTimesheet, groupDailyEntriesByEmployee, summarizeDailyAttendance } from '../../utils/timesheetHelpers';
import * as XLSX from 'xlsx';
import {
  Clock,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Trash2,
  Edit,
  ExternalLink,
  Search,
  X,
  Filter,
  AlertCircle
} from 'lucide-react';

const STATUS_BADGES = {
  present: 'bg-base-green-dim text-base-green border border-base-green/20',
  late: 'bg-yellow-400/10 text-yellow-600 dark:text-yellow-400 border border-yellow-500/20',
  absent: 'bg-base-red-dim text-base-red border border-base-red/20',
  leave: 'bg-base-blue-dim text-base-blue border border-base-blue/20'
};

export interface DailyTimesheetTabProps {
  timesheets?: TimesheetEntry[];
  employees?: Employee[];
  projects?: Project[];
  timesheetDate: string;
  setTimesheetDate: (date: string) => void;
  dayEntries: TimesheetEntry[];
  unfilteredDayEntriesCount: number;
  counts: { present: number; late: number; absent: number; leave: number };
  totalHrsToday: number;
  coordNames: string[];
  coordGroups: Record<string, TimesheetEntry[]>;
  tsGroupCollapsed: Record<string, boolean>;
  shiftDate: (d: number) => void;
  jumpToday: () => void;
  openAddTimesheet: () => void;
  openEditTimesheet: (id: string) => void;
  deleteTsEntry: (id: string) => void;
  toggleGroup: (coord: string) => void;
  openSpotlight?: (pid: string) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  projectFilter: string;
  setProjectFilter: (filter: string) => void;
  employeeFilter: string;
  setEmployeeFilter: (filter: string) => void;
  auditFilter?: 'all' | 'overtime' | 'issues';
  setAuditFilter?: (filter: 'all' | 'overtime' | 'issues') => void;
  auditCounts?: { all: number; overtime: number; issues: number };
  empDailyTotalMap?: Map<string, number>;
  currentUser: User | null;
}

export const DailyTimesheetTab: React.FC<DailyTimesheetTabProps> = ({
  employees: propEmployees,
  projects: propProjects,
  timesheetDate,
  setTimesheetDate,
  dayEntries,
  unfilteredDayEntriesCount,
  counts,
  totalHrsToday,
  coordNames,
  coordGroups,
  tsGroupCollapsed,
  shiftDate,
  jumpToday,
  openAddTimesheet,
  openEditTimesheet,
  deleteTsEntry,
  toggleGroup,
  openSpotlight,
  searchQuery,
  setSearchQuery,
  projectFilter,
  setProjectFilter,
  employeeFilter,
  setEmployeeFilter,
  auditFilter = 'all',
  setAuditFilter,
  auditCounts,
  empDailyTotalMap,
  currentUser: propUser,
}) => {
  const storeEmployees = useAppStore((s) => s.employees);
  const storeProjects = useAppStore((s) => s.projects);
  const storeCurrentUser = useAppStore((s) => s.currentUser);

  const employees = propEmployees?.length ? propEmployees : storeEmployees;
  const projects = propProjects?.length ? propProjects : storeProjects;
  const currentUser = propUser || storeCurrentUser;

  const canManageTimesheet = can(currentUser as any, 'manageTimesheet');
  const canDeleteTimesheet = can(currentUser as any, 'deleteTimesheet');

  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const handleExportExcel = () => {
    if (dayEntries.length === 0) {
      setExportNotice('No timesheet data available to export for this date / filter.');
      return;
    }
    setExportNotice(null);
    const empById = new Map(employees.map(emp => [emp.id, emp]));
    const empGroupById = new Map(groupDailyEntriesByEmployee(dayEntries).map(g => [g.empId, g]));
    const exportData = dayEntries.map((e) => {
      const emp = empById.get(e.empId);
      const proj = findProjectForTimesheet(e, projects);
      const grp = empGroupById.get(e.empId);
      return {
        'Date': e.date,
        'Employee No': emp?.empNo || '',
        'Employee Name': e.empName || emp?.name || '',
        'Position': e.position || emp?.position || '',
        'Coordinator': emp?.coordinator || '',
        'Status': e.status,
        'Work Order': e.workOrder || '',
        'Project': proj?.name || '',
        'GA Number': proj?.gaNumber || '',
        'Sub-Assembly': e.assemblyName || '',
        'Task Assembly': e.taskName || '',
        'Job Category': e.category || '',
        'Description / Note': e.desc || '',
        'WO Hours': e.totalHours || 0,
        'WO Regular Hrs': e.regularHours ?? 0,
        'WO Overtime Hrs': e.overtimeHours ?? 0,
        'Daily Total Hrs': grp?.totalHours ?? (e.totalHours || 0),
      };
    });

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Timesheet');
    XLSX.writeFile(wb, `Daily_Timesheet_${timesheetDate}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* Compact Header & Date Switcher */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-base-surface border border-base-border rounded-lg p-1">
            <button
              type="button"
              onClick={() => shiftDate(-1)}
              className="p-1.5 rounded hover:bg-base-surface2 transition-colors text-base-muted hover:text-base-text cursor-pointer"
              title="Previous Day"
              aria-label="Previous Day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={timesheetDate}
              onChange={(e) => {
                if (e.target.value) setTimesheetDate(e.target.value);
              }}
              className="bg-transparent text-base-text font-condensed font-bold text-xs px-1.5 py-1 outline-none cursor-pointer tabular-nums"
              aria-label="Timesheet date"
            />
            <button
              type="button"
              onClick={() => shiftDate(1)}
              className="p-1.5 rounded hover:bg-base-surface2 transition-colors text-base-muted hover:text-base-text cursor-pointer"
              title="Next Day"
              aria-label="Next Day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={jumpToday}
            className="px-2.5 py-1.5 border border-base-border hover:border-base-accent/50 hover:text-base-accent text-base-muted rounded-lg font-condensed font-bold text-[11px] uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Today
          </button>
        </div>

        {/* Primary Action Handlers */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3 py-1.5 rounded-lg bg-base-surface border border-base-border flex items-center gap-1.5 font-condensed font-bold text-xs uppercase tracking-wider text-base-text hover:bg-base-surface2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ClipboardList className="h-3.5 w-3.5 text-base-blue" />
            <span>Export Daily</span>
          </button>
          {canManageTimesheet && (
            <button
              type="button"
              onClick={openAddTimesheet}
              className="px-3.5 py-1.5 rounded-lg bg-base-accent hover:bg-base-accent2 text-base-accent-fg flex items-center gap-1.5 font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Input Timesheet</span>
            </button>
          )}
        </div>
      </div>

      {exportNotice && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{exportNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-[11px] font-bold uppercase hover:underline cursor-pointer shrink-0"
          >
            Close
          </button>
        </div>
      )}

      {/* Search and Filter Controls */}
      <div className="bg-base-surface border border-base-border rounded-xl p-3.5 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-base-muted" />
            <input
              type="text"
              placeholder="Search employee, work order, task, or description..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-9 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-2.5 p-0.5 rounded-full hover:bg-base-surface3 text-base-muted transition-colors cursor-pointer"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Project Filter Dropdown */}
          <div className="relative min-w-[190px]">
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="w-full pl-3 pr-8 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text appearance-none focus:outline-none focus:border-base-accent transition-colors cursor-pointer font-sans"
            >
              <option value="">All Work Orders</option>
              {projects.map(p => {
                const code = p.client || p.gaNumber;
                return (
                  <option key={p.id} value={p.id}>
                    {code ? `[${code}] ` : ''}{p.name}
                  </option>
                );
              })}
            </select>
            <div className="absolute right-3 top-2.5 pointer-events-none text-base-muted">
              <Filter className="h-4 w-4" />
            </div>
          </div>

          {/* Employee Filter Dropdown */}
          <div className="relative min-w-[190px]">
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="w-full pl-3 pr-8 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text appearance-none focus:outline-none focus:border-base-accent transition-colors cursor-pointer font-sans"
            >
              <option value="">All Employees</option>
              {employees.map(emp => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.position || 'Crew'})
                </option>
              ))}
            </select>
            <div className="absolute right-3 top-2.5 pointer-events-none text-base-muted">
              <Filter className="h-4 w-4" />
            </div>
          </div>
        </div>

        {/* Quick Audit Filter & Summary Strip */}
        {setAuditFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mr-1">
                Audit:
              </span>
              <button
                type="button"
                onClick={() => setAuditFilter('all')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-condensed font-bold uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  auditFilter === 'all'
                    ? 'bg-base-text text-base-bg border-base-text'
                    : 'bg-base-surface2 text-base-muted border-base-border hover:text-base-text'
                }`}
              >
                All ({auditCounts?.all ?? unfilteredDayEntriesCount})
              </button>
              <button
                type="button"
                onClick={() => setAuditFilter('overtime')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-condensed font-bold uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  auditFilter === 'overtime'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25 hover:bg-amber-500/20'
                }`}
              >
                Overtime &gt;8h ({auditCounts?.overtime ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setAuditFilter('issues')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-condensed font-bold uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  auditFilter === 'issues'
                    ? 'bg-base-red text-white border-base-red'
                    : 'bg-base-red-dim text-base-red border-base-red/25 hover:bg-base-red/20'
                }`}
              >
                Late / Absent / Leave ({auditCounts?.issues ?? 0})
              </button>
            </div>

            {(searchQuery || projectFilter || employeeFilter || auditFilter !== 'all') && (
              <div className="flex items-center gap-2.5 text-xs">
                <span className="text-base-muted tabular-nums">
                  <strong>{dayEntries.length}</strong> / <strong>{unfilteredDayEntriesCount}</strong> entries
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setProjectFilter('');
                    setEmployeeFilter('');
                    setAuditFilter?.('all');
                  }}
                  className="text-[11px] font-bold text-base-red hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* KPI Summary Strip (deduplicated unique crew headcount + cumulative Reg/OT breakdown) */}
      {(() => {
        const dailySummary = summarizeDailyAttendance(dayEntries);
        return (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-base-surface border border-base-border rounded-xl p-3.5 text-center border-b-2 border-b-base-border">
              <div className="text-2xl font-condensed font-extrabold text-base-text leading-none tabular-nums">
                {dailySummary.uniqueWorkers}
              </div>
              <div className="text-[10px] font-condensed font-bold text-base-muted uppercase tracking-wider mt-1.5 tabular-nums">
                {dayEntries.length > dailySummary.uniqueWorkers
                  ? `Crew · ${dayEntries.length} WO logs`
                  : 'Crew logged'}
              </div>
            </div>
            <div className="bg-base-surface border border-base-border rounded-xl p-3.5 text-center border-b-2 border-b-base-accent">
              <div className="text-2xl font-condensed font-extrabold text-base-accent leading-none tabular-nums">
                {fmtHrs(totalHrsToday)}h
              </div>
              <div className="text-[10px] font-condensed font-bold text-base-muted uppercase tracking-wider mt-1.5 tabular-nums">
                Reg {fmtHrs(dailySummary.regularHours)}h{dailySummary.overtimeHours > 0 ? ` · OT +${fmtHrs(dailySummary.overtimeHours)}h` : ''}
              </div>
            </div>
            <div className="bg-base-surface border border-base-border rounded-xl p-3.5 text-center border-b-2 border-b-base-green">
              <div className="text-2xl font-condensed font-extrabold text-base-green leading-none tabular-nums">
                {counts.present + counts.late}
              </div>
              <div className="text-[10px] font-condensed font-bold text-base-muted uppercase tracking-wider mt-1.5">Present / Late</div>
            </div>
            <div className="bg-base-surface border border-base-border rounded-xl p-3.5 text-center border-b-2 border-b-base-red">
              <div className="text-2xl font-condensed font-extrabold text-base-red leading-none tabular-nums">{counts.absent}</div>
              <div className="text-[10px] font-condensed font-bold text-base-muted uppercase tracking-wider mt-1.5">Absent</div>
            </div>
            <div className="bg-base-surface border border-base-border rounded-xl p-3.5 text-center border-b-2 border-b-base-blue col-span-2 md:col-span-1">
              <div className="text-2xl font-condensed font-extrabold text-base-blue leading-none tabular-nums">{counts.leave}</div>
              <div className="text-[10px] font-condensed font-bold text-base-muted uppercase tracking-wider mt-1.5">Leave</div>
            </div>
          </div>
        );
      })()}

      {/* Main timesheet groups by Coordinator (with Multi-WO logs grouped per worker) */}
      <div className="space-y-4">
        {dayEntries.length === 0 ? (
          <div className="bg-base-surface border border-base-border rounded-xl p-12 text-center text-base-muted flex flex-col items-center justify-center">
            <Calendar className="h-10 w-10 text-base-border/80 mb-3" />
            <p className="text-sm font-semibold">No timesheet records submitted for this date.</p>
            {canManageTimesheet && (
              <button
                type="button"
                onClick={openAddTimesheet}
                className="mt-4 px-4 py-2 bg-base-accent text-base-accent-fg hover:bg-base-accent2 rounded-lg font-condensed font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                Input Timesheet Now
              </button>
            )}
          </div>
        ) : (
          coordNames.map(coord => {
            const list = coordGroups[coord];
            const empGroups = groupDailyEntriesByEmployee(list);
            const isColl = !!tsGroupCollapsed[coord];
            const coordHrs = list.reduce((s, e) => s + (e.totalHours || 0), 0);

            return (
              <div key={coord} className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
                <div
                  onClick={() => toggleGroup(coord)}
                  className="px-4 py-2.5 bg-base-surface2 border-b border-base-border flex items-center justify-between gap-4 cursor-pointer select-none transition-colors hover:bg-base-surface3/40"
                >
                  <div className="flex items-center gap-2">
                    <svg
                      viewBox="0 0 24 24"
                      className={`h-4 w-4 text-base-muted transition-transform ${isColl ? '-rotate-90' : ''}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                    <span className="font-condensed font-extrabold text-sm uppercase tracking-wider text-base-text">{coord}</span>
                    <span className="text-[11px] font-semibold text-base-muted tabular-nums">
                      · {empGroups.length} crew{list.length > empGroups.length ? ` (${list.length} WOs)` : ''}
                    </span>
                  </div>
                  <span className="font-condensed font-extrabold text-sm text-base-accent tabular-nums">{fmtHrs(coordHrs)}h logged</span>
                </div>

                {!isColl && (
                  <>
                    {/* Mobile Card View (1 Worker = 1 Card, Multi-WO legs inside) */}
                    <div className="md:hidden divide-y divide-base-border/50">
                      {empGroups.map(grp => {
                        const emp = employees.find(x => x.id === grp.empId);
                        const empDayTotal = empDailyTotalMap?.get(grp.empId) || grp.totalHours || 0;
                        const empDayOt = Math.max(0, Math.round((empDayTotal - 8) * 10) / 10);
                        const isMultiWo = grp.entries.length > 1;

                        return (
                          <div key={`mob_grp_${grp.empId}`} className="p-3.5 space-y-2.5 hover:bg-base-surface2/20 transition-colors">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-sm text-base-text truncate">{grp.empName}</div>
                                <div className="text-[11px] text-base-muted flex items-center gap-1.5 flex-wrap">
                                  <span>{emp?.position || grp.position || 'Crew'}</span>
                                  {isMultiWo && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-condensed font-bold text-base-blue uppercase">
                                        {grp.entries.length} WOs
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                                <span className="px-2 py-0.5 rounded bg-base-accent/10 text-base-accent font-condensed font-extrabold text-xs tabular-nums">
                                  {fmtHrs(empDayTotal)}h
                                </span>
                                {empDayOt > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 font-condensed font-bold text-[10px] tabular-nums">
                                    +{fmtHrs(empDayOt)}h OT
                                  </span>
                                )}
                                <span className={`px-2 py-0.5 rounded font-condensed font-extrabold text-[10px] uppercase tracking-wider ${STATUS_BADGES[grp.status] || ''}`}>
                                  {grp.status}
                                </span>
                              </div>
                            </div>

                            <div className={isMultiWo ? 'space-y-2 pl-2.5 border-l-2 border-base-border' : 'space-y-2'}>
                              {grp.entries.map((e, legIdx) => {
                                const proj = findProjectForTimesheet(e, projects);
                                return (
                                  <div
                                    key={`mob_${e.id}`}
                                    className={isMultiWo ? 'pt-1.5 first:pt-0 border-t first:border-t-0 border-base-border/40 space-y-1.5' : 'space-y-1.5'}
                                  >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
                                        {isMultiWo && (
                                          <span className="text-[10px] font-condensed font-bold text-base-muted tabular-nums">
                                            #{legIdx + 1}
                                          </span>
                                        )}
                                        {proj ? (
                                          <button
                                            type="button"
                                            onClick={() => openSpotlight?.(proj.id)}
                                            className="font-condensed font-extrabold text-xs text-base-blue uppercase tracking-wide hover:underline flex items-center gap-1 cursor-pointer"
                                          >
                                            <span>{e.workOrder || proj.client || proj.name}</span>
                                            <ExternalLink className="h-3 w-3" />
                                          </button>
                                        ) : (
                                          <span className="font-condensed font-extrabold text-xs text-base-blue uppercase">
                                            {e.workOrder || '—'}
                                          </span>
                                        )}
                                        {e.category && (
                                          <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-condensed font-bold uppercase tracking-wider ${getCategoryBadgeClass(e.category)}`}>
                                            {e.category}
                                          </span>
                                        )}
                                        {e.taskName && (
                                          <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded">
                                            {e.taskName}
                                          </span>
                                        )}
                                      </div>

                                      {isMultiWo && (
                                        <span className="font-condensed font-extrabold text-xs text-base-accent tabular-nums shrink-0">
                                          {fmtHrs(e.totalHours || 0)}h
                                        </span>
                                      )}
                                    </div>

                                    {e.desc && (
                                      <p className="text-xs text-base-muted2 leading-relaxed line-clamp-2">
                                        {e.desc}
                                      </p>
                                    )}

                                    {(canManageTimesheet || canDeleteTimesheet) && (
                                      <div className="flex justify-end gap-2">
                                        {canManageTimesheet && (
                                          <button
                                            type="button"
                                            onClick={() => openEditTimesheet(e.id)}
                                            className="px-2.5 py-1 rounded-lg bg-base-surface2 border border-base-border text-xs font-semibold text-base-text hover:text-base-accent flex items-center gap-1 cursor-pointer"
                                          >
                                            <Edit className="h-3 w-3" />
                                            <span>Edit</span>
                                          </button>
                                        )}
                                        {canDeleteTimesheet && (
                                          <button
                                            type="button"
                                            onClick={() => deleteTsEntry(e.id)}
                                            className="px-2.5 py-1 rounded-lg bg-base-surface2 border border-base-border text-xs font-semibold text-base-red hover:bg-base-red/10 flex items-center gap-1 cursor-pointer"
                                          >
                                            <Trash2 className="h-3 w-3" />
                                            <span>Delete</span>
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop & Tablet Table View (multi-WO rows grouped under 1 Employee + 1 Daily Status) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="bg-base-surface2/30 text-left text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted border-b border-base-border/50">
                            <th className="py-2.5 px-4">Employee</th>
                            <th className="py-2.5 px-3">Work Order</th>
                            <th className="py-2.5 px-3 text-emerald-600 dark:text-emerald-400">Category</th>
                            <th className="py-2.5 px-3">Hours</th>
                            <th className="py-2.5 px-3">Description</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-base-border/30 text-xs">
                          {empGroups.map(grp => {
                            const emp = employees.find(x => x.id === grp.empId);
                            const empDayTotal = empDailyTotalMap?.get(grp.empId) || grp.totalHours || 0;
                            const empDayOt = Math.max(0, Math.round((empDayTotal - 8) * 10) / 10);
                            const isMultiWo = grp.entries.length > 1;

                            return grp.entries.map((e, legIdx) => {
                              const proj = findProjectForTimesheet(e, projects);
                              const isFirstLeg = legIdx === 0;
                              return (
                                <tr
                                  key={e.id}
                                  className={`hover:bg-base-surface2/20 transition-colors ${
                                    isMultiWo && !isFirstLeg ? 'bg-base-surface2/10' : ''
                                  }`}
                                >
                                  {isFirstLeg && (
                                    <td
                                      rowSpan={grp.entries.length}
                                      className="py-2.5 px-4 align-top border-r border-base-border/20"
                                    >
                                      <div className="font-bold text-base-text flex items-center gap-1.5 flex-wrap">
                                        <span>{grp.empName}</span>
                                        {(isMultiWo || empDayTotal > 8) && (
                                          <span
                                            className={`px-1.5 py-0.5 rounded text-[9px] font-condensed font-bold uppercase tabular-nums ${
                                              empDayTotal > 12
                                                ? 'bg-base-red-dim text-base-red'
                                                : empDayOt > 0
                                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                                  : 'bg-base-blue-dim text-base-blue'
                                            }`}
                                            title={`Daily total: ${fmtHrs(empDayTotal)}h (${fmtHrs(Math.min(8, empDayTotal))}h Reg${empDayOt > 0 ? ` + ${fmtHrs(empDayOt)}h OT` : ''})`}
                                          >
                                            Σ {fmtHrs(empDayTotal)}h{empDayOt > 0 ? ` · +${fmtHrs(empDayOt)}h OT` : ` · ${grp.entries.length} WOs`}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-base-muted mt-0.5">{emp?.position || grp.position || 'Crew'}</div>
                                    </td>
                                  )}

                                  <td className="py-2.5 px-3">
                                    {proj ? (
                                      <button
                                        type="button"
                                        onClick={() => openSpotlight?.(proj.id)}
                                        className="font-condensed font-extrabold text-sm text-base-blue uppercase tracking-wide hover:underline hover:text-base-accent cursor-pointer flex items-center gap-1 group text-left"
                                        title={`View Project Spotlight: ${proj.name}`}
                                      >
                                        <span>{e.workOrder || proj.client || proj.name}</span>
                                        <ExternalLink className="h-3 w-3 inline text-base-blue opacity-50 group-hover:opacity-100 transition-opacity" />
                                      </button>
                                    ) : (
                                      <div className="font-condensed font-extrabold text-sm text-base-blue uppercase tracking-wide">
                                        {e.workOrder || '—'}
                                      </div>
                                    )}
                                    {(e.assemblyName || e.taskName) && (
                                      <div className="text-[10px] text-base-muted2 font-medium mt-0.5 flex items-center gap-1 flex-wrap">
                                        {e.assemblyName && (
                                          <span className="font-semibold text-base-text/80">{e.assemblyName}</span>
                                        )}
                                        {e.assemblyName && e.taskName && (
                                          <span className="text-base-muted">▸</span>
                                        )}
                                        {e.taskName && (
                                          <span className="text-amber-600 dark:text-amber-400 font-bold bg-amber-500/10 px-1 py-0.5 rounded">{e.taskName}</span>
                                        )}
                                      </div>
                                    )}
                                  </td>

                                  <td className="py-2.5 px-3">
                                    {e.category ? (
                                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-condensed font-bold uppercase tracking-wider ${getCategoryBadgeClass(e.category)}`}>
                                        {e.category}
                                      </span>
                                    ) : (
                                      <span className="text-base-muted/40 text-[11px] font-mono">—</span>
                                    )}
                                  </td>

                                  <td className="py-2.5 px-3 font-condensed font-extrabold text-sm text-base-accent tabular-nums whitespace-nowrap">
                                    {fmtHrs(e.totalHours || 0)}h
                                  </td>

                                  <td className="py-2.5 px-3 max-w-[200px] truncate text-base-muted2" title={e.desc}>
                                    {e.desc || '—'}
                                  </td>

                                  {isFirstLeg && (
                                    <td
                                      rowSpan={grp.entries.length}
                                      className="py-2.5 px-3 align-top border-l border-base-border/20"
                                    >
                                      <span className={`px-2 py-0.5 rounded font-condensed font-extrabold text-[10px] uppercase tracking-wider ${STATUS_BADGES[grp.status] || ''}`}>
                                        {grp.status}
                                      </span>
                                    </td>
                                  )}

                                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                    {canManageTimesheet && (
                                      <button
                                        type="button"
                                        onClick={() => openEditTimesheet(e.id)}
                                        className="p-1 rounded text-base-muted hover:text-base-accent hover:bg-base-surface3 transition-colors cursor-pointer inline-flex items-center justify-center mr-1"
                                        title="Edit entry"
                                      >
                                        <Edit className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {canDeleteTimesheet && (
                                      <button
                                        type="button"
                                        onClick={() => deleteTsEntry(e.id)}
                                        className="p-1 rounded text-base-muted hover:text-base-red hover:bg-base-red/10 transition-colors cursor-pointer inline-flex items-center justify-center"
                                        title="Delete entry"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            });
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
