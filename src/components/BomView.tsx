import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  BomTemplate,
  BomItem,
  MaterialItem,
  MaterialProcessing,
  DrawingRevision,
  Project,
  User,
  OrgSettings,
} from '../types';
import { can } from '../utils/permissions';
import { csvSafeCell, getLocalDateStr } from '../utils/helpers';
import {
  calculateActiveProcessingMetrics,
  computeBomProjectSyncDiff,
  evaluateBomItemStockStatus,
} from '../utils/materialPipelineUtils';
import {
  BomZoneKey,
  classifyBomItemZone,
  computeBomAnalytics,
  isBinarySpreadsheetFile,
  parseBomCsvText,
  parseBomProcess,
  reorderBomItemsById,
  sanitizePdfDownloadName,
} from '../utils/bomUtils';
import {
  computeShortageDeficit,
  findMatchingBomTemplateForDeepLink,
} from '../utils/deepLinkUtils';
import { useUIStore } from '../store';
import { BomTemplateSidebar } from './bom/BomTemplateSidebar';
import { BomSchematicPanel } from './bom/BomSchematicPanel';
import {
  BomDeleteConfirmModal,
  BomGenerateMpModal,
  BomImportModal,
  BomItemFormState,
  BomItemModal,
  BomPlateCalcModal,
  BomTemplateModal,
  TemplateFormState,
} from './bom/BomModals';
import { jsPDF } from 'jspdf';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Box,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderTree,
  Layers,
  ListTree,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface BomViewProps {
  bomTemplates: BomTemplate[];
  materials: MaterialItem[];
  materialProcessings: MaterialProcessing[];
  drawings: DrawingRevision[];
  masterData: any;
  projects: Project[];
  currentUser: User;
  orgSettings?: OrgSettings;
  setActiveTab: (tab: string) => void;
  onAddBomTemplate: (
    template: Omit<BomTemplate, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'createdByName'>
  ) => Promise<void>;
  onUpdateBomTemplate: (id: string, updates: Partial<BomTemplate>) => Promise<void>;
  onDeleteBomTemplate: (id: string) => Promise<void>;
  onAddMaterialProcessing?: (
    projectId: string,
    item:
      | Omit<MaterialProcessing, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>
      | Omit<MaterialProcessing, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>[]
  ) => Promise<void>;
  onSyncBomToProject?: (
    projectId: string,
    bomTemplateId: string,
    stockingMode?: 'warehouse' | 'wip_only'
  ) => Promise<{ added: number; updated: number }>;
}

const STANDARD_MODELS = ['Ultima', 'HPT', 'JEC', 'Other'];

const EMPTY_ITEM_FORM: BomItemFormState = {
  partNumber: '',
  rev: '',
  description: '',
  material: '',
  grade: '',
  pros: '',
  subAssembly: '',
  category: 'plate',
  quantity: 1,
  unit: 'pcs',
  lengthMm: '',
  widthMm: '',
  dimensions: '',
  weightPerUnit: 0,
  drawingRef: '',
  notes: '',
  rawMaterialId: '',
  rawMaterialName: '',
};

