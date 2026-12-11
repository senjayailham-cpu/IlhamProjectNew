import React from 'react';
import { Project, TimesheetEntry, WireLog, Assembly, Task, MaterialConsumptionLog, OrgSettings } from '../types';
import {
  Search, Plus, Download, Edit, Archive, RotateCcw, Upload, Trash2,
  List, Gauge, QrCode, DollarSign, CheckSquare, MoreHorizontal, Eye, X, FolderOpen
} from 'lucide-react';
import { ResponsiveContainer, RadialBarChart, RadialBar, PolarAngleAxis } from 'recharts';
import { calcPct, calcTaskCounts, fmtHrs, getManHoursForWorkOrder, exportProjectsCSV } from '../utils/projectUtils';
import { calcProjectRiskScore } from '../utils/riskScore';
import { downloadProjectPDF } from '../utils/pdfGenerator';
import { getSafeFilePrefix } from '../utils/orgBrandingUtils';
import { showToast } from '../components/Toast';
import { useAuth } from '../hooks/useAuth';
import { useAppStore, useUIStore } from '../store';
import { can as canUtil } from '../utils/permissions';
import { ColdStorageArchiveModal } from '../components/ColdStorageArchiveModal';
import ProjectQrModal from '../components/ProjectQrModal';
import { ProjectCostSheetView } from '../components/ProjectCostSheetView';
import * as XLSX from 'xlsx';
import { uid } from '../utils';
import { getLocalDateStr } from '../utils/helpers';

function getProjectCriticalPath(p: Project, allProjects: Project[]) {
  const todayStr = getLocalDateStr();
  let hasOverdueTasks = false;
  let overdueTasksCount = 0;
  let overduePredecessorsCount = 0;
  let missingPredecessorsCount = 0;
  let isOverdueProject = false;
  const issues: string[] = [];

  // 1. Is the project itself overdue?
  if (p.status !== 'completed' && p.due && p.due < todayStr) {
    isOverdueProject = true;
    issues.push(`Project is past due date (${p.due})`);
  }

  // 2. Are there overdue tasks in this project?
  (p.assemblies || []).forEach(a => {
    (a.tasks || []).forEach(t => {
      if (t.pct < 100 && !t.done && t.finishDate && t.finishDate < todayStr) {
        hasOverdueTasks = true;
        overdueTasksCount++;
      }
    });
  });
  if (overdueTasksCount > 0) {
    issues.push(`${overdueTasksCount} task(s) overdue`);
  }

  // 3. Are there missing or overdue critical dependencies?
  (p.predecessors || []).forEach(dep => {
    if (dep.key.startsWith('p:')) {
      const targetProjId = dep.key.substring(2);
      const targetProj = allProjects.find(ap => ap.id === targetProjId);
      if (!targetProj) {
        missingPredecessorsCount++;
      } else if (targetProj.status !== 'completed' && targetProj.due && targetProj.due < todayStr) {
        overduePredecessorsCount++;
      }
    }
  });

  (p.assemblies || []).forEach(a => {
    const isAsmComplete = (a.tasks || []).length > 0 && (a.tasks || []).every(t => t.pct >= 100 || t.done);
    if (!isAsmComplete) {
      (a.predecessors || []).forEach(dep => {
        if (dep.key.startsWith('a:')) {
          const parts = dep.key.split(':');
          if (parts.length >= 3) {
            const targetAsmId = parts[2];
            let foundAsm = null;
            for (const ap of allProjects) {
              const match = (ap.assemblies || []).find(x => x.id === targetAsmId);
              if (match) {
                foundAsm = match;
                break;
              }
            }
            if (!foundAsm) {
              missingPredecessorsCount++;
            } else {
              const targetAsmComplete = (foundAsm.tasks || []).length > 0 && (foundAsm.tasks || []).every(t => t.pct >= 100 || t.done);
              if (!targetAsmComplete && foundAsm.finish && foundAsm.finish < todayStr) {
                overduePredecessorsCount++;
              }
            }
          }
        }
      });
    }
  });

  if (missingPredecessorsCount > 0) {
    issues.push(`${missingPredecessorsCount} missing dependency reference(s)`);
  }
  if (overduePredecessorsCount > 0) {
    issues.push(`${overduePredecessorsCount} overdue dependency predecessor(s)`);
  }

  const isCritical = isOverdueProject || hasOverdueTasks || missingPredecessorsCount > 0 || overduePredecessorsCount > 0;

  return {
    isCritical,
    isOverdueProject,
    hasOverdueTasks,
    overdueTasksCount,
    overduePredecessorsCount,
    missingPredecessorsCount,
    issues
  };
}

interface ProjectsPageProps {
  projects?: Project[];
  timesheets?: TimesheetEntry[];
  wireLogs?: WireLog[];
  consumptionLogs?: MaterialConsumptionLog[];
  projectSearchQuery?: string;
  setProjectSearchQuery?: (query: string) => void;
  currentTabMonthFilter?: string;
  setCurrentTabMonthFilter?: (month: string) => void;
  openAddProject?: () => void;
  openEditProjectForm?: (pid: string) => void;
  openAssemblyAddForm?: (pid: string) => void;
  setSpotlightProjectId?: (id: string | null) => void;
  setSpotlightOpen?: (open: boolean) => void;
  archiveProject?: (pid: string) => void;
  unarchiveProject?: (pid: string) => void;
  importProjectsExcel?: (projects: Project[]) => void;
  deleteProjectDetails?: (pid: string) => void;
  deleteProjectsExceptTarget?: (targetWorkOrder: string) => void;
  bulkDeleteProjects?: (pids: string[]) => void;
  openCopyModalLauncher?: (pid: string) => void;
  // GANTT INTERACTIVE PROPS
  onUpdateProject?: (project: Project) => void;
  onOpenDepModal?: (rowKey: string) => void;
  depModalOpen?: boolean;
  depModalRowKey?: string | null;
  onCloseDepModal?: () => void;
  orgSettings?: OrgSettings;
  prefs?: { 
    projectsViewMode?: string;
    projectsFilterTab?: string; 
    projectsSortBy?: string;
  };
  onSetPref?: (key: string, value: any) => void;
}

