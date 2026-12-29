import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Project,
  User,
  MaterialProcessing,
  MaterialItem,
  BomTemplate,
  ProcessingStageKey,
  ProcessingStage,
  ProcessingStatus,
  PROCESSING_STAGES,
  MasterDataEntry,
  Assembly,
  OrgSettings
} from '../types';
import { MasterDataAutocomplete } from './MasterDataAutocomplete';
import { ProjectSearchSelector } from './ProjectSearchSelector';
import { CopyBomModal } from './CopyBomModal';
import { MaterialProcessingKiosk } from './MaterialProcessingKiosk';
import { MaterialAnalyticsView } from './MaterialAnalyticsView';
import { can } from '../utils/permissions';
import { computeBomProjectSyncDiff } from '../utils/materialPipelineUtils';
import { useUIStore } from '../store';
import { showToast } from './Toast';
import {
  Plus,
  Search,
  FileSpreadsheet,
  Layers,
  ChevronRight,
  ChevronDown,
  Calendar,
  User as UserIcon,
  Trash2,
  X,
  Sliders,
  CheckCircle,
  Link2,
  Folder,
  FileText,
  Clipboard,
  Scan,
  BarChart3,
  RefreshCw,
  Warehouse
} from 'lucide-react';

interface MaterialProcessingViewProps {
  projects: Project[];
  bomTemplates?: BomTemplate[];
  materials?: MaterialItem[];
  currentUser: User;
  onAdd: (projectId: string, item: Omit<MaterialProcessing, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateStage: (projectId: string, mpId: string, stage: ProcessingStageKey, data: Partial<ProcessingStage>) => void;
  onDelete: (projectId: string, id: string) => void;
  onDeleteAll?: (targetProjectId?: string, itemIdsToDelete?: string[]) => void;
  onSyncBomToProject?: (
    projectId: string,
    bomTemplateId: string,
    stockingMode?: 'warehouse' | 'wip_only'
  ) => Promise<{ added: number; updated: number }>;
  setDeleteConfirm?: (state: any) => void;
  masterDataEntries: MasterDataEntry[];
  onEnsureMasterData: (category: 'material' | 'partNo' | 'client' | 'subAssembly', value: string, gaNumber?: string) => Promise<void>;
  onCopyStructure: (targetProjectId: string, newAssemblies: Assembly[]) => Promise<void>;
  initialProjectId?: string;
  orgSettings?: OrgSettings;
  prefs?: {
    matProcessingViewMode?: string;
  };
  onSetPref?: (key: string, value: any) => void;
  initialSubTab?: 'stages' | 'kiosk' | 'variance';
}

const normalizeMonth = (m: string | undefined): string => {
  if (!m) return '';
  const trimmed = m.trim();
  if (!trimmed) return '';

  // Case 1: YYYY-MM or YYYY-MM-DD
  const ymdRegex = /^(\d{4})[-/](\d{1,2})([-/]\d{1,2})?$/;
  const match = trimmed.match(ymdRegex);
  if (match) {
    const year = match[1];
    const month = match[2].padStart(2, '0');
    return `${year}-${month}`;
  }

  // Case 2: "Month YYYY" or "Month-YY" or similar
  const date = new Date(trimmed);
  if (!isNaN(date.getTime())) {
    const y = date.getFullYear();
    const monthNum = String(date.getMonth() + 1).padStart(2, '0');
    return `${y}-${monthNum}`;
  }

  // Fallback map for month names
  const monthsMap: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
    january: '01', february: '02', march: '03', april: '04', june: '06',
    july: '07', august: '08', september: '09', october: '10', november: '11', december: '12'
  };

  const parts = trimmed.toLowerCase().split(/[-/,\s]+/).filter(Boolean);
  let parsedMonth = '';
  let parsedYear = '';

  for (const part of parts) {
    if (monthsMap[part]) {
      parsedMonth = monthsMap[part];
    } else if (/^\d{4}$/.test(part)) {
      parsedYear = part;
    } else if (/^\d{2}$/.test(part)) {
      const num = Number(part);
      if (num >= 20 && num <= 99) {
        parsedYear = `20${part}`;
      } else {
        parsedYear = `20${part.padStart(2, '0')}`;
      }
    }
  }

  if (parsedYear && parsedMonth) {
    return `${parsedYear}-${parsedMonth}`;
  }

  return trimmed;
};