export default function BomView({
  bomTemplates,
  materials,
  materialProcessings,
  drawings,
  masterData,
  projects,
  currentUser,
  orgSettings,
  setActiveTab,
  onAddBomTemplate,
  onUpdateBomTemplate,
  onDeleteBomTemplate,
  onAddMaterialProcessing,
  onSyncBomToProject,
}: BomViewProps) {
  const canEdit = can(currentUser, 'manageBom');
  const canDelete = (currentUser?.role || '').toLowerCase() === 'admin';
  const canRequestMaterial = can(currentUser, 'requestMaterial');

  const pendingDeepLink = useUIStore((s) => s.pendingDeepLink);
  const navigateDeepLink = useUIStore((s) => s.navigateDeepLink);
  const clearDeepLink = useUIStore((s) => s.clearDeepLink);

  // Sidebar Filters & Template Selection
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'archived'>('active');
  const [modelFilter, setModelFilter] = useState<string>('all');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const pendingSelectNameRef = useRef<string | null>(null);
  const pendingBomSearchRef = useRef<string | null>(null);

  // Project Scope & Multiplier
  const [showProjectTotals, setShowProjectTotals] = useState<boolean>(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [customProjectUnits, setCustomProjectUnits] = useState<number | null>(null);

  // In-Table Filters, Grouping & Sorting
  const [selectedStageTab, setSelectedStageTab] = useState<string>('all');
  const [partSearchQuery, setPartSearchQuery] = useState<string>('');
  const [stockFilter, setStockFilter] = useState<'all' | 'shortage' | 'untracked'>('all');
  const [zoneFilter, setZoneFilter] = useState<BomZoneKey | null>(null);
  const [isGroupedByStage, setIsGroupedByStage] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [sortField, setSortField] = useState<keyof BomItem>('partNumber');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Inline Editing
  const [editingCell, setEditingCell] = useState<{
    itemId: string;
    field: 'quantity' | 'weightPerUnit';
    value: string;
  } | null>(null);

  // Tools Menu & Schematic Panel
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const [showSchematicAnalytics, setShowSchematicAnalytics] = useState(false);
  const [selectedZone, setSelectedZone] = useState<BomZoneKey | null>(null);

  // Plate Calculator Modal
  const [showPlateCalcModal, setShowPlateCalcModal] = useState(false);
  const [plateCalcData, setPlateCalcData] = useState<{
    lengthMm: number;
    widthMm: number;
    thicknessMm: number;
    quantity: number;
    densityKey: 'wear_7.85' | 'mild_7.85' | 'ss_8.00' | 'al_2.70';
  }>({
    lengthMm: 6000,
    widthMm: 2000,
    thicknessMm: 12,
    quantity: 1,
    densityKey: 'wear_7.85',
  });

  // Template / Item / Delete Modals
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<BomTemplate | null>(null);
  const [templateFormData, setTemplateFormData] = useState<TemplateFormState>({
    name: '',
    model: 'Ultima',
    truckModel: '',
    version: 'v1',
    status: 'active',
    gaNumber: '',
    notes: '',
  });

  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BomItem | null>(null);
  const [itemFormData, setItemFormData] = useState<BomItemFormState>(EMPTY_ITEM_FORM);

  const [deleteDialog, setDeleteDialog] = useState<{
    isOpen: boolean;
    mode: 'template' | 'item';
    targetId: string | null;
    label: string;
  }>({
    isOpen: false,
    mode: 'template',
    targetId: null,
    label: '',
  });

  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Import Modal
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importTargetMode, setImportTargetMode] = useState<'new' | 'existing'>('new');
  const [importRawText, setImportRawText] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importTemplateInfo, setImportTemplateInfo] = useState({
    name: '',
    model: 'Ultima',
    truckModel: '',
    gaNumber: '',
    version: 'v1',
  });
  const [parsedImportItems, setParsedImportItems] = useState<BomItem[]>([]);
  const [importSkippedRows, setImportSkippedRows] = useState(0);
  const [importError, setImportError] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  // Generate Material Processing Modal
  const [isGenerateMpModalOpen, setIsGenerateMpModalOpen] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [unitMultiplier, setUnitMultiplier] = useState<number>(1);
  const [selectedModalProjectId, setSelectedModalProjectId] = useState<string>('');
  const [mpCategoryScope, setMpCategoryScope] = useState<'process_only' | 'plates_structural' | 'all'>('process_only');
  const [mpStockingMode, setMpStockingMode] = useState<'warehouse' | 'wip_only'>('warehouse');
  const [mpModalError, setMpModalError] = useState('');
  const [isGeneratingMp, setIsGeneratingMp] = useState(false);
  const [isSyncingBom, setIsSyncingBom] = useState(false);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    window.dispatchEvent(new CustomEvent('app-toast', { detail: { message, type } }));
  }, []);

  // Close Tools dropdown on outside click or Escape
  useEffect(() => {
    if (!toolsMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [toolsMenuOpen]);

  // Auto-select newly created/duplicated/imported template when synced to state
  useEffect(() => {
    if (!pendingSelectNameRef.current) return;
    const targetName = pendingSelectNameRef.current;
    const match = bomTemplates.find((t) => t.name === targetName);
    if (match) {
      setSelectedTemplateId(match.id);
      if (statusFilter !== 'all' && match.status !== statusFilter) {
        setStatusFilter('all');
      }
      pendingSelectNameRef.current = null;
    }
  }, [bomTemplates, statusFilter]);

  // Available model options (standard + custom models in existing templates)
  const availableModels = useMemo(() => {
    const set = new Set<string>(STANDARD_MODELS);
    bomTemplates.forEach((t) => {
      if (t.model?.trim()) set.add(t.model.trim());
    });
    return Array.from(set);
  }, [bomTemplates]);

  // Filtered Sidebar List
  const filteredTemplates = useMemo(() => {
    return bomTemplates
      .filter((t) => {
        const q = searchQuery.trim().toLowerCase();
        if (q) {
          const matchName = (t.name || '').toLowerCase().includes(q);
          const matchModel = (t.model || '').toLowerCase().includes(q);
          const matchGA = (t.gaNumber || '').toLowerCase().includes(q);
          const matchTruck = (t.truckModel || '').toLowerCase().includes(q);
          if (!matchName && !matchModel && !matchGA && !matchTruck) return false;
        }
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (modelFilter !== 'all' && t.model !== modelFilter) return false;
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
      );
  }, [bomTemplates, searchQuery, statusFilter, modelFilter]);

  const activeTemplates = useMemo(() => bomTemplates.filter((t) => t.status === 'active'), [bomTemplates]);

  const selectedTemplate = useMemo(() => {
    if (selectedTemplateId) {
      const found = bomTemplates.find((t) => t.id === selectedTemplateId);
      if (found) return found;
    }
    if (filteredTemplates.length > 0) return filteredTemplates[0];
    if (activeTemplates.length > 0) return activeTemplates[0];
    return bomTemplates[0] || null;
  }, [selectedTemplateId, bomTemplates, filteredTemplates, activeTemplates]);

  const sidebarStats = useMemo(
    () => ({
      total: bomTemplates.length,
      active: bomTemplates.filter((t) => t.status === 'active').length,
      draft: bomTemplates.filter((t) => t.status === 'draft').length,
    }),
    [bomTemplates]
  );

  // Autocomplete datasets
  const availableGaNumbers = useMemo(() => {
    const set = new Set<string>();
    projects.forEach((p) => {
      if (p.gaNumber) set.add(p.gaNumber);
    });
    if (masterData?.gaNumbers && Array.isArray(masterData.gaNumbers)) {
      masterData.gaNumbers.forEach((g: any) => {
        if (typeof g === 'string') set.add(g);
        else if (g.code) set.add(g.code);
      });
    }
    return Array.from(set).sort();
  }, [projects, masterData]);

  const availableMaterials = useMemo(() => {
    const set = new Set<string>();
    materials.forEach((m) => set.add(m.name));
    if (masterData?.materials && Array.isArray(masterData.materials)) {
      masterData.materials.forEach((m: any) => {
        if (typeof m === 'string') set.add(m);
        else if (m.name) set.add(m.name);
      });
    }
    return Array.from(set).sort();
  }, [materials, masterData]);

  const availableDrawings = useMemo(
    () =>
      drawings.map((d) => ({
        number: d.drawingNumber,
        title: d.title,
        label: `${d.drawingNumber} — ${d.title} (Rev ${d.revision})`,
      })),
    [drawings]
  );

  const rawMaterialChoices = useMemo(
    () => (materials || []).filter((m) => m.category === 'Other' && m.stockType !== 'processed_part'),
    [materials]
  );

  // Matching / Active Linked Project & Multiplier
  const matchingProject = useMemo(() => {
    if (!selectedTemplate?.gaNumber) return null;
    const cleanGa = String(selectedTemplate.gaNumber || '').trim().toUpperCase();
    return projects.find((p) => String(p.gaNumber || '').trim().toUpperCase() === cleanGa) || null;
  }, [selectedTemplate?.gaNumber, projects]);

  const activeLinkedProject = useMemo(() => {
    if (selectedProjectId) {
      return projects.find((p) => p.id === selectedProjectId) || null;
    }
    return matchingProject;
  }, [selectedProjectId, projects, matchingProject]);

  const resolvedTargetProject = useMemo(() => {
    if (selectedModalProjectId) {
      return projects.find((p) => p.id === selectedModalProjectId) || null;
    }
    return activeLinkedProject || matchingProject || (projects.length > 0 ? projects[0] : null);
  }, [selectedModalProjectId, activeLinkedProject, matchingProject, projects]);

  const activeProjectUnits = useMemo(() => {
    if (customProjectUnits !== null && customProjectUnits > 0) return customProjectUnits;
    if (activeLinkedProject) {
      return activeLinkedProject.assemblies?.length ? activeLinkedProject.assemblies.length : 1;
    }
    return 1;
  }, [customProjectUnits, activeLinkedProject]);

  // Reset per-template transient UI when switching templates
  useEffect(() => {
    setSelectedProjectId(null);
    setCustomProjectUnits(null);
    setSelectedStageTab('all');
    if (pendingBomSearchRef.current !== null) {
      setPartSearchQuery(pendingBomSearchRef.current);
      pendingBomSearchRef.current = null;
    } else {
      setPartSearchQuery('');
    }
    setStockFilter('all');
    setZoneFilter(null);
    setSelectedZone(null);
    setEditingCell(null);
    setCollapsedGroups({});
  }, [selectedTemplate?.id]);

  // Consume incoming BOM deep link
  useEffect(() => {
    if (!pendingDeepLink || pendingDeepLink.tab !== 'bom') return;
    if (pendingDeepLink.gaNumber || pendingDeepLink.templateId) {
      setStatusFilter('all');
    }
    const matched = findMatchingBomTemplateForDeepLink(bomTemplates, {
      templateId: pendingDeepLink.templateId,
      gaNumber: pendingDeepLink.gaNumber,
    });
    if (matched) {
      if (pendingDeepLink.searchQuery !== undefined) {
        pendingBomSearchRef.current = pendingDeepLink.searchQuery;
      }
      if (selectedTemplate?.id === matched.id && pendingDeepLink.searchQuery !== undefined) {
        setPartSearchQuery(pendingDeepLink.searchQuery);
        pendingBomSearchRef.current = null;
      }
      setSelectedTemplateId(matched.id);
    } else if (pendingDeepLink.gaNumber) {
      setSearchQuery(pendingDeepLink.gaNumber);
    }
    clearDeepLink();
  }, [pendingDeepLink, bomTemplates, selectedTemplate?.id, clearDeepLink]);

  // Stock Status Helper
  const calculateStockStatus = useCallback(
    (item: BomItem, mult = 1) => {
      const evalRes = evaluateBomItemStockStatus(item, materials || [], mult);
      if (evalRes.status === 'untracked') {
        return {
          status: 'none' as const,
          label: 'Unlinked',
          subLabel: '',
          toneClass: 'text-base-muted',
          currentStock: 0,
          requiredWeight: evalRes.requiredWeightKg,
          comparableRequired: evalRes.comparableRequired,
          deficit: 1,
          matchedMaterial: undefined as MaterialItem | undefined,
          unitMismatch: false,
        };
      }

      const subLabel = `${evalRes.availableStock.toLocaleString()} / ${evalRes.comparableRequired.toLocaleString()} ${evalRes.unitLabel}${evalRes.unitMismatch ? ' (!)' : ''}`;
      const deficit = computeShortageDeficit(evalRes.comparableRequired, evalRes.availableStock);
      if (evalRes.status === 'out') {
        return {
          status: 'no_stock' as const,
          label: 'Out of Stock',
          subLabel,
          toneClass: 'text-base-red font-semibold',
          currentStock: evalRes.availableStock,
          requiredWeight: evalRes.requiredWeightKg,
          comparableRequired: evalRes.comparableRequired,
          deficit,
          matchedMaterial: evalRes.matchedMaterial,
          unitMismatch: evalRes.unitMismatch,
        };
      }
      if (evalRes.status === 'low') {
        return {
          status: 'low_stock' as const,
          label: 'Low Stock',
          subLabel,
          toneClass: 'text-base-accent font-semibold',
          currentStock: evalRes.availableStock,
          requiredWeight: evalRes.requiredWeightKg,
          comparableRequired: evalRes.comparableRequired,
          deficit,
          matchedMaterial: evalRes.matchedMaterial,
          unitMismatch: evalRes.unitMismatch,
        };
      }
      return {
        status: 'sufficient' as const,
        label: 'In Stock',
        subLabel,
        toneClass: 'text-base-green font-semibold',
        currentStock: evalRes.availableStock,
        requiredWeight: evalRes.requiredWeightKg,
        comparableRequired: evalRes.comparableRequired,
        deficit: 0,
        matchedMaterial: evalRes.matchedMaterial,
        unitMismatch: evalRes.unitMismatch,
      };
    },
    [materials]
  );

  // Process Counts
  const dfxProcessCounts = useMemo(() => {
    if (!selectedTemplate?.items) return { total: 0, withProcess: 0, fDfx: 0, dfx: 0, noProcess: 0 };
    let withProcess = 0;
    let fDfx = 0;
    let dfx = 0;
    selectedTemplate.items.forEach((it) => {
      if (!it) return;
      const info = parseBomProcess(it);
      if (info.hasExplicitProcess) {
        withProcess++;
        if (info.isFDfx) fDfx++;
        else if (info.isDfx) dfx++;
      }
    });
    return {
      total: selectedTemplate.items.length,
      withProcess,
      fDfx,
      dfx,
      noProcess: selectedTemplate.items.length - withProcess,
    };
  }, [selectedTemplate]);

  // Stock & Processing Pipeline Summary
  const stockSummary = useMemo(() => {
    if (!selectedTemplate?.items) {
      return {
        shortageCount: 0,
        untrackedCount: 0,
        totalItems: 0,
        consumedInProcessing: 0,
        activeProcessingItems: 0,
        completedProcessingItems: 0,
        stockedProcessingItems: 0,
        alertType: 'green' as 'green' | 'orange' | 'red',
      };
    }

    const activeMult = showProjectTotals ? activeProjectUnits : 1;
    let shortageCount = 0;
    let untrackedCount = 0;
    selectedTemplate.items.forEach((item) => {
      if (!item) return;
      const res = calculateStockStatus(item, activeMult);
      if (res.status === 'no_stock' || res.status === 'low_stock') shortageCount++;
      else if (res.status === 'none') untrackedCount++;
    });

    const procMetrics = calculateActiveProcessingMetrics(
      projects,
      selectedTemplate.gaNumber,
      activeLinkedProject?.id
    );

    let alertType: 'green' | 'orange' | 'red' = 'green';
    if (shortageCount >= 3) alertType = 'red';
    else if (shortageCount >= 1) alertType = 'orange';

    return {
      shortageCount,
      untrackedCount,
      totalItems: selectedTemplate.items.length,
      consumedInProcessing: procMetrics.totalActiveKg,
      activeProcessingItems: procMetrics.totalItems,
      completedProcessingItems: procMetrics.completedItems,
      stockedProcessingItems: procMetrics.stockedItems,
      alertType,
    };
  }, [selectedTemplate, projects, activeLinkedProject?.id, calculateStockStatus, showProjectTotals, activeProjectUnits]);

  const bomSyncDiff = useMemo(() => {
    if (!selectedTemplate || !activeLinkedProject) return null;
    return computeBomProjectSyncDiff(selectedTemplate, activeLinkedProject, activeProjectUnits);
  }, [selectedTemplate, activeLinkedProject, activeProjectUnits]);

  // Dynamic 3D Schematic Analytics
  const schematicAnalytics = useMemo(
    () => computeBomAnalytics(selectedTemplate, showProjectTotals ? activeProjectUnits : 1),
    [selectedTemplate, showProjectTotals, activeProjectUnits]
  );

  // Stage Tabs Summary
  const availableStages = useMemo(() => {
    if (!selectedTemplate?.items) return [];
    const stageMap: Record<string, { name: string; count: number; totalWeight: number }> = {};
    selectedTemplate.items.forEach((item) => {
      if (!item) return;
      const stageName = String(item.subAssembly || item.category || 'Main Body').trim();
      const wt = item.totalWeight || (item.quantity || 0) * (item.weightPerUnit || 0);
      if (!stageMap[stageName]) {
        stageMap[stageName] = { name: stageName, count: 0, totalWeight: 0 };
      }
      stageMap[stageName].count += 1;
      stageMap[stageName].totalWeight += wt;
    });
    return Object.values(stageMap).sort((a, b) => b.totalWeight - a.totalWeight);
  }, [selectedTemplate]);

  // Filtered + Sorted Table Items
  const displayItems = useMemo(() => {
    if (!selectedTemplate?.items) return [];
    const activeMult = showProjectTotals ? activeProjectUnits : 1;
    const q = partSearchQuery.trim().toLowerCase();

    const filtered = selectedTemplate.items.filter((item) => {
      if (!item) return false;
      if (selectedStageTab !== 'all') {
        const stageName = String(item.subAssembly || item.category || 'Main Body').trim();
        if (stageName.toLowerCase() !== selectedStageTab.toLowerCase()) return false;
      }
      if (zoneFilter && classifyBomItemZone(item) !== zoneFilter) return false;

      if (q) {
        const haystack = [
          item.partNumber,
          item.description,
          item.material,
          item.grade,
          item.pros,
          item.subAssembly,
          item.drawingRef,
          item.dimensions,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (stockFilter !== 'all') {
        const st = calculateStockStatus(item, activeMult);
        if (stockFilter === 'shortage' && st.status !== 'no_stock' && st.status !== 'low_stock') return false;
        if (stockFilter === 'untracked' && st.status !== 'none') return false;
      }

      return true;
    });

    return filtered.sort((a, b) => {
      let valA: any = a[sortField] ?? '';
      let valB: any = b[sortField] ?? '';
      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();
      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });
  }, [
    selectedTemplate,
    showProjectTotals,
    activeProjectUnits,
    partSearchQuery,
    selectedStageTab,
    zoneFilter,
    stockFilter,
    calculateStockStatus,
    sortField,
    sortOrder,
  ]);

  const groupedItems = useMemo(() => {
    if (!isGroupedByStage) return null;
    const groups: Record<string, BomItem[]> = {};
    displayItems.forEach((item) => {
      const key = item.subAssembly?.trim() || item.category || 'Main Body';
      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    });
    return groups;
  }, [displayItems, isGroupedByStage]);

  // Material Processing Eligibility
  const eligibleMpItems = useMemo(() => {
    if (!selectedTemplate?.items) return [];
    if (mpCategoryScope === 'all') return selectedTemplate.items;
    if (mpCategoryScope === 'plates_structural') {
      return selectedTemplate.items.filter((it) => {
        if (!it) return false;
        const cat = (it.category || '').toLowerCase().trim();
        return ['plate', 'structural', 'plat', 'besi', 'pipe'].includes(cat);
      });
    }
    return selectedTemplate.items.filter((it) => it && parseBomProcess(it).hasExplicitProcess);
  }, [selectedTemplate, mpCategoryScope]);

  const existingMpPartNos = useMemo(() => {
    const cleanGa = String(selectedTemplate?.gaNumber || resolvedTargetProject?.gaNumber || '')
      .trim()
      .toUpperCase();
    const targetProjId = resolvedTargetProject?.id;
    const set = new Set<string>();
    (materialProcessings || []).forEach((mp) => {
      if (!mp) return;
      const mpGa = String(mp.gaNumber || '').trim().toUpperCase();
      if ((cleanGa && mpGa === cleanGa) || (targetProjId && mp.projectId === targetProjId)) {
        if (mp.partNo) set.add(String(mp.partNo).trim().toLowerCase());
      }
    });
    return set;
  }, [selectedTemplate?.gaNumber, resolvedTargetProject, materialProcessings]);

  const itemsToGenerate = useMemo(() => {
    if (!skipDuplicates) return eligibleMpItems;
    return eligibleMpItems.filter((item) => {
      if (!item) return false;
      const pNo = String(item.partNumber || '').trim().toLowerCase();
      return !pNo || !existingMpPartNos.has(pNo);
    });
  }, [eligibleMpItems, skipDuplicates, existingMpPartNos]);

  // Handlers
  const handleSort = (field: keyof BomItem) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const handleOpenTemplateModal = (template?: BomTemplate) => {
    if (template) {
      setEditingTemplate(template);
      setTemplateFormData({
        name: template.name,
        model: template.model || 'Ultima',
        truckModel: template.truckModel || '',
        version: template.version || 'v1',
        status: template.status || 'active',
        gaNumber: template.gaNumber || '',
        notes: template.notes || '',
      });
    } else {
      setEditingTemplate(null);
      setTemplateFormData({
        name: '',
        model: 'Ultima',
        truckModel: '',
        version: 'v1',
        status: 'active',
        gaNumber: '',
        notes: '',
      });
    }
    setFormError('');
    setIsTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!templateFormData.name.trim()) {
      setFormError('Template Name is required.');
      return;
    }
    setIsSubmitting(true);
    try {
      const cleanName = templateFormData.name.trim();
      if (editingTemplate) {
        await onUpdateBomTemplate(editingTemplate.id, {
          name: cleanName,
          model: templateFormData.model,
          truckModel: templateFormData.truckModel.trim() || undefined,
          version: templateFormData.version.trim() || 'v1',
          status: templateFormData.status,
          gaNumber: templateFormData.gaNumber.trim() || undefined,
          notes: templateFormData.notes.trim() || undefined,
          updatedAt: new Date().toISOString(),
        });
        notify(`Updated BOM template "${cleanName}".`);
      } else {
        pendingSelectNameRef.current = cleanName;
        await onAddBomTemplate({
          name: cleanName,
          model: templateFormData.model,
          truckModel: templateFormData.truckModel.trim() || undefined,
          version: templateFormData.version.trim() || 'v1',
          status: templateFormData.status,
          gaNumber: templateFormData.gaNumber.trim() || undefined,
          notes: templateFormData.notes.trim() || undefined,
          items: [],
          totalEstWeight: 0,
        });
        notify(`Created BOM template "${cleanName}".`);
      }
      setIsTemplateModalOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save BOM template.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDuplicateTemplate = async () => {
    if (!selectedTemplate) return;
    setIsSubmitting(true);
    try {
      const copyName = `${selectedTemplate.name} — Copy`;
      pendingSelectNameRef.current = copyName;
      await onAddBomTemplate({
        name: copyName,
        model: selectedTemplate.model,
        truckModel: selectedTemplate.truckModel,
        version: 'v1',
        status: 'draft',
        gaNumber: undefined,
        items: selectedTemplate.items.map((item) => ({
          ...item,
          id: 'item_' + Math.random().toString(36).slice(2, 11),
        })),
        totalEstWeight: selectedTemplate.totalEstWeight,
        notes: selectedTemplate.notes
          ? `Duplicated from ${selectedTemplate.name}. ${selectedTemplate.notes}`
          : `Duplicated from ${selectedTemplate.name}`,
      });
      notify(`Duplicated template to "${copyName}".`);
    } catch {
      notify('Failed to duplicate BOM template.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenItemModal = (item?: BomItem, prefill?: Partial<BomItemFormState>) => {
    if (item) {
      setEditingItem(item);
      setItemFormData({
        partNumber: item.partNumber,
        rev: item.rev || '',
        description: item.description,
        material: item.material,
        grade: item.grade || '',
        pros: item.pros || '',
        subAssembly: item.subAssembly || '',
        category: item.category,
        quantity: item.quantity,
        unit: item.unit,
        lengthMm: item.lengthMm ? String(item.lengthMm) : '',
        widthMm: item.widthMm ? String(item.widthMm) : '',
        dimensions: item.dimensions || '',
        weightPerUnit: item.weightPerUnit || 0,
        drawingRef: item.drawingRef || '',
        notes: item.notes || '',
        rawMaterialId: item.rawMaterialId || '',
        rawMaterialName: item.rawMaterialName || '',
      });
    } else {
      setEditingItem(null);
      setItemFormData({ ...EMPTY_ITEM_FORM, ...prefill });
    }
    setFormError('');
    setIsItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate) return;
    setFormError('');

    if (!itemFormData.partNumber.trim()) {
      setFormError('Part Number is required.');
      return;
    }
    if (!itemFormData.description.trim()) {
      setFormError('Description is required.');
      return;
    }

    const qty = Number(itemFormData.quantity) || 0;
    const weightPerUnit = Number(itemFormData.weightPerUnit) || 0;
    const totalWeight = Math.round(qty * weightPerUnit * 100) / 100;
    const lengthNum = parseFloat(itemFormData.lengthMm);
    const widthNum = parseFloat(itemFormData.widthMm);
    const linkedRawMat = itemFormData.rawMaterialId
      ? materials.find((m) => m.id === itemFormData.rawMaterialId)
      : undefined;

    let computedDims = itemFormData.dimensions.trim();
    if (!computedDims && lengthNum > 0 && widthNum > 0) {
      computedDims = `${lengthNum} × ${widthNum} mm`;
    }

    const payloadItem: BomItem = {
      ...(editingItem || {}),
      id: editingItem ? editingItem.id : 'item_' + Math.random().toString(36).slice(2, 11),
      partNumber: itemFormData.partNumber.trim().toUpperCase(),
      rev: itemFormData.rev.trim().toUpperCase() || undefined,
      description: itemFormData.description.trim(),
      material: itemFormData.material.trim(),
      grade: itemFormData.grade.trim() || undefined,
      pros: itemFormData.pros.trim().toUpperCase() || undefined,
      subAssembly: itemFormData.subAssembly.trim() || undefined,
      category: itemFormData.category,
      quantity: qty,
      unit: itemFormData.unit,
      lengthMm: Number.isFinite(lengthNum) && lengthNum > 0 ? lengthNum : undefined,
      widthMm: Number.isFinite(widthNum) && widthNum > 0 ? widthNum : undefined,
      dimensions: computedDims || undefined,
      weightPerUnit,
      totalWeight,
      drawingRef: itemFormData.drawingRef.trim() || undefined,
      notes: itemFormData.notes.trim() || undefined,
      rawMaterialId: linkedRawMat?.id || itemFormData.rawMaterialId || undefined,
      rawMaterialName: linkedRawMat?.name || itemFormData.rawMaterialName || undefined,
    };

    const existingItems = selectedTemplate.items || [];
    const updatedItems = editingItem
      ? existingItems.map((it) => (it.id === editingItem.id ? payloadItem : it))
      : [...existingItems, payloadItem];
    const newTotalWeight = updatedItems.reduce((acc, it) => acc + (it.totalWeight || 0), 0);

    setIsSubmitting(true);
    try {
      await onUpdateBomTemplate(selectedTemplate.id, {
        items: updatedItems,
        totalEstWeight: Math.round(newTotalWeight * 100) / 100,
        updatedAt: new Date().toISOString(),
      });
      setIsItemModalOpen(false);
      notify(editingItem ? `Updated ${payloadItem.partNumber}.` : `Added ${payloadItem.partNumber}.`);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save BOM component.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteDialog.targetId) return;
    try {
      if (deleteDialog.mode === 'template') {
        await onDeleteBomTemplate(deleteDialog.targetId);
        setSelectedTemplateId(null);
        notify(`Deleted BOM template "${deleteDialog.label}".`);
      } else if (selectedTemplate) {
        const updatedItems = (selectedTemplate.items || []).filter((it) => it.id !== deleteDialog.targetId);
        const newTotalWeight = updatedItems.reduce((acc, it) => acc + (it.totalWeight || 0), 0);
        await onUpdateBomTemplate(selectedTemplate.id, {
          items: updatedItems,
          totalEstWeight: Math.round(newTotalWeight * 100) / 100,
          updatedAt: new Date().toISOString(),
        });
        notify(`Removed component ${deleteDialog.label}.`);
      }
      setDeleteDialog({ isOpen: false, mode: 'template', targetId: null, label: '' });
    } catch {
      notify('Delete operation failed.', 'error');
    }
  };

  const handleReorderItem = async (itemId: string, direction: 'up' | 'down', visibleIds?: string[]) => {
    if (!selectedTemplate?.items) return;
    const reordered = reorderBomItemsById(selectedTemplate.items, itemId, direction, visibleIds);
    if (reordered === selectedTemplate.items) return;
    try {
      await onUpdateBomTemplate(selectedTemplate.id, {
        items: reordered,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      notify('Failed to reorder component.', 'error');
    }
  };

  const handleSaveInlineCell = async (itemId: string) => {
    if (!editingCell || !selectedTemplate) return;
    const valNum = Number(editingCell.value);
    if (Number.isNaN(valNum) || valNum < 0) {
      setEditingCell(null);
      return;
    }

    const updatedItems = (selectedTemplate.items || []).map((it) => {
      if (it.id !== itemId) return it;
      const newQty = editingCell.field === 'quantity' ? valNum : it.quantity;
      const newWt = editingCell.field === 'weightPerUnit' ? valNum : it.weightPerUnit || 0;
      return {
        ...it,
        [editingCell.field]: valNum,
        totalWeight: Math.round(newQty * newWt * 100) / 100,
      };
    });

    const newTotalWeight = updatedItems.reduce((acc, it) => acc + (it.totalWeight || 0), 0);
    setEditingCell(null);

    try {
      await onUpdateBomTemplate(selectedTemplate.id, {
        items: updatedItems,
        totalEstWeight: Math.round(newTotalWeight * 100) / 100,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      notify('Failed to update component value.', 'error');
    }
  };

  // Import handlers
  const handleOpenImportModal = () => {
    setImportError('');
    setImportFileName('');
    setImportRawText('');
    setParsedImportItems([]);
    setImportSkippedRows(0);
    setImportTemplateInfo({
      name: selectedTemplate ? `${selectedTemplate.name} (Import)` : 'BOM Import GA',
      model: selectedTemplate?.model || 'Ultima',
      truckModel: selectedTemplate?.truckModel || '',
      gaNumber: selectedTemplate?.gaNumber || '',
      version: 'v1',
    });
    setImportTargetMode(selectedTemplate ? 'existing' : 'new');
    setIsImportModalOpen(true);
  };

  const handleImportFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');

    if (isBinarySpreadsheetFile(file.name)) {
      setImportError(
        `Binary Excel file "${file.name}" cannot be read directly. Save as CSV (UTF-8) or copy cells in Excel and paste them into the text box.`
      );
      e.target.value = '';
      return;
    }

    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = (evt.target?.result as string) || '';
      setImportRawText(text);
      const { items, skippedRows } = parseBomCsvText(text);
      setParsedImportItems(items);
      setImportSkippedRows(skippedRows);
      if (!importTemplateInfo.name) {
        const baseName = file.name.replace(/\.[^/.]+$/, '');
        setImportTemplateInfo((prev) => ({ ...prev, name: `BOM — ${baseName}` }));
      }
    };
    reader.readAsText(file);
  };

  const handleImportRawTextChange = (text: string) => {
    setImportError('');
    setImportRawText(text);
    const { items, skippedRows } = parseBomCsvText(text);
    setParsedImportItems(items);
    setImportSkippedRows(skippedRows);
  };

  const handleSaveImport = async () => {
    if (parsedImportItems.length === 0) {
      setImportError('No valid BOM items found to import.');
      return;
    }
    setIsImporting(true);
    setImportError('');
    try {
      const calcWeight = parsedImportItems.reduce((acc, it) => acc + (it.totalWeight || 0), 0);
      if (importTargetMode === 'new') {
        const newName = importTemplateInfo.name.trim() || `BOM GA: ${importTemplateInfo.gaNumber || 'Imported'}`;
        pendingSelectNameRef.current = newName;
        await onAddBomTemplate({
          name: newName,
          model: importTemplateInfo.model || 'Ultima',
          truckModel: importTemplateInfo.truckModel.trim() || undefined,
          gaNumber: importTemplateInfo.gaNumber.trim() || undefined,
          version: importTemplateInfo.version || 'v1',
          status: 'active',
          items: parsedImportItems,
          totalEstWeight: Math.round(calcWeight * 100) / 100,
          notes: `Imported ${parsedImportItems.length} item(s) on ${new Date().toLocaleDateString()}`,
        });
        notify(`Imported ${parsedImportItems.length} item(s) into "${newName}".`);
      } else if (importTargetMode === 'existing' && selectedTemplate) {
        const merged = [...(selectedTemplate.items || []), ...parsedImportItems];
        const totalWt = merged.reduce((acc, it) => acc + (it.totalWeight || 0), 0);
        await onUpdateBomTemplate(selectedTemplate.id, {
          items: merged,
          totalEstWeight: Math.round(totalWt * 100) / 100,
        });
        notify(`Appended ${parsedImportItems.length} item(s) to "${selectedTemplate.name}".`);
      }
      setIsImportModalOpen(false);
    } catch (err: any) {
      setImportError(err?.message || 'Failed to save imported BOM data.');
    } finally {
      setIsImporting(false);
    }
  };

  // Generate & Sync handlers
  const handleOpenGenerateModal = () => {
    if (!selectedTemplate) return;
    const defaultProj = activeLinkedProject || matchingProject || (projects.length > 0 ? projects[0] : null);
    setSelectedModalProjectId(defaultProj?.id || '');
    setUnitMultiplier(activeProjectUnits || 1);
    setMpModalError('');
    setIsGenerateMpModalOpen(true);
  };

  const handleGenerateMaterialProcessing = async () => {
    if (!selectedTemplate || !onAddMaterialProcessing) return;
    setMpModalError('');
    const targetProj = resolvedTargetProject;
    const targetProjId = targetProj?.id || selectedProjectId || '';
    if (!targetProjId) {
      setMpModalError('Please select a target project before generating Material Processing items.');
      return;
    }

    setIsGeneratingMp(true);
    try {
      const targetProjName = targetProj?.client || targetProj?.name || selectedTemplate.name;
      const targetGaNumber = targetProj?.gaNumber || selectedTemplate.gaNumber || '';
      const mult = Math.max(1, unitMultiplier || 1);

      const itemsBatch: Omit<MaterialProcessing, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>[] =
        itemsToGenerate.map((item) => {
          const procInfo = parseBomProcess(item);
          const activeStages = procInfo.activeStages;
          return {
            projectId: targetProjId,
            projectName: targetProjName,
            workOrder: targetProj?.client || selectedTemplate.name,
            gaNumber: targetGaNumber,
            materialName: item.description || item.partNumber || item.material || 'Part Description',
            material: item.material || item.description || item.partNumber,
            grade: item.grade || item.material || 'Standard Grade',
            partNo: item.partNumber || '',
            description: item.description || item.partNumber || '',
            dimensions:
              item.dimensions ||
              (item.lengthMm && item.widthMm ? `${item.lengthMm} × ${item.widthMm} mm` : ''),
            lengthMm: item.lengthMm,
            widthMm: item.widthMm,
            massKg: item.weightPerUnit || 0,
            qty: (item.quantity || 1) * mult,
            unit: item.unit === 'pcs' ? 'pcs' : 'kg',
            assemblyName: item.subAssembly || item.category || 'Main Body',
            bomTemplateId: selectedTemplate.id,
            bomItemId: item.id,
            rawMaterialId: item.rawMaterialId || undefined,
            rawMaterialName: item.rawMaterialName || undefined,
            stockingMode: mpStockingMode,
            activeStages,
            stages: {
              nesting: { pct: 0, status: activeStages.includes('nesting') ? 'pending' : 'skipped' },
              cnc: { pct: 0, status: activeStages.includes('cnc') ? 'pending' : 'skipped' },
              bending: { pct: 0, status: activeStages.includes('bending') ? 'pending' : 'skipped' },
              machining: { pct: 0, status: activeStages.includes('machining') ? 'pending' : 'skipped' },
            },
            overallPct: 0,
            isCompleted: false,
            isStocked: false,
          };
        });

      if (itemsBatch.length > 0) {
        await onAddMaterialProcessing(targetProjId, itemsBatch);
      }

      setIsGenerateMpModalOpen(false);
      notify(`Generated ${itemsBatch.length} item(s) to Material Processing for "${targetProjName}".`);
    } catch {
      setMpModalError('Failed to generate Material Processing items. Please try again.');
    } finally {
      setIsGeneratingMp(false);
    }
  };

  const handleSyncActiveProject = async () => {
    if (!selectedTemplate || !activeLinkedProject || !onSyncBomToProject) return;
    setIsSyncingBom(true);
    try {
      const res = await onSyncBomToProject(activeLinkedProject.id, selectedTemplate.id, mpStockingMode);
      notify(`Synced ${res.added} new and ${res.updated} updated item(s) to ${activeLinkedProject.name}.`);
    } catch {
      notify('Failed to sync BOM with project.', 'error');
    } finally {
      setIsSyncingBom(false);
    }
  };

  // Exports
  const handleExportCSV = () => {
    if (!selectedTemplate) return;
    const headers = [
      'Part No',
      'Rev',
      'Description',
      'Material',
      'Grade',
      'PROS',
      'Stage/Sub-Assy',
      'Qty',
      'Unit',
      'Dimensions',
      'Weight/pcs (kg)',
      'Total Weight (kg)',
      'Drawing Ref',
      'Notes',
    ];
    const rows = (selectedTemplate.items || []).map((it) => [
      csvSafeCell(it.partNumber, false),
      csvSafeCell(it.rev || '', false),
      csvSafeCell(it.description || '', true),
      csvSafeCell(it.material || '', true),
      csvSafeCell(it.grade || '', true),
      csvSafeCell(it.pros || 'Direct', true),
      csvSafeCell(it.subAssembly || it.category || 'Main Body', true),
      it.quantity,
      csvSafeCell(it.unit, false),
      csvSafeCell(it.dimensions || '', true),
      it.weightPerUnit || 0,
      it.totalWeight || 0,
      csvSafeCell(it.drawingRef || '', true),
      csvSafeCell(it.notes || '', true),
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const cleanName = selectedTemplate.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dateStr = getLocalDateStr();
    link.setAttribute('download', `${cleanName}_BOM_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = () => {
    if (!selectedTemplate) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const dateStr = getLocalDateStr();
    const companyTitle = (orgSettings?.companyName || 'EPC CONTROL SYSTEM').toUpperCase();

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(companyTitle, 14, 15);
    doc.setFontSize(11);
    doc.text('BILL OF MATERIALS (BOM)', 14, 21);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Template: ${selectedTemplate.name}`, 14, 29);
    doc.text(`Model: ${selectedTemplate.model} | Version: ${selectedTemplate.version}`, 14, 34);
    if (selectedTemplate.gaNumber) doc.text(`GA Number: ${selectedTemplate.gaNumber}`, 140, 29);
    if (selectedTemplate.truckModel) doc.text(`Truck Model: ${selectedTemplate.truckModel}`, 140, 34);
    doc.text(
      `Date: ${dateStr} | Total Weight: ${(selectedTemplate.totalEstWeight || 0).toLocaleString()} kg`,
      140,
      39
    );

    let startY = 47;
    const headers = ['#', 'Part No', 'Description', 'Material', 'PROS', 'Stage', 'Qty', 'Unit', 'Dimensions', 'Wt/pcs', 'Total Wt'];
    const colWidths = [9, 28, 60, 36, 20, 28, 12, 12, 30, 16, 18];

    const drawHeader = (y: number) => {
      doc.setFillColor(240, 240, 240);
      doc.rect(14, y, 269, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      let x = 14;
      headers.forEach((h, i) => {
        doc.text(h, x + 1.5, y + 4.8);
        x += colWidths[i];
      });
    };

    drawHeader(startY);
    startY += 8;
    doc.setFont('helvetica', 'normal');

    (selectedTemplate.items || []).forEach((item, idx) => {
      if (startY > 185) {
        doc.addPage();
        startY = 15;
        drawHeader(startY);
        startY += 8;
        doc.setFont('helvetica', 'normal');
      }
      let x = 14;
      const rowData = [
        String(idx + 1),
        item.partNumber,
        item.description.length > 34 ? item.description.slice(0, 32) + '..' : item.description,
        item.material.length > 20 ? item.material.slice(0, 18) + '..' : item.material,
        item.pros || 'Direct',
        (item.subAssembly || item.category || 'Main Body').slice(0, 16),
        String(item.quantity),
        item.unit,
        (item.dimensions || '-').slice(0, 18),
        String(item.weightPerUnit || 0),
        String(item.totalWeight || 0),
      ];
      rowData.forEach((val, i) => {
        doc.text(val, x + 1.5, startY + 4);
        x += colWidths[i];
      });
      doc.setDrawColor(225, 225, 225);
      doc.line(14, startY + 6, 283, startY + 6);
      startY += 7;
    });

    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 120);
    doc.text(`Generated by ${orgSettings?.companyName || 'EPC Control System'} — ${new Date().toLocaleString()}`, 14, 198);

    const filename = sanitizePdfDownloadName(`${selectedTemplate.gaNumber || selectedTemplate.name}_BOM_${dateStr}`);
    doc.save(filename);
  };

  // Shared Table Row Renderer (used identically by both Flat and Accordion views)
  const renderItemRow = (item: BomItem, displayIdx: number, visibleIds: string[]) => {
    const activeMult = showProjectTotals ? activeProjectUnits : 1;
    const stockRes = calculateStockStatus(item, activeMult);
    const isShortage = stockRes.status === 'no_stock' || stockRes.status === 'low_stock';
    const baseItemWeight = item.totalWeight || (item.quantity || 0) * (item.weightPerUnit || 0);
    const procInfo = parseBomProcess(item);
    const visPos = visibleIds.indexOf(item.id);

    const processColorClass =
      procInfo.tone === 'purple'
        ? 'text-purple-600 dark:text-purple-300 font-semibold'
        : procInfo.tone === 'blue'
        ? 'text-base-blue font-semibold'
        : procInfo.tone === 'amber'
        ? 'text-base-accent font-semibold'
        : procInfo.tone === 'teal'
        ? 'text-teal-600 dark:text-teal-300 font-semibold'
        : 'text-base-muted';

    return (
      <tr
        key={item.id || `item_${displayIdx}`}
        className={`hover:bg-base-surface2/70 transition-colors ${isShortage ? 'bg-base-red-dim/15' : ''}`}
      >
        <td className="py-2.5 px-3 text-center text-base-muted font-mono tabular-nums">{displayIdx + 1}</td>

        {/* Part No + Rev / Drawing Link */}
        <td className="py-2.5 px-3 align-top">
          <div className="font-mono font-bold text-base-accent whitespace-nowrap">
            {item.partNumber}
            {item.rev && <span className="text-[10px] text-base-muted font-normal ml-1">Rev {item.rev}</span>}
          </div>
          {item.drawingRef && (
            <button
              type="button"
              onClick={() =>
                navigateDeepLink({
                  tab: 'drawings',
                  drawingNumber: item.drawingRef,
                  projectId: activeLinkedProject?.id,
                  openDetail: true,
                })
              }
              className="text-[11px] font-mono text-base-muted hover:text-base-accent hover:underline cursor-pointer block mt-0.5 text-left"
              title={`Open Drawing Register filtered to ${item.drawingRef}`}
            >
              Dwg: {item.drawingRef}
            </button>
          )}
        </td>

        {/* Description */}
        <td className="py-2.5 px-3 font-medium text-base-text max-w-[260px] break-words" title={item.description}>
          {item.description}
        </td>

        {/* Material & Grade */}
        <td className="py-2.5 px-3 text-base-text">
          <span className="font-medium block">{item.material}</span>
          {item.grade && <span className="text-[11px] font-mono text-base-muted">Gr. {item.grade}</span>}
        </td>

        {/* Process Route (Combined PROS + Mfg status cleanly) */}
        <td className="py-2.5 px-3 whitespace-nowrap">
          <button
            type="button"
            onClick={() =>
              navigateDeepLink({
                tab: 'matprocessing',
                projectId: activeLinkedProject?.id,
                searchQuery: item.partNumber,
                subTab: 'stages',
              })
            }
            className="text-left group cursor-pointer"
            title={`Track ${item.partNumber} in Material Processing`}
          >
            <span className={`text-xs font-mono block group-hover:underline ${processColorClass}`}>
              {procInfo.processLabel}
            </span>
            <span className="text-[10px] text-base-muted block">{procInfo.routeHint}</span>
          </button>
        </td>

        {/* Stage / Sub-Assy */}
        <td className="py-2.5 px-3 text-xs text-base-text">
          {item.subAssembly || item.category || 'Main Body'}
        </td>

        {/* Quantity (Inline Edit) */}
        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
          {showProjectTotals ? (
            <div>
              <span className="text-base-accent font-bold">{item.quantity * activeProjectUnits}</span>{' '}
              <span className="text-base-muted text-[11px]">{item.unit}</span>
              <span className="block text-[10px] text-base-muted">{item.quantity}/unit</span>
            </div>
          ) : editingCell?.itemId === item.id && editingCell?.field === 'quantity' ? (
            <input
              type="number"
              autoFocus
              value={editingCell.value}
              onChange={(e) => setEditingCell({ ...editingCell, value: e.target.value })}
              onBlur={() => handleSaveInlineCell(item.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveInlineCell(item.id);
                if (e.key === 'Escape') setEditingCell(null);
              }}
              className="w-16 bg-base-bg border border-base-accent text-right px-1.5 py-0.5 rounded text-xs font-mono font-bold"
            />
          ) : (
            <button
              type="button"
              disabled={!canEdit}
              onClick={() =>
                canEdit && setEditingCell({ itemId: item.id, field: 'quantity', value: String(item.quantity) })
              }
              className={
                canEdit
                  ? 'cursor-pointer hover:bg-base-surface2 px-1.5 py-0.5 rounded transition-colors font-bold text-base-text'
                  : 'font-bold text-base-text'
              }
              title={canEdit ? 'Click to edit quantity' : undefined}
            >
              {item.quantity} <span className="font-normal text-base-muted text-[11px]">{item.unit}</span>
            </button>
          )}
        </td>

        {/* Dimensions */}
        <td className="py-2.5 px-3 font-mono text-[11px] text-base-muted whitespace-nowrap">
          {item.dimensions || '—'}
        </td>

        {/* Weight per unit (Inline Edit) */}
        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
          {editingCell?.itemId === item.id && editingCell?.field === 'weightPerUnit' ? (
            <input
              type="number"
              autoFocus
              value={editingCell.value}
              onChange={(e) => setEditingCell({ ...editingCell, value: e.target.value })}
              onBlur={() => handleSaveInlineCell(item.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveInlineCell(item.id);
                if (e.key === 'Escape') setEditingCell(null);
              }}
              className="w-20 bg-base-bg border border-base-accent text-right px-1.5 py-0.5 rounded text-xs font-mono"
            />
          ) : (
            <button
              type="button"
              disabled={!canEdit}
              onClick={() =>
                canEdit &&
                setEditingCell({ itemId: item.id, field: 'weightPerUnit', value: String(item.weightPerUnit || 0) })
              }
              className={
                canEdit
                  ? 'cursor-pointer hover:bg-base-surface2 px-1.5 py-0.5 rounded transition-colors text-base-text'
                  : 'text-base-text'
              }
              title={canEdit ? 'Click to edit weight per piece' : undefined}
            >
              {item.weightPerUnit || 0}
            </button>
          )}
        </td>

        {/* Total Weight */}
        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-base-text whitespace-nowrap">
          {showProjectTotals ? (
            <div>
              <span>{(baseItemWeight * activeProjectUnits).toLocaleString()}</span>
              <span className="block text-[10px] text-base-muted font-normal">
                {baseItemWeight.toLocaleString()} kg/unit
              </span>
            </div>
          ) : (
            baseItemWeight.toLocaleString()
          )}
        </td>

        {/* Stock Status */}
        <td className="py-2.5 px-3 whitespace-nowrap">
          {stockRes.status === 'none' ? (
            <button
              type="button"
              onClick={() =>
                navigateDeepLink({
                  tab: 'materials',
                  subTab: 'materials',
                  materialTab: 'stock',
                  searchQuery: item.material || item.partNumber,
                })
              }
              className="text-left cursor-pointer hover:underline"
              title="Search Warehouse stock for this material"
            >
              <span className={`text-[11px] block ${stockRes.toneClass}`}>{stockRes.label}</span>
            </button>
          ) : (
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() =>
                  navigateDeepLink({
                    tab: 'materials',
                    subTab: 'materials',
                    materialTab: 'stock',
                    searchQuery: stockRes.matchedMaterial?.name || item.partNumber || item.material,
                  })
                }
                className="text-left cursor-pointer hover:underline block"
                title="Open matching item in Warehouse Stock"
              >
                <span className={`text-[11px] block ${stockRes.toneClass}`}>{stockRes.label}</span>
                {stockRes.subLabel && (
                  <span className="text-[10px] font-mono tabular-nums text-base-muted block">
                    {stockRes.subLabel}
                  </span>
                )}
              </button>
              {isShortage && canRequestMaterial && (
                <button
                  type="button"
                  onClick={() =>
                    navigateDeepLink({
                      tab: 'materials',
                      subTab: 'materials',
                      materialTab: 'requests',
                      openRequestFor: {
                        projectId: activeLinkedProject?.id,
                        materialId: stockRes.matchedMaterial?.id,
                        materialName: stockRes.matchedMaterial?.name || item.material,
                        qty: stockRes.deficit,
                      },
                    })
                  }
                  className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline cursor-pointer block"
                  title="Draft Material Request (MR) for shortage"
                >
                  Request MR →
                </button>
              )}
            </div>
          )}
        </td>

        {/* Actions */}
        <td className="py-2.5 px-3 text-right whitespace-nowrap">
          {canEdit && (
            <div className="flex items-center justify-end gap-0.5">
              <button
                type="button"
                onClick={() => handleReorderItem(item.id, 'up', visibleIds)}
                disabled={visPos <= 0}
                title="Move Up"
                className="p-1 text-base-muted hover:text-base-text disabled:opacity-25 cursor-pointer"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleReorderItem(item.id, 'down', visibleIds)}
                disabled={visPos === -1 || visPos >= visibleIds.length - 1}
                title="Move Down"
                className="p-1 text-base-muted hover:text-base-text disabled:opacity-25 cursor-pointer"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleOpenItemModal(item)}
                title="Edit Component"
                className="p-1 text-base-muted hover:text-base-text cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
              {canDelete && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteDialog({
                      isOpen: true,
                      mode: 'item',
                      targetId: item.id,
                      label: item.partNumber,
                    })
                  }
                  title="Remove Component"
                  className="p-1 text-base-muted hover:text-base-red cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </td>
      </tr>
    );
  };

  // Compact Mobile & Tablet Card Renderer (< lg) for Shop Floor Supervisors
  const renderItemCard = (item: BomItem, displayIdx: number, visibleIds: string[]) => {
    const activeMult = showProjectTotals ? activeProjectUnits : 1;
    const stockRes = calculateStockStatus(item, activeMult);
    const isShortage = stockRes.status === 'no_stock' || stockRes.status === 'low_stock';
    const baseItemWeight = item.totalWeight || (item.quantity || 0) * (item.weightPerUnit || 0);
    const displayWeight = baseItemWeight * activeMult;
    const displayQty = (item.quantity || 0) * activeMult;
    const procInfo = parseBomProcess(item);
    const visPos = visibleIds.indexOf(item.id);

    const processColorClass =
      procInfo.tone === 'purple'
        ? 'text-purple-600 dark:text-purple-300'
        : procInfo.tone === 'blue'
        ? 'text-base-blue'
        : procInfo.tone === 'amber'
        ? 'text-base-accent'
        : procInfo.tone === 'teal'
        ? 'text-teal-600 dark:text-teal-300'
        : 'text-base-muted';

    return (
      <div
        key={`card_${item.id || displayIdx}`}
        className={`rounded-xl border p-3.5 space-y-2.5 flex flex-col justify-between transition-colors ${
          isShortage
            ? 'border-base-red/40 bg-base-red-dim/10'
            : 'border-base-border bg-base-bg/60'
        }`}
      >
        {/* Top Metadata Line */}
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono tabular-nums text-base-muted">#{displayIdx + 1}</span>
              <span className="font-mono font-bold text-xs text-base-accent">
                {item.partNumber}
              </span>
              {item.rev && (
                <span className="font-mono text-[11px] text-base-muted">Rev {item.rev}</span>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                navigateDeepLink({
                  tab: 'materials',
                  subTab: 'materials',
                  materialTab: 'stock',
                  searchQuery: stockRes.matchedMaterial?.name || item.partNumber || item.material,
                })
              }
              className={`text-[11px] font-condensed font-bold uppercase tracking-wide shrink-0 cursor-pointer hover:underline ${stockRes.toneClass}`}
            >
              {stockRes.label}
            </button>
          </div>

          {/* Primary Title */}
          <div className="text-sm font-bold text-base-text leading-snug">
            {item.description}
          </div>

          {/* Clean Unboxed Specs */}
          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-base-muted">
            <span className="font-medium text-base-text">{item.material}</span>
            {item.grade && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">Gr. {item.grade}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{item.subAssembly || item.category || 'Main Body'}</span>
            {item.dimensions && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{item.dimensions}</span>
              </>
            )}
          </div>
          {stockRes.subLabel && (
            <div className="text-[11px] font-mono tabular-nums text-base-muted">
              Stock: {stockRes.subLabel}
            </div>
          )}
        </div>

        {/* Compact 3-Metric Strip */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-base-border/60 text-xs font-mono tabular-nums">
          <div>
            <span className="block text-[10px] font-condensed font-bold uppercase text-base-muted">
              {showProjectTotals ? `Qty (${activeProjectUnits}×)` : 'Qty'}
            </span>
            <span className="font-bold text-base-text">
              {displayQty} <span className="font-sans font-normal text-[11px] text-base-muted">{item.unit}</span>
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-condensed font-bold uppercase text-base-muted">Wt / pcs</span>
            <span className="font-semibold text-base-text">{item.weightPerUnit || 0} kg</span>
          </div>
          <div className="text-right">
            <span className="block text-[10px] font-condensed font-bold uppercase text-base-muted">Total Wt</span>
            <span className="font-bold text-base-accent">{displayWeight.toLocaleString()} kg</span>
          </div>
        </div>

        {/* Touch-Friendly Action Footer */}
        <div className="flex items-center flex-wrap gap-1.5 pt-2 border-t border-base-border/60">
          <button
            type="button"
            onClick={() =>
              navigateDeepLink({
                tab: 'matprocessing',
                projectId: activeLinkedProject?.id,
                searchQuery: item.partNumber,
                subTab: 'stages',
              })
            }
            className={`flex-1 min-h-[40px] px-2.5 rounded-lg bg-base-surface border border-base-border hover:border-base-accent text-xs font-mono font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${processColorClass}`}
          >
            <span className="truncate">{procInfo.processLabel}</span>
          </button>

          {item.drawingRef && (
            <button
              type="button"
              onClick={() =>
                navigateDeepLink({
                  tab: 'drawings',
                  drawingNumber: item.drawingRef,
                  projectId: activeLinkedProject?.id,
                  openDetail: true,
                })
              }
              className="min-h-[40px] px-2.5 rounded-lg bg-base-surface border border-base-border hover:border-base-accent text-xs font-mono text-base-text flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              Dwg {item.drawingRef}
            </button>
          )}

          {isShortage && canRequestMaterial && (
            <button
              type="button"
              onClick={() =>
                navigateDeepLink({
                  tab: 'materials',
                  subTab: 'materials',
                  materialTab: 'requests',
                  openRequestFor: {
                    projectId: activeLinkedProject?.id,
                    materialId: stockRes.matchedMaterial?.id,
                    materialName: stockRes.matchedMaterial?.name || item.material,
                    qty: stockRes.deficit,
                  },
                })
              }
              className="min-h-[40px] px-3 rounded-lg bg-base-accent text-base-accent-fg text-xs font-condensed font-bold uppercase tracking-wider flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              Req MR
            </button>
          )}

          {canEdit && (
            <div className="flex items-center gap-1 ml-auto">
              <button
                type="button"
                onClick={() => handleReorderItem(item.id, 'up', visibleIds)}
                disabled={visPos <= 0}
                aria-label={`Move ${item.partNumber} up`}
                className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-lg border border-base-border bg-base-surface text-base-muted hover:text-base-text disabled:opacity-30 cursor-pointer"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleReorderItem(item.id, 'down', visibleIds)}
                disabled={visPos === -1 || visPos >= visibleIds.length - 1}
                aria-label={`Move ${item.partNumber} down`}
                className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-lg border border-base-border bg-base-surface text-base-muted hover:text-base-text disabled:opacity-30 cursor-pointer"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleOpenItemModal(item)}
                aria-label={`Edit ${item.partNumber}`}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-base-border bg-base-surface text-base-text hover:border-base-accent cursor-pointer"
              >
                <Edit3 className="h-4 w-4" />
              </button>
              {canDelete && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteDialog({
                      isOpen: true,
                      mode: 'item',
                      targetId: item.id,
                      label: item.partNumber,
                    })
                  }
                  aria-label={`Remove ${item.partNumber}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-base-border bg-base-surface text-base-red hover:bg-base-red-dim cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const scopeMultiplier = showProjectTotals ? activeProjectUnits : 1;
  const totalVisibleWeight = (selectedTemplate?.totalEstWeight || 0) * scopeMultiplier;
  const canGenerateMatProcessing = Boolean(selectedTemplate?.items && selectedTemplate.items.length > 0);

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      {/* LEFT: Template Library Sidebar */}
      <BomTemplateSidebar
        canEdit={canEdit}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        modelFilter={modelFilter}
        onModelFilterChange={setModelFilter}
        availableModels={availableModels}
        filteredTemplates={filteredTemplates}
        selectedTemplateId={selectedTemplate?.id || null}
        onSelectTemplate={setSelectedTemplateId}
        sidebarStats={sidebarStats}
        onCreateTemplate={() => handleOpenTemplateModal()}
      />

      {/* RIGHT: Main BOM Workspace */}
      <div className="flex-1 flex flex-col gap-4 min-w-0">
        {!selectedTemplate ? (
          <div className="bg-base-surface border border-base-border rounded-xl p-12 text-center flex flex-col items-center justify-center min-h-[420px]">
            <ListTree className="h-10 w-10 text-base-muted opacity-40 mb-3" />
            <h3 className="font-condensed font-bold text-base uppercase text-base-text">
              No BOM Template Selected
            </h3>
            <p className="text-xs text-base-muted max-w-sm mt-1">
              Select a Bill of Materials template from the sidebar, import a CSV file, or create a new template.
            </p>
            {canEdit && (
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenTemplateModal()}
                  className="px-4 py-2 bg-base-accent hover:bg-base-accent-hover text-white font-condensed font-bold uppercase text-xs rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  Create Template
                </button>
                <button
                  type="button"
                  onClick={handleOpenImportModal}
                  className="px-4 py-2 border border-base-border hover:bg-base-surface2 text-base-text font-condensed font-bold uppercase text-xs rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="h-4 w-4" />
                  Import CSV
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* 1. UNIFIED HEADER + METRICS + SCOPE STRIP */}
            <section className="bg-base-surface border border-base-border rounded-xl p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
              {/* Top Row: Title + Clean Primary Controls */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-base-muted">
                    <span className="font-semibold text-base-text">{selectedTemplate.model}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{selectedTemplate.version}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        selectedTemplate.status === 'active'
                          ? 'text-base-green font-semibold capitalize'
                          : selectedTemplate.status === 'draft'
                          ? 'text-base-accent font-semibold capitalize'
                          : 'capitalize'
                      }
                    >
                      {selectedTemplate.status}
                    </span>
                    {selectedTemplate.gaNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            navigateDeepLink({
                              tab: 'projects',
                              searchQuery: selectedTemplate.gaNumber,
                              openSpotlightProjectId: activeLinkedProject?.id,
                            })
                          }
                          className="font-mono font-semibold text-base-accent hover:underline cursor-pointer"
                          title={`Open Projects matching GA ${selectedTemplate.gaNumber}`}
                        >
                          GA {selectedTemplate.gaNumber}
                        </button>
                      </>
                    )}
                    {selectedTemplate.truckModel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{selectedTemplate.truckModel}</span>
                      </>
                    )}
                  </div>

                  <h1 className="text-xl font-bold text-base-text tracking-tight text-balance">
                    {selectedTemplate.name}
                  </h1>
                </div>

                {/* Focused Action Cluster: max 2 primary buttons + 1 Tools dropdown */}
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenGenerateModal}
                        disabled={!canGenerateMatProcessing}
                        title={
                          canGenerateMatProcessing
                            ? 'Send parts to Material Processing queue'
                            : 'Add BOM items first'
                        }
                        className="flex-1 sm:flex-none min-h-[42px] px-3.5 py-2 bg-base-accent hover:bg-base-accent2 disabled:opacity-50 text-base-accent-fg font-condensed font-bold uppercase tracking-wider text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>Generate Processing</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenItemModal()}
                        className="min-h-[42px] px-3.5 py-2 border border-base-border hover:bg-base-surface2 text-base-text font-condensed font-bold uppercase tracking-wider text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5 text-base-accent" />
                        <span>Add Part</span>
                      </button>
                    </>
                  )}

                  {/* Secondary Tools Dropdown */}
                  <div className="relative" ref={toolsMenuRef}>
                    <button
                      type="button"
                      onClick={() => setToolsMenuOpen((v) => !v)}
                      aria-expanded={toolsMenuOpen}
                      className="min-h-[42px] px-3 py-2 border border-base-border hover:bg-base-surface2 text-base-text font-condensed font-bold uppercase tracking-wider text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                      <span>Tools</span>
                      <ChevronDown className="h-3.5 w-3.5 text-base-muted" />
                    </button>

                    {toolsMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-56 max-w-[85vw] bg-base-surface border border-base-border rounded-xl shadow-lg py-1.5 z-30 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setShowSchematicAnalytics((p) => !p);
                            setToolsMenuOpen(false);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-base-surface2 flex items-center gap-2.5 text-base-text cursor-pointer"
                        >
                          <Box className="h-3.5 w-3.5 text-base-accent" />
                          {showSchematicAnalytics ? 'Hide 3D Schematic & COG' : '3D Schematic & COG'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPlateCalcModal(true);
                            setToolsMenuOpen(false);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-base-surface2 flex items-center gap-2.5 text-base-text cursor-pointer"
                        >
                          <Calculator className="h-3.5 w-3.5 text-base-accent" />
                          Steel Plate Calculator
                        </button>

                        <div className="my-1 border-t border-base-border" />

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setToolsMenuOpen(false);
                              handleOpenImportModal();
                            }}
                            className="w-full px-3.5 py-2 text-left hover:bg-base-surface2 flex items-center gap-2.5 text-base-text cursor-pointer"
                          >
                            <Upload className="h-3.5 w-3.5 text-base-accent" />
                            Import CSV / Paste Excel
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setToolsMenuOpen(false);
                            handleExportCSV();
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-base-surface2 flex items-center gap-2.5 text-base-text cursor-pointer"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5 text-base-green" />
                          Export CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setToolsMenuOpen(false);
                            handleExportPDF();
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-base-surface2 flex items-center gap-2.5 text-base-text cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5 text-base-accent" />
                          Export PDF
                        </button>

                        {(canEdit || canDelete) && <div className="my-1 border-t border-base-border" />}

                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setToolsMenuOpen(false);
                                handleOpenTemplateModal(selectedTemplate);
                              }}
                              className="w-full px-3.5 py-2 text-left hover:bg-base-surface2 flex items-center gap-2.5 text-base-text cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5 text-base-muted" />
                              Edit Template Details
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setToolsMenuOpen(false);
                                handleDuplicateTemplate();
                              }}
                              disabled={isSubmitting}
                              className="w-full px-3.5 py-2 text-left hover:bg-base-surface2 flex items-center gap-2.5 text-base-text cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5 text-base-muted" />
                              Duplicate Template
                            </button>
                          </>
                        )}

                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setToolsMenuOpen(false);
                              setDeleteDialog({
                                isOpen: true,
                                mode: 'template',
                                targetId: selectedTemplate.id,
                                label: selectedTemplate.name,
                              });
                            }}
                            className="w-full px-3.5 py-2 text-left hover:bg-base-red-dim/40 flex items-center gap-2.5 text-base-red cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete Template
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Unboxed Summary Grid (Hairline dividers, tabular-nums) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-base-border">
                <div>
                  <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted block">
                    Components
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-base-text">
                    {selectedTemplate.items?.length || 0} parts
                  </span>
                  <span className="text-[11px] text-base-muted block">
                    {dfxProcessCounts.withProcess} processed ({dfxProcessCounts.fDfx} F DFX · {dfxProcessCounts.dfx} DFX)
                  </span>
                </div>

                <div>
                  <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted block">
                    {showProjectTotals ? `Project Mass (${activeProjectUnits}×)` : 'Base Unit Mass'}
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-base-accent">
                    {totalVisibleWeight.toLocaleString()} kg
                  </span>
                  <span className="text-[11px] text-base-muted font-mono tabular-nums block">
                    {showProjectTotals
                      ? `${(selectedTemplate.totalEstWeight || 0).toLocaleString()} kg / unit`
                      : `${availableStages.length} assembly group(s)`}
                  </span>
                </div>

                <div>
                  <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted block">
                    Stock & Queue
                  </span>
                  <span
                    className={`text-sm font-semibold block ${
                      stockSummary.shortageCount === 0 ? 'text-base-green' : 'text-base-red'
                    }`}
                  >
                    {stockSummary.shortageCount === 0
                      ? 'Warehouse Sufficient'
                      : `${stockSummary.shortageCount} Stock Shortage`}
                  </span>
                  <span className="text-[11px] text-base-muted font-mono tabular-nums block">
                    {stockSummary.activeProcessingItems > 0
                      ? `Queue ${stockSummary.completedProcessingItems}/${stockSummary.activeProcessingItems} done`
                      : `${stockSummary.untrackedCount} unlinked item(s)`}
                  </span>
                </div>

                <div>
                  <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted block">
                    Last Updated
                  </span>
                  <span className="text-sm font-semibold font-mono tabular-nums text-base-text block">
                    {(selectedTemplate.updatedAt || selectedTemplate.createdAt || '').slice(0, 10) || '—'}
                  </span>
                  <span className="text-[11px] text-base-muted truncate block">
                    By {selectedTemplate.createdByName || 'System'}
                  </span>
                </div>
              </div>

              {/* Compact Scope Control + Pipeline Sync Strip */}
              <div className="pt-3 border-t border-base-border flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                  {/* Single Unified Scope Toggle */}
                  <div className="inline-flex items-center bg-base-bg p-0.5 rounded-lg border border-base-border w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setShowProjectTotals(false)}
                      className={`flex-1 sm:flex-none min-h-[38px] px-3 py-1 rounded-md text-[11px] font-condensed font-bold uppercase cursor-pointer whitespace-nowrap ${
                        !showProjectTotals
                          ? 'bg-base-surface2 text-base-text shadow-xs'
                          : 'text-base-muted hover:text-base-text'
                      }`}
                    >
                      1 Unit Base
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowProjectTotals(true)}
                      className={`flex-1 sm:flex-none min-h-[38px] px-3 py-1 rounded-md text-[11px] font-condensed font-bold uppercase cursor-pointer whitespace-nowrap ${
                        showProjectTotals
                          ? 'bg-base-accent text-base-accent-fg shadow-xs'
                          : 'text-base-muted hover:text-base-text'
                      }`}
                    >
                      Project Scope ({activeProjectUnits}×)
                    </button>
                  </div>

                  {/* Linked Project & Multiplier */}
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <select
                      aria-label="Target project for BOM calculation"
                      value={selectedProjectId || matchingProject?.id || ''}
                      onChange={(e) => {
                        setSelectedProjectId(e.target.value || null);
                        setCustomProjectUnits(null);
                      }}
                      className="flex-1 sm:flex-none min-h-[40px] bg-base-bg border border-base-border px-2.5 py-1.5 rounded-lg text-xs text-base-text w-full sm:max-w-[230px] truncate cursor-pointer"
                    >
                      <option value="">
                        {matchingProject
                          ? `Auto: GA ${matchingProject.gaNumber} (${matchingProject.client || matchingProject.name})`
                          : 'Select project for unit count...'}
                      </option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.gaNumber ? `GA ${p.gaNumber}: ` : ''}
                          {p.client || p.name} ({p.assemblies?.length || 1} units)
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={500}
                        aria-label="Unit multiplier"
                        value={activeProjectUnits}
                        onChange={(e) => setCustomProjectUnits(Math.max(1, parseInt(e.target.value, 10) || 1))}
                        className="w-16 min-h-[40px] bg-base-bg border border-base-border px-2 py-1 rounded-lg text-right font-mono tabular-nums font-bold text-xs text-base-accent"
                      />
                      <span className="text-[11px] text-base-muted">units</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto">
                  {activeLinkedProject && bomSyncDiff && bomSyncDiff.hasChanges && canEdit && onSyncBomToProject && (
                    <button
                      type="button"
                      onClick={handleSyncActiveProject}
                      disabled={isSyncingBom}
                      className="flex-1 sm:flex-none min-h-[40px] px-3 py-1.5 bg-base-accent hover:bg-base-accent2 text-base-accent-fg font-condensed font-bold uppercase text-[11px] rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isSyncingBom ? 'animate-spin' : ''}`} />
                      {isSyncingBom
                        ? 'Syncing...'
                        : `Sync (+${bomSyncDiff.missingItems.length} / ${bomSyncDiff.qtyMismatchItems.length} qty)`}
                    </button>
                  )}

                  {activeLinkedProject && (!bomSyncDiff || !bomSyncDiff.hasChanges) && (
                    <button
                      type="button"
                      onClick={() =>
                        navigateDeepLink({
                          tab: 'matprocessing',
                          projectId: activeLinkedProject.id,
                          subTab: 'stages',
                        })
                      }
                      className="flex-1 sm:flex-none min-h-[40px] px-3 py-1.5 border border-base-border hover:bg-base-surface2 text-base-text font-condensed font-bold uppercase text-[11px] rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      title={`Open Material Processing for ${activeLinkedProject.name}`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-base-green" />
                      Processing ({bomSyncDiff?.matchedCount ?? 0}/{bomSyncDiff?.totalBomItems ?? 0})
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      navigateDeepLink({
                        tab: 'materials',
                        subTab: 'materials',
                        materialTab: 'stock',
                        searchQuery: partSearchQuery.trim() || undefined,
                        onlyShortage: stockFilter === 'shortage' && stockSummary.shortageCount > 0,
                      })
                    }
                    className="flex-1 sm:flex-none min-h-[40px] px-3 py-1.5 border border-base-border hover:bg-base-surface2 text-base-text font-condensed font-bold uppercase text-[11px] rounded-lg cursor-pointer whitespace-nowrap flex items-center justify-center"
                    title="Open Warehouse Stock"
                  >
                    Warehouse Stock
                  </button>
                </div>
              </div>
            </section>

            {/* 2. COLLAPSIBLE 3D SCHEMATIC (Real Computed Data) */}
            {showSchematicAnalytics && (
              <BomSchematicPanel
                template={selectedTemplate}
                analytics={schematicAnalytics}
                activeUnits={scopeMultiplier}
                selectedZone={selectedZone}
                onSelectZone={setSelectedZone}
                onClose={() => setShowSchematicAnalytics(false)}
                activeZoneFilter={zoneFilter}
                onFilterByZone={setZoneFilter}
              />
            )}

            {/* 3. DATA TABLE CONTAINER (Stage Tabs + In-Table Search/Stock Filter + Grid) */}
            <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
              {/* Stage Filter Tabs (only shown if > 1 stage exists) */}
              {availableStages.length > 1 && (
                <div className="px-3 sm:px-4 py-2.5 border-b border-base-border bg-base-surface2/60 flex flex-nowrap items-center gap-1.5 overflow-x-auto scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setSelectedStageTab('all')}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedStageTab === 'all'
                        ? 'bg-base-accent text-base-accent-fg'
                        : 'text-base-muted hover:text-base-text hover:bg-base-surface'
                    }`}
                  >
                    All ({selectedTemplate.items?.length || 0})
                  </button>
                  {availableStages.map((stage) => {
                    const isSelected = selectedStageTab.toLowerCase() === stage.name.toLowerCase();
                    const totalWt = selectedTemplate.totalEstWeight || 1;
                    const pct = Math.round((stage.totalWeight / totalWt) * 100);
                    return (
                      <button
                        key={stage.name}
                        type="button"
                        onClick={() => setSelectedStageTab(stage.name)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-base-accent text-base-accent-fg font-semibold'
                            : 'text-base-muted hover:text-base-text hover:bg-base-surface'
                        }`}
                      >
                        <span>{stage.name}</span>
                        <span className={`font-mono tabular-nums text-[11px] ${isSelected ? 'text-base-accent-fg/90' : 'text-base-muted'}`}>
                          {stage.count} · {pct}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* In-Table Search, Stock Filter & Grouping Controls */}
              <div className="px-3 sm:px-4 py-3 border-b border-base-border flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
                  <div className="relative flex-1 w-full sm:max-w-sm min-w-0">
                    <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-base-muted pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Filter parts, material, PROS, drawing..."
                      value={partSearchQuery}
                      onChange={(e) => setPartSearchQuery(e.target.value)}
                      className="w-full min-h-[40px] bg-base-bg border border-base-border pl-9 pr-9 py-2 rounded-lg text-xs text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
                    />
                    {partSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setPartSearchQuery('')}
                        aria-label="Clear part search"
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-base-muted hover:text-base-text cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Stock Filter */}
                  <div className="flex flex-nowrap items-center gap-1 overflow-x-auto scrollbar-none bg-base-bg p-1 rounded-lg border border-base-border text-[11px] font-condensed font-bold uppercase shrink-0">
                    {(
                      [
                        { id: 'all', label: 'All Stock' },
                        { id: 'shortage', label: `Shortage (${stockSummary.shortageCount})` },
                        { id: 'untracked', label: 'Unlinked' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStockFilter(opt.id)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                          stockFilter === opt.id
                            ? 'bg-base-surface2 text-base-text shadow-xs'
                            : 'text-base-muted hover:text-base-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {zoneFilter && (
                    <button
                      type="button"
                      onClick={() => setZoneFilter(null)}
                      className="min-h-[36px] px-2.5 py-1 bg-base-accent-dim text-base-accent rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap self-start sm:self-auto"
                    >
                      Zone: {zoneFilter}
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
                  <span className="text-[11px] font-mono tabular-nums text-base-muted">
                    Showing {displayItems.length} of {selectedTemplate.items?.length || 0}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsGroupedByStage((v) => !v)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-condensed font-bold uppercase border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      isGroupedByStage
                        ? 'bg-base-accent text-base-accent-fg border-base-accent'
                        : 'bg-base-bg text-base-muted border-base-border hover:text-base-text'
                    }`}
                  >
                    <FolderTree className="h-3.5 w-3.5" />
                    {isGroupedByStage ? 'Grouped View' : 'Group by Stage'}
                  </button>
                </div>
              </div>

              {/* Mobile & Tablet Shop Floor Cards View (< lg) */}
              <div className="lg:hidden p-3 sm:p-4 space-y-3">
                {displayItems.length === 0 ? (
                  <div className="text-center py-10 text-base-muted">
                    <Box className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    <p className="font-semibold text-sm text-base-text">
                      {(selectedTemplate.items?.length || 0) === 0
                        ? 'No components in this BOM template'
                        : 'No components match your current filter'}
                    </p>
                    <div className="mt-3 flex items-center justify-center gap-3 flex-wrap">
                      {(partSearchQuery || selectedStageTab !== 'all' || stockFilter !== 'all' || zoneFilter) && (
                        <button
                          type="button"
                          onClick={() => {
                            setPartSearchQuery('');
                            setSelectedStageTab('all');
                            setStockFilter('all');
                            setZoneFilter(null);
                          }}
                          className="min-h-[40px] px-4 rounded-lg border border-base-border text-xs text-base-accent font-semibold cursor-pointer"
                        >
                          Reset Filters
                        </button>
                      )}
                      {canEdit && (selectedTemplate.items?.length || 0) === 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenItemModal()}
                          className="min-h-[40px] px-4 rounded-lg bg-base-accent text-base-accent-fg text-xs font-semibold cursor-pointer"
                        >
                          + Add first part
                        </button>
                      )}
                    </div>
                  </div>
                ) : isGroupedByStage && groupedItems ? (
                  <div className="space-y-3">
                    {Object.entries(groupedItems).map(([groupKey, groupList]) => {
                      const isCollapsed = Boolean(collapsedGroups[groupKey]);
                      const groupWeight = groupList.reduce(
                        (acc, it) => acc + (it.totalWeight || (it.quantity || 0) * (it.weightPerUnit || 0)),
                        0
                      );
                      const scaledGroupWeight = groupWeight * scopeMultiplier;
                      const groupVisibleIds = groupList.map((g) => g.id);

                      return (
                        <div key={`mgrp_${groupKey}`} className="border border-base-border rounded-xl overflow-hidden bg-base-surface">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !isCollapsed }))
                            }
                            className="w-full min-h-[46px] px-3.5 py-2.5 bg-base-surface2 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {isCollapsed ? (
                                <ChevronRight className="h-4 w-4 text-base-muted shrink-0" />
                              ) : (
                                <ChevronDown className="h-4 w-4 text-base-accent shrink-0" />
                              )}
                              <span className="font-condensed font-bold text-xs uppercase tracking-wider text-base-text truncate">
                                {groupKey.replace('_', ' ')}
                              </span>
                              <span className="font-mono text-[11px] text-base-muted shrink-0">
                                ({groupList.length})
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-bold text-xs text-base-accent shrink-0">
                              {scaledGroupWeight.toLocaleString()} kg
                            </span>
                          </button>
                          {!isCollapsed && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3">
                              {groupList.map((item, idx) => renderItemCard(item, idx, groupVisibleIds))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {displayItems.map((item, idx) =>
                      renderItemCard(
                        item,
                        idx,
                        displayItems.map((d) => d.id)
                      )
                    )}
                  </div>
                )}

                {displayItems.length > 0 && (
                  <div className="mt-2 p-3 rounded-xl bg-base-surface2 border border-base-border flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="font-condensed font-bold uppercase text-base-text">
                      {showProjectTotals ? `Total (${activeProjectUnits}×)` : 'Base Total'} · {displayItems.length} parts
                    </span>
                    <div className="flex items-center gap-3 font-bold text-base-accent">
                      <span>{displayItems.reduce((acc, it) => acc + (it.quantity || 0) * scopeMultiplier, 0)} qty</span>
                      <span>
                        {displayItems
                          .reduce(
                            (acc, it) =>
                              acc + (it.totalWeight || (it.quantity || 0) * (it.weightPerUnit || 0)) * scopeMultiplier,
                            0
                          )
                          .toLocaleString()}{' '}
                        kg
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Desktop Table (>= lg) */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-base-surface2 border-b border-base-border text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      <th className="py-2.5 px-3 text-center w-9">#</th>
                      <th className="py-2.5 px-3 cursor-pointer hover:text-base-text" onClick={() => handleSort('partNumber')}>
                        Part No
                      </th>
                      <th className="py-2.5 px-3 cursor-pointer hover:text-base-text" onClick={() => handleSort('description')}>
                        Description
                      </th>
                      <th className="py-2.5 px-3 cursor-pointer hover:text-base-text" onClick={() => handleSort('material')}>
                        Material
                      </th>
                      <th className="py-2.5 px-3 cursor-pointer hover:text-base-text" onClick={() => handleSort('pros')}>
                        Process
                      </th>
                      <th className="py-2.5 px-3 cursor-pointer hover:text-base-text" onClick={() => handleSort('subAssembly')}>
                        Stage
                      </th>
                      <th className="py-2.5 px-3 text-right cursor-pointer hover:text-base-text" onClick={() => handleSort('quantity')}>
                        {showProjectTotals ? `Qty (${activeProjectUnits}×)` : 'Qty'}
                      </th>
                      <th className="py-2.5 px-3">Dimensions</th>
                      <th className="py-2.5 px-3 text-right cursor-pointer hover:text-base-text" onClick={() => handleSort('weightPerUnit')}>
                        Wt/pcs
                      </th>
                      <th className="py-2.5 px-3 text-right cursor-pointer hover:text-base-text" onClick={() => handleSort('totalWeight')}>
                        {showProjectTotals ? `Total (${activeProjectUnits}×)` : 'Total Wt'}
                      </th>
                      <th className="py-2.5 px-3">Stock</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-base-border text-xs">
                    {displayItems.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="text-center py-12 text-base-muted">
                          <Box className="h-8 w-8 mx-auto mb-2 opacity-40" />
                          <p className="font-semibold text-base-text">
                            {(selectedTemplate.items?.length || 0) === 0
                              ? 'No components in this BOM template'
                              : 'No components match your current filter'}
                          </p>
                          <div className="mt-2 flex items-center justify-center gap-3">
                            {(partSearchQuery || selectedStageTab !== 'all' || stockFilter !== 'all' || zoneFilter) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPartSearchQuery('');
                                  setSelectedStageTab('all');
                                  setStockFilter('all');
                                  setZoneFilter(null);
                                }}
                                className="text-xs text-base-accent hover:underline font-semibold cursor-pointer"
                              >
                                Reset Filters
                              </button>
                            )}
                            {canEdit && (selectedTemplate.items?.length || 0) === 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenItemModal()}
                                className="text-xs text-base-accent hover:underline font-semibold cursor-pointer"
                              >
                                + Add first part
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : isGroupedByStage && groupedItems ? (
                      Object.entries(groupedItems).map(([groupKey, groupList]) => {
                        const isCollapsed = Boolean(collapsedGroups[groupKey]);
                        const groupWeight = groupList.reduce(
                          (acc, it) => acc + (it.totalWeight || (it.quantity || 0) * (it.weightPerUnit || 0)),
                          0
                        );
                        const scaledGroupWeight = groupWeight * scopeMultiplier;
                        const groupVisibleIds = groupList.map((g) => g.id);

                        return (
                          <React.Fragment key={groupKey}>
                            <tr className="bg-base-surface2 border-y border-base-border">
                              <td colSpan={9} className="py-2 px-3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !isCollapsed }))
                                  }
                                  className="flex items-center gap-2 font-condensed font-bold text-xs uppercase tracking-wider text-base-text hover:text-base-accent cursor-pointer"
                                >
                                  {isCollapsed ? (
                                    <ChevronRight className="h-4 w-4 text-base-muted" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4 text-base-accent" />
                                  )}
                                  <span>{groupKey.replace('_', ' ')}</span>
                                  <span className="font-mono text-[11px] font-normal text-base-muted">
                                    ({groupList.length} parts)
                                  </span>
                                </button>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-xs text-base-accent">
                                {scaledGroupWeight.toLocaleString()} kg
                              </td>
                              <td colSpan={2} />
                            </tr>
                            {!isCollapsed &&
                              groupList.map((item, idx) => renderItemRow(item, idx, groupVisibleIds))}
                          </React.Fragment>
                        );
                      })
                    ) : (
                      displayItems.map((item, idx) =>
                        renderItemRow(
                          item,
                          idx,
                          displayItems.map((d) => d.id)
                        )
                      )
                    )}
                  </tbody>

                  {displayItems.length > 0 && (
                    <tfoot>
                      <tr className="bg-base-surface2 border-t border-base-border text-xs font-condensed font-bold uppercase text-base-text">
                        <td colSpan={6} className="py-3 px-3">
                          {showProjectTotals
                            ? `Filtered Total (${activeProjectUnits} Units)`
                            : 'Filtered Base Summary (1 Unit)'}
                          : {displayItems.length} parts
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-base-accent">
                          {displayItems.reduce((acc, it) => acc + (it.quantity || 0) * scopeMultiplier, 0)}
                        </td>
                        <td colSpan={2} />
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-base-accent">
                          {displayItems
                            .reduce(
                              (acc, it) =>
                                acc + (it.totalWeight || (it.quantity || 0) * (it.weightPerUnit || 0)) * scopeMultiplier,
                              0
                            )
                            .toLocaleString()}{' '}
                          kg
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          </>
        )}
      </div>

      {/* MODALS */}
      <BomTemplateModal
        isOpen={isTemplateModalOpen}
        editingTemplate={editingTemplate}
        formData={templateFormData}
        onChange={setTemplateFormData}
        onClose={() => setIsTemplateModalOpen(false)}
        onSubmit={handleSaveTemplate}
        availableModels={availableModels}
        availableGaNumbers={availableGaNumbers}
        projects={projects}
        formError={formError}
        isSubmitting={isSubmitting}
      />

      <BomItemModal
        isOpen={isItemModalOpen}
        editingItem={editingItem}
        formData={itemFormData}
        onChange={setItemFormData}
        onClose={() => setIsItemModalOpen(false)}
        onSubmit={handleSaveItem}
        availableMaterials={availableMaterials}
        rawMaterialChoices={rawMaterialChoices}
        availableDrawings={availableDrawings}
        availableStages={availableStages.map((s) => s.name)}
        formError={formError}
        isSubmitting={isSubmitting}
      />

      <BomPlateCalcModal
        isOpen={showPlateCalcModal}
        onClose={() => setShowPlateCalcModal(false)}
        data={plateCalcData}
        onChange={setPlateCalcData}
        canApply={Boolean(canEdit && selectedTemplate)}
        onApplyToNewItem={(dimensions, weightPerUnit, quantity, lengthMm, widthMm, materialHint) => {
          setShowPlateCalcModal(false);
          handleOpenItemModal(undefined, {
            dimensions,
            weightPerUnit,
            quantity,
            lengthMm: String(lengthMm),
            widthMm: String(widthMm),
            material: materialHint,
            category: 'plate',
          });
        }}
      />

      <BomImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        selectedTemplate={selectedTemplate}
        targetMode={importTargetMode}
        onTargetModeChange={setImportTargetMode}
        templateInfo={importTemplateInfo}
        onTemplateInfoChange={setImportTemplateInfo}
        availableModels={availableModels}
        fileName={importFileName}
        rawText={importRawText}
        onFileUpload={handleImportFileUpload}
        onRawTextChange={handleImportRawTextChange}
        parsedItems={parsedImportItems}
        skippedRows={importSkippedRows}
        importError={importError}
        isImporting={isImporting}
        onSaveImport={handleSaveImport}
      />

      <BomGenerateMpModal
        isOpen={isGenerateMpModalOpen}
        onClose={() => setIsGenerateMpModalOpen(false)}
        template={selectedTemplate}
        projects={projects}
        selectedProjectId={selectedModalProjectId}
        onSelectProjectId={setSelectedModalProjectId}
        resolvedTargetProject={resolvedTargetProject}
        unitMultiplier={unitMultiplier}
        onUnitMultiplierChange={setUnitMultiplier}
        dfxCounts={dfxProcessCounts}
        categoryScope={mpCategoryScope}
        onCategoryScopeChange={setMpCategoryScope}
        skipDuplicates={skipDuplicates}
        onSkipDuplicatesChange={setSkipDuplicates}
        stockingMode={mpStockingMode}
        onStockingModeChange={setMpStockingMode}
        existingMpPartNos={existingMpPartNos}
        eligibleItems={eligibleMpItems}
        itemsToGenerate={itemsToGenerate}
        errorMsg={mpModalError}
        isGenerating={isGeneratingMp}
        onGenerate={handleGenerateMaterialProcessing}
      />

      <BomDeleteConfirmModal
        isOpen={deleteDialog.isOpen}
        title={deleteDialog.mode === 'template' ? 'Delete BOM Template' : 'Remove BOM Component'}
        message={
          deleteDialog.mode === 'template'
            ? `Are you sure you want to permanently delete "${deleteDialog.label}" and all of its BOM components?`
            : `Are you sure you want to remove component "${deleteDialog.label}" from this BOM template?`
        }
        confirmLabel={deleteDialog.mode === 'template' ? 'Delete Template' : 'Remove Component'}
        onCancel={() => setDeleteDialog({ isOpen: false, mode: 'template', targetId: null, label: '' })}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
