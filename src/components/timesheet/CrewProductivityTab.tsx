import React, { useMemo, useState } from 'react';
import { TimesheetEntry, Employee, Project } from '../../types';
import { normalizePosition, CRAFT_COLORS } from '../../utils/manpowerUtils';
import { calcPct, fmtHrs } from '../../utils/projectUtils';
import { findProjectForTimesheet, matchesProjectEntry } from '../../utils/timesheetHelpers';
import {
  Activity,
  Clock,
  Filter,
  Search,
  Target,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';

interface CrewProductivityTabProps {
  timesheets: TimesheetEntry[];
  employees: Employee[];
  projects: Project[];
  anchorDate: string;
}

export const CrewProductivityTab: React.FC<CrewProductivityTabProps> = ({
  timesheets,
  employees,
  projects,
  anchorDate,
}) => {
  const [timeRange, setTimeRange] = useState<'selected_date' | '7_days' | '30_days' | 'this_month' | 'all_time'>('7_days');
  const [selectedCraft, setSelectedCraft] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'output' | 'hours' | 'days' | 'name'>('output');

  const craftOptions = useMemo(() => {
    const set = new Set<string>();
    employees.forEach(e => {
      if (e.position) set.add(normalizePosition(e.position));
    });
    return ['All', ...Array.from(set).sort()];
  }, [employees]);

  const analytics = useMemo(() => {
    const empMap = new Map(employees.map(e => [e.id, e]));

    let startDateStr = anchorDate;
    let endDateStr = anchorDate;

    if (timeRange === '7_days') {
      const d = new Date(anchorDate + 'T00:00:00');
      d.setDate(d.getDate() - 6);
      startDateStr = d.toISOString().slice(0, 10);
    } else if (timeRange === '30_days') {
      const d = new Date(anchorDate + 'T00:00:00');
      d.setDate(d.getDate() - 29);
      startDateStr = d.toISOString().slice(0, 10);
    } else if (timeRange === 'this_month') {
      startDateStr = anchorDate.slice(0, 7) + '-01';
      const year = parseInt(anchorDate.slice(0, 4), 10);
      const month = parseInt(anchorDate.slice(5, 7), 10);
      const lastDay = new Date(year, month, 0).getDate();
      endDateStr = `${anchorDate.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
    } else if (timeRange === 'all_time') {
      startDateStr = '2000-01-01';
      endDateStr = '2099-12-31';
    }

    const rangeTimesheets = timesheets.filter(t => {
      const isDateInRange = t.date >= startDateStr && t.date <= endDateStr;
      const isPresent = t.status === 'present' || t.status === 'late';
      if (!isDateInRange || !isPresent) return false;

      if (selectedCraft === 'All') return true;
      const emp = empMap.get(t.empId);
      const craft = normalizePosition(emp?.position || t.position);
      return craft === selectedCraft;
    });

    const projectProgressMap = new Map<string, { project: Project; pct: number; totalHoursInRange: number }>();
    projects.forEach(p => {
      projectProgressMap.set(p.id, {
        project: p,
        pct: calcPct(p),
        totalHoursInRange: 0,
      });
    });

    rangeTimesheets.forEach(t => {
      const matched = findProjectForTimesheet(t, projects);
      if (matched && projectProgressMap.has(matched.id)) {
        projectProgressMap.get(matched.id)!.totalHoursInRange += t.totalHours || 0;
      }
    });

    const empStatsMap = new Map<string, {
      empId: string;
      empName: string;
      position: string;
      craft: string;
      datesSet: Set<string>;
      totalHours: number;
      projectHoursMap: Map<string, number>;
    }>();

    rangeTimesheets.forEach(t => {
      const emp = empMap.get(t.empId);
      const empName = t.empName || emp?.name || 'Unknown Worker';
      const position = emp?.position || t.position || 'Other';
      const craft = normalizePosition(position);

      if (!empStatsMap.has(t.empId)) {
        empStatsMap.set(t.empId, {
          empId: t.empId,
          empName,
          position,
          craft,
          datesSet: new Set(),
          totalHours: 0,
          projectHoursMap: new Map(),
        });
      }

      const item = empStatsMap.get(t.empId)!;
      item.datesSet.add(t.date);
      item.totalHours += t.totalHours || 0;

      const wo = (t.workOrder || '').trim();
      if (wo) {
        item.projectHoursMap.set(wo, (item.projectHoursMap.get(wo) || 0) + (t.totalHours || 0));
      }
    });

    let overallTotalProgressContrib = 0;
    let overallTotalDaysWorked = 0;
    let overallTotalHoursLogged = 0;

    const employeeRows = Array.from(empStatsMap.values()).map(e => {
      const daysWorked = e.datesSet.size;
      const avgDailyHours = daysWorked > 0 ? e.totalHours / daysWorked : 0;

      let progressContrib = 0;
      const assignedProjects: { workOrder: string; hours: number; projPct: number }[] = [];

      e.projectHoursMap.forEach((hrs, wo) => {
        const matchedProj = projects.find(
          p =>
            (p.client || '').trim().toLowerCase() === wo.toLowerCase() ||
            (p.gaNumber || '').trim().toLowerCase() === wo.toLowerCase() ||
            (p.name || '').trim().toLowerCase() === wo.toLowerCase()
        );
        const pData = matchedProj ? projectProgressMap.get(matchedProj.id) : undefined;
        const projPct = pData ? pData.pct : 0;
        assignedProjects.push({ workOrder: wo, hours: hrs, projPct });

        if (pData && pData.totalHoursInRange > 0) {
          progressContrib += (hrs / pData.totalHoursInRange) * projPct;
        } else if (pData) {
          progressContrib += (hrs / Math.max(1, e.totalHours)) * projPct;
        }
      });

      const dailyOutputRate = daysWorked > 0 ? progressContrib / daysWorked : 0;

      overallTotalProgressContrib += progressContrib;
      overallTotalDaysWorked += daysWorked;
      overallTotalHoursLogged += e.totalHours;

      let performanceStatus: 'high' | 'normal' | 'developing' = 'normal';
      if (dailyOutputRate >= 3.0) performanceStatus = 'high';
      else if (dailyOutputRate < 1.0) performanceStatus = 'developing';

      return {
        ...e,
        daysWorked,
        avgDailyHours,
        progressContrib,
        dailyOutputRate,
        assignedProjects,
        performanceStatus,
      };
    });

    employeeRows.sort((a, b) => {
      if (sortBy === 'output') return b.dailyOutputRate - a.dailyOutputRate;
      if (sortBy === 'hours') return b.totalHours - a.totalHours;
      if (sortBy === 'days') return b.daysWorked - a.daysWorked;
      return a.empName.localeCompare(b.empName);
    });

    const craftMap = new Map<string, {
      craft: string;
      color: string;
      workerCount: number;
      totalDays: number;
      totalHours: number;
      totalProgressContrib: number;
    }>();

    employeeRows.forEach(e => {
      if (!craftMap.has(e.craft)) {
        craftMap.set(e.craft, {
          craft: e.craft,
          color: CRAFT_COLORS[e.craft] || CRAFT_COLORS.Other,
          workerCount: 0,
          totalDays: 0,
          totalHours: 0,
          totalProgressContrib: 0,
        });
      }
      const cg = craftMap.get(e.craft)!;
      cg.workerCount += 1;
      cg.totalDays += e.daysWorked;
      cg.totalHours += e.totalHours;
      cg.totalProgressContrib += e.progressContrib;
    });

    const craftBreakdown = Array.from(craftMap.values())
      .map(cg => ({
        ...cg,
        avgDailyHours: cg.totalDays > 0 ? cg.totalHours / cg.totalDays : 0,
        avgDailyOutput: cg.totalDays > 0 ? cg.totalProgressContrib / cg.totalDays : 0,
      }))
      .sort((a, b) => b.avgDailyOutput - a.avgDailyOutput);

    const projectBreakdown = Array.from(projectProgressMap.values())
      .filter(data => data.totalHoursInRange > 0)
      .map(data => {
        const projectTs = rangeTimesheets.filter(t => matchesProjectEntry(t, data.project));
        const uniqueWorkers = new Set(projectTs.map(t => t.empId)).size;
        const uniqueEmpDays = new Set(projectTs.map(t => `${t.empId}_${t.date}`)).size;
        const dailyProgressRate = uniqueEmpDays > 0 ? data.pct / uniqueEmpDays : 0;

        return {
          workOrder: data.project.client || data.project.gaNumber || data.project.name,
          projectName: data.project.name || data.project.client || data.project.gaNumber || 'Project',
          projectPct: data.pct,
          totalHours: Math.round(data.totalHoursInRange * 10) / 10,
          workerCount: uniqueWorkers,
          empDaysWorked: uniqueEmpDays,
          dailyProgressRate,
        };
      })
      .sort((a, b) => b.totalHours - a.totalHours);

    return {
      activeWorkersCount: employeeRows.length,
      overallTotalDaysWorked,
      overallTotalHoursLogged,
      avgDailyOutputOverall: overallTotalDaysWorked > 0 ? overallTotalProgressContrib / overallTotalDaysWorked : 0,
      avgDailyHoursOverall: overallTotalDaysWorked > 0 ? overallTotalHoursLogged / overallTotalDaysWorked : 0,
      outputEfficiencyIndex: overallTotalHoursLogged > 0 ? (overallTotalProgressContrib / (overallTotalHoursLogged / 100)) : 0,
      employeeRows,
      craftBreakdown,
      projectBreakdown,
    };
  }, [timesheets, employees, projects, anchorDate, selectedCraft, timeRange, sortBy]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return analytics.employeeRows;
    return analytics.employeeRows.filter(
      e => e.empName.toLowerCase().includes(q) || e.position.toLowerCase().includes(q)
    );
  }, [analytics.employeeRows, searchQuery]);

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Compact Controls */}
      <div className="bg-base-surface border border-base-border rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-base-surface2 border border-base-border rounded-lg p-1">
            {(
              [
                { id: 'selected_date', label: 'Single Day' },
                { id: '7_days', label: 'Last 7 Days' },
                { id: '30_days', label: 'Last 30 Days' },
                { id: 'this_month', label: 'This Month' },
                { id: 'all_time', label: 'All Time' },
              ] as const
            ).map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTimeRange(item.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  timeRange === item.id
                    ? 'bg-base-accent text-base-accent-fg'
                    : 'text-base-muted hover:text-base-text'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-base-surface2 border border-base-border rounded-lg">
            <Filter className="h-3.5 w-3.5 text-base-muted" />
            <select
              value={selectedCraft}
              onChange={(e) => setSelectedCraft(e.target.value)}
              className="text-xs font-condensed font-bold text-base-text bg-transparent outline-none cursor-pointer"
            >
              {craftOptions.map(c => (
                <option key={c} value={c} className="bg-base-surface text-base-text font-sans">
                  {c === 'All' ? 'All Crafts' : c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-52">
            <Search className="h-3.5 w-3.5 text-base-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search crew or role..."
              className="w-full pl-8 pr-7 py-1.5 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text outline-none focus:border-base-accent"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-base-muted hover:text-base-text cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="text-xs font-condensed font-bold text-base-text bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5 outline-none cursor-pointer"
          >
            <option value="output">Sort: Output Rate</option>
            <option value="hours">Sort: Total Hours</option>
            <option value="days">Sort: Days Worked</option>
            <option value="name">Sort: Name</option>
          </select>
        </div>
      </div>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-base-surface border border-base-border rounded-xl p-4">
          <div className="flex items-center justify-between text-base-muted">
            <span className="text-[10px] font-condensed font-bold uppercase tracking-wider">Avg Output / Emp-Day</span>
            <TrendingUp className="h-4 w-4 text-base-accent" />
          </div>
          <div className="text-2xl font-condensed font-black text-base-text mt-2 tabular-nums">
            {analytics.avgDailyOutputOverall.toFixed(1)}%
          </div>
          <div className="text-[10px] text-base-muted mt-0.5">Weighted project progress share</div>
        </div>

        <div className="bg-base-surface border border-base-border rounded-xl p-4">
          <div className="flex items-center justify-between text-base-muted">
            <span className="text-[10px] font-condensed font-bold uppercase tracking-wider">Avg Daily Shift</span>
            <Clock className="h-4 w-4 text-base-blue" />
          </div>
          <div className="text-2xl font-condensed font-black text-base-text mt-2 tabular-nums">
            {analytics.avgDailyHoursOverall.toFixed(1)}h
          </div>
          <div className="text-[10px] text-base-muted mt-0.5">Standard 8.0h baseline</div>
        </div>

        <div className="bg-base-surface border border-base-border rounded-xl p-4">
          <div className="flex items-center justify-between text-base-muted">
            <span className="text-[10px] font-condensed font-bold uppercase tracking-wider">Man-Days &amp; Hours</span>
            <Users className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-condensed font-black text-base-text mt-2 tabular-nums">
            {analytics.overallTotalDaysWorked}d · {fmtHrs(analytics.overallTotalHoursLogged)}h
          </div>
          <div className="text-[10px] text-base-muted mt-0.5">{analytics.activeWorkersCount} active personnel</div>
        </div>

        <div className="bg-base-surface border border-base-border rounded-xl p-4">
          <div className="flex items-center justify-between text-base-muted">
            <span className="text-[10px] font-condensed font-bold uppercase tracking-wider">Yield / 100h</span>
            <Activity className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-condensed font-black text-base-text mt-2 tabular-nums">
            {analytics.outputEfficiencyIndex.toFixed(1)}%
          </div>
          <div className="text-[10px] text-base-muted mt-0.5">Progress per 100 man-hours</div>
        </div>
      </div>

      {/* Craft & Project Output Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-text flex items-center gap-2">
              <Users className="h-3.5 w-3.5 text-base-muted" />
              Output by Craft
            </span>
            <span className="text-[10px] font-condensed font-bold text-base-muted uppercase tabular-nums">
              {analytics.craftBreakdown.length} Crafts
            </span>
          </div>
          <div className="p-4 space-y-2.5">
            {analytics.craftBreakdown.length === 0 ? (
              <p className="text-xs text-base-muted py-6 text-center">No craft entries in selected period.</p>
            ) : (
              analytics.craftBreakdown.map(cg => (
                <div key={cg.craft} className="bg-base-surface2/50 border border-base-border rounded-lg p-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: cg.color }} />
                      <span className="font-condensed font-bold text-xs uppercase tracking-wide text-base-text truncate">
                        {cg.craft}
                      </span>
                      <span className="text-[10px] text-base-muted tabular-nums">
                        ({cg.workerCount} crew · {cg.totalDays}d)
                      </span>
                    </div>
                    <span className="font-condensed font-black text-sm text-base-text tabular-nums shrink-0">
                      {cg.avgDailyOutput.toFixed(1)}%/d
                    </span>
                  </div>
                  <div className="w-full bg-base-surface3 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.min(100, (cg.avgDailyOutput / 5) * 100)}%`, background: cg.color }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-base-muted mt-1 tabular-nums">
                    <span>Avg Shift: {cg.avgDailyHours.toFixed(1)}h/d</span>
                    <span>Total: {fmtHrs(cg.totalHours)}h</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-text flex items-center gap-2">
              <Target className="h-3.5 w-3.5 text-base-muted" />
              Project Output Pace
            </span>
            <span className="text-[10px] font-condensed font-bold text-base-muted uppercase tabular-nums">
              {analytics.projectBreakdown.length} Active Projects
            </span>
          </div>
          <div className="p-4 space-y-2.5">
            {analytics.projectBreakdown.length === 0 ? (
              <p className="text-xs text-base-muted py-6 text-center">No project entries in selected period.</p>
            ) : (
              analytics.projectBreakdown.map(pg => (
                <div key={pg.workOrder} className="bg-base-surface2/50 border border-base-border rounded-lg p-3">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="min-w-0">
                      <div className="font-condensed font-bold text-xs uppercase text-base-text truncate">
                        {pg.projectName}
                      </div>
                      <div className="text-[10px] text-base-muted tabular-nums">
                        {pg.workOrder} · {pg.workerCount} crew ({pg.empDaysWorked} man-days)
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-condensed font-black text-sm text-base-text">
                        {pg.dailyProgressRate.toFixed(2)}%/md
                      </div>
                      <div className="text-[10px] font-bold text-base-accent">Progress: {pg.projectPct}%</div>
                    </div>
                  </div>
                  <div className="w-full bg-base-surface3 h-1.5 rounded-full overflow-hidden">
                    <div className="h-full bg-base-accent rounded-full" style={{ width: `${Math.min(100, pg.projectPct)}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-base-muted mt-1 tabular-nums">
                    <span>Hours: {fmtHrs(pg.totalHours)}h</span>
                    <span>
                      {pg.projectPct < 100 && pg.dailyProgressRate > 0
                        ? `~${Math.ceil((100 - pg.projectPct) / Math.max(0.1, pg.dailyProgressRate))} man-days left`
                        : pg.projectPct >= 100 ? 'Completed' : 'Pace pending'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Employee Directory Table */}
      <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
          <h3 className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-text">
            Employee Productivity Breakdown
          </h3>
          <span className="text-[10px] font-condensed font-bold uppercase text-base-muted tabular-nums">
            {filteredEmployees.length} Crew
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-base-border bg-base-surface2/40 text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                <th className="py-2.5 px-4">Employee</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3 text-center">Days</th>
                <th className="py-2.5 px-3 text-right">Total Hours</th>
                <th className="py-2.5 px-3 text-right">Avg/Day</th>
                <th className="py-2.5 px-3">Work Orders</th>
                <th className="py-2.5 px-4 text-right">Output Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-base-border/40 text-xs">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-base-muted">
                    No employees match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map(row => (
                  <tr key={row.empId} className="hover:bg-base-surface2/30 transition-colors">
                    <td className="py-2.5 px-4 font-bold text-base-text">{row.empName}</td>
                    <td className="py-2.5 px-3 text-base-muted font-condensed uppercase text-[11px]">{row.position}</td>
                    <td className="py-2.5 px-3 text-center tabular-nums">{row.daysWorked}d</td>
                    <td className="py-2.5 px-3 text-right font-condensed font-bold tabular-nums">{fmtHrs(row.totalHours)}h</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-base-muted">{row.avgDailyHours.toFixed(1)}h</td>
                    <td className="py-2.5 px-3 text-[11px] text-base-muted max-w-[240px] truncate">
                      {row.assignedProjects.length === 0
                        ? 'General'
                        : row.assignedProjects.map(ap => `${ap.workOrder} (${ap.hours}h)`).join(', ')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-condensed font-extrabold text-base-accent tabular-nums">
                      {row.dailyOutputRate.toFixed(2)}%/d
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