export default function MaterialProcessingView({
  projects = [],
  bomTemplates = [],
  materials = [],
  currentUser,
  onAdd,
  onUpdateStage,
  onDelete,
  onDeleteAll,
  onSyncBomToProject,
  setDeleteConfirm,
  masterDataEntries = [],
  onEnsureMasterData,
  onCopyStructure,
  initialProjectId,
  orgSettings,
  prefs,
  onSetPref,
  initialSubTab
}: MaterialProcessingViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<'stages' | 'kiosk' | 'variance'>(initialSubTab || 'stages');

  React.useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const configuredStages = useMemo(() => {
    if (orgSettings?.processingStages && orgSettings.processingStages.length > 0) {
      return orgSettings.processingStages;
    }
    return [
      { key: 'nesting', label: 'Nesting', color: 'var(--green)', order: 1 },
      { key: 'cnc', label: 'CNC', color: 'var(--accent)', order: 2 },
      { key: 'bending', label: 'Bending', color: 'var(--blue)', order: 3 },
      { key: 'machining', label: 'Machining', color: '#8b5cf6', order: 4 },
    ];
  }, [orgSettings]);

  const stageKeys = useMemo(() => configuredStages.map(s => s.key), [configuredStages]);

  const getStageDisplay = (key: string) => {
    const found = configuredStages.find(s => s.key === key);
    if (found) return { key, label: found.label, color: found.color, icon: '⚙️' };
    const fallback = PROCESSING_STAGES[key as keyof typeof PROCESSING_STAGES];
    if (fallback) return { key, label: fallback.label, color: fallback.color, icon: fallback.icon };
    return { key, label: key.toUpperCase(), color: 'var(--muted)', icon: '📋' };
  };

  const gaNumberLabel = orgSettings?.terminology?.gaNumberLabel || 'GA Number';
  const pageTitleLabel = orgSettings?.terminology?.materialProcessingLabel || 'Material Processing';

  // Add Form cutting list states
  const [formLengthMm, setFormLengthMm] = useState('');
  const [formWidthMm, setFormWidthMm] = useState('');
  const [formGrade, setFormGrade] = useState('');
  const [formMassKg, setFormMassKg] = useState('');

  // Paste cutting list bulk import states
  const [pasteImportOpen, setPasteImportOpen] = useState(false);
  const [pasteRawText, setPasteRawText] = useState('');
  const [pasteParsedRows, setPasteParsedRows] = useState<Array<{
    partNo: string;
    description: string;
    lengthMm: number | undefined;
    widthMm: number | undefined;
    grade: string;
    material: string;
    massKg: number | undefined;
    qty: number;
    error?: string;
  }>>([]);
  const [pasteTargetProjectId, setPasteTargetProjectId] = useState('');

  // Derive materialProcessings from projects nested array
  const materialProcessings = useMemo(() => {
    return projects.flatMap(p => p.materialProcessing || []);
  }, [projects]);
  // View mode for grouped cards vs spreadsheet table
  const [viewMode, setViewMode] = useState<'card' | 'table'>(() => {
    if (prefs?.matProcessingViewMode === 'card' || prefs?.matProcessingViewMode === 'table') {
      return prefs.matProcessingViewMode;
    }
    const saved = localStorage.getItem('matProcessingViewMode');
    return (saved === 'card' || saved === 'table') ? saved : 'table';
  });

  const handleSetViewMode = (mode: 'card' | 'table') => {
    setViewMode(mode);
    if (onSetPref) onSetPref('matProcessingViewMode', mode);
    else localStorage.setItem('matProcessingViewMode', mode);
  };

  React.useEffect(() => {
    if (prefs?.matProcessingViewMode === 'card' || prefs?.matProcessingViewMode === 'table') {
      setViewMode(prefs.matProcessingViewMode);
    }
  }, [prefs?.matProcessingViewMode]);

  const pendingDeepLink = useUIStore((s) => s.pendingDeepLink);
  const clearDeepLink = useUIStore((s) => s.clearDeepLink);

  // Search & Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState(initialProjectId || '');
  const [selectedMonthFilter, setSelectedMonthFilter] = useState<string>(''); // empty means "All Months"

  const hasAutoSelected = React.useRef(false);

  // Consume incoming contextual deep link cleanly (takes precedence over default auto-select)
  React.useEffect(() => {
    if (!pendingDeepLink || pendingDeepLink.tab !== 'matprocessing') return;
    hasAutoSelected.current = true;
    if (pendingDeepLink.subTab) {
      setActiveSubTab(pendingDeepLink.subTab);
    }
    if (pendingDeepLink.projectId) {
      setSelectedMonthFilter('');
      setSelectedProjectId(pendingDeepLink.projectId);
    }
    if (pendingDeepLink.searchQuery !== undefined) {
      setSearchQuery(pendingDeepLink.searchQuery);
    }
    clearDeepLink();
  }, [pendingDeepLink, clearDeepLink]);

  // Auto-select first active project on mount if none is specified
  React.useEffect(() => {
    if (!projects || projects.length === 0 || hasAutoSelected.current) return;
    
    if (initialProjectId) {
      setSelectedProjectId(initialProjectId);
      hasAutoSelected.current = true;
    } else {
      const activeProj = projects.find(p => p.status === 'active') || projects[0];
      if (activeProj) {
        setSelectedProjectId(activeProj.id);
        hasAutoSelected.current = true;
      }
    }
  }, [projects, initialProjectId]);

  // Sync pasteTargetProjectId with selectedProjectId when bulk import is opened
  React.useEffect(() => {
    if (pasteImportOpen) {
      setPasteTargetProjectId(selectedProjectId || projects[0]?.id || '');
    }
  }, [pasteImportOpen, selectedProjectId, projects]);

  // Extract unique target months from projects
  const uniqueTargetMonths = useMemo(() => {
    const months = projects
      .map(p => normalizeMonth(p.targetMonth))
      .filter((m): m is string => !!m);
    return Array.from(new Set(months)).sort();
  }, [projects]);

  // Filter projects for the dropdown selector depending on selected month
  const filteredProjectsForDropdown = useMemo(() => {
    if (!selectedMonthFilter) return projects;
    return projects.filter(p => normalizeMonth(p.targetMonth) === selectedMonthFilter);
  }, [projects, selectedMonthFilter]);

  // Expandable projects state for "By Project" tab
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [updatingStageInfo, setUpdatingStageInfo] = useState<{
    mp: MaterialProcessing;
    stageKey: ProcessingStageKey;
  } | null>(null);

  // Add Form state
  const [formProjectId, setFormProjectId] = useState('');
  const [formAssemblyId, setFormAssemblyId] = useState('');
  const [formMaterialName, setFormMaterialName] = useState('');
  const [formPartNo, setFormPartNo] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formThickness, setFormThickness] = useState('');
  const [formMaterialType, setFormMaterialType] = useState('SS304');
  const [formQty, setFormQty] = useState(1);
  const [formUnit, setFormUnit] = useState('pcs');
  const [formGaNumber, setFormGaNumber] = useState('');
  const [formRawMaterialId, setFormRawMaterialId] = useState('');
  const [formStockingMode, setFormStockingMode] = useState<'warehouse' | 'wip_only'>('warehouse');
  const [formActiveStages, setFormActiveStages] = useState<ProcessingStageKey[]>([
    'nesting',
    'cnc',
    'bending',
    'machining'
  ]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_progress' | 'completed' | 'stocked'>('all');
  const [isSyncingFromBom, setIsSyncingFromBom] = useState(false);

  // Stage Update Form state
  const [stagePct, setStagePct] = useState(0);
  const [stageStatus, setStageStatus] = useState<ProcessingStatus>('pending');
  const [stageStartDate, setStageStartDate] = useState('');
  const [stageDoneDate, setStageDoneDate] = useState('');
  const [stageOperator, setStageOperator] = useState('');
  const [stageNotes, setStageNotes] = useState('');

  // Authorization level helper
  const isReadOnly = useMemo(() => {
    return !can(currentUser, 'manageMatProcessing');
  }, [currentUser]);
  const canBulkDelete = !isReadOnly && currentUser?.role === 'admin';

  // Sub-Assembly filter & grouping states
  const [selectedSubAssyFilter, setSelectedSubAssyFilter] = useState<string>('');
  const [groupBySubAssy, setGroupBySubAssy] = useState<boolean>(true);
  const [collapsedSubAssies, setCollapsedSubAssies] = useState<Record<string, boolean>>({});

  const toggleCollapseSubAssy = (subAssy: string) => {
    setCollapsedSubAssies(prev => ({ ...prev, [subAssy]: !prev[subAssy] }));
  };

  // Available Sub-Assemblies list for dropdown filter
  const availableSubAssemblies = useMemo(() => {
    const set = new Set<string>();
    let hasGeneral = false;
    materialProcessings.forEach(mp => {
      if (selectedProjectId && mp.projectId !== selectedProjectId) return;
      if (mp.assemblyName && mp.assemblyName.trim()) {
        set.add(mp.assemblyName.trim());
      } else {
        hasGeneral = true;
      }
    });
    const list = Array.from(set).sort();
    if (hasGeneral) {
      list.unshift('General / Main Assembly');
    }
    return list;
  }, [materialProcessings, selectedProjectId]);

  const rawMaterialChoices = useMemo(() => {
    return (materials || []).filter(m => m.category === 'Other' && m.stockType !== 'processed_part');
  }, [materials]);

  // Filtered materials
  const filteredProcessings = useMemo(() => {
    return materialProcessings.filter(mp => {
      const q = (searchQuery || '').toLowerCase();
      const matchSearch =
        (mp.materialName || '').toLowerCase().includes(q) ||
        (mp.partNo || '').toLowerCase().includes(q) ||
        (mp.description || '').toLowerCase().includes(q) ||
        (mp.material || '').toLowerCase().includes(q) ||
        (mp.assemblyName || '').toLowerCase().includes(q) ||
        (mp.projectName || '').toLowerCase().includes(q) ||
        (mp.gaNumber || '').toLowerCase().includes(q) ||
        (mp.workOrder || '').toLowerCase().includes(q);
      
      const matchProject = selectedProjectId ? mp.projectId === selectedProjectId : true;
      const matchSubAssy = selectedSubAssyFilter
        ? (selectedSubAssyFilter === 'General / Main Assembly'
            ? (!mp.assemblyName || mp.assemblyName.trim() === '' || mp.assemblyName === 'General / Main Assembly')
            : mp.assemblyName === selectedSubAssyFilter)
        : true;
      
      let matchMonth = true;
      if (selectedMonthFilter) {
        const proj = projects.find(p => p.id === mp.projectId);
        matchMonth = proj ? normalizeMonth(proj.targetMonth) === selectedMonthFilter : false;
      }

      const isDone = mp.isCompleted || (mp.overallPct || 0) === 100;
      const matchStatus =
        statusFilter === 'all'
          ? true
          : statusFilter === 'pending'
          ? !isDone && (mp.overallPct || 0) === 0
          : statusFilter === 'in_progress'
          ? !isDone && (mp.overallPct || 0) > 0
          : statusFilter === 'completed'
          ? isDone
          : Boolean(mp.isStocked);
      
      return matchSearch && matchProject && matchSubAssy && matchMonth && matchStatus;
    });
  }, [materialProcessings, searchQuery, selectedProjectId, selectedSubAssyFilter, selectedMonthFilter, statusFilter, projects]);

  // Group processings by Sub-Assembly
  const groupedProcessings = useMemo(() => {
    const map: Record<string, MaterialProcessing[]> = {};
    filteredProcessings.forEach(mp => {
      const name = (typeof mp.assemblyName === 'string' && mp.assemblyName.trim()) ? mp.assemblyName.trim() : 'General / Main Assembly';
      if (!map[name]) map[name] = [];
      map[name].push(mp);
    });
    return map;
  }, [filteredProcessings]);

  // Selected items state for bulk deletion / selection
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);

  const handleToggleSelectAll = () => {
    if (selectedItemIds.length === filteredProcessings.length && filteredProcessings.length > 0) {
      setSelectedItemIds([]);
    } else {
      setSelectedItemIds(filteredProcessings.map(item => item.id));
    }
  };

  const handleToggleSelectItem = (id: string) => {
    setSelectedItemIds(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const handleDeleteAll = () => {
    if (isReadOnly) return;

    const currentProjectObj = selectedProjectId ? projects.find(p => p.id === selectedProjectId) : null;
    const projectName = currentProjectObj ? currentProjectObj.name : 'All Projects';

    let itemsToDelete = filteredProcessings;
    let isSelectionMode = false;

    if (selectedItemIds.length > 0) {
      itemsToDelete = filteredProcessings.filter(mp => selectedItemIds.includes(mp.id));
      isSelectionMode = true;
    }

    if (itemsToDelete.length === 0) {
      showToast('No material processing items available to delete.', 'warning');
      return;
    }

    const confirmTitle = isSelectionMode
      ? `Delete ${itemsToDelete.length} Material Processing Item(s)`
      : `Delete All Material Processing (${itemsToDelete.length} Items)`;

    const confirmMessage = isSelectionMode
      ? `Are you sure you want to delete the ${itemsToDelete.length} selected material processing item(s)?`
      : selectedProjectId
        ? `Are you sure you want to delete ALL (${itemsToDelete.length}) material processing item(s) in project "${projectName}"?`
        : searchQuery || selectedMonthFilter
          ? `Are you sure you want to delete ALL (${itemsToDelete.length}) filtered material processing item(s)?`
          : `Are you sure you want to delete ALL (${itemsToDelete.length}) material processing item(s) across ALL projects?`;

    const doDelete = () => {
      const ids = itemsToDelete.map(item => item.id);
      if (onDeleteAll) {
        onDeleteAll(selectedProjectId || undefined, ids);
      } else {
        itemsToDelete.forEach(item => onDelete(item.projectId, item.id));
      }
      setSelectedItemIds([]);
    };

    if (setDeleteConfirm) {
      setDeleteConfirm({
        isOpen: true,
        title: confirmTitle,
        message: confirmMessage,
        onConfirm: () => {
          doDelete();
          setDeleteConfirm((prev: any) => ({ ...prev, isOpen: false }));
        }
      });
    } else {
      doDelete();
    }
  };

  // Copy BOM From Same GA Number states and logic
  const [showCopyBomModal, setShowCopyBomModal] = useState(false);
  const [dismissedProjects, setDismissedProjects] = useState<Record<string, boolean>>({});

  const currentProject = useMemo(() => {
    return projects.find(p => p.id === selectedProjectId);
  }, [projects, selectedProjectId]);

  const gaMatchCandidates = useMemo(() => {
    const curGa = (currentProject?.gaNumber || '').trim().toUpperCase();
    if (!curGa) return [];
    return projects.filter(p =>
      p.id !== currentProject.id &&
      (p.gaNumber || '').trim().toUpperCase() === curGa &&
      ((p.materialProcessing?.length || 0) > 0 || (p.assemblies?.length || 0) > 0)
    );
  }, [projects, currentProject]);

  const currentProjectHasNoMaterials = currentProject
    ? (currentProject.materialProcessing?.length || 0) === 0 && (currentProject.assemblies?.length || 0) === 0
    : false;

  const matchedBomForCurrentProject = useMemo(() => {
    if (!currentProject || bomTemplates.length === 0) return null;
    if (currentProject.bomTemplateId) {
      const byId = bomTemplates.find(b => b.id === currentProject.bomTemplateId);
      if (byId) return byId;
    }
    const cleanGa = (currentProject.gaNumber || '').trim().toUpperCase();
    if (!cleanGa) return null;
    return bomTemplates.find(b => (b.gaNumber || '').trim().toUpperCase() === cleanGa) || null;
  }, [currentProject, bomTemplates]);

  const currentProjectBomDiff = useMemo(() => {
    if (!currentProject || !matchedBomForCurrentProject) return null;
    return computeBomProjectSyncDiff(
      matchedBomForCurrentProject,
      currentProject,
      currentProject.bomMultiplier || 1
    );
  }, [currentProject, matchedBomForCurrentProject]);

  // Month & project filtered materials for KPIs
  const monthAndProjFilteredProcessings = useMemo(() => {
    return materialProcessings.filter(mp => {
      const matchProject = selectedProjectId ? mp.projectId === selectedProjectId : true;
      let matchMonth = true;
      if (selectedMonthFilter) {
        const proj = projects.find(p => p.id === mp.projectId);
        matchMonth = proj ? normalizeMonth(proj.targetMonth) === selectedMonthFilter : false;
      }
      return matchProject && matchMonth;
    });
  }, [materialProcessings, selectedProjectId, selectedMonthFilter, projects]);

  // KPI Calculations
  const kpis = useMemo(() => {
    const items = monthAndProjFilteredProcessings;
    const total = items.length;
    const inProgress = items.filter(
      mp => !mp.isCompleted && (mp.overallPct || 0) > 0 && (mp.overallPct || 0) < 100
    ).length;
    const completed = items.filter(mp => mp.isCompleted || (mp.overallPct || 0) === 100).length;
    const stocked = items.filter(mp => Boolean(mp.isStocked)).length;
    const avgProgress =
      total > 0
        ? Math.round(items.reduce((sum, mp) => sum + (mp.overallPct || 0), 0) / total)
        : 0;

    return { total, inProgress, completed, stocked, avgProgress };
  }, [monthAndProjFilteredProcessings]);

  // Check if a row has overdue stages (in progress & no update in 7 days)
  const isOverdue = (mp: MaterialProcessing) => {
    if (mp.isCompleted || (mp.overallPct || 0) === 100) return false;
    const rawActive = (mp.activeStages && mp.activeStages.length > 0) ? mp.activeStages : stageKeys;
    const hasInProgress = rawActive.some(
      k => mp.stages[k]?.status === 'in-progress'
    );
    if (!hasInProgress) return false;
    const updatedDate = new Date(mp.updatedAt || mp.createdAt);
    const diffTime = Math.abs(new Date().getTime() - updatedDate.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 7;
  };

  // Excel exporter
  const handleExportExcel = () => {
    const rows = filteredProcessings.map(mp => {
      return {
        Project: mp.projectName,
        WO: mp.workOrder,
        Material: mp.materialName,
        'Part No': mp.partNo || '',
        Qty: mp.qty,
        Unit: mp.unit,
        'Nesting %': mp.stages.nesting?.pct ?? 0,
        'Nesting Status': mp.stages.nesting?.status ?? 'pending',
        'CNC %': mp.stages.cnc?.pct ?? 0,
        'CNC Status': mp.stages.cnc?.status ?? 'pending',
        'Bending %': mp.stages.bending?.pct ?? 0,
        'Bending Status': mp.stages.bending?.status ?? 'pending',
        'Machining %': mp.stages.machining?.pct ?? 0,
        'Machining Status': mp.stages.machining?.status ?? 'pending',
        'Overall %': mp.overallPct,
        Completed: mp.isCompleted ? 'YES' : 'NO',
        'Last Updated': mp.updatedAt ? mp.updatedAt.slice(0, 10) : ''
      };
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Processing');
    XLSX.writeFile(wb, `material-processing-${Date.now()}.xlsx`);
  };

  // Parse pasted Excel or PDF table content
  const parseCuttingListText = (text: string) => {
    const lines = text.split(/\r?\n/);
    const parsed: typeof pasteParsedRows = [];

    lines.forEach((line) => {
      const trimmedLine = line.trim();
      if (!trimmedLine) return;

      // Skip headers
      const lower = trimmedLine.toLowerCase();
      if (
        lower.includes('length') ||
        lower.includes('width') ||
        lower.includes('grade') ||
        lower.includes('drawing') ||
        lower.includes('mass') ||
        trimmedLine.startsWith('---')
      ) {
        return;
      }

      let cells = trimmedLine.split('\t').map(c => c.trim());
      if (cells.length <= 1) {
        cells = trimmedLine.split(/\s{2,}/).map(c => c.trim());
      }
      cells = cells.filter(Boolean);

      if (cells.length < 2) return;

      let drawingNo = cells[0] || '';
      let descIdx = 1;

      // Intelligent heuristic for merged cell drawing numbers
      if (drawingNo.endsWith('-') && cells[1] && /^\d+$/.test(cells[1])) {
        drawingNo = drawingNo + cells[1];
        descIdx = 2;
      }

      const description = cells[descIdx] || '';
      const remainingCells = cells.slice(descIdx + 1);

      let lengthMm: number | undefined;
      let widthMm: number | undefined;
      let qty = 1;
      let massKg: number | undefined;
      let grade = 'SS304';
      let material = 'SS304';

      let gradeCell = '';
      const numValues: number[] = [];

      remainingCells.forEach(cell => {
        const cleaned = cell.trim();
        const parsedNum = parseFloat(cleaned.replace(/,/g, ''));
        if (!isNaN(parsedNum)) {
          numValues.push(parsedNum);
        } else if (cleaned.length > 1) {
          gradeCell = cleaned;
        }
      });

      if (numValues.length >= 3) {
        qty = Math.round(numValues[0]);
        lengthMm = numValues[1];
        widthMm = numValues[2];
        if (numValues[3] !== undefined) {
          massKg = numValues[3];
        }
      } else if (numValues.length === 2) {
        lengthMm = numValues[0];
        widthMm = numValues[1];
      } else if (numValues.length === 1) {
        lengthMm = numValues[0];
      }

      if (gradeCell) {
        grade = gradeCell;
        material = gradeCell;
      }

      parsed.push({
        partNo: drawingNo,
        description,
        lengthMm,
        widthMm,
        grade,
        material,
        massKg,
        qty,
      });
    });

    setPasteParsedRows(parsed);
  };

  // Save multiple parsed cutting list items to project
  const handleSavePasteImport = async () => {
    const targetId = pasteTargetProjectId || selectedProjectId;
    if (!targetId) {
      showToast('Please select a project first.', 'warning');
      return;
    }
    const targetProject = projects.find(p => p.id === targetId);
    if (!targetProject) return;

    for (const item of pasteParsedRows) {
      const initialStages: Partial<Record<ProcessingStageKey, ProcessingStage>> = {};
      const activeStages: ProcessingStageKey[] = ['nesting', 'cnc', 'bending', 'machining'];
      activeStages.forEach(key => {
        initialStages[key] = {
          pct: 0,
          status: 'pending',
          operator: '',
          notes: ''
        };
      });

      try {
        await onEnsureMasterData('material', item.material || item.grade, targetProject.gaNumber || undefined);
        if (item.partNo) {
          await onEnsureMasterData('partNo', item.partNo, targetProject.gaNumber || undefined);
        }
      } catch (err) {
        console.error('Failed to ensure master data:', err);
      }

      onAdd(targetId, {
        projectId: targetId,
        projectName: targetProject.name,
        workOrder: targetProject.client,
        gaNumber: targetProject.gaNumber || undefined,
        materialName: item.description || item.partNo || 'Unnamed Material',
        partNo: item.partNo || undefined,
        description: item.description || undefined,
        thickness: undefined,
        material: item.material || 'SS304',
        qty: item.qty || 1,
        unit: 'pcs',
        activeStages,
        stages: initialStages,
        overallPct: 0,
        createdBy: currentUser.name,
        isCompleted: false,
        lengthMm: item.lengthMm,
        widthMm: item.widthMm,
        grade: item.grade,
        massKg: item.massKg,
      });
    }

    setPasteImportOpen(false);
    setPasteRawText('');
    setPasteParsedRows([]);
    showToast(`Imported ${pasteParsedRows.length} items into "${targetProject.name}".`, 'success');
  };

  // Open add material processing modal
  const handleOpenAddModal = () => {
    const prefillProj = selectedProjectId ? projects.find(p => p.id === selectedProjectId) : undefined;
    setFormProjectId(prefillProj?.id || '');
    setFormAssemblyId(prefillProj?.assemblies?.[0]?.id || '');
    setFormGaNumber(prefillProj?.gaNumber || '');
    setFormMaterialName('');
    setFormPartNo('');
    setFormDescription('');
    setFormThickness('');
    setFormMaterialType('SS304');
    setFormQty(1);
    setFormUnit('pcs');
    setFormRawMaterialId('');
    setFormStockingMode('warehouse');
    setFormActiveStages(['nesting', 'cnc', 'bending', 'machining']);
    setIsAddModalOpen(true);
  };

  // Dynamic assembly filter on project change
  const handleFormProjectChange = (projId: string) => {
    setFormProjectId(projId);
    const selectedProj = projects.find(p => p.id === projId);
    const assemblies = selectedProj?.assemblies || [];
    setFormAssemblyId(assemblies.length > 0 ? assemblies[0].id : '');
    setFormGaNumber(selectedProj?.gaNumber || '');
  };

  // Handle stage checkbox toggle
  const handleStageToggle = (stageKey: ProcessingStageKey) => {
    setFormActiveStages(prev =>
      prev.includes(stageKey) ? prev.filter(k => k !== stageKey) : [...prev, stageKey]
    );
  };

  // Submit new material processing
  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formProjectId || !formMaterialName.trim() || formQty <= 0) {
      showToast('Please fill out all required fields.', 'warning');
      return;
    }

    const selectedProj = projects.find(p => p.id === formProjectId);
    if (!selectedProj) return;

    const selectedAsm = selectedProj.assemblies?.find(a => a.id === formAssemblyId);
    const selectedRawMat = formRawMaterialId
      ? materials.find(m => m.id === formRawMaterialId)
      : undefined;

    const initialStages: Partial<Record<ProcessingStageKey, ProcessingStage>> = {};
    formActiveStages.forEach(key => {
      initialStages[key] = {
        pct: 0,
        status: 'pending',
        operator: '',
        notes: ''
      };
    });

    try {
      await onEnsureMasterData('material', formMaterialName, formGaNumber || undefined);
      if (formPartNo.trim()) {
        await onEnsureMasterData('partNo', formPartNo, formGaNumber || undefined);
      }
    } catch (err) {
      console.error('Failed to ensure master data:', err);
    }

    onAdd(formProjectId, {
      projectId: formProjectId,
      projectName: selectedProj.name,
      workOrder: selectedProj.client,
      gaNumber: formGaNumber || undefined,
      materialName: formMaterialName.trim(),
      partNo: formPartNo.trim() || undefined,
      description: formDescription.trim() || undefined,
      thickness: formThickness.trim() || undefined,
      material: formMaterialType,
      qty: formQty,
      unit: formUnit,
      activeStages: formActiveStages,
      stages: initialStages,
      overallPct: 0,
      createdBy: currentUser.name,
      assemblyId: formAssemblyId || undefined,
      assemblyName: selectedAsm?.name || undefined,
      rawMaterialId: selectedRawMat?.id || undefined,
      rawMaterialName: selectedRawMat?.name || undefined,
      stockingMode: formStockingMode,
      isCompleted: false,
      lengthMm: formLengthMm ? parseFloat(formLengthMm) : undefined,
      widthMm: formWidthMm ? parseFloat(formWidthMm) : undefined,
      grade: formGrade.trim() || undefined,
      massKg: formMassKg ? parseFloat(formMassKg) : undefined,
    });

    // Reset cutting list states
    setFormLengthMm('');
    setFormWidthMm('');
    setFormGrade('');
    setFormMassKg('');

    setIsAddModalOpen(false);
  };

  // Open Update Stage modal
  const handleOpenUpdateStage = (mp: MaterialProcessing, stageKey: ProcessingStageKey) => {
    if (isReadOnly) return; // view-only
    const currentStage = mp.stages[stageKey] || {
      pct: 0,
      status: 'pending',
      startDate: '',
      doneDate: '',
      operator: '',
      notes: ''
    };

    setUpdatingStageInfo({ mp, stageKey });
    setStagePct(currentStage.pct ?? 0);
    setStageStatus(currentStage.status ?? 'pending');
    setStageStartDate(currentStage.startDate ?? '');
    setStageDoneDate(currentStage.doneDate ?? '');
    setStageOperator(currentStage.operator || currentUser.name);
    setStageNotes(currentStage.notes || '');
  };

  // Handle Stage Status change to prefill dates
  const handleStatusChange = (status: ProcessingStatus) => {
    setStageStatus(status);
    const today = new Date().toISOString().slice(0, 10);
    if (status === 'in-progress' && !stageStartDate) {
      setStageStartDate(today);
    } else if (status === 'done' || status === 'skipped') {
      if (!stageStartDate) setStageStartDate(today);
      if (!stageDoneDate) setStageDoneDate(today);
      setStagePct(100);
    } else if (status === 'pending') {
      setStagePct(0);
    }
  };

  // Submit updated stage data
  const handleSubmitStageUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!updatingStageInfo) return;

    const { mp, stageKey } = updatingStageInfo;
    let finalPct = Number(stagePct);
    let finalStatus = stageStatus;

    if (finalPct >= 100) {
      finalPct = 100;
      if (finalStatus !== 'skipped') finalStatus = 'done';
    } else if (finalStatus === 'done') {
      finalPct = 100;
    }

    onUpdateStage(mp.projectId, mp.id, stageKey, {
      pct: finalPct,
      status: finalStatus,
      startDate: stageStartDate || undefined,
      doneDate: finalStatus === 'done' ? stageDoneDate || new Date().toISOString().slice(0, 10) : stageDoneDate || undefined,
      operator: stageOperator.trim() || currentUser.name,
      notes: stageNotes.trim() || undefined
    });

    setUpdatingStageInfo(null);
  };

  // Toggle project expansion in "By Project" Tab
  const toggleProjectExpand = (projId: string) => {
    setExpandedProjects(prev => ({
      ...prev,
      [projId]: !prev[projId]
    }));
  };

  // Grouped by project data helper
  const groupedData = useMemo(() => {
    const map: Record<
      string,
      {
        project: Project;
        items: MaterialProcessing[];
        overallPct: number;
        stageAverages: Record<ProcessingStageKey, number>;
      }
    > = {};

    projects.forEach(p => {
      // Filter projects by target month
      if (selectedMonthFilter && normalizeMonth(p.targetMonth) !== selectedMonthFilter) return;

      // Filter projects by selected project
      if (selectedProjectId && p.id !== selectedProjectId) return;

      const items = filteredProcessings.filter(mp => mp.projectId === p.id);
      if (items.length === 0) return;

      const avgOverall = Math.round(
        items.reduce((s, m) => s + m.overallPct, 0) / items.length
      );

      // Compute stage averages dynamically
      const stageAverages: Record<string, number> = {};
      stageKeys.forEach(stage => {
        stageAverages[stage] = 0;
        const stageItems = items.filter(mp => {
          const rawActive = (mp.activeStages && mp.activeStages.length > 0) ? mp.activeStages : stageKeys;
          const activeList = rawActive.flatMap(s => (s as string) === 'nesting_cnc' ? ['nesting', 'cnc'] : [s]);
          return activeList.includes(stage as ProcessingStageKey);
        });
        const sum = stageItems.reduce((s, m) => s + (m.stages[stage]?.pct ?? 0), 0);
        stageAverages[stage] = stageItems.length > 0 ? Math.round(sum / stageItems.length) : 0;
      });

      map[p.id] = {
        project: p,
        items,
        overallPct: avgOverall,
        stageAverages
      };
    });

    return map;
  }, [filteredProcessings, projects, selectedMonthFilter, selectedProjectId]);

  // Overall Ring color helper
  const getOverallColor = (pct: number) => {
    if (pct < 40) return 'text-red-500';
    if (pct < 80) return 'text-amber-500';
    return 'text-emerald-500';
  };

  return (
    <div className="space-y-5">
      {/* MODULE SUB-NAVIGATION & CONTEXTUAL ACTIONS BAR */}
      <div className="bg-base-surface border border-base-border rounded-xl p-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-nowrap items-center gap-1 bg-base-surface2 border border-base-border p-1 rounded-xl overflow-x-auto scrollbar-none w-full lg:w-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab('stages')}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'stages'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Stages Pipeline</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('kiosk')}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'kiosk'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <Scan className="h-3.5 w-3.5" />
            <span>Shop-Floor Kiosk</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('variance')}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubTab === 'variance'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Yield &amp; Analytics</span>
          </button>
        </div>

        {activeSubTab === 'stages' && (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto lg:ml-auto">
            {!isReadOnly && (
              <>
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="px-3.5 py-2 min-h-[40px] sm:min-h-0 bg-base-accent hover:bg-base-accent/90 text-base-accent-fg font-condensed font-bold uppercase tracking-wider rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-xs whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.5]" /> Add Material
                </button>
                <button
                  type="button"
                  onClick={() => setPasteImportOpen(true)}
                  className="px-3.5 py-2 min-h-[40px] sm:min-h-0 bg-base-surface2 hover:bg-base-surface3 text-base-text font-condensed font-bold uppercase tracking-wider rounded-lg border border-base-border transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-xs whitespace-nowrap shrink-0"
                  title="Paste Cutting List from Excel or PDF"
                >
                  <Clipboard className="h-3.5 w-3.5 text-base-accent" /> Paste List
                </button>
                {currentUser?.role === 'admin' && filteredProcessings.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDeleteAll}
                    className="px-3.5 py-2 min-h-[40px] sm:min-h-0 bg-red-500/10 hover:bg-red-500/20 text-red-500 hover:text-red-400 font-condensed font-bold uppercase tracking-wider rounded-lg border border-red-500/30 transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-xs whitespace-nowrap shrink-0"
                    title={selectedItemIds.length > 0 ? `Delete ${selectedItemIds.length} selected item(s)` : "Delete all material processing"}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {selectedItemIds.length > 0
                      ? `Delete (${selectedItemIds.length})`
                      : selectedProjectId
                        ? 'Delete Project'
                        : `Delete All (${filteredProcessings.length})`}
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3.5 py-2 min-h-[40px] sm:min-h-0 bg-base-surface2 hover:bg-base-surface3 text-base-text font-condensed font-bold uppercase tracking-wider rounded-lg border border-base-border transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-xs whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
            </button>
          </div>
        )}
      </div>

      {activeSubTab === 'kiosk' && (
        <MaterialProcessingKiosk
          currentUser={currentUser}
          projects={projects}
          onUpdateStage={onUpdateStage}
          onNavigateToVariance={() => setActiveSubTab('variance')}
          onNavigateToStock={() => setActiveSubTab('stages')}
        />
      )}

      {activeSubTab === 'variance' && (
        <MaterialAnalyticsView
          defaultFocus="yield"
          currentUser={currentUser}
          projects={projects}
          onNavigateToKiosk={() => setActiveSubTab('kiosk')}
        />
      )}

      {activeSubTab === 'stages' && (
        <>
          {/* KPI GRID */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        {/* KPI 1 */}
        <div className="p-3 sm:p-4 bg-base-surface border border-base-border rounded-xl flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] sm:text-xs text-base-muted font-condensed uppercase tracking-wider block truncate">
              Tracked Materials
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-base-text">
              {kpis.total}
            </span>
          </div>
          <div className="p-2 sm:p-2.5 bg-base-surface2 rounded-lg text-base-accent shrink-0">
            <Layers className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
        </div>

        {/* KPI 2 */}
        <div className="p-3 sm:p-4 bg-base-surface border border-base-border rounded-xl flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] sm:text-xs text-base-muted font-condensed uppercase tracking-wider block truncate">
              In Progress
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-amber-500">
              {kpis.inProgress}
            </span>
          </div>
          <div className="p-2 sm:p-2.5 bg-amber-500/10 rounded-lg text-amber-500 shrink-0">
            <Sliders className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
        </div>

        {/* KPI 3 */}
        <div className="p-3 sm:p-4 bg-base-surface border border-base-border rounded-xl flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] sm:text-xs text-base-muted font-condensed uppercase tracking-wider block truncate">
              Completed / Stocked
            </span>
            <div className="flex items-baseline flex-wrap gap-x-1.5">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-500">
                {kpis.completed}
              </span>
              <span className="text-[11px] font-mono text-base-muted tabular-nums">
                ({kpis.stocked} Whs)
              </span>
            </div>
          </div>
          <div className="p-2 sm:p-2.5 bg-emerald-500/10 rounded-lg text-emerald-500 shrink-0">
            <CheckCircle className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
        </div>

        {/* KPI 4 */}
        <div className="p-3 sm:p-4 bg-base-surface border border-base-border rounded-xl flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] sm:text-xs text-base-muted font-condensed uppercase tracking-wider block truncate">
              Avg Progress
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-base-accent">
              {kpis.avgProgress}%
            </span>
          </div>
          <div className="p-2 sm:p-2.5 bg-base-accent/10 rounded-lg text-base-accent shrink-0">
            <span className="text-lg sm:text-xl font-black font-sans leading-none">%</span>
          </div>
        </div>
      </div>

      {/* BOM REVISION SYNC BANNER */}
      {currentProject && matchedBomForCurrentProject && currentProjectBomDiff?.hasChanges && !isReadOnly && onSyncBomToProject && (
        <div className="bg-base-surface border border-base-accent/40 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-base-accent/15 rounded-lg text-base-accent shrink-0 mt-0.5">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-base-text">
                BOM Revision Out of Sync — {matchedBomForCurrentProject.name}
              </p>
              <p className="text-xs text-base-muted mt-0.5">
                Detected {currentProjectBomDiff.missingItems.length} new part(s) and {currentProjectBomDiff.qtyMismatchItems.length} quantity adjustment(s) relative to this project's queue.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSyncingFromBom}
            onClick={async () => {
              setIsSyncingFromBom(true);
              try {
                await onSyncBomToProject(currentProject.id, matchedBomForCurrentProject.id, 'warehouse');
              } finally {
                setIsSyncingFromBom(false);
              }
            }}
            className="px-3.5 py-1.5 bg-base-accent hover:bg-base-accent-hover text-white text-xs font-condensed font-bold uppercase rounded-lg shadow transition flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncingFromBom ? 'animate-spin' : ''}`} />
            {isSyncingFromBom ? 'Syncing...' : 'Sync from BOM'}
          </button>
        </div>
      )}

      {/* COPY BOM BANNER */}
      {selectedProjectId && currentProject && gaMatchCandidates.length > 0 && currentProjectHasNoMaterials && !dismissedProjects[selectedProjectId] && (
        <div className="bg-base-accent-dim/10 border border-base-accent/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-base-accent-dim/20 rounded-lg text-base-accent shrink-0 mt-0.5">
              <Link2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-base-text">Copy Structure & BOM from Another Project</p>
              <p className="text-xs text-base-muted mt-1">
                No materials exist for this project yet. You can copy them from a project with the same GA Number anytime.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowCopyBomModal(true)}
              className="px-3.5 py-2 min-h-[40px] bg-base-accent hover:bg-base-accent/90 text-base-accent-fg text-xs font-condensed font-bold uppercase rounded-lg shadow transition duration-200 cursor-pointer whitespace-nowrap"
            >
              View &amp; Copy
            </button>
            <button
              onClick={() => setDismissedProjects(prev => ({ ...prev, [selectedProjectId]: true }))}
              className="p-1.5 hover:bg-base-surface3 rounded-full text-base-muted hover:text-base-text transition-all cursor-pointer"
              title="Hide"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* FILTER & TABS SECTION */}
      <div className="bg-base-surface border border-base-border rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-nowrap pb-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'in_progress', label: 'Cutting / Active' },
                { id: 'completed', label: 'Completed' },
                { id: 'stocked', label: 'In Warehouse' },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider border transition cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-base-accent text-base-accent-fg border-base-accent'
                    : 'bg-base-surface2 text-base-muted border-base-border hover:text-base-text'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search, Target Month, Sub-Assy and Project Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5">
            <div className="relative sm:col-span-2 lg:flex-1 lg:min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-base-muted pointer-events-none" />
              <input
                type="text"
                placeholder="Search material, PN, or drawing..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full min-h-[40px] pl-9 pr-4 py-2 bg-base-surface2 border border-base-border text-base-text text-xs sm:text-sm rounded-lg focus:outline-none focus:ring-1 focus:ring-base-accent"
              />
            </div>

            {/* Compact Project Search Dropdown */}
            <div className="flex items-center gap-1.5 bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1 min-h-[40px] text-sm text-base-text font-condensed w-full lg:w-auto">
              <Folder className="h-4 w-4 text-base-muted shrink-0" />
              <ProjectSearchSelector
                projects={filteredProjectsForDropdown}
                selectedId={selectedProjectId}
                onChange={setSelectedProjectId}
                placeholder="All Projects (Global View)"
                showAllProjectsOption={true}
                className="w-full lg:w-56"
              />
            </div>

            {/* Target Month Selector */}
            <div className="flex items-center gap-1.5 bg-base-surface2 border border-base-border rounded-lg px-3 py-1.5 min-h-[40px] text-xs sm:text-sm text-base-text font-condensed w-full lg:w-auto">
              <Calendar className="h-4 w-4 text-base-muted shrink-0" />
              <select
                value={selectedMonthFilter}
                onChange={e => {
                  const newMonth = e.target.value;
                  setSelectedMonthFilter(newMonth);
                  
                  if (newMonth) {
                    const monthProjects = projects.filter(p => normalizeMonth(p.targetMonth) === newMonth);
                    const currentProj = projects.find(p => p.id === selectedProjectId);
                    const currentBelongsToNewMonth = currentProj && normalizeMonth(currentProj.targetMonth) === newMonth;
                    
                    if (!currentBelongsToNewMonth) {
                      if (monthProjects.length > 0) {
                        setSelectedProjectId(monthProjects[0].id);
                      } else {
                        setSelectedProjectId('');
                      }
                    }
                  }
                }}
                className="w-full bg-transparent border-none text-base-text focus:outline-none cursor-pointer pr-1"
              >
                <option value="" className="bg-base-surface text-base-text">All Months</option>
                {uniqueTargetMonths.map(m => {
                  let label = m;
                  try {
                    const [year, month] = m.split('-');
                    const date = new Date(Number(year), Number(month) - 1, 1);
                    label = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
                  } catch (_) {}
                  return (
                    <option key={m} value={m} className="bg-base-surface text-base-text">
                      {label}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Sub-Assembly Filter Dropdown */}
            <div className="flex items-center gap-1.5 bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5 min-h-[40px] text-xs sm:text-sm text-base-text font-condensed w-full lg:w-auto">
              <Layers className="h-4 w-4 text-base-accent shrink-0" />
              <select
                value={selectedSubAssyFilter}
                onChange={e => setSelectedSubAssyFilter(e.target.value)}
                className="w-full bg-transparent border-none text-base-text focus:outline-none cursor-pointer pr-1 text-xs font-bold uppercase lg:max-w-[180px] truncate"
              >
                <option value="" className="bg-base-surface text-base-text">All Sub-Assemblies</option>
                {availableSubAssemblies.map(subName => (
                  <option key={subName} value={subName} className="bg-base-surface text-base-text">
                    {subName}
                  </option>
                ))}
              </select>
            </div>

            {/* Group by Sub-Assy Toggle */}
            <button
              type="button"
              onClick={() => setGroupBySubAssy(prev => !prev)}
              className={`w-full lg:w-auto min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-condensed font-bold uppercase transition cursor-pointer whitespace-nowrap shrink-0 ${
                groupBySubAssy
                  ? 'bg-base-accent/20 border-base-accent text-base-accent shadow-sm'
                  : 'bg-base-surface2 border-base-border text-base-muted hover:text-base-text'
              }`}
              title="Toggle category grouping per Sub Assembly"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{groupBySubAssy ? 'Grouped: Sub-Assy' : 'Flat View'}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {/* TABLET & MOBILE SHOP FLOOR CARD VIEW (< lg) */}
        <div className="lg:hidden space-y-3">
          {filteredProcessings.length === 0 ? (
            <div className="py-10 px-5 text-center rounded-xl border border-base-border bg-base-surface text-xs text-base-muted">
              No materials found matching filters.
            </div>
          ) : (() => {
            const renderCard = (mp: MaterialProcessing) => {
              const isItemSelected = selectedItemIds.includes(mp.id);
              const rawActive = (mp.activeStages && mp.activeStages.length > 0) ? mp.activeStages : stageKeys;
              const activeStagesList = rawActive.flatMap(s => (s as string) === 'nesting_cnc' ? ['nesting', 'cnc'] : [s]);

              return (
                <div
                  key={`card_${mp.id}`}
                  className={`rounded-xl border p-4 space-y-3 transition-colors ${
                    isItemSelected
                      ? 'bg-red-500/5 border-red-500/40'
                      : 'bg-base-surface border-base-border'
                  }`}
                >
                  {/* Top Row: Selection + Material Title + Stock/State + Delete */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {canBulkDelete && (
                        <input
                          type="checkbox"
                          checked={isItemSelected}
                          onChange={() => handleToggleSelectItem(mp.id)}
                          aria-label={`Select ${mp.materialName || mp.partNo || 'material'}`}
                          className="accent-red-500 h-5 w-5 mt-0.5 cursor-pointer shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-sm text-base-text leading-snug">
                          {mp.materialName || mp.description || 'Unnamed Part'}
                        </div>
                        <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-base-muted mt-0.5">
                          <span className="font-semibold text-base-text truncate max-w-[180px]">{mp.projectName}</span>
                          {mp.workOrder && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{mp.workOrder}</span>
                            </>
                          )}
                          {mp.gaNumber && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-base-accent">{mp.gaNumber}</span>
                            </>
                          )}
                        </div>
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-base-muted font-mono mt-1">
                          {mp.partNo && <span>PN: <strong className="text-base-text">{mp.partNo}</strong></span>}
                          {mp.assemblyName && <span>Sub: <strong className="text-base-accent">{mp.assemblyName}</strong></span>}
                          {mp.grade && <span>Grade: <strong className="text-base-text">{mp.grade}</strong></span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {mp.isStocked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-condensed font-bold uppercase bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 whitespace-nowrap">
                          <Warehouse className="h-3 w-3" />
                          +{mp.stockedQty ?? mp.qty}
                        </span>
                      ) : mp.isCompleted || mp.overallPct === 100 ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-condensed font-bold uppercase bg-blue-500/15 text-blue-400 border border-blue-500/30 whitespace-nowrap">
                          WIP Ready
                        </span>
                      ) : mp.rawDeducted ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-condensed font-bold uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30 whitespace-nowrap">
                          Raw Issued
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono text-base-muted whitespace-nowrap">
                          {mp.stockingMode === 'wip_only' ? 'WIP Queue' : 'Staging'}
                        </span>
                      )}

                      {canBulkDelete && (
                        <button
                          type="button"
                          onClick={() => {
                            if (setDeleteConfirm) {
                              setDeleteConfirm({
                                isOpen: true,
                                title: 'Delete Material Processing',
                                message: `Are you sure you want to permanently delete the tracking for "${mp.materialName}"?`,
                                onConfirm: () => {
                                  onDelete(mp.projectId, mp.id);
                                  setDeleteConfirm((prev: any) => ({ ...prev, isOpen: false }));
                                }
                              });
                            } else {
                              onDelete(mp.projectId, mp.id);
                            }
                          }}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center hover:bg-red-500/10 text-base-muted hover:text-red-500 rounded-lg transition cursor-pointer"
                          title="Delete Material"
                          aria-label={`Delete ${mp.materialName || 'material'}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Specs + Overall Progress */}
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-base-surface2/60 border border-base-border rounded-lg px-3 py-2 text-[11px]">
                    <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 font-mono tabular-nums text-base-muted">
                      <span>
                        Qty: <strong className="text-base-text">{mp.qty} {mp.unit}</strong>
                      </span>
                      {(mp.lengthMm !== undefined || mp.widthMm !== undefined) && (
                        <span>
                          Dim: <strong className="text-base-text">{mp.lengthMm ?? '—'}×{mp.widthMm ?? '—'} mm</strong>
                        </span>
                      )}
                      {mp.massKg !== undefined && (
                        <span>
                          Mass: <strong className="text-base-text">{mp.massKg} kg</strong>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 min-w-[110px]">
                      <div className="flex-1 bg-base-surface3 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="h-full bg-base-accent rounded-full transition-all duration-300"
                          style={{ width: `${mp.overallPct}%` }}
                        />
                      </div>
                      <span className="font-mono font-bold tabular-nums text-xs text-base-text">
                        {mp.overallPct}%
                      </span>
                    </div>
                  </div>

                  {/* Touch Stage Controls Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {stageKeys.map(stageKey => {
                      const isApp = activeStagesList.includes(stageKey as ProcessingStageKey);
                      if (!isApp) return null;

                      const st = getStageDisplay(stageKey);
                      const sd = mp.stages[stageKey] || ((stageKey === 'nesting' || stageKey === 'cnc') ? (mp.stages as any)?.nesting_cnc : undefined);
                      const pct = sd?.pct ?? 0;
                      const status = sd?.status ?? 'pending';

                      const borderTone = status === 'done'
                        ? 'border-emerald-500/35 bg-emerald-500/10'
                        : status === 'in-progress'
                          ? 'border-amber-500/35 bg-amber-500/10'
                          : 'border-base-border bg-base-surface2/40';

                      const applyStagePct = (nextVal: number) => {
                        if (isReadOnly) return;
                        const clamped = Math.min(100, Math.max(0, nextVal));
                        const nextStatus: ProcessingStatus =
                          clamped === 100 ? 'done' : clamped === 0 ? 'pending' : 'in-progress';
                        onUpdateStage(mp.projectId, mp.id, stageKey, {
                          pct: clamped,
                          status: nextStatus,
                          operator: sd?.operator || currentUser.name
                        });
                      };

                      return (
                        <div
                          key={stageKey}
                          className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${borderTone}`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-condensed font-bold uppercase tracking-wide text-base-text">
                              <span>{st.icon}</span>
                              <span className="truncate">{st.label}</span>
                            </div>
                            <div className="text-[10px] text-base-muted font-mono truncate mt-0.5">
                              {sd?.operator ? `Op: ${sd.operator}` : status === 'done' ? 'Completed' : 'Tap to update'}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={pct}
                              disabled={isReadOnly}
                              onChange={(e) => applyStagePct(parseInt(e.target.value) || 0)}
                              className="w-14 min-h-[38px] px-1.5 bg-base-bg text-base-text border border-base-border rounded-md text-xs font-mono font-bold tabular-nums text-center focus:border-base-accent focus:outline-none"
                              aria-label={`${st.label} percentage`}
                            />
                            {!isReadOnly && pct < 100 && (
                              <button
                                type="button"
                                onClick={() => applyStagePct(100)}
                                className="min-h-[38px] px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-[11px] font-condensed font-bold uppercase cursor-pointer whitespace-nowrap"
                                title={`Mark ${st.label} 100%`}
                              >
                                Done
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenUpdateStage(mp, stageKey)}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center bg-base-surface border border-base-border hover:border-base-accent text-base-muted hover:text-base-accent rounded-md transition cursor-pointer"
                              title="Edit Operator, Dates & Remarks"
                              aria-label={`Edit ${st.label} details`}
                            >
                              <FileText className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            };

            if (!groupBySubAssy) {
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredProcessings.map(renderCard)}
                </div>
              );
            }

            return Object.entries(groupedProcessings).map(([subAssyName, subItems]) => {
              const isCollapsed = collapsedSubAssies[subAssyName];
              const totalQty = subItems.reduce((sum, item) => sum + (item.qty || 0), 0);
              const totalMass = subItems.reduce((sum, item) => sum + ((item.massKg || 0) * (item.qty || 1)), 0);

              return (
                <div key={`mob-subassy-${subAssyName}`} className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => toggleCollapseSubAssy(subAssyName)}
                    className="w-full min-h-[44px] flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-base-surface2 border border-base-border text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2 font-condensed font-extrabold uppercase text-xs text-base-accent">
                      {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      <span>Sub-Assy: {subAssyName}</span>
                      <span className="px-1.5 py-0.5 rounded bg-base-surface border border-base-border text-[10px] font-mono tabular-nums text-base-text">
                        {subItems.length}
                      </span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-base-muted">
                      {totalQty} pcs{totalMass > 0 ? ` · ${totalMass.toFixed(1)} kg` : ''}
                    </span>
                  </button>
                  {!isCollapsed && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {subItems.map(renderCard)}
                    </div>
                  )}
                </div>
              );
            });
          })()}
        </div>

        {/* DESKTOP TABLE VIEW (>= lg) */}
        <div className="hidden lg:block overflow-x-auto max-h-[70vh] overflow-y-auto rounded-lg border border-base-border bg-base-surface shadow-sm">
          <table className="w-full border-collapse text-left min-w-[1000px]">
                  <thead>
                    <tr className="bg-base-surface2 border-b border-base-border text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted sticky top-0 z-10">
                      {canBulkDelete && (
                        <th className="py-2.5 px-3 w-10 text-center">
                          <input
                            type="checkbox"
                            checked={filteredProcessings.length > 0 && selectedItemIds.length === filteredProcessings.length}
                            onChange={handleToggleSelectAll}
                            className="accent-red-500 h-4 w-4 cursor-pointer align-middle"
                            title="Select All / Deselect All"
                          />
                        </th>
                      )}
                      <th className="py-2.5 px-3 min-w-[150px]">Project</th>
                      <th className="py-2.5 px-3 min-w-[100px]">{gaNumberLabel}</th>
                      <th className="py-2.5 px-3 min-w-[130px]">Sub-Assy</th>
                      <th className="py-2.5 px-3 min-w-[200px]">Part Description & Part No</th>
                      <th className="py-2.5 px-2 text-center w-20">Length (mm)</th>
                      <th className="py-2.5 px-2 text-center w-20">Width (mm)</th>
                      <th className="py-2.5 px-2 text-center w-20">Grade</th>
                      <th className="py-2.5 px-2 text-center w-20">Mass (Kg/part)</th>
                      <th className="py-2.5 px-3 text-center w-24">Qty</th>
                      {stageKeys.map(stageKey => {
                        const st = getStageDisplay(stageKey);
                        return (
                          <th key={stageKey} className="py-2.5 px-3 text-center w-28">
                            <div className="flex items-center justify-center gap-1">
                              <span>{st.icon}</span>
                              <span>{st.label}</span>
                            </div>
                          </th>
                        );
                      })}
                      <th className="py-2.5 px-3 text-center w-28">Overall %</th>
                      <th className="py-2.5 px-3 text-center w-32">Stock / State</th>
                      {canBulkDelete && <th className="py-2.5 px-3 text-center w-12">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-border/40 text-xs">
                    {filteredProcessings.length === 0 ? (
                       <tr>
                        <td colSpan={11 + stageKeys.length + (canBulkDelete ? 2 : 0)} className="py-12 text-center text-base-muted">
                           No materials found matching filters.
                         </td>
                        </tr>
                     ) : (() => {
                        const totalColSpan = 11 + stageKeys.length + (canBulkDelete ? 2 : 0);

                        const renderRow = (mp: MaterialProcessing) => {
                          const isItemSelected = selectedItemIds.includes(mp.id);
                          return (
                            <tr key={mp.id} className={`transition-colors h-[38px] ${isItemSelected ? 'bg-red-500/10' : 'hover:bg-base-surface2/25'}`}>
                              {/* Checkbox Column */}
                              {canBulkDelete && (
                                <td className="py-1 px-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={isItemSelected}
                                    onChange={() => handleToggleSelectItem(mp.id)}
                                    className="accent-red-500 h-4 w-4 cursor-pointer align-middle"
                                  />
                                </td>
                              )}
                              {/* Project Column */}
                              <td className="py-1 px-3 max-w-[150px] truncate" title={mp.projectName}>
                                <div className="font-semibold text-base-text truncate">
                                  {mp.projectName}
                                </div>
                                <div className="text-[10px] text-base-muted font-mono truncate">
                                  WO: {mp.workOrder}
                                </div>
                              </td>

                              {/* GA No Column */}
                              <td className="py-1 px-3 font-mono text-[10px] text-base-muted font-bold">
                                {mp.gaNumber || '—'}
                              </td>

                              {/* Sub-Assy Column */}
                              <td className="py-1 px-3 max-w-[130px] truncate" title={mp.assemblyName || 'General / Main Body'}>
                                <span className="inline-block px-2 py-0.5 rounded bg-base-surface2 border border-base-border text-[10px] font-condensed font-bold text-base-accent truncate max-w-full">
                                  {mp.assemblyName || 'Main Body'}
                                </span>
                              </td>

                             {/* Material Name + Part No Column */}
                             <td className="py-1 px-3">
                               <div className="font-bold text-base-text truncate" title={mp.materialName || mp.description}>
                                 {mp.materialName || mp.description || 'Unnamed Part'}
                               </div>
                               <div className="flex items-center gap-2 text-[10px] text-base-muted font-mono truncate">
                                 {mp.partNo && <span>Part: <strong className="text-base-text">{mp.partNo}</strong></span>}
                                 {mp.material && mp.material !== mp.materialName && (
                                   <span className="text-base-accent/90">Mat: {mp.material}</span>
                                 )}
                                 {!mp.partNo && !mp.material && <span>No Part No</span>}
                               </div>
                             </td>

                             {/* Length */}
                             <td className="py-1 px-2 text-center font-mono text-base-text font-medium">
                               {mp.lengthMm !== undefined ? `${mp.lengthMm} mm` : '—'}
                             </td>

                             {/* Width */}
                             <td className="py-1 px-2 text-center font-mono text-base-text font-medium">
                               {mp.widthMm !== undefined ? `${mp.widthMm} mm` : '—'}
                             </td>

                             {/* Grade */}
                             <td className="py-1 px-2 text-center text-base-text font-medium font-mono">
                               {mp.grade || '—'}
                             </td>

                             {/* Mass */}
                             <td className="py-1 px-2 text-center font-mono text-base-text font-medium">
                               {mp.massKg !== undefined ? `${mp.massKg} kg` : '—'}
                             </td>

                             {/* Qty Column */}
                             <td className="py-1 px-3 text-center font-bold text-base-text font-mono">
                               {mp.qty} <span className="text-[10px] font-normal text-base-muted">{mp.unit}</span>
                             </td>

                             {/* Stage Columns */}
                             {stageKeys.map(stageKey => {
                               const rawActive = (mp.activeStages && mp.activeStages.length > 0) ? mp.activeStages : stageKeys;
                               const activeStagesList = rawActive.flatMap(s => (s as string) === 'nesting_cnc' ? ['nesting', 'cnc'] : [s]);
                               const isApp = activeStagesList.includes(stageKey as ProcessingStageKey);
                               const sd = mp.stages[stageKey] || ((stageKey === 'nesting' || stageKey === 'cnc') ? (mp.stages as any)?.nesting_cnc : undefined);
                               if (!isApp) {
                                 return (
                                   <td
                                     key={stageKey}
                                     className="py-1 px-3 text-center text-base-muted bg-base-surface2/20 text-xs select-none"
                                   >
                                     —
                                   </td>
                                 );
                               }

                               const pct = sd?.pct ?? 0;
                               const status = sd?.status ?? 'pending';

                               let cellBgClass = "";
                               if (status === 'done') {
                                 cellBgClass = "bg-emerald-500/10 text-emerald-500";
                               } else if (status === 'in-progress') {
                                 cellBgClass = "bg-amber-500/10 text-amber-500";
                               } else if (status === 'skipped') {
                                 cellBgClass = "bg-neutral-800/10 text-base-muted";
                               }

                               return (
                                 <td key={stageKey} className={`py-1 px-3 text-center transition-colors ${cellBgClass}`}>
                                   <div className="flex items-center justify-center gap-1">
                                     <input
                                       type="number"
                                       min="0"
                                       max="100"
                                       value={pct}
                                       disabled={isReadOnly}
                                       onChange={(e) => {
                                         const val = Math.min(100, Math.max(0, parseInt(e.target.value) || 0));
                                         let nextStatus: ProcessingStatus = 'in-progress';
                                         if (val === 100) nextStatus = 'done';
                                         else if (val === 0) nextStatus = 'pending';
                                         
                                         onUpdateStage(mp.projectId, mp.id, stageKey, {
                                           pct: val,
                                           status: nextStatus,
                                           operator: sd?.operator || currentUser.name
                                         });
                                       }}
                                       onBlur={(e) => {
                                         const val = Math.min(100, Math.max(0, parseInt(e.target.value) || 0));
                                         let nextStatus: ProcessingStatus = 'in-progress';
                                         if (val === 100) nextStatus = 'done';
                                         else if (val === 0) nextStatus = 'pending';

                                         onUpdateStage(mp.projectId, mp.id, stageKey, {
                                           pct: val,
                                           status: nextStatus,
                                           operator: sd?.operator || currentUser.name
                                         });
                                       }}
                                       className="w-12 px-1 py-0.5 bg-base-bg text-base-text border border-base-border hover:border-base-border2 rounded text-xs font-semibold text-center focus:border-base-accent focus:outline-none"
                                     />
                                     <span className="text-[10px] text-base-muted font-bold mr-1">%</span>
                                     
                                     <button
                                       type="button"
                                       onClick={() => handleOpenUpdateStage(mp, stageKey)}
                                       className="p-1 text-base-muted hover:text-base-accent hover:bg-base-surface3 rounded transition cursor-pointer"
                                       title="Edit Operator, Dates & Remarks"
                                     >
                                       <FileText className="h-3.5 w-3.5" />
                                     </button>
                                   </div>
                                 </td>
                               );
                             })}

                             {/* Overall % Column */}
                             <td className="py-1 px-3">
                               <div className="text-center font-bold font-mono text-base-text text-xs tabular-nums">
                                 {mp.overallPct}%
                               </div>
                               <div className="w-full bg-base-surface3 rounded-full h-1 overflow-hidden mt-1">
                                 <div
                                   className="h-full bg-base-accent rounded-full transition-all duration-300"
                                   style={{ width: `${mp.overallPct}%` }}
                                 />
                               </div>
                             </td>

                             {/* Stock / Warehouse State Column */}
                             <td className="py-1 px-3 text-center whitespace-nowrap">
                               {mp.isStocked ? (
                                 <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-condensed font-bold uppercase bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                                   <Warehouse className="h-3 w-3" />
                                   Warehouse +{mp.stockedQty ?? mp.qty}
                                 </span>
                               ) : mp.isCompleted || mp.overallPct === 100 ? (
                                 <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-condensed font-bold uppercase bg-blue-500/15 text-blue-400 border border-blue-500/30">
                                   WIP Ready
                                 </span>
                               ) : mp.rawDeducted ? (
                                 <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-condensed font-bold uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30">
                                   Raw Issued
                                 </span>
                               ) : (
                                 <span className="text-[10px] font-mono text-base-muted">
                                   {mp.stockingMode === 'wip_only' ? 'WIP Queue' : 'Staging'}
                                 </span>
                               )}
                             </td>

                             {/* Action Column */}
                             {canBulkDelete && (
                               <td className="py-1 px-3 text-center">
                                 <button
                                   type="button"
                                   onClick={() => {
                                     if (setDeleteConfirm) {
                                       setDeleteConfirm({
                                         isOpen: true,
                                         title: 'Delete Material Processing',
                                         message: `Are you sure you want to permanently delete the tracking for "${mp.materialName}"?`,
                                         onConfirm: () => {
                                           onDelete(mp.projectId, mp.id);
                                           setDeleteConfirm((prev: any) => ({ ...prev, isOpen: false }));
                                         }
                                       });
                                     } else {
                                       onDelete(mp.projectId, mp.id);
                                     }
                                   }}
                                   className="p-1 hover:bg-red-500/10 text-base-muted hover:text-red-500 rounded transition cursor-pointer"
                                   title="Delete Material"
                                 >
                                   <Trash2 className="h-3.5 w-3.5" />
                                 </button>
                               </td>
                             )}
                           </tr>
                         );
                        };

                        if (!groupBySubAssy) {
                          return filteredProcessings.map(renderRow);
                        }

                        return Object.entries(groupedProcessings).map(([subAssyName, subItems]) => {
                          const isCollapsed = collapsedSubAssies[subAssyName];
                          const totalQty = subItems.reduce((sum, item) => sum + (item.qty || 0), 0);
                          const totalMass = subItems.reduce((sum, item) => sum + ((item.massKg || 0) * (item.qty || 1)), 0);

                          return (
                            <React.Fragment key={`subassy-${subAssyName}`}>
                              {/* Sub-Assy Category Header Row */}
                              <tr className="bg-base-surface2/90 font-condensed font-black text-xs uppercase tracking-wider text-base-text border-y border-base-border sticky top-[37px] z-10">
                                <td colSpan={totalColSpan} className="py-2 px-3 bg-base-surface2/95">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => toggleCollapseSubAssy(subAssyName)}
                                      className="flex items-center gap-2 cursor-pointer text-left focus:outline-none group"
                                    >
                                      {isCollapsed ? (
                                        <ChevronRight className="h-4 w-4 text-base-accent group-hover:scale-110 transition-transform" />
                                      ) : (
                                        <ChevronDown className="h-4 w-4 text-base-accent group-hover:scale-110 transition-transform" />
                                      )}
                                      <span className="text-base-accent font-extrabold text-xs sm:text-sm tracking-wide">
                                        SUB-ASSY: {subAssyName}
                                      </span>
                                      <span className="px-2 py-0.5 rounded-full bg-base-surface3 border border-base-border text-[10px] text-base-text font-mono font-bold">
                                        {subItems.length} {subItems.length === 1 ? 'part' : 'parts'}
                                      </span>
                                    </button>
                                    <div className="flex items-center gap-4 text-[11px] font-mono text-base-muted">
                                      <span>Total Qty: <strong className="text-base-text">{totalQty} pcs</strong></span>
                                      {totalMass > 0 && (
                                        <span>
                                          Total Weight:{' '}
                                          <strong className="text-base-text">
                                            {totalMass.toFixed(1)} kg
                                          </strong>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                              {!isCollapsed && subItems.map(renderRow)}
                            </React.Fragment>
                          );
                        });
                      })()}
                  </tbody>
                </table>
              </div>
          </div>
        </>
      )}

      {/* ================= ADD MATERIAL MODAL ================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-base-surface border border-base-border rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-base-border bg-base-surface2 shrink-0">
              <h2 className="text-base sm:text-lg font-bold font-sans text-base-text flex items-center gap-2">
                <Plus className="h-5 w-5 text-base-accent" />
                Track Material Processing
              </h2>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-base-surface3 rounded-lg transition text-base-muted hover:text-base-text cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSubmitAdd} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                {/* Project selector */}
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Project *
                  </label>
                  <ProjectSearchSelector
                    projects={projects}
                    selectedId={formProjectId}
                    onChange={handleFormProjectChange}
                    placeholder=""
                    required={true}
                    showAllProjectsOption={false}
                  />
                </div>

                {/* Assembly Link */}
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Assembly Link (Optional)
                  </label>
                  <select
                    value={formAssemblyId}
                    onChange={e => setFormAssemblyId(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent font-sans"
                  >
                    <option value="">No Assembly Link</option>
                    {(projects.find(p => p.id === formProjectId)?.assemblies || []).map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Part Description / Name */}
                <div className="sm:col-span-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                      Part Description / Name *
                    </label>
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-base-surface3 border border-base-border text-base-text rounded-md">
                      GA: {formGaNumber || '—'}
                    </span>
                  </div>
                  <MasterDataAutocomplete
                    category="material"
                    value={formMaterialName}
                    onChange={setFormMaterialName}
                    placeholder="e.g. COVER PLATE TOP / BRACKET MOUNTING"
                    entries={masterDataEntries}
                    required
                    className="bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                  />
                </div>

                {/* Part No */}
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Part / Drawing No
                  </label>
                  <MasterDataAutocomplete
                    category="partNo"
                    value={formPartNo}
                    onChange={setFormPartNo}
                    placeholder="e.g. DWG-002-PT4"
                    entries={masterDataEntries}
                    className="bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                  />
                </div>

                {/* Thickness */}
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Thickness (e.g. 6mm)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 6mm"
                    value={formThickness}
                    onChange={e => setFormThickness(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                  />
                </div>

                {/* Material Type selector */}
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Material Type
                  </label>
                  <select
                    value={formMaterialType}
                    onChange={e => setFormMaterialType(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                  >
                    <option value="SS304">SS304</option>
                    <option value="SS316">SS316</option>
                    <option value="CS A36">CS A36</option>
                    <option value="Aluminium">Aluminium</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                {/* Description */}
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Description / Note
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Cover plates, CNC cut"
                    value={formDescription}
                    onChange={e => setFormDescription(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                  />
                </div>

                {/* Quantity */}
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Qty *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={formQty}
                    onChange={e => setFormQty(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                  />
                </div>

                {/* Unit */}
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                    Unit *
                  </label>
                  <select
                    value={formUnit}
                    onChange={e => setFormUnit(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                  >
                    <option value="pcs">pcs</option>
                    <option value="sheet">sheet</option>
                    <option value="kg">kg</option>
                    <option value="m">m</option>
                    <option value="set">set</option>
                  </select>
                </div>

                {/* Cutting List drawing fields */}
                <div className="sm:col-span-2 space-y-3 border-t border-base-border pt-3 mt-1">
                  <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-accent block">
                    Cutting List Properties
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-base-surface2 p-3 rounded-lg border border-base-border">
                    <div className="space-y-1">
                      <label className="text-[10px] text-base-muted font-condensed font-bold uppercase tracking-wider">
                        Length (mm)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="e.g. 1200"
                        value={formLengthMm}
                        onChange={e => setFormLengthMm(e.target.value)}
                        className="w-full bg-base-surface3 border border-base-border text-base-text text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-base-accent"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] text-base-muted font-condensed font-bold uppercase tracking-wider">
                        Width (mm)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="e.g. 800"
                        value={formWidthMm}
                        onChange={e => setFormWidthMm(e.target.value)}
                        className="w-full bg-base-surface3 border border-base-border text-base-text text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-base-accent"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] text-base-muted font-condensed font-bold uppercase tracking-wider">
                        Grade
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. S355JR"
                        value={formGrade}
                        onChange={e => setFormGrade(e.target.value)}
                        className="w-full bg-base-surface3 border border-base-border text-base-text text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-base-accent"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] text-base-muted font-condensed font-bold uppercase tracking-wider">
                        Mass (Kg per part)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        placeholder="e.g. 45.5"
                        value={formMassKg}
                        onChange={e => setFormMassKg(e.target.value)}
                        className="w-full bg-base-surface3 border border-base-border text-base-text text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-base-accent"
                      />
                    </div>
                  </div>
                </div>

                {/* Warehouse Raw Material & Stock Destination */}
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-base-border pt-3 mt-1">
                  <div className="space-y-1">
                    <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider block">
                      Linked Raw Material (Auto-Deduct on Start)
                    </label>
                    <select
                      value={formRawMaterialId}
                      onChange={e => setFormRawMaterialId(e.target.value)}
                      className="w-full bg-base-surface2 border border-base-border text-base-text text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                    >
                      <option value="">None (Track processing only)</option>
                      {rawMaterialChoices.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.currentStock.toLocaleString()} {m.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider block">
                      On Completion (100%)
                    </label>
                    <select
                      value={formStockingMode}
                      onChange={e => setFormStockingMode(e.target.value as 'warehouse' | 'wip_only')}
                      className="w-full bg-base-surface2 border border-base-border text-base-text text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                    >
                      <option value="warehouse">Auto-Stock to Warehouse</option>
                      <option value="wip_only">WIP Assembly Readiness Only</option>
                    </select>
                  </div>
                </div>

                {/* Active Stages Checkboxes */}
                <div className="sm:col-span-2 space-y-2 border-t border-base-border pt-3 mt-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider block">
                    Active Shop-Floor Stages *
                  </label>
                  <div className="grid grid-cols-2 gap-2.5 bg-base-surface2 p-3 rounded-lg border border-base-border">
                    {stageKeys.map(key => {
                      const info = getStageDisplay(key);
                      const isChecked = formActiveStages.includes(key);

                      return (
                        <label
                          key={key}
                          className="flex items-center gap-2 text-sm text-base-text cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleStageToggle(key)}
                            className="accent-base-accent h-4 w-4"
                          />
                          <span className="flex items-center gap-1">
                            <span>{info.icon}</span>
                            <span className="font-medium">{info.label}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-2 border-t border-base-border pt-4">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 bg-transparent text-base-muted hover:text-base-text font-condensed font-bold uppercase text-xs transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 bg-base-accent hover:bg-base-accent/90 text-base-accent-fg font-condensed font-bold uppercase text-xs rounded-lg shadow cursor-pointer transition"
                >
                  Confirm &amp; Track
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= STAGE UPDATE MODAL ================= */}
      {updatingStageInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[90vh] bg-base-surface border border-base-border rounded-xl shadow-xl overflow-hidden flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-base-border bg-base-surface2 shrink-0">
              <h2 className="text-base font-bold font-sans text-base-text flex items-center gap-2">
                <span>{getStageDisplay(updatingStageInfo.stageKey).icon}</span>
                Update {getStageDisplay(updatingStageInfo.stageKey).label} Stage
              </h2>
              <button
                type="button"
                onClick={() => setUpdatingStageInfo(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-base-surface3 rounded-lg transition text-base-muted hover:text-base-text cursor-pointer"
                aria-label="Close stage modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmitStageUpdate} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div className="text-xs text-base-muted bg-base-surface2 border border-base-border rounded-lg p-2.5">
                <span className="font-bold uppercase font-condensed tracking-wider text-base-accent block">
                  Material Details
                </span>
                <span className="font-bold text-sm text-base-text block mt-0.5">
                  {updatingStageInfo.mp.materialName}
                </span>
                <span className="block mt-0.5">
                  Project: {updatingStageInfo.mp.projectName} (WO:{' '}
                  {updatingStageInfo.mp.workOrder})
                </span>
              </div>

              {/* Status Select */}
              <div className="space-y-1">
                <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                  Processing Status
                </label>
                <select
                  value={stageStatus}
                  onChange={e => handleStatusChange(e.target.value as ProcessingStatus)}
                  className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent font-sans"
                >
                  <option value="pending">Pending</option>
                  <option value="in-progress">In Progress</option>
                  <option value="done">Done ✓</option>
                  <option value="skipped">Skipped</option>
                </select>
              </div>

              {/* Progress Slider */}
              {stageStatus !== 'skipped' && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between items-center">
                    <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                      Completion Progress
                    </label>
                    <span className="font-mono text-sm font-bold text-base-accent">
                      {stagePct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={stagePct}
                    onChange={e => setStagePct(Number(e.target.value))}
                    disabled={stageStatus === 'pending'}
                    className="w-full accent-base-accent bg-base-surface3 rounded-lg appearance-none h-2 cursor-pointer disabled:opacity-50"
                  />
                </div>
              )}

              {/* Dates Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider flex items-center gap-1">
                    <Calendar className="h-3 w-3" /> Start Date
                  </label>
                  <input
                    type="date"
                    value={stageStartDate}
                    onChange={e => setStageStartDate(e.target.value)}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider flex items-center gap-1">
                    <Calendar className="h-3 w-3" /> Completion Date
                  </label>
                  <input
                    type="date"
                    value={stageDoneDate}
                    onChange={e => setStageDoneDate(e.target.value)}
                    disabled={stageStatus !== 'done'}
                    className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none disabled:opacity-50"
                  />
                </div>
              </div>

              {/* Operator */}
              <div className="space-y-1">
                <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider flex items-center gap-1">
                  <UserIcon className="h-3 w-3" /> Operator Name
                </label>
                <input
                  type="text"
                  placeholder="Who is working on this?"
                  value={stageOperator}
                  onChange={e => setStageOperator(e.target.value)}
                  className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                />
              </div>

              {/* Notes */}
              <div className="space-y-1">
                <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider">
                  Remarks / Internal Notes
                </label>
                <textarea
                  placeholder="Add details, issue notes, machine specs..."
                  rows={2}
                  value={stageNotes}
                  onChange={e => setStageNotes(e.target.value)}
                  className="w-full bg-base-surface2 border border-base-border text-base-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-base-accent"
                />
              </div>

              {/* Save Buttons */}
              <div className="flex items-center justify-end gap-2 border-t border-base-border pt-4 mt-2">
                <button
                  type="button"
                  onClick={() => setUpdatingStageInfo(null)}
                  className="px-4 py-2 bg-transparent text-base-muted hover:text-base-text font-condensed font-bold uppercase text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-base-accent hover:bg-base-accent/80 text-black font-condensed font-bold uppercase text-xs rounded-lg shadow cursor-pointer transition"
                >
                  Save Stage
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= PASTE CUTTING LIST MODAL ================= */}
      {pasteImportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-4xl bg-base-surface border border-base-border rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-base-border bg-base-surface2">
              <h2 className="text-lg font-bold font-sans text-base-text flex items-center gap-2">
                <Clipboard className="h-5 w-5 text-base-accent" />
                Paste Cutting List Table (Bulk Import)
              </h2>
              <button
                onClick={() => {
                  setPasteImportOpen(false);
                  setPasteRawText('');
                  setPasteParsedRows([]);
                }}
                className="p-1 hover:bg-base-surface3 rounded-lg transition text-base-muted hover:text-base-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Content split in columns or stacked */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              <div>
                <p className="text-xs text-base-muted">
                  Copy and paste a table of drawings from Excel or PDF. Columns should contain: <strong>Drawing/Part No, Description, Length, Width, Grade, Mass (Kg/part), Qty</strong>.
                </p>
                <p className="text-[11px] text-amber-500/95 mt-1 font-medium">
                  💡 Note: If a drawing number is split across cells (e.g., "0083-3-" in one cell, "1341979" in the next), our intelligent heuristic will automatically join them together!
                </p>
              </div>

              {/* Project selector for import */}
              <div className="space-y-1.5 bg-base-surface2 p-3.5 rounded-lg border border-base-border">
                <label className="text-xs text-base-muted font-condensed font-bold uppercase tracking-wider block">
                  Select Target Project for Import *
                </label>
                <ProjectSearchSelector
                  projects={projects}
                  selectedId={pasteTargetProjectId}
                  onChange={setPasteTargetProjectId}
                  placeholder="Select a project..."
                  showAllProjectsOption={false}
                  className="max-w-md"
                />
              </div>

              {/* Textarea for pasting */}
              <div className="space-y-2">
                <label className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted block">
                  Paste Raw Copied Table Text Here:
                </label>
                <textarea
                  className="w-full h-32 bg-base-surface2 border border-base-border text-base-text text-xs rounded-lg p-3 font-mono focus:outline-none focus:ring-1 focus:ring-base-accent"
                  placeholder="Paste copied cells from Excel/PDF here..."
                  value={pasteRawText}
                  onChange={(e) => {
                    setPasteRawText(e.target.value);
                    parseCuttingListText(e.target.value);
                  }}
                />
              </div>

              {/* Parsed Preview Section */}
              {pasteParsedRows.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-accent block">
                    Parsed Preview ({pasteParsedRows.length} Items Found)
                  </span>
                  <div className="overflow-x-auto border border-base-border rounded-lg bg-base-surface2">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="bg-base-surface3 border-b border-base-border text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                          <th className="py-2 px-3">Part / Drawing No</th>
                          <th className="py-2 px-3">Description</th>
                          <th className="py-2 px-3 text-center">Length (mm)</th>
                          <th className="py-2 px-3 text-center">Width (mm)</th>
                          <th className="py-2 px-3 text-center">Grade</th>
                          <th className="py-2 px-3 text-center">Mass (Kg/part)</th>
                          <th className="py-2 px-3 text-center">Qty</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-base-border/30">
                        {pasteParsedRows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-base-surface3/30 h-8">
                            <td className="py-1 px-3 font-mono font-bold text-base-text">
                              {row.partNo || '—'}
                            </td>
                            <td className="py-1 px-3 text-base-muted truncate max-w-[150px]">
                              {row.description || '—'}
                            </td>
                            <td className="py-1 px-3 text-center font-mono text-base-text">
                              {row.lengthMm !== undefined ? `${row.lengthMm} mm` : '—'}
                            </td>
                            <td className="py-1 px-3 text-center font-mono text-base-text">
                              {row.widthMm !== undefined ? `${row.widthMm} mm` : '—'}
                            </td>
                            <td className="py-1 px-3 text-center text-base-muted font-mono">
                              {row.grade || '—'}
                            </td>
                            <td className="py-1 px-3 text-center font-mono text-base-text">
                              {row.massKg !== undefined ? `${row.massKg} kg` : '—'}
                            </td>
                            <td className="py-1 px-3 text-center font-bold text-base-text font-mono">
                              {row.qty}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex items-center justify-end gap-2 border-t border-base-border px-6 py-4 bg-base-surface2">
              <button
                type="button"
                onClick={() => {
                  setPasteImportOpen(false);
                  setPasteRawText('');
                  setPasteParsedRows([]);
                }}
                className="px-4 py-2 text-base-muted hover:text-base-text font-condensed font-bold uppercase text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pasteParsedRows.length === 0}
                onClick={handleSavePasteImport}
                className="px-5 py-2 bg-base-accent hover:bg-base-accent/80 text-black font-condensed font-bold uppercase text-xs rounded-lg shadow cursor-pointer transition disabled:opacity-50"
              >
                Import {pasteParsedRows.length} Items
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COPY BOM MODAL */}
      {selectedProjectId && currentProject && (
        <CopyBomModal
          isOpen={showCopyBomModal}
          onClose={() => setShowCopyBomModal(false)}
          currentProject={currentProject}
          gaMatchCandidates={gaMatchCandidates}
          currentUser={currentUser}
          onAdd={onAdd}
          onCopyStructure={onCopyStructure}
          onSuccess={(message) => {
            showToast(message, 'success');
          }}
        />
      )}
    </div>
  );
}
