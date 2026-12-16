import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Users,
  Clock,
  ChevronUp,
  ChevronDown,
  Filter,
  Search,
  Plus,
  ChevronsUpDown,
  X
} from 'lucide-react';
import { normalizePosition, CRAFT_COLORS } from '../utils/manpowerUtils';
import { TimesheetEntry, Employee, Project, User } from '../types/index';
import { useAppStore } from '../store';
import { can } from '../utils/permissions';
import { findProjectForTimesheet } from '../utils/timesheetHelpers';

interface ManpowerBoardViewProps {
  timesheets?: TimesheetEntry[];
  employees?: Employee[];
  projects?: Project[];
  initialDate?: string;
  selectedDate?: string;
  onDateChange?: (date: string) => void;
  currentUser?: User | null;
  onNavigateToTimesheet?: (date?: string) => void;
  openAddTimesheet?: () => void;
  openAddTimesheetForEmployee?: (empId: string) => void;
}

export default function ManpowerBoardView({
  timesheets: propTimesheets,
  employees: propEmployees,
  projects: propProjects,
  initialDate,
  selectedDate: controlledDate,
  onDateChange,
  currentUser: propUser,
  onNavigateToTimesheet,
  openAddTimesheet,
  openAddTimesheetForEmployee
}: ManpowerBoardViewProps) {
  const storeTimesheets = useAppStore((s) => s.timesheets);
  const storeEmployees = useAppStore((s) => s.employees);
  const storeProjects = useAppStore((s) => s.projects);
  const storeCurrentUser = useAppStore((s) => s.currentUser);

  const timesheets = propTimesheets?.length ? propTimesheets : storeTimesheets;
  const employees = propEmployees?.length ? propEmployees : storeEmployees;
  const projects = propProjects?.length ? propProjects : storeProjects;
  const currentUser = propUser || storeCurrentUser;
  const canManageTimesheet = can(currentUser, 'manageTimesheet');

  const [internalDate, setInternalDate] = useState(
    initialDate || new Date().toISOString().slice(0, 10)
  );
  const selectedDate = controlledDate ?? internalDate;
  const setSelectedDate = (nextDate: string) => {
    if (onDateChange) onDateChange(nextDate);
    else setInternalDate(nextDate);
  };

  const [activeSubTab, setActiveSubTab] = useState<'allocations' | 'available'>('allocations');
  const [selectedCraft, setSelectedCraft] = useState<string>('All');
  const [boardSearchQuery, setBoardSearchQuery] = useState<string>('');
  const [expandAllSignal, setExpandAllSignal] = useState<{ expanded: boolean; version: number }>({
    expanded: false,
    version: 0
  });

  const shiftDay = (d: number) => {
    const dt = new Date(selectedDate + 'T00:00:00');
    dt.setDate(dt.getDate() + d);
    setSelectedDate(dt.toISOString().slice(0, 10));
  };

  // Generate craft options dynamically
  const craftOptions = useMemo(() => {
    const set = new Set<string>();
    employees.forEach(e => {
      if (e.position) {
        set.add(normalizePosition(e.position));
      }
    });
    return ['All', ...Array.from(set).sort()];
  }, [employees]);

  // Compute Board Data (Assigned to Projects)
  const boardData = useMemo(() => {
    const empMap = new Map(employees.map(e => [e.id, e]));

    // Filter: only this date, only present/late (on-site)
    const dayEntries = timesheets.filter(t => {
      const isDateAndOnsite = t.date === selectedDate && (t.status === 'present' || t.status === 'late');
      if (!isDateAndOnsite) return false;
      if (selectedCraft === 'All') return true;
      const emp = empMap.get(t.empId);
      const craft = normalizePosition(emp?.position || t.position);
      return craft === selectedCraft;
    });

    // Group by workOrder
    const projectMap = new Map<string, {
      project: Project | null;
      crafts: Map<string, {
        workers: { empId: string; empName: string; hours: number; status: string }[];
      }>;
      workerIds: Set<string>;
      totalWorkers: number;
      totalHours: number;
    }>();

    dayEntries.forEach(t => {
      const wo = (t.workOrder && t.workOrder.trim() ? t.workOrder.trim() : 'Unassigned');
      const emp = empMap.get(t.empId);
      const craft = normalizePosition(emp?.position || t.position);
      const project = findProjectForTimesheet(t, projects);

      if (!projectMap.has(wo)) {
        projectMap.set(wo, {
          project,
          crafts: new Map(),
          workerIds: new Set(),
          totalWorkers: 0,
          totalHours: 0,
        });
      }

      const pg = projectMap.get(wo)!;
      if (!pg.project && project) pg.project = project;

      if (!pg.crafts.has(craft)) {
        pg.crafts.set(craft, { workers: [] });
      }

      const cg = pg.crafts.get(craft)!;
      const entryHrs = t.totalHours || 0;
      const existingWorker = cg.workers.find(w => w.empId === t.empId);
      if (existingWorker) {
        // Accumulate split log hours for the same employee on this project/craft
        existingWorker.hours = Math.round((existingWorker.hours + entryHrs) * 10) / 10;
        if (t.status === 'late') existingWorker.status = 'late';
      } else {
        cg.workers.push({
          empId: t.empId,
          empName: t.empName,
          hours: entryHrs,
          status: t.status,
        });
      }

      if (!pg.workerIds.has(t.empId)) {
        pg.workerIds.add(t.empId);
        pg.totalWorkers++;
      }
      pg.totalHours = Math.round((pg.totalHours + entryHrs) * 10) / 10;
    });

    return Array.from(projectMap.entries())
      .map(([wo, data]) => ({
        workOrder: wo,
        project: data.project,
        crafts: Array.from(data.crafts.entries())
          .map(([craft, { workers }]) => ({
            craft,
            workers: workers.sort((a, b) => b.hours - a.hours),
            count: workers.length,
            totalHours: Math.round(workers.reduce((s, w) => s + w.hours, 0) * 10) / 10,
            color: CRAFT_COLORS[craft] || CRAFT_COLORS.Other,
          }))
          .sort((a, b) => b.count - a.count),
        totalWorkers: data.totalWorkers,
        totalHours: data.totalHours,
      }))
      .sort((a, b) => b.totalWorkers - a.totalWorkers);
  }, [timesheets, employees, projects, selectedDate, selectedCraft]);

  // Compute Available / Unassigned Labor Data
  const availableLaborData = useMemo(() => {
    const empMap = new Map(employees.map(e => [e.id, e]));
    const activeEmployees = employees.filter(e => !e.isExEmployee);

    const dayEntries = timesheets.filter(t => t.date === selectedDate);
    const loggedEmpIds = new Set(dayEntries.map(t => t.empId));

    // 1. On-site but Unassigned (deduplicated per employee with summed hours)
    const unassignedByEmp = new Map<string, {
      empId: string;
      empName: string;
      status: string;
      hours: number;
      position: string;
      craft: string;
    }>();

    dayEntries
      .filter(t =>
        (t.status === 'present' || t.status === 'late') &&
        (!t.workOrder || t.workOrder.trim() === '' || t.workOrder.trim().toLowerCase() === 'unassigned')
      )
      .forEach(t => {
        const emp = empMap.get(t.empId);
        const position = emp?.position || t.position || 'Other';
        const craft = normalizePosition(position);
        if (selectedCraft !== 'All' && craft !== selectedCraft) return;
        const prev = unassignedByEmp.get(t.empId);
        if (prev) {
          prev.hours = Math.round((prev.hours + (t.totalHours || 0)) * 10) / 10;
        } else {
          unassignedByEmp.set(t.empId, {
            empId: t.empId,
            empName: t.empName,
            status: t.status,
            hours: t.totalHours || 0,
            position,
            craft
          });
        }
      });

    const onSiteUnassigned = Array.from(unassignedByEmp.values());

    // 2. Off-site / Not Logged Today (only active non-ex employees)
    const unlogged = activeEmployees
      .filter(e => !loggedEmpIds.has(e.id))
      .map(e => ({
        empId: e.id,
        empName: e.name,
        status: 'unlogged',
        hours: 0,
        position: e.position || 'Other',
        craft: normalizePosition(e.position)
      }))
      .filter(w => selectedCraft === 'All' || w.craft === selectedCraft);

    const groupMap = new Map<string, {
      craft: string;
      color: string;
      onSiteUnassigned: typeof onSiteUnassigned;
      unlogged: typeof unlogged;
    }>();

    const getGroup = (craft: string) => {
      if (!groupMap.has(craft)) {
        groupMap.set(craft, {
          craft,
          color: CRAFT_COLORS[craft] || CRAFT_COLORS.Other,
          onSiteUnassigned: [],
          unlogged: []
        });
      }
      return groupMap.get(craft)!;
    };

    onSiteUnassigned.forEach(worker => {
      getGroup(worker.craft).onSiteUnassigned.push(worker);
    });

    unlogged.forEach(worker => {
      getGroup(worker.craft).unlogged.push(worker);
    });

    return Array.from(groupMap.values())
      .map(g => ({
        ...g,
        totalAvailable: g.onSiteUnassigned.length + g.unlogged.length
      }))
      .filter(g => g.totalAvailable > 0)
      .sort((a, b) => b.totalAvailable - a.totalAvailable);
  }, [timesheets, employees, selectedDate, selectedCraft]);

  // Filtered views via top board search query
  const filteredBoardData = useMemo(() => {
    const q = boardSearchQuery.trim().toLowerCase();
    if (!q) return boardData;
    return boardData.filter(pd => {
      const matchProj =
        pd.workOrder.toLowerCase().includes(q) ||
        (pd.project?.name || '').toLowerCase().includes(q) ||
        (pd.project?.gaNumber || '').toLowerCase().includes(q);
      if (matchProj) return true;
      return pd.crafts.some(
        c =>
          c.craft.toLowerCase().includes(q) ||
          c.workers.some(w => w.empName.toLowerCase().includes(q))
      );
    });
  }, [boardData, boardSearchQuery]);

  const filteredAvailableLaborData = useMemo(() => {
    const q = boardSearchQuery.trim().toLowerCase();
    if (!q) return availableLaborData;
    return availableLaborData
      .map(cg => {
        if (cg.craft.toLowerCase().includes(q)) return cg;
        const onSite = cg.onSiteUnassigned.filter(
          w => w.empName.toLowerCase().includes(q) || w.position.toLowerCase().includes(q)
        );
        const unlogged = cg.unlogged.filter(
          w => w.empName.toLowerCase().includes(q) || w.position.toLowerCase().includes(q)
        );
        return {
          ...cg,
          onSiteUnassigned: onSite,
          unlogged,
          totalAvailable: onSite.length + unlogged.length
        };
      })
      .filter(cg => cg.totalAvailable > 0);
  }, [availableLaborData, boardSearchQuery]);

  // Summary totals (deduplicated unique worker headcount across split WOs)
  const summary = useMemo(() => {
    const uniqueOnSiteWorkers = new Set<string>();
    const craftWorkerSets = new Map<string, Set<string>>();
    let totalHours = 0;

    boardData.forEach(p => {
      totalHours += p.totalHours;
      p.crafts.forEach(c => {
        if (!craftWorkerSets.has(c.craft)) craftWorkerSets.set(c.craft, new Set());
        const set = craftWorkerSets.get(c.craft)!;
        c.workers.forEach(w => {
          uniqueOnSiteWorkers.add(w.empId);
          set.add(w.empId);
        });
      });
    });

    const craftTotals = new Map<string, number>();
    craftWorkerSets.forEach((set, craft) => {
      craftTotals.set(craft, set.size);
    });

    const activeEmployees = employees.filter(e => !e.isExEmployee);
    const relevantEmployees =
      selectedCraft !== 'All'
        ? activeEmployees.filter(e => normalizePosition(e.position) === selectedCraft)
        : activeEmployees;

    const totalCapacity = relevantEmployees.length * 8;
    const roundedHours = Math.round(totalHours * 10) / 10;
    const utilizationPct = totalCapacity > 0 ? (roundedHours / totalCapacity) * 100 : 0;

    return {
      totalOnSite: uniqueOnSiteWorkers.size,
      totalHours: roundedHours,
      craftTotals,
      totalCapacity,
      utilizationPct
    };
  }, [boardData, employees, selectedCraft]);

  // Available labor totals
  const availableSummary = useMemo(() => {
    const onSiteUnassignedCount = availableLaborData.reduce((s, c) => s + c.onSiteUnassigned.length, 0);
    const unloggedCount = availableLaborData.reduce((s, c) => s + c.unlogged.length, 0);
    return { onSiteUnassignedCount, unloggedCount, total: onSiteUnassignedCount + unloggedCount };
  }, [availableLaborData]);

  return (
    <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col animate-fade-in" id="manpower-board-view">
      {/* Compact Unified Board Controls */}
      <div className="px-4 py-3 border-b border-base-border bg-base-surface flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-base-surface2 border border-base-border rounded-lg p-1">
            <button
              type="button"
              onClick={() => setActiveSubTab('allocations')}
              className={`px-3 py-1 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                activeSubTab === 'allocations'
                  ? 'bg-base-accent text-base-accent-fg'
                  : 'text-base-muted hover:text-base-text'
              }`}
            >
              Allocated ({filteredBoardData.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('available')}
              className={`px-3 py-1 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                activeSubTab === 'available'
                  ? 'bg-base-accent text-base-accent-fg'
                  : 'text-base-muted hover:text-base-text'
              }`}
            >
              Available ({availableSummary.total})
            </button>
          </div>

          {/* Craft Filter */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-base-surface2 border border-base-border rounded-lg">
            <Filter className="h-3.5 w-3.5 text-base-muted" />
            <select
              value={selectedCraft}
              onChange={e => setSelectedCraft(e.target.value)}
              className="text-xs font-condensed font-bold text-base-text bg-transparent outline-none cursor-pointer border-none p-0 pr-1"
            >
              {craftOptions.map(c => (
                <option key={c} value={c} className="bg-base-surface text-base-text font-sans">
                  {c === 'All' ? 'All Crafts' : c}
                </option>
              ))}
            </select>
          </div>

          {/* Date Navigator */}
          <div className="flex items-center gap-1 bg-base-surface2 border border-base-border rounded-lg p-1">
            <button
              type="button"
              onClick={() => shiftDay(-1)}
              className="p-1 rounded hover:bg-base-surface3 text-base-muted hover:text-base-text cursor-pointer transition-colors"
              title="Previous Day"
              aria-label="Previous Day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={e => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="text-xs font-condensed font-bold text-base-text bg-transparent outline-none cursor-pointer border-none px-1.5 tabular-nums"
              aria-label="Manpower board date"
            />
            <button
              type="button"
              onClick={() => shiftDay(1)}
              className="p-1 rounded hover:bg-base-surface3 text-base-muted hover:text-base-text cursor-pointer transition-colors"
              title="Next Day"
              aria-label="Next Day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSelectedDate(new Date().toISOString().slice(0, 10))}
            className="px-2.5 py-1.5 rounded-lg border border-base-border text-[11px] font-condensed font-bold uppercase text-base-muted hover:text-base-text cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            Today
          </button>
        </div>

        {/* Search, Expand & Input Action */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 sm:w-52">
            <Search className="h-3.5 w-3.5 text-base-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={boardSearchQuery}
              onChange={(e) => setBoardSearchQuery(e.target.value)}
              placeholder="Search WO or worker..."
              className="w-full pl-8 pr-7 py-1.5 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
            />
            {boardSearchQuery && (
              <button
                type="button"
                onClick={() => setBoardSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-base-muted hover:text-base-text cursor-pointer"
                title="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              setExpandAllSignal(prev => ({ expanded: !prev.expanded, version: prev.version + 1 }))
            }
            className="px-2.5 py-1.5 rounded-lg bg-base-surface2 hover:bg-base-surface3 border border-base-border text-[11px] font-condensed font-bold uppercase tracking-wider text-base-text flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <ChevronsUpDown className="h-3.5 w-3.5 text-base-muted" />
            <span>{expandAllSignal.expanded ? 'Collapse' : 'Expand All'}</span>
          </button>

          {canManageTimesheet && openAddTimesheet && (
            <button
              type="button"
              onClick={() => openAddTimesheet()}
              className="px-3 py-1.5 rounded-lg bg-base-accent hover:bg-base-accent2 text-base-accent-fg text-xs font-condensed font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Input Timesheet</span>
            </button>
          )}
        </div>
      </div>

      {activeSubTab === 'allocations' && (
        <>
          {/* Summary strip */}
          <div className="flex items-center gap-5 px-4 py-2.5 bg-base-surface2 border-b border-base-border flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-base-muted" />
              <span className="text-sm font-condensed font-bold text-base-text tabular-nums">
                {summary.totalOnSite}
              </span>
              <span className="text-xs text-base-muted">{selectedCraft !== 'All' ? `${selectedCraft}s` : 'workers'} on site</span>
            </div>
            <div className="w-px h-4 bg-base-border hidden sm:block" />
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-base-muted" />
              <span className="text-sm font-condensed font-bold text-base-text tabular-nums">
                {summary.totalHours}h
              </span>
              <span className="text-xs text-base-muted">logged</span>
            </div>
            <div className="w-px h-4 bg-base-border hidden sm:block" />
            <div className="flex items-center gap-2.5">
              <span className="text-[10px] font-condensed font-bold uppercase text-base-muted">Utilization</span>
              <span className="text-sm font-condensed font-bold text-base-text tabular-nums">
                {summary.utilizationPct.toFixed(0)}%
              </span>
              <div className="w-20 h-2 bg-base-surface border border-base-border rounded-full overflow-hidden" title={`${summary.totalHours}h / ${summary.totalCapacity}h capacity`}>
                <div
                  className={`h-full transition-all duration-300 ${summary.utilizationPct >= 80 ? 'bg-base-green' : summary.utilizationPct >= 50 ? 'bg-base-accent' : 'bg-amber-500'}`}
                  style={{ width: `${Math.min(100, summary.utilizationPct)}%` }}
                />
              </div>
            </div>
            <div className="w-px h-4 bg-base-border hidden sm:block" />

            <div className="flex items-center gap-3 flex-wrap flex-1 text-[11px]">
              {(Array.from(summary.craftTotals.entries()) as [string, number][])
                .sort(([, a], [, b]) => b - a)
                .map(([craft, count]) => (
                  <span key={craft} className="inline-flex items-center gap-1.5 text-base-muted">
                    <span className="w-2 h-2 rounded-full" style={{ background: CRAFT_COLORS[craft] || CRAFT_COLORS.Other }} />
                    <strong className="font-condensed text-base-text tabular-nums">{count}</strong>
                    <span>{craft}</span>
                  </span>
                ))}
            </div>
          </div>

          {/* Content Area */}
          {filteredBoardData.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center py-20 animate-fade-in">
              <Users className="h-14 w-14 text-base-muted opacity-20" />
              <p className="font-condensed font-bold text-base-muted uppercase tracking-widest text-sm">
                No matching allocations found
              </p>
              <p className="text-xs text-base-muted">
                {boardSearchQuery
                  ? `No workers or projects match "${boardSearchQuery}".`
                  : selectedCraft !== 'All'
                    ? `No ${selectedCraft}s are allocated on ${selectedDate}.`
                    : `No attendance logged for ${selectedDate}.`}
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 animate-fade-in">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredBoardData.map(pd => (
                  <ProjectAllocationCard
                    key={pd.workOrder}
                    data={pd as any}
                    expandAllSignal={expandAllSignal}
                    onWorkerClick={
                      canManageTimesheet && openAddTimesheetForEmployee
                        ? (empId) => openAddTimesheetForEmployee(empId)
                        : undefined
                    }
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {activeSubTab === 'available' && (
        <>
          {/* Available summary strip */}
          <div className="flex items-center gap-6 px-4 py-2.5 bg-base-surface2 border-b border-base-border flex-wrap">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-base-green" />
              <span className="text-sm font-condensed font-bold text-base-text tabular-nums">
                {availableSummary.onSiteUnassignedCount}
              </span>
              <span className="text-xs text-base-muted">On-Site &amp; Unassigned</span>
            </div>
            <div className="w-px h-4 bg-base-border" />
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-base-muted" />
              <span className="text-sm font-condensed font-bold text-base-text tabular-nums">
                {availableSummary.unloggedCount}
              </span>
              <span className="text-xs text-base-muted">Not Logged / Off-Site</span>
            </div>
            <div className="ml-auto text-[11px] text-base-muted tabular-nums">
              {filteredAvailableLaborData.length} craft group(s)
            </div>
          </div>

          {/* Available content area */}
          {filteredAvailableLaborData.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center py-20 animate-fade-in">
              <Users className="h-14 w-14 text-base-muted opacity-20" />
              <p className="font-condensed font-bold text-base-muted uppercase tracking-widest text-sm">
                No available labor identified
              </p>
              <p className="text-xs text-base-muted">
                {boardSearchQuery
                  ? `No workers match "${boardSearchQuery}".`
                  : selectedCraft !== 'All'
                    ? `All ${selectedCraft}s are allocated to projects on ${selectedDate}.`
                    : `All personnel are allocated to projects on ${selectedDate}.`}
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-6 animate-fade-in">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredAvailableLaborData.map(cg => (
                  <CraftAvailableCard
                    key={cg.craft}
                    craftGroup={cg as any}
                    expandAllSignal={expandAllSignal}
                    onLogWorker={
                      canManageTimesheet && (openAddTimesheetForEmployee || openAddTimesheet)
                        ? (empId) => {
                            if (openAddTimesheetForEmployee) openAddTimesheetForEmployee(empId);
                            else openAddTimesheet?.();
                          }
                        : undefined
                    }
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface ProjectAllocationCardProps {
  data: {
    workOrder: string;
    project: Project | null;
    crafts: {
      craft: string;
      workers: { empId: string; empName: string; hours: number; status: string }[];
      count: number;
      totalHours: number;
      color: string;
    }[];
    totalWorkers: number;
    totalHours: number;
  };
  expandAllSignal?: { expanded: boolean; version: number };
  onWorkerClick?: (empId: string) => void;
}

function ProjectAllocationCard({ data, expandAllSignal, onWorkerClick }: ProjectAllocationCardProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (expandAllSignal && expandAllSignal.version > 0) {
      setExpanded(expandAllSignal.expanded);
    }
  }, [expandAllSignal?.version, expandAllSignal?.expanded]);

  return (
    <div className="bg-base-surface border border-base-border rounded-xl
                    overflow-hidden hover:border-base-border2 transition-colors">
      {/* Card Header */}
      <div className="px-4 py-3 border-b border-base-border bg-base-surface2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-condensed font-extrabold text-sm uppercase
                            tracking-wider text-base-text truncate">
              {data.project?.name || data.workOrder}
            </div>
            <div className="text-[10px] text-base-muted mt-0.5 font-condensed">
              {data.workOrder}
              {data.project?.status && (
                <span className={`ml-2 px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase
                                  ${data.project.status === 'active'
                                    ? 'bg-base-green-dim text-base-green'
                                    : 'bg-base-surface3 text-base-muted'}`}>
                  {data.project.status}
                </span>
              )}
            </div>
          </div>
          {/* Total count badge */}
          <div className="flex-shrink-0 text-right">
            <div className="text-2xl font-condensed font-black text-base-text leading-none tabular-nums">
              {data.totalWorkers}
            </div>
            <div className="text-[9px] text-base-muted font-condensed uppercase">
              workers
            </div>
          </div>
        </div>
      </div>

      {/* Craft Rows */}
      <div className="px-4 py-3 divide-y divide-base-border/30">
        {data.crafts.map(c => (
          <div key={c.craft} className="flex items-center justify-between py-2 first:pt-0.5 last:pb-0.5">
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{ background: c.color }}
              />
              <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-text">
                {c.craft}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-condensed font-black text-base-text bg-base-surface3 border border-base-border px-2 py-0.5 rounded tabular-nums">
                {c.count} {c.count === 1 ? 'Worker' : 'Workers'}
              </span>
              <span className="text-[10px] text-base-muted font-condensed font-bold tabular-nums">
                {c.totalHours}h
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Expand toggle — show names */}
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full px-4 py-2 border-t border-base-border text-[10px]
                   font-condensed font-bold uppercase tracking-wider text-base-muted
                   hover:text-base-text hover:bg-base-surface2 transition-colors
                   cursor-pointer flex items-center justify-center gap-1.5"
      >
        {expanded ? (
          <>
            <ChevronUp className="h-3 w-3" />
            Hide names
          </>
        ) : (
          <>
            <ChevronDown className="h-3 w-3" />
            Show {data.totalWorkers} names · {data.totalHours}h
          </>
        )}
      </button>

      {/* Expanded name list */}
      {expanded && (
        <div className="border-t border-base-border bg-base-surface3 px-4 py-3">
          {data.crafts.map(c => (
            <div key={c.craft} className="mb-2 last:mb-0">
              <div className="flex items-center gap-1.5 mb-1">
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ background: c.color }}
                />
                <span className="text-[10px] font-condensed font-bold uppercase
                                 tracking-wider text-base-muted">
                  {c.craft} ({c.count})
                </span>
              </div>
              <div className="ml-3.5 grid grid-cols-1 min-[420px]:grid-cols-2 gap-1.5">
                {c.workers.map(w => (
                  <button
                    key={w.empId}
                    type="button"
                    onClick={() => onWorkerClick?.(w.empId)}
                    disabled={!onWorkerClick}
                    title={onWorkerClick ? `Click to edit/split timesheet for ${w.empName}` : w.empName}
                    className={`flex items-center justify-between text-[11px] text-base-text bg-base-surface border border-base-border/40 rounded-lg px-2 py-1 min-w-0 shadow-sm text-left ${
                      onWorkerClick ? 'hover:border-base-accent/60 cursor-pointer transition-colors' : ''
                    }`}
                  >
                    <span className="truncate font-semibold flex items-center gap-1 min-w-0">
                      {w.status === 'late' && (
                        <span className="text-[8px] bg-amber-500/15 text-amber-500 px-1 py-0.2 rounded font-black shrink-0">LATE</span>
                      )}
                      <span className="truncate">{w.empName}</span>
                    </span>
                    <span className="text-base-muted text-[10px] font-mono shrink-0 ml-1 bg-base-surface3 border border-base-border/20 px-1 py-0.2 rounded font-bold tabular-nums">{w.hours}h</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface CraftAvailableCardProps {
  craftGroup: {
    craft: string;
    color: string;
    onSiteUnassigned: {
      empId: string;
      empName: string;
      status: string;
      hours: number;
      position: string;
      craft: string;
    }[];
    unlogged: {
      empId: string;
      empName: string;
      status: string;
      hours: number;
      position: string;
      craft: string;
    }[];
    totalAvailable: number;
  };
  expandAllSignal?: { expanded: boolean; version: number };
  onLogWorker?: (empId: string) => void;
}

function CraftAvailableCard({ craftGroup, expandAllSignal, onLogWorker }: CraftAvailableCardProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (expandAllSignal && expandAllSignal.version > 0) {
      setExpanded(expandAllSignal.expanded);
    }
  }, [expandAllSignal?.version, expandAllSignal?.expanded]);

  return (
    <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden hover:border-base-border2 transition-colors">
      {/* Card Header */}
      <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: craftGroup.color }} />
          <span className="font-condensed font-extrabold text-sm uppercase tracking-wider text-base-text">
            {craftGroup.craft}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-condensed font-bold text-base-muted tabular-nums">
            {craftGroup.totalAvailable} Available
          </span>
        </div>
      </div>

      {/* Card Body - Collapsible */}
      {expanded && (
        <div className="p-4 space-y-4 border-b border-base-border animate-fade-in">
          {/* On-Site & Unassigned */}
          {craftGroup.onSiteUnassigned.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-2">
                <span className="w-1.5 h-1.5 rounded-full bg-base-green" />
                <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-green">
                  On-Site &amp; Unassigned ({craftGroup.onSiteUnassigned.length})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-3">
                {craftGroup.onSiteUnassigned.map((w) => (
                  <div key={w.empId} className="bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5 flex flex-col justify-between gap-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-base-text truncate">{w.empName}</span>
                      <span className="text-[9px] px-1 rounded bg-base-green-dim text-base-green font-bold tabular-nums shrink-0">{w.hours}h</span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[9px] text-base-muted truncate">{w.position}</span>
                      {onLogWorker && (
                        <button
                          type="button"
                          onClick={() => onLogWorker(w.empId)}
                          className="text-[9px] font-condensed font-extrabold uppercase text-base-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Plot WO →
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Not Logged / Off-Site */}
          {craftGroup.unlogged.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-2">
                <span className="w-1.5 h-1.5 rounded-full bg-base-muted" />
                <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                  Not Logged Today ({craftGroup.unlogged.length})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-3">
                {craftGroup.unlogged.map((w) => (
                  <div key={w.empId} className="bg-base-surface2/50 border border-base-border/50 rounded-lg px-2.5 py-1.5 flex flex-col justify-between gap-1 hover:border-base-accent/40 transition-colors">
                    <span className="text-xs font-semibold text-base-text truncate">{w.empName}</span>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[9px] text-base-muted truncate">{w.position}</span>
                      {onLogWorker && (
                        <button
                          type="button"
                          onClick={() => onLogWorker(w.empId)}
                          className="text-[9px] font-condensed font-extrabold uppercase text-base-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Log →
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Expand Toggle */}
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full px-4 py-2 text-[10px]
                   font-condensed font-bold uppercase tracking-wider text-base-muted
                   hover:text-base-text hover:bg-base-surface2 transition-colors
                   cursor-pointer flex items-center justify-center gap-1.5"
      >
        {expanded ? (
          <>
            <ChevronUp className="h-3 w-3" />
            Hide names
          </>
        ) : (
          <>
            <ChevronDown className="h-3 w-3" />
            Show {craftGroup.totalAvailable} names
          </>
        )}
      </button>
    </div>
  );
}