export function ProjectsPage({
  projects: propProjects,
  timesheets: propTimesheets,
  wireLogs: propWireLogs,
  consumptionLogs: propConsumptionLogs = [],
  projectSearchQuery: propProjectSearchQuery,
  setProjectSearchQuery: propSetProjectSearchQuery,
  currentTabMonthFilter: propCurrentTabMonthFilter,
  setCurrentTabMonthFilter: propSetCurrentTabMonthFilter,
  openAddProject = () => {},
  openEditProjectForm = () => {},
  openAssemblyAddForm = () => {},
  setSpotlightProjectId = () => {},
  setSpotlightOpen = () => {},
  archiveProject = () => {},
  unarchiveProject = () => {},
  importProjectsExcel,
  deleteProjectDetails,
  deleteProjectsExceptTarget,
  bulkDeleteProjects,
  openCopyModalLauncher,
  onUpdateProject,
  onOpenDepModal,
  depModalOpen,
  depModalRowKey,
  onCloseDepModal,
  orgSettings,
  prefs,
  onSetPref
}: ProjectsPageProps) {
  const { currentUser: authUser } = useAuth();
  const storeProjects = useAppStore((s) => s.projects);
  const storeTimesheets = useAppStore((s) => s.timesheets);
  const storeWireLogs = useAppStore((s) => s.wireLogs);
  const storeConsumptionLogs = useAppStore((s) => s.consumptionLogs);
  const storeCurrentUser = useAppStore((s) => s.currentUser);
  const inspections = useAppStore((s) => s.inspections);
  const problemReports = useAppStore((s) => s.problemReports);

  const storeProjectSearchQuery = useUIStore((s) => s.projectSearchQuery);
  const storeSetProjectSearchQuery = useUIStore((s) => s.setProjectSearchQuery);
  const storeCurrentTabMonthFilter = useUIStore((s) => s.currentTabMonthFilter);
  const storeSetCurrentTabMonthFilter = useUIStore((s) => s.setCurrentTabMonthFilter);

  const projects = propProjects?.length ? propProjects : storeProjects;
  const timesheets = propTimesheets?.length ? propTimesheets : storeTimesheets;
  const wireLogs = propWireLogs?.length ? propWireLogs : storeWireLogs;
  const consumptionLogs = propConsumptionLogs?.length ? propConsumptionLogs : storeConsumptionLogs;
  const currentUser = authUser || storeCurrentUser;

  const projectSearchQuery = propProjectSearchQuery !== undefined ? propProjectSearchQuery : storeProjectSearchQuery;
  const setProjectSearchQuery = propSetProjectSearchQuery || storeSetProjectSearchQuery;
  const currentTabMonthFilter = propCurrentTabMonthFilter !== undefined ? propCurrentTabMonthFilter : storeCurrentTabMonthFilter;
  const setCurrentTabMonthFilter = propSetCurrentTabMonthFilter || storeSetCurrentTabMonthFilter;

  const can = (perm: any) => canUtil(currentUser, perm);

  const [projectFilterTab, setProjectFilterTab] = React.useState<string>(() => {
    try {
      return prefs?.projectsFilterTab || (typeof window !== 'undefined' ? localStorage.getItem('projectsFilterTab') : null) || 'current';
    } catch {
      return prefs?.projectsFilterTab || 'current';
    }
  });

  const [viewMode, setViewMode] = React.useState<'list' | 'radial' | 'cost'>(() => {
    try {
      const saved = (prefs?.projectsViewMode as any) || (typeof window !== 'undefined' ? localStorage.getItem('gantt_projects_viewMode') : null) || 'list';
      return saved === 'radial' ? 'radial' : saved === 'cost' ? 'cost' : 'list';
    } catch {
      return prefs?.projectsViewMode === 'radial' ? 'radial' : prefs?.projectsViewMode === 'cost' ? 'cost' : 'list';
    }
  });

  const [projectSortBy, setProjectSortBy] = React.useState<'deadline' | 'risk' | 'priority' | 'alphabetical'>(() => {
    try {
      return (prefs?.projectsSortBy as any) || (typeof window !== 'undefined' ? localStorage.getItem('gantt_projects_sortBy') as any : null) || 'deadline';
    } catch {
      return (prefs?.projectsSortBy as any) || 'deadline';
    }
  });

  const [coldStorageOpen, setColdStorageOpen] = React.useState(false);
  const [qrModalProject, setQrModalProject] = React.useState<Project | null>(null);
  const [selectedProjectIds, setSelectedProjectIds] = React.useState<string[]>([]);
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [openRowMenuId, setOpenRowMenuId] = React.useState<string | null>(null);
  const [toolbarMenuOpen, setToolbarMenuOpen] = React.useState(false);

  React.useEffect(() => {
    const handleDocClick = () => {
      setOpenRowMenuId(null);
      setToolbarMenuOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenRowMenuId(null);
        setToolbarMenuOpen(false);
      }
    };
    document.addEventListener('click', handleDocClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('click', handleDocClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const handleToggleSelectProject = (pid: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedProjectIds(prev => 
      prev.includes(pid) ? prev.filter(id => id !== pid) : [...prev, pid]
    );
  };

  const handleClearSelection = () => {
    setSelectedProjectIds([]);
    setSelectionMode(false);
  };

  const handleExecuteBulkDelete = () => {
    if (selectedProjectIds.length === 0) return;
    if (bulkDeleteProjects) {
      bulkDeleteProjects(selectedProjectIds);
      setSelectedProjectIds([]);
      setSelectionMode(false);
    }
  };

  const renderFloatingBulkBar = (totalCount = selectedProjectIds.length, onSelectAll?: () => void, allSelected = false) => {
    if (selectedProjectIds.length === 0) return null;
    return (
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-base-surface border border-base-border2 shadow-modal rounded-xl px-4 py-2.5 flex items-center gap-3 flex-wrap">
        <span className="text-xs font-semibold tabular-nums text-base-text whitespace-nowrap">
          {selectedProjectIds.length} selected
        </span>

        <div className="h-4 w-px bg-base-border" />

        <div className="flex items-center gap-1.5">
          {onSelectAll && (
            <button
              type="button"
              onClick={onSelectAll}
              className="px-2.5 py-1.5 text-xs font-medium bg-base-surface2 hover:bg-base-surface3 rounded-lg text-base-text border border-base-border transition-colors cursor-pointer whitespace-nowrap"
            >
              {allSelected ? 'Deselect All' : `Select All (${totalCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleClearSelection}
            className="px-2.5 py-1.5 text-xs font-medium text-base-muted hover:text-base-text transition-colors cursor-pointer whitespace-nowrap"
          >
            Cancel
          </button>
        </div>

        {can('deleteProject') && (
          <>
            <div className="h-4 w-px bg-base-border" />
            <button
              type="button"
              onClick={handleExecuteBulkDelete}
              className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete ({selectedProjectIds.length})</span>
            </button>
          </>
        )}
      </div>
    );
  };

  React.useEffect(() => {
    if (prefs?.projectsFilterTab) {
      setProjectFilterTab(prefs.projectsFilterTab);
    }
  }, [prefs?.projectsFilterTab]);

  React.useEffect(() => {
    if (prefs?.projectsViewMode) {
      setViewMode(prefs.projectsViewMode as any);
    }
  }, [prefs?.projectsViewMode]);

  React.useEffect(() => {
    if (prefs?.projectsSortBy) {
      setProjectSortBy(prefs.projectsSortBy as any);
    }
  }, [prefs?.projectsSortBy]);

  const handleSetFilterTab = (tab: string) => {
    setProjectFilterTab(tab);
    if (onSetPref) onSetPref('projectsFilterTab', tab);
    else {
      try {
        localStorage.setItem('projectsFilterTab', tab);
      } catch {}
    }
  };

  const handleSetViewMode = (mode: 'list' | 'radial' | 'cost') => {
    setViewMode(mode);
    if (onSetPref) onSetPref('projectsViewMode', mode);
    else {
      try {
        localStorage.setItem('gantt_projects_viewMode', mode);
      } catch {}
    }
  };

  const handleSetSortBy = (sort: 'deadline' | 'risk' | 'priority' | 'alphabetical') => {
    setProjectSortBy(sort);
    if (onSetPref) onSetPref('projectsSortBy', sort);
    else {
      try {
        localStorage.setItem('gantt_projects_sortBy', sort);
      } catch {}
    }
  };

  const scopedTimesheetsForPage = currentTabMonthFilter
    ? timesheets.filter(ts => ts.date && ts.date.slice(0, 7) === currentTabMonthFilter)
    : timesheets;

  const triggerExcelUpload = () => {
    const inputEl = document.getElementById('project-excel-input-file') as HTMLInputElement | null;
    if (inputEl) inputEl.click();
  };

  const formatUtcExcelDate = (serial: number): string | undefined => {
    const date = new Date(Math.round((serial - 25569) * 86400 * 1000));
    if (isNaN(date.getTime())) return undefined;
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const parseExcelDate = (val: any): string | undefined => {
    if (!val) return undefined;
    if (val instanceof Date) {
      return isNaN(val.getTime()) ? undefined : getLocalDateStr(val);
    }
    if (typeof val === 'number') {
      return formatUtcExcelDate(val);
    }
    const str = String(val).trim();
    if (!str) return undefined;
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return str;
    }

    const dateParsed = new Date(str);
    if (!isNaN(dateParsed.getTime())) {
      return getLocalDateStr(dateParsed);
    }
    return str;
  };

  const parseExcelTargetMonth = (val: any): string | undefined => {
    if (val === undefined || val === null) return undefined;
    if (val instanceof Date) {
      if (isNaN(val.getTime())) return undefined;
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      return `${y}-${m}`;
    }
    if (typeof val === 'number') {
      const date = new Date(Math.round((val - 25569) * 86400 * 1000));
      if (!isNaN(date.getTime())) {
        const y = date.getUTCFullYear();
        const m = String(date.getUTCMonth() + 1).padStart(2, '0');
        return `${y}-${m}`;
      }
    }
    const str = String(val).trim();
    if (!str) return undefined;

    const num = Number(str);
    if (!isNaN(num)) {
      const date = new Date(Math.round((num - 25569) * 86400 * 1000));
      if (!isNaN(date.getTime())) {
        const y = date.getUTCFullYear();
        const m = String(date.getUTCMonth() + 1).padStart(2, '0');
        return `${y}-${m}`;
      }
    }

    const cleaned = str.toLowerCase().replace(/[-/]/g, ' ');
    const parts = cleaned.split(/\s+/).filter(Boolean);

    if (parts.length === 2) {
      const monthsMap: Record<string, number> = {
        jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
        jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
        january: 1, february: 2, march: 3, april: 4, june: 6,
        july: 7, august: 8, september: 9, october: 10, november: 11, december: 12
      };

      let monthNum: number | undefined;
      let yearNum: number | undefined;

      if (monthsMap[parts[0]] !== undefined) {
        monthNum = monthsMap[parts[0]];
        const yrStr = parts[1];
        const yr = parseInt(yrStr, 10);
        if (!isNaN(yr)) {
          yearNum = yr < 100 ? (yr < 70 ? 2000 + yr : 1900 + yr) : yr;
        }
      } else if (monthsMap[parts[1]] !== undefined) {
        monthNum = monthsMap[parts[1]];
        const yrStr = parts[0];
        const yr = parseInt(yrStr, 10);
        if (!isNaN(yr)) {
          yearNum = yr < 100 ? (yr < 70 ? 2000 + yr : 1900 + yr) : yr;
        }
      }

      if (monthNum !== undefined && yearNum !== undefined) {
        const mStr = String(monthNum).padStart(2, '0');
        return `${yearNum}-${mStr}`;
      }
    }

    const yyyyMmRegex = /^(\d{4})-(\d{2})$/;
    if (yyyyMmRegex.test(str)) {
      return str;
    }

    const dateParsed = new Date(str);
    if (!isNaN(dateParsed.getTime())) {
      const y = dateParsed.getFullYear();
      const m = String(dateParsed.getMonth() + 1).padStart(2, '0');
      return `${y}-${m}`;
    }

    return str;
  };

  const handleFileChange = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;

    const r = new FileReader();
    r.onload = (e) => {
      try {
        const dataArr = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(dataArr, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];

        if (!rows.length) {
          showToast('No data found inside spreadsheet.', 'warning');
          return;
        }

        let startIndex = 0;
        const firstRow = rows[0];
        if (firstRow && firstRow.length > 0) {
          const firstCell = String(firstRow[0]).trim().toLowerCase();
          if (firstCell === 'project name' || firstCell === 'project_name' || firstCell.includes('project') || firstCell.includes('name')) {
            startIndex = 1; // Skip header row
          }
        }

        const importMap: Record<string, {
          name: string;
          workOrder: string;
          start?: string;
          due?: string;
          category: 'tray' | 'nontray';
          location: 'workshop1' | 'workshop2';
          budgetHours?: number;
          targetMonth?: string;
          gaNumber?: string;
          customer?: string;
          assembliesMap: Record<string, {
            name: string;
            budgetHours?: number;
            start?: string;    // BARU
            finish?: string;   // BARU
            tasks: {
              name: string;
              isMilestone?: boolean;
              start?: string;
              finish?: string;
              difficulty: number;
            }[];
          }>;
        }> = {};

        for (let i = startIndex; i < rows.length; i++) {
          const row = rows[i];
          if (!row || row.length === 0) continue;

          const cellVal = (idx: number) => {
            if (idx >= row.length || row[idx] === undefined || row[idx] === null) return '';
            return String(row[idx]).trim();
          };

          const pName = cellVal(0);
          if (!pName) continue; // Skip empty project name rows

          const pWorkOrder = cellVal(1) || ('WO-' + uid().toUpperCase());
          const pStart = parseExcelDate(row[2]);
          const pDue = parseExcelDate(row[3]);

          const catRaw = cellVal(4).toLowerCase();
          let category = dynamicCategories.length > 0 ? (typeof dynamicCategories[0] === 'string' ? dynamicCategories[0] : (dynamicCategories[0] as any).key) : 'tray';
          for (const dCat of dynamicCategories) {
            const catKey = typeof dCat === 'string' ? dCat : (dCat as any).key;
            if (catRaw.includes(catKey.toLowerCase())) {
              category = catKey;
              break;
            }
          }

          const dynamicLocs = orgSettings?.projectLocations || ['workshop1', 'workshop2'];
          const locRaw = cellVal(5).toLowerCase();
          let location = dynamicLocs.length > 0 ? (typeof dynamicLocs[0] === 'string' ? dynamicLocs[0] : (dynamicLocs[0] as any).key) : 'workshop1';
          for (const dLoc of dynamicLocs) {
            const locKey = typeof dLoc === 'string' ? dLoc : (dLoc as any).key;
            if (locRaw.includes(locKey.toLowerCase())) {
              location = locKey;
              break;
            }
          }

          const budgetHoursRaw = parseFloat(cellVal(6));
          const budgetHours = isNaN(budgetHoursRaw) ? undefined : budgetHoursRaw;

          const targetMonth = parseExcelTargetMonth(row[7]);

          const assemblyName = cellVal(8);
          const assemblyBudgetHoursRaw = parseFloat(cellVal(9));
          const assemblyBudgetHours = isNaN(assemblyBudgetHoursRaw) ? undefined : assemblyBudgetHoursRaw;

          let assemblyStart = parseExcelDate(row[10]);   // BARU - kolom K
          let assemblyFinish = parseExcelDate(row[11]);  // BARU - kolom L

          if (assemblyStart && assemblyFinish && new Date(assemblyFinish) < new Date(assemblyStart)) {
            // Tandai sebagai invalid, jangan dipakai (biarkan fallback ke auto-calc dari task)
            assemblyStart = undefined;
            assemblyFinish = undefined;
          }

          const taskName = cellVal(12);                     // geser dari 10 -> 12
          const isMilestoneRaw = cellVal(13).toLowerCase(); // geser dari 11 -> 13
          const isMilestone = (isMilestoneRaw === 'yes' || isMilestoneRaw === 'true' || isMilestoneRaw === '1' || isMilestoneRaw === 'y');

          const taskStart = parseExcelDate(row[14]);  // geser dari 12 -> 14
          const taskFinish = parseExcelDate(row[15]); // geser dari 13 -> 15

          const difficultyRaw = parseInt(cellVal(16), 10); // geser dari 14 -> 16
          const difficulty = isNaN(difficultyRaw) || difficultyRaw <= 0 ? 1 : difficultyRaw;
          const gaNumber = cellVal(17).toUpperCase(); // GA Number
          const customer = cellVal(18); // Kolom baru paling akhir — Customer name

          const pKey = pName.toLowerCase() + '||' + pWorkOrder.toLowerCase();

          if (!importMap[pKey]) {
            importMap[pKey] = {
              name: pName,
              workOrder: pWorkOrder,
              start: pStart,
              due: pDue,
              category,
              location,
              budgetHours,
              targetMonth,
              gaNumber: gaNumber || undefined,
              customer: customer.trim() || undefined,
              assembliesMap: {}
            };
          }

          const pGroup = importMap[pKey];
          if (gaNumber && !pGroup.gaNumber) pGroup.gaNumber = gaNumber;
          if (customer && !pGroup.customer) pGroup.customer = customer.trim() || undefined;
          if (pStart && !pGroup.start) pGroup.start = pStart;
          if (pDue && !pGroup.due) pGroup.due = pDue;
          if (budgetHours && !pGroup.budgetHours) pGroup.budgetHours = budgetHours;
          if (targetMonth && !pGroup.targetMonth) pGroup.targetMonth = targetMonth;

          if (assemblyName) {
            const aKey = assemblyName.toLowerCase();
            if (!pGroup.assembliesMap[aKey]) {
              pGroup.assembliesMap[aKey] = {
                name: assemblyName,
                budgetHours: assemblyBudgetHours,
                start: assemblyStart,
                finish: assemblyFinish,
                tasks: []
              };
            }
            const aGroup = pGroup.assembliesMap[aKey];
            if (assemblyBudgetHours && !aGroup.budgetHours) aGroup.budgetHours = assemblyBudgetHours;
            if (assemblyStart && !aGroup.start) aGroup.start = assemblyStart;
            if (assemblyFinish && !aGroup.finish) aGroup.finish = assemblyFinish;

            if (taskName) {
              aGroup.tasks.push({
                name: taskName,
                isMilestone,
                start: taskStart,
                finish: taskFinish,
                difficulty
              });
            }
          }
        }

        const finalProjects: Project[] = Object.values(importMap).map(p => {
          const assemblies: Assembly[] = Object.values(p.assembliesMap).map(a => {
            const tasks: Task[] = a.tasks.map(t => ({
              id: uid(),
              name: t.name,
              pct: 0,
              done: false,
              difficulty: t.difficulty,
              isMilestone: t.isMilestone,
              date: t.start,
              finishDate: t.finish
            }));

            return {
              id: uid(),
              name: a.name,
              budgetHours: a.budgetHours,
              start: a.start,    // BARU - jika kosong, GanttView akan auto-calc dari tasks
              finish: a.finish,  // BARU - jika kosong, GanttView akan auto-calc dari tasks
              tasks
            };
          });

          return {
            id: uid(),
            name: p.name,
            client: p.workOrder,
            gaNumber: p.gaNumber || '',
            customer: p.customer || undefined,
            start: p.start,
            due: p.due,
            status: 'active',
            category: p.category,
            location: p.location,
            created: getLocalDateStr(),
            assemblies,
            budgetHours: p.budgetHours,
            targetMonth: p.targetMonth,
            notes: ''
          };
        });

        if (finalProjects.length > 0) {
          if (importProjectsExcel) {
            importProjectsExcel(finalProjects);
            showToast(`Imported ${finalProjects.length} projects (${finalProjects.reduce((acc, curr) => acc + curr.assemblies.length, 0)} assemblies) successfully.`, 'success');
          } else {
            showToast('Import handler not configured.', 'error');
          }
        } else {
          showToast('No valid projects found to import.', 'warning');
        }
      } catch (err: any) {
        showToast('Failed to parse spreadsheet: ' + err.message, 'error');
      }
      ev.target.value = '';
    };
    r.readAsArrayBuffer(file);
  };

  const handleDownloadTemplate = () => {
    try {
      const headers = [
        'Project Name', 'Work Order', 'Start Date', 'Due Date', 'Category',
        'Location', 'Budget Hours', 'Target Month', 'Assembly Name',
        'Assembly Budget Hours', 'Assembly Start', 'Assembly Finish',
        'Task Name', 'Is Milestone', 'Task Start', 'Task Finish', 'Difficulty', 'GA Number', 'Customer'
      ];

      const sampleRows = [
        [
          'Austin Batam Project A', 'WO-2026-001', '2026-07-01', '2026-07-31', 'Tray',
          'Batam Workshop', '120', '2026-07', 'Assembly Structure Alpha',
          '40', '2026-07-02', '2026-07-15',
          'Design Structural Framing', 'No', '2026-07-02', '2026-07-08', '2', 'GA17733', 'PT Chevron Pacific'
        ],
        [
          'Austin Batam Project A', 'WO-2026-001', '2026-07-01', '2026-07-31', 'Tray',
          'Batam Workshop', '120', '2026-07', 'Assembly Structure Alpha',
          '40', '2026-07-02', '2026-07-15',
          'Material Procurement', 'No', '2026-07-09', '2026-07-14', '1', 'GA17733', 'PT Chevron Pacific'
        ],
        [
          'Austin Batam Project A', 'WO-2026-001', '2026-07-01', '2026-07-31', 'Tray',
          'Batam Workshop', '120', '2026-07', 'Assembly Structure Alpha',
          '40', '2026-07-02', '2026-07-15',
          'Alpha Phase Milestone', 'Yes', '2026-07-15', '2026-07-15', '1', 'GA17733', 'PT Chevron Pacific'
        ]
      ];

      const cols = [
        { wch: 22 }, // Project Name
        { wch: 14 }, // Work Order
        { wch: 12 }, // Start Date
        { wch: 12 }, // Due Date
        { wch: 12 }, // Category
        { wch: 16 }, // Location
        { wch: 14 }, // Budget Hours
        { wch: 14 }, // Target Month
        { wch: 22 }, // Assembly Name
        { wch: 20 }, // Assembly Budget Hours
        { wch: 14 }, // Assembly Start
        { wch: 14 }, // Assembly Finish
        { wch: 24 }, // Task Name
        { wch: 12 }, // Is Milestone
        { wch: 12 }, // Task Start
        { wch: 12 }, // Task Finish
        { wch: 10 }, // Difficulty
        { wch: 14 }, // GA Number
        { wch: 20 }  // Customer
      ];

      const guideHeaders = ['Column Name', 'Required', 'Format/Type', 'Description'];
      const guideRows = [
        ['Project Name', 'Yes', 'Text', 'Main project name (e.g., Austin Batam Project A)'],
        ['Work Order', 'Yes', 'Text', 'Unique Work Order number'],
        ['Start Date', 'Yes', 'YYYY-MM-DD', 'Project start date'],
        ['Due Date', 'Yes', 'YYYY-MM-DD', 'Project due date'],
        ['Category', 'Yes', 'Tray / Non-Tray', 'Project category ("Tray" or "Non-Tray")'],
        ['Location', 'No', 'Text', 'Project workshop/site location'],
        ['Budget Hours', 'No', 'Number', 'Total project budget man-hours'],
        ['Target Month', 'No', 'YYYY-MM', 'Target execution month (e.g., 2026-07)'],
        ['Assembly Name', 'Yes', 'Text', 'Assembly/group name within the project'],
        ['Assembly Budget Hours', 'No', 'Number', 'Budget man-hours for this assembly'],
        ['Assembly Start', 'No', 'YYYY-MM-DD', 'Optional. If empty, auto-calculated from the earliest task date in the assembly'],
        ['Assembly Finish', 'No', 'YYYY-MM-DD', 'Optional. If empty, auto-calculated from the latest task date in the assembly'],
        ['Task Name', 'Yes', 'Text', 'Task name inside the assembly'],
        ['Is Milestone', 'No', 'Yes / No', 'Whether this task is a milestone (Yes if milestone, default No)'],
        ['Task Start', 'Yes', 'YYYY-MM-DD', 'Task start date'],
        ['Task Finish', 'Yes', 'YYYY-MM-DD', 'Task finish date'],
        ['Difficulty', 'No', 'Number', 'Task difficulty weight (default: 1)'],
        ['GA Number', 'No', 'Text', 'Product/design identity number. Projects with the same GA Number share standard product materials even with different project & client names (e.g., GA17733)'],
        ['Customer', 'No', 'Text', 'End-customer name for this project (e.g., PT Chevron Pacific, Rio Tinto, BHP). May differ from Work Order / direct issuer.']
      ];

      const wb = XLSX.utils.book_new();

      const wsData = [headers, ...sampleRows];
      const ws = XLSX.utils.aoa_to_sheet(wsData);
      ws['!cols'] = cols;
      XLSX.utils.book_append_sheet(wb, ws, 'Import Template');

      const wsGuideData = [guideHeaders, ...guideRows];
      const wsGuide = XLSX.utils.aoa_to_sheet(wsGuideData);
      wsGuide['!cols'] = [
        { wch: 22 },
        { wch: 10 },
        { wch: 15 },
        { wch: 80 }
      ];
      XLSX.utils.book_append_sheet(wb, wsGuide, 'Guide');

      const prefix = getSafeFilePrefix(orgSettings);
      XLSX.writeFile(wb, `${prefix}_Project_Import_Template.xlsx`);
    } catch (err: any) {
      showToast('Error creating template: ' + err.message, 'error');
    }
  };

  const highlightText = (text: string, search: string) => {
    if (!search.trim()) return <span>{text}</span>;
    const regex = new RegExp(`(${search.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')})`, 'gi');
    const parts = text.split(regex);
    return (
      <span>
        {parts.map((part, i) =>
          regex.test(part) ? (
            <mark key={i} className="bg-base-accent/25 text-base-accent font-black rounded px-0.5 select-all inline-block">
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </span>
    );
  };

  const countCurrent = projects.filter(p => !p.isArchived && (p.status === 'active' || p.status === 'pending' || p.status === 'on-hold')).length;
  const countCompleted = projects.filter(p => p.status === 'completed' && !p.isArchived).length;
  const countArchive = projects.filter(p => p.isArchived === true).length;
  const dynamicCategories = orgSettings?.projectCategories && orgSettings.projectCategories.length > 0 ? orgSettings.projectCategories : ['tray', 'nontray'];

  const activePendingProjects = projects.filter(p => !p.isArchived && (p.status === 'active' || p.status === 'pending' || p.status === 'on-hold'));

  // Unified scope selection across all filter tabs
  const tabBaseProjects = React.useMemo(() => {
    if (projectFilterTab === 'current') return activePendingProjects;
    if (projectFilterTab === 'completed') return projects.filter(p => p.status === 'completed' && !p.isArchived);
    if (projectFilterTab === 'archive') return projects.filter(p => p.isArchived === true);

    const isDynamicCat = dynamicCategories.some((cat: any) => {
      const catKey = typeof cat === 'string' ? cat : (cat.key || cat.label || String(cat));
      return catKey === projectFilterTab;
    });
    if (isDynamicCat) {
      return projects.filter(p => p.category === projectFilterTab && p.status !== 'completed' && !p.isArchived);
    }
    return activePendingProjects;
  }, [projects, projectFilterTab, dynamicCategories, activePendingProjects]);

  const monthOptionsMap: Record<string, string> = {};
  tabBaseProjects.forEach(p => {
    if (p.due) {
      const d = new Date(p.due + 'T00:00:00');
      if (!isNaN(d.getTime())) {
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthOptionsMap[k] = d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
      }
    }
    if (p.start) {
      const d = new Date(p.start + 'T00:00:00');
      if (!isNaN(d.getTime())) {
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthOptionsMap[k] = d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
      }
    }
  });
  const sortedMonthFilterKeys = Object.keys(monthOptionsMap).sort();

  const rawFilteredProjects = tabBaseProjects
    .filter(p => {
      if (currentTabMonthFilter) {
        const startStr = p.start || '';
        const dueStr = p.due || '';
        const matchesStart = startStr.slice(0, 7) === currentTabMonthFilter;
        const matchesDue = dueStr.slice(0, 7) === currentTabMonthFilter;
        const filterStart = `${currentTabMonthFilter}-01`;
        const filterEnd = `${currentTabMonthFilter}-31`;
        const spansFilter = Boolean(startStr && dueStr && startStr <= filterEnd && dueStr >= filterStart);
        if (!matchesStart && !matchesDue && !spansFilter) return false;
      }
      return true;
    })
    .filter(p => {
      if (!projectSearchQuery.trim()) return true;
      const q = projectSearchQuery.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.client.toLowerCase().includes(q) ||
        (p.customer && p.customer.toLowerCase().includes(q)) ||
        (p.gaNumber && p.gaNumber.toLowerCase().includes(q))
      );
    });

  const filteredProjects = [...rawFilteredProjects].sort((a, b) => {
    if (projectSortBy === 'risk') {
      const riskA = calcProjectRiskScore(a, {
        timesheets: scopedTimesheetsForPage,
        inspections,
        problemReports,
        materialProcessing: a.materialProcessing
      });
      const riskB = calcProjectRiskScore(b, {
        timesheets: scopedTimesheetsForPage,
        inspections,
        problemReports,
        materialProcessing: b.materialProcessing
      });
      if (riskB.score !== riskA.score) return riskB.score - riskA.score;
      return (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31');
    }
    if (projectSortBy === 'deadline') {
      return (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31');
    }
    if (projectSortBy === 'priority') {
      const priorityWeight = { high: 3, medium: 2, low: 1 };
      const weightA = priorityWeight[a.priority as keyof typeof priorityWeight] || 2;
      const weightB = priorityWeight[b.priority as keyof typeof priorityWeight] || 2;
      if (weightA !== weightB) return weightB - weightA;
      return (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31');
    }
    if (projectSortBy === 'alphabetical') {
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    }
    return 0;
  });

  const areAllFilteredSelected = filteredProjects.length > 0 && filteredProjects.every(p => selectedProjectIds.includes(p.id));
  const showSelectionColumn = can('deleteProject') && (selectionMode || selectedProjectIds.length > 0);

  const handleToggleSelectAll = () => {
    if (areAllFilteredSelected) {
      const filteredSet = new Set(filteredProjects.map(p => p.id));
      setSelectedProjectIds(prev => prev.filter(id => !filteredSet.has(id)));
    } else {
      const newIds = new Set([...selectedProjectIds, ...filteredProjects.map(p => p.id)]);
      setSelectedProjectIds(Array.from(newIds));
    }
  };

  // Compact summary metrics for the active scope
  const todayIso = getLocalDateStr();
  const scopeCount = tabBaseProjects.length;
  let overdueCount = 0;
  let totalPctSum = 0;
  let totalBudgetHours = 0;
  let totalUsedHours = 0;

  tabBaseProjects.forEach(p => {
    totalPctSum += calcPct(p);
    if (p.due && p.due < todayIso && p.status !== 'completed') {
      overdueCount++;
    }
    if (p.budgetHours) {
      totalBudgetHours += p.budgetHours;
    }
    totalUsedHours += getManHoursForWorkOrder(p.client, scopedTimesheetsForPage);
  });
  const avgProgress = scopeCount > 0 ? Math.round(totalPctSum / scopeCount) : 0;

  const formatLoc = (loc?: string) => {
    if (loc === 'workshop1') return 'W1';
    if (loc === 'workshop2') return 'W2';
    return loc || '';
  };

  const renderSegmentedTabs = () => (
    <div className="flex flex-wrap items-center gap-1 bg-base-surface border border-base-border p-1 rounded-xl">
      <button
        type="button"
        onClick={() => handleSetFilterTab('current')}
        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
          projectFilterTab === 'current'
            ? 'bg-base-accent text-white shadow-xs'
            : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
        }`}
      >
        <span>Current</span>
        <span className={`font-mono tabular-nums text-[11px] ${projectFilterTab === 'current' ? 'text-white/85' : 'text-base-muted'}`}>
          {countCurrent}
        </span>
      </button>

      <button
        type="button"
        onClick={() => handleSetFilterTab('completed')}
        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
          projectFilterTab === 'completed'
            ? 'bg-base-accent text-white shadow-xs'
            : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
        }`}
      >
        <span>Completed</span>
        <span className={`font-mono tabular-nums text-[11px] ${projectFilterTab === 'completed' ? 'text-white/85' : 'text-base-muted'}`}>
          {countCompleted}
        </span>
      </button>

      {dynamicCategories.map((cat: any) => {
        const catStr = typeof cat === 'string' ? cat : (cat.label || cat.key || String(cat));
        const catKey = typeof cat === 'string' ? cat : (cat.key || catStr);
        const catCount = projects.filter(p => p.category === catKey && p.status !== 'completed' && !p.isArchived).length;
        const active = projectFilterTab === catKey;
        return (
          <button
            type="button"
            key={catKey}
            onClick={() => handleSetFilterTab(catKey)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
              active
                ? 'bg-base-accent text-white shadow-xs'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
            }`}
          >
            <span>{catStr}</span>
            <span className={`font-mono tabular-nums text-[11px] ${active ? 'text-white/85' : 'text-base-muted'}`}>
              {catCount}
            </span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={() => handleSetFilterTab('archive')}
        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
          projectFilterTab === 'archive'
            ? 'bg-base-accent text-white shadow-xs'
            : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
        }`}
      >
        <span>Archive</span>
        <span className={`font-mono tabular-nums text-[11px] ${projectFilterTab === 'archive' ? 'text-white/85' : 'text-base-muted'}`}>
          {countArchive}
        </span>
      </button>
    </div>
  );

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Row 1: Tabs + Quiet Inline Summary Strip */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {renderSegmentedTabs()}

        <div className="flex flex-wrap items-center bg-base-surface border border-base-border rounded-xl px-4 py-2 gap-x-5 gap-y-1.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-base-muted">Projects</span>
            <span className="font-mono tabular-nums font-bold text-base-text">{scopeCount}</span>
          </div>
          <span className="hidden sm:inline h-3.5 w-px bg-base-border" aria-hidden="true" />
          <div className="flex items-center gap-2">
            <span className="text-base-muted">Avg. Progress</span>
            <span className="font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">{avgProgress}%</span>
          </div>
          {projectFilterTab !== 'completed' && projectFilterTab !== 'archive' && (
            <>
              <span className="hidden sm:inline h-3.5 w-px bg-base-border" aria-hidden="true" />
              <div className="flex items-center gap-2">
                <span className="text-base-muted">Overdue</span>
                <span className={`font-mono tabular-nums font-bold ${overdueCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-base-text'}`}>
                  {overdueCount}
                </span>
              </div>
            </>
          )}
          <span className="hidden sm:inline h-3.5 w-px bg-base-border" aria-hidden="true" />
          <div className="flex items-center gap-2">
            <span className="text-base-muted">Hours</span>
            <span className="font-mono tabular-nums font-bold text-base-text">
              {Math.round(totalUsedHours)}h
              {totalBudgetHours > 0 ? <span className="text-base-muted font-normal"> / {Math.round(totalBudgetHours)}h</span> : null}
            </span>
          </div>
        </div>
      </div>

      {/* Row 2: Unified Single-Line Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          {/* Search Input */}
          <div id="project-search-container" className="relative w-full sm:w-64 md:w-72">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-base-muted">
              <Search className="h-4 w-4" />
            </span>
            <input
              id="current-projects-search-input"
              type="text"
              value={projectSearchQuery}
              onChange={(e) => setProjectSearchQuery(e.target.value)}
              placeholder="Search project, WO, customer..."
              className="w-full pl-9 pr-8 py-2 bg-base-surface border border-base-border rounded-xl text-sm select-text focus:border-base-accent outline-none text-base-text placeholder:text-base-muted/70 transition-colors"
            />
            {projectSearchQuery && (
              <button
                type="button"
                id="current-projects-clear-search-btn"
                onClick={() => setProjectSearchQuery('')}
                className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-base-muted hover:text-base-text cursor-pointer"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Month Filter */}
          <select
            id="current-projects-month-select"
            value={currentTabMonthFilter}
            onChange={(e) => setCurrentTabMonthFilter(e.target.value)}
            className="px-3 py-2 bg-base-surface border border-base-border rounded-xl text-xs font-medium cursor-pointer outline-none focus:border-base-accent text-base-text hover:border-base-border2 transition-colors"
            title="Filter projects by month"
          >
            <option value="">All Months</option>
            {sortedMonthFilterKeys.map(k => (
              <option key={k} value={k}>
                {monthOptionsMap[k]}
              </option>
            ))}
          </select>

          {/* Sort Filter */}
          <select
            id="current-projects-sort-select"
            value={projectSortBy}
            onChange={(e: any) => handleSetSortBy(e.target.value)}
            className="px-3 py-2 bg-base-surface border border-base-border rounded-xl text-xs font-medium cursor-pointer outline-none focus:border-base-accent text-base-text hover:border-base-border2 transition-colors"
            title="Sort projects by"
          >
            <option value="deadline">Sort: Deadline</option>
            <option value="risk">Sort: Risk Score</option>
            <option value="priority">Sort: Priority</option>
            <option value="alphabetical">Sort: Name (A–Z)</option>
          </select>
        </div>

        {/* Right Controls: View Switcher + Secondary Menu + Primary CTA */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="flex items-center bg-base-surface border border-base-border rounded-xl p-1 select-none">
            <button
              type="button"
              onClick={() => handleSetViewMode('list')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                viewMode === 'list'
                  ? 'bg-base-surface2 text-base-text border border-base-border'
                  : 'text-base-muted hover:text-base-text border border-transparent'
              }`}
              title="Table List View"
            >
              <List className="h-3.5 w-3.5" />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('radial')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                viewMode === 'radial'
                  ? 'bg-base-surface2 text-base-text border border-base-border'
                  : 'text-base-muted hover:text-base-text border border-transparent'
              }`}
              title="Progress Cards View"
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('cost')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                viewMode === 'cost'
                  ? 'bg-base-surface2 text-base-text border border-base-border'
                  : 'text-base-muted hover:text-base-text border border-transparent'
              }`}
              title="Job Order Cost Sheet"
            >
              <DollarSign className="h-3.5 w-3.5" />
              <span>Cost</span>
            </button>
          </div>

          {projectFilterTab === 'archive' && (
            <button
              type="button"
              onClick={() => setColdStorageOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-base-surface hover:bg-base-surface2 border border-base-border rounded-xl text-xs font-semibold text-base-text transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Archive className="h-3.5 w-3.5 text-base-muted" />
              <span>Cold Storage</span>
            </button>
          )}

          {/* Hidden Excel Upload Input */}
          <input
            type="file"
            id="project-excel-input-file"
            accept=".xlsx,.xls"
            onChange={handleFileChange}
            className="hidden"
          />

          {/* Secondary Actions Overflow Menu */}
          {(can('addProject') || can('deleteProject') || can('exportData')) && (
            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setToolbarMenuOpen(prev => !prev)}
                className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                  selectionMode
                    ? 'bg-base-accent/10 border-base-accent/40 text-base-accent'
                    : 'bg-base-surface hover:bg-base-surface2 border-base-border text-base-muted hover:text-base-text'
                }`}
                title="More project actions"
                aria-label="More project actions"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {toolbarMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 bg-base-surface border border-base-border2 rounded-xl shadow-modal py-1.5 z-40">
                  {can('exportData') && (
                    <button
                      type="button"
                      onClick={() => {
                        setToolbarMenuOpen(false);
                        exportProjectsCSV(projects, timesheets, wireLogs, consumptionLogs);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-base-accent" />
                      <span>Export Projects CSV</span>
                    </button>
                  )}
                  {can('addProject') && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setToolbarMenuOpen(false);
                          triggerExcelUpload();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Import from Excel</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setToolbarMenuOpen(false);
                          handleDownloadTemplate();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 text-base-muted" />
                        <span>Download Excel Template</span>
                      </button>
                    </>
                  )}
                  {can('deleteProject') && filteredProjects.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setToolbarMenuOpen(false);
                        if (selectionMode) {
                          handleClearSelection();
                        } else {
                          setSelectionMode(true);
                        }
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-base-muted" />
                      <span>{selectionMode ? 'Exit Multi-Select' : 'Select Multiple'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Single Primary CTA */}
          {can('addProject') && projectFilterTab !== 'archive' && projectFilterTab !== 'completed' && (
            <button
              type="button"
              onClick={openAddProject}
              className="px-4 py-2 bg-base-accent hover:bg-base-accent2 text-white rounded-xl text-xs font-semibold cursor-pointer transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>New Project</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {viewMode === 'cost' ? (
        <ProjectCostSheetView
          projects={filteredProjects}
          timesheets={timesheets || scopedTimesheetsForPage}
          wireLogs={wireLogs || []}
          consumptionLogs={consumptionLogs || []}
          employees={useAppStore.getState().employees}
          materials={useAppStore.getState().materials}
          onOpenSpotlight={(pid) => {
            if (setSpotlightProjectId && setSpotlightOpen) {
              setSpotlightProjectId(pid);
              setSpotlightOpen(true);
            }
          }}
          onUpdateProject={onUpdateProject}
        />
      ) : filteredProjects.length === 0 ? (
        <div className="py-14 px-6 text-center bg-base-surface border border-base-border rounded-xl space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-base-surface2 border border-base-border flex items-center justify-center text-base-muted">
            {tabBaseProjects.length === 0 ? <FolderOpen className="w-5 h-5" /> : <Search className="w-5 h-5" />}
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-semibold text-base-text">
              {tabBaseProjects.length === 0 ? 'No projects in this view' : 'No matching projects'}
            </h3>
            <p className="text-xs text-base-muted leading-relaxed">
              {tabBaseProjects.length === 0
                ? 'Create a project or import a schedule workbook to start tracking tasks and man-hours.'
                : 'No projects match your current search or month filter.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 justify-center pt-1">
            {tabBaseProjects.length === 0 ? (
              can('addProject') && projectFilterTab !== 'completed' && projectFilterTab !== 'archive' && (
                <>
                  <button
                    type="button"
                    onClick={openAddProject}
                    className="px-4 py-2 bg-base-accent hover:bg-base-accent2 text-white rounded-xl text-xs font-semibold cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Project</span>
                  </button>
                  <button
                    type="button"
                    onClick={triggerExcelUpload}
                    className="px-4 py-2 bg-base-surface2 hover:bg-base-surface3 border border-base-border text-base-text rounded-xl text-xs font-semibold cursor-pointer transition-colors flex items-center gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import Excel</span>
                  </button>
                </>
              )
            ) : (
              <>
                {projectSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setProjectSearchQuery('')}
                    className="px-3.5 py-2 bg-base-surface2 border border-base-border text-xs rounded-xl text-base-text hover:bg-base-surface3 cursor-pointer font-medium transition-colors"
                  >
                    Clear search
                  </button>
                )}
                {currentTabMonthFilter && (
                  <button
                    type="button"
                    onClick={() => setCurrentTabMonthFilter('')}
                    className="px-3.5 py-2 bg-base-surface2 border border-base-border text-xs rounded-xl text-base-text hover:bg-base-surface3 cursor-pointer font-medium transition-colors"
                  >
                    Show all months
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ) : viewMode === 'radial' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredProjects.map(p => {
            const pct = calcPct(p);
            const taskCounts = calcTaskCounts(p);
            const isOverdue = Boolean(p.due && p.due < todayIso && p.status !== 'completed');
            const gaugeColor = pct >= 100
              ? '#16a34a'
              : isOverdue
              ? '#dc2626'
              : p.status === 'active'
              ? '#2563eb'
              : '#d97706';

            const risk = (p.status !== 'completed' && !p.isArchived)
              ? calcProjectRiskScore(p, {
                  timesheets: scopedTimesheetsForPage,
                  inspections,
                  problemReports,
                  materialProcessing: p.materialProcessing,
                })
              : null;

            return (
              <div
                key={p.id}
                onClick={() => {
                  setSpotlightProjectId(p.id);
                  setSpotlightOpen(true);
                }}
                className={`bg-base-surface hover:bg-base-surface2/50 border p-4 rounded-xl transition-colors cursor-pointer group flex flex-col justify-between text-left relative space-y-3 ${
                  selectedProjectIds.includes(p.id)
                    ? 'border-base-accent bg-base-accent/5'
                    : 'border-base-border hover:border-base-border2'
                }`}
              >
                {/* Quiet Top Line: WO · Location + Status */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0 text-base-muted">
                    {showSelectionColumn && (
                      <input
                        type="checkbox"
                        checked={selectedProjectIds.includes(p.id)}
                        onChange={(e) => handleToggleSelectProject(p.id, e as any)}
                        onClick={(e) => e.stopPropagation()}
                        className="w-3.5 h-3.5 rounded border-base-border text-base-accent cursor-pointer accent-base-accent shrink-0 mr-1"
                        aria-label={`Select ${p.name}`}
                      />
                    )}
                    <span className="font-mono font-semibold text-base-text truncate">
                      {p.client || 'No WO'}
                    </span>
                    {formatLoc(p.location) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatLoc(p.location)}</span>
                      </>
                    )}
                  </div>
                  <span className={`font-medium capitalize shrink-0 ${
                    p.status === 'completed'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isOverdue
                        ? 'text-red-600 dark:text-red-400'
                        : p.status === 'on-hold'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-base-muted'
                  }`}>
                    {isOverdue ? 'Overdue' : p.status}
                  </span>
                </div>

                {/* Project Title */}
                <h4 className="font-semibold text-sm text-base-text group-hover:text-base-accent transition-colors line-clamp-2 leading-snug min-h-[2.5rem]" title={p.name}>
                  {highlightText(p.name, projectSearchQuery)}
                </h4>

                {/* Radial Gauge */}
                <div className="relative w-32 h-32 flex items-center justify-center mx-auto" style={{ width: 128, height: 128 }}>
                  <ResponsiveContainer width="100%" height="100%" minWidth={128} minHeight={128}>
                    <RadialBarChart
                      cx="50%"
                      cy="50%"
                      innerRadius="74%"
                      outerRadius="100%"
                      barSize={10}
                      data={[{ name: p.name, value: pct, fill: gaugeColor }]}
                      startAngle={90}
                      endAngle={-270}
                    >
                      <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
                      <RadialBar
                        background={{ fill: 'var(--border)', opacity: 0.35 }}
                        dataKey="value"
                        cornerRadius={6}
                      />
                    </RadialBarChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="font-mono tabular-nums font-bold text-2xl text-base-text">
                      {pct}%
                    </span>
                    <span className="text-[11px] text-base-muted">
                      {taskCounts.done}/{taskCounts.total} tasks
                    </span>
                  </div>
                </div>

                {/* Quiet Footer Metadata */}
                <div className="pt-2.5 border-t border-base-border flex items-center justify-between gap-2 text-xs text-base-muted">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className={`font-mono tabular-nums ${isOverdue ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`}>
                      {p.due ? `Due ${p.due}` : 'No due date'}
                    </span>
                    {risk && risk.score >= 40 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${risk.score >= 70 ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}
                          title={risk.reasons.join('\n')}
                        >
                          Risk {risk.score}
                        </span>
                      </>
                    )}
                  </div>

                  {can('editProject') && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditProjectForm(p.id);
                      }}
                      className="text-base-muted hover:text-base-text p-1 rounded-md hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
                      title="Edit Project"
                      aria-label={`Edit ${p.name}`}
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Clean 6-Column Data Table */
        <div className="overflow-x-auto rounded-xl border border-base-border bg-base-surface">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-base-surface2/70 text-base-muted font-semibold border-b border-base-border text-xs">
                {showSelectionColumn && (
                  <th className="w-10 px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={areAllFilteredSelected}
                      onChange={handleToggleSelectAll}
                      className="w-4 h-4 rounded border-base-border text-base-accent cursor-pointer accent-base-accent"
                      title={areAllFilteredSelected ? 'Deselect all' : 'Select all projects in table'}
                    />
                  </th>
                )}
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Schedule</th>
                <th className="px-4 py-3">Health</th>
                <th className="px-4 py-3 text-right">Hours</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3 text-right w-28">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-base-border text-base-text text-sm">
              {filteredProjects.map(p => {
                const pct = calcPct(p);
                const cp = getProjectCriticalPath(p, projects);
                const isOverdue = Boolean(p.due && p.due < todayIso && p.status !== 'completed');
                const usedHours = getManHoursForWorkOrder(p.client, scopedTimesheetsForPage);
                const hasBudget = p.budgetHours !== undefined && p.budgetHours > 0;
                const isOverBudget = hasBudget && usedHours >= p.budgetHours!;
                const totalWire = (wireLogs || [])
                  .filter(wl => wl.projectId === p.id)
                  .reduce((sum, wl) => sum + wl.amountKg, 0);

                const risk = (p.status !== 'completed' && !p.isArchived)
                  ? calcProjectRiskScore(p, {
                      timesheets: scopedTimesheetsForPage,
                      inspections,
                      problemReports,
                      materialProcessing: p.materialProcessing,
                    })
                  : null;

                const isMenuOpen = openRowMenuId === p.id;
                const locLabel = formatLoc(p.location);

                // Single concise health label + hover tooltip
                let healthLabel = 'On Track';
                let healthClass = 'text-emerald-600 dark:text-emerald-400';
                const healthTooltipLines: string[] = [];

                if (p.status === 'completed') {
                  healthLabel = 'Completed';
                  healthClass = 'text-emerald-600 dark:text-emerald-400';
                } else if (p.isArchived) {
                  healthLabel = 'Archived';
                  healthClass = 'text-base-muted';
                } else {
                  if (cp.isCritical) {
                    healthLabel = 'Critical';
                    healthClass = 'text-red-600 dark:text-red-400 font-semibold';
                    healthTooltipLines.push(...cp.issues);
                  } else if (risk && risk.score >= 70) {
                    healthLabel = `High Risk (${risk.score})`;
                    healthClass = 'text-red-600 dark:text-red-400 font-semibold';
                  } else if (risk && risk.score >= 40) {
                    healthLabel = `Watch (${risk.score})`;
                    healthClass = 'text-amber-600 dark:text-amber-400 font-medium';
                  } else if (p.status === 'on-hold') {
                    healthLabel = 'On Hold';
                    healthClass = 'text-amber-600 dark:text-amber-400 font-medium';
                  }
                  if (risk && risk.reasons.length > 0) {
                    healthTooltipLines.push(...risk.reasons);
                  }
                }

                return (
                  <tr
                    key={p.id}
                    onClick={() => {
                      setSpotlightProjectId(p.id);
                      setSpotlightOpen(true);
                    }}
                    className={`hover:bg-base-surface2/60 transition-colors cursor-pointer ${
                      selectedProjectIds.includes(p.id) ? 'bg-base-accent/5' : ''
                    }`}
                  >
                    {showSelectionColumn && (
                      <td className="w-10 px-3 py-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedProjectIds.includes(p.id)}
                          onChange={(e) => handleToggleSelectProject(p.id, e as any)}
                          className="w-4 h-4 rounded border-base-border text-base-accent cursor-pointer accent-base-accent"
                          aria-label={`Select ${p.name}`}
                        />
                      </td>
                    )}

                    {/* 1. Project: Name + clean inline WO · Customer · Location */}
                    <td className="px-4 py-3.5 max-w-[300px]">
                      <div className="font-semibold text-base-text truncate leading-snug">
                        {highlightText(p.name, projectSearchQuery)}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-base-muted truncate mt-0.5">
                        <span className="font-mono text-base-blue font-medium">
                          {highlightText(p.client || 'No WO', projectSearchQuery)}
                        </span>
                        {p.customer && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{highlightText(p.customer, projectSearchQuery)}</span>
                          </>
                        )}
                        {locLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{locLabel}</span>
                          </>
                        )}
                      </div>
                    </td>

                    {/* 2. Schedule: Start → Due + quiet target month */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className={`font-mono tabular-nums text-xs ${isOverdue ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-base-text'}`}>
                        {p.start || '—'} → {p.due || '—'}
                      </div>
                      {(p.targetMonth || isOverdue) && (
                        <div className="flex items-center gap-1.5 text-[11px] text-base-muted mt-0.5">
                          {isOverdue && <span className="text-red-600 dark:text-red-400 font-medium">Overdue</span>}
                          {isOverdue && p.targetMonth && <span aria-hidden="true">·</span>}
                          {p.targetMonth && <span>Target {p.targetMonth}</span>}
                        </div>
                      )}
                    </td>

                    {/* 3. Health: Single clean status + optional priority subline */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div
                        className={`text-xs ${healthClass} ${healthTooltipLines.length ? 'cursor-help' : ''}`}
                        title={healthTooltipLines.length ? healthTooltipLines.map(l => `• ${l}`).join('\n') : undefined}
                      >
                        {healthLabel}
                      </div>
                      {p.priority === 'high' && p.status !== 'completed' && !p.isArchived && (
                        <div className="text-[11px] text-base-muted mt-0.5">
                          High priority
                        </div>
                      )}
                    </td>

                    {/* 4. Hours: Right-aligned tabular numerals (+ wire if logged) */}
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className={`font-mono tabular-nums text-xs font-semibold ${
                        isOverBudget ? 'text-red-600 dark:text-red-400' : 'text-base-text'
                      }`}>
                        {fmtHrs(usedHours)}h
                        {hasBudget ? <span className="text-base-muted font-normal"> / {p.budgetHours}h</span> : null}
                      </div>
                      {totalWire > 0 && (
                        <div className="font-mono tabular-nums text-[11px] text-base-muted mt-0.5">
                          {totalWire.toFixed(1)} kg wire
                        </div>
                      )}
                    </td>

                    {/* 5. Progress: Clean bar + % + assembly count */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="w-32 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono tabular-nums font-semibold text-base-text">{pct}%</span>
                          <span className="text-[11px] text-base-muted tabular-nums">
                            {p.assemblies ? p.assemblies.length : 0} assy
                          </span>
                        </div>
                        <div className="h-1.5 bg-base-surface3 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              pct >= 100 ? 'bg-emerald-500' : isOverdue ? 'bg-red-500' : 'bg-base-accent'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* 6. Actions: Clean quick action + overflow menu */}
                    <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1 relative">
                        {p.isArchived ? (
                          <button
                            type="button"
                            onClick={() => unarchiveProject(p.id)}
                            className="px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors cursor-pointer"
                            title="Restore to Completed"
                          >
                            Restore
                          </button>
                        ) : can('addAssembly') && p.status !== 'completed' ? (
                          <button
                            type="button"
                            onClick={() => openAssemblyAddForm(p.id)}
                            className="px-2 py-1 text-xs font-medium text-base-muted hover:text-base-text hover:bg-base-surface2 rounded-lg transition-colors cursor-pointer"
                            title="Add assembly"
                          >
                            + Assy
                          </button>
                        ) : p.status === 'completed' ? (
                          <button
                            type="button"
                            onClick={() => downloadProjectPDF(p, timesheets, wireLogs, consumptionLogs, orgSettings)}
                            className="px-2 py-1 text-xs font-medium text-base-muted hover:text-base-text hover:bg-base-surface2 rounded-lg transition-colors cursor-pointer"
                            title="Download completion PDF"
                          >
                            PDF
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => setOpenRowMenuId(isMenuOpen ? null : p.id)}
                          className="p-1.5 text-base-muted hover:text-base-text hover:bg-base-surface2 rounded-lg transition-colors cursor-pointer"
                          title="Row actions"
                          aria-label={`Actions for ${p.name}`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <div className="absolute right-0 top-full mt-1 w-48 bg-base-surface border border-base-border2 rounded-xl shadow-modal py-1.5 z-50 text-left">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                setSpotlightProjectId(p.id);
                                setSpotlightOpen(true);
                              }}
                              className="w-full px-3.5 py-2 text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 text-base-muted" />
                              <span>View Details</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                setQrModalProject(p);
                              }}
                              className="w-full px-3.5 py-2 text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                            >
                              <QrCode className="w-3.5 h-3.5 text-base-muted" />
                              <span>Project QR Code</span>
                            </button>
                            {can('editProject') && !p.isArchived && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenRowMenuId(null);
                                  openEditProjectForm(p.id);
                                }}
                                className="w-full px-3.5 py-2 text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                              >
                                <Edit className="w-3.5 h-3.5 text-base-muted" />
                                <span>Edit Project</span>
                              </button>
                            )}
                            {p.status === 'completed' && !p.isArchived && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    downloadProjectPDF(p, timesheets, wireLogs, consumptionLogs, orgSettings);
                                  }}
                                  className="w-full px-3.5 py-2 text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                                >
                                  <Download className="w-3.5 h-3.5 text-base-muted" />
                                  <span>Download PDF Report</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    archiveProject(p.id);
                                  }}
                                  className="w-full px-3.5 py-2 text-xs font-medium text-base-text hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                                >
                                  <Archive className="w-3.5 h-3.5 text-base-muted" />
                                  <span>Archive Project</span>
                                </button>
                              </>
                            )}
                            {p.isArchived && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenRowMenuId(null);
                                  unarchiveProject(p.id);
                                }}
                                className="w-full px-3.5 py-2 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-base-surface2 flex items-center gap-2.5 cursor-pointer transition-colors"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restore Project</span>
                              </button>
                            )}
                            {can('deleteProject') && deleteProjectDetails && (
                              <>
                                <div className="my-1 border-t border-base-border" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    deleteProjectDetails(p.id);
                                  }}
                                  className="w-full px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 flex items-center gap-2.5 cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete Project</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ColdStorageArchiveModal
        isOpen={coldStorageOpen}
        onClose={() => setColdStorageOpen(false)}
        archivedProjects={projects.filter(p => p.isArchived === true)}
        onRestoreProject={async (id) => { unarchiveProject(id); }}
        currentUser={currentUser}
      />

      <ProjectQrModal
        isOpen={!!qrModalProject}
        onClose={() => setQrModalProject(null)}
        project={qrModalProject}
      />

      {renderFloatingBulkBar(filteredProjects.length, handleToggleSelectAll, areAllFilteredSelected)}
    </div>
  );
}

export default ProjectsPage;
