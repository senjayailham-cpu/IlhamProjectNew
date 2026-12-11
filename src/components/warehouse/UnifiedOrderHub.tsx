import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Layers,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  BomTemplate,
  Employee,
  MaterialConsumptionLog,
  MaterialItem,
  MaterialRequest,
  MaterialRequestStatus,
  MaterialRequestUrgency,
  Project,
  User,
  WireLog,
} from '../../types';
import { can } from '../../utils/permissions';
import { useAppStore } from '../../store/useAppStore';
import { formatCurrency } from '../../utils/costEngine';
import {
  buildCriticalRestockLines,
  buildProjectNeedsSuggestions,
  buildQuickPresetLines,
  buildUnifiedCatalog,
  calculateCartSummary,
  catalogItemToCartLine,
  filterUnifiedCatalog,
  mergeCartLines,
  OrderExecutionMode,
  QuickPresetKey,
  UnifiedCartLine,
  UnifiedCatalogCategory,
  UnifiedCatalogItem,
  validateCartForMode,
} from '../../utils/unifiedOrderEngine';

interface UnifiedOrderHubProps {
  materials: MaterialItem[];
  materialRequests: MaterialRequest[];
  projects: Project[];
  employees: Employee[];
  bomTemplates?: BomTemplate[];
  currentUser: User;
  onAddMaterialRequest: (req: Omit<MaterialRequest, 'id' | 'mrNo'>) => void | Promise<void>;
  onUpdateMaterialRequestStatus: (
    id: string,
    status: MaterialRequestStatus,
    extra?: { approvedBy?: string; rejectedReason?: string; issuedBy?: string }
  ) => void | Promise<void>;
  onAddConsumptionLog: (log: Omit<MaterialConsumptionLog, 'id'>) => Promise<void>;
  onAddWireLog?: (log: Omit<WireLog, 'id'>) => Promise<void>;
  onUpdateMaterialStock: (id: string, newStock: number) => void;
  onNavigateSubTab?: (tab: 'order' | 'materials' | 'consumable' | 'kpi') => void;
}

const CART_STORAGE_KEY = 'unified_order_hub_cart_v1';

const CATEGORY_FILTERS: Array<{
  id: UnifiedCatalogCategory;
  label: string;
}> = [
  { id: 'all', label: 'All Items' },
  { id: 'critical', label: 'Critical Stock' },
  { id: 'project_material', label: 'Project Material' },
  { id: 'wire', label: 'Welding Wire' },
  { id: 'welding_consumable', label: 'Welding Consumable' },
  { id: 'ppe', label: 'PPE / Safety' },
  { id: 'paint_chemical', label: 'Paint & Chemical' },
  { id: 'tools_other', label: 'Tools & Others' },
];

const STOCK_STATUS_DISPLAY: Record<
  UnifiedCatalogItem['stockStatus'],
  { label: string; className: string }
> = {
  out: {
    label: 'Out of Stock',
    className: 'text-red-700 dark:text-red-400 bg-red-500/10 border-red-500/30',
  },
  low: {
    label: 'Low',
    className: 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/30',
  },
  ok: {
    label: 'Healthy',
    className: 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
  },
  project_part: {
    label: 'Project Part',
    className: 'text-sky-700 dark:text-sky-400 bg-sky-500/10 border-sky-500/30',
  },
};

const MR_STATUS_DISPLAY: Record<
  MaterialRequestStatus,
  { label: string; className: string }
> = {
  Draft: {
    label: 'Draft',
    className: 'text-base-muted bg-base-surface2 border-base-border',
  },
  Submitted: {
    label: 'Pending',
    className: 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/30',
  },
  Approved: {
    label: 'Approved',
    className: 'text-sky-700 dark:text-sky-400 bg-sky-500/10 border-sky-500/30',
  },
  Issued: {
    label: 'Issued',
    className: 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
  },
  Rejected: {
    label: 'Rejected',
    className: 'text-red-700 dark:text-red-400 bg-red-500/10 border-red-500/30',
  },
};

export default function UnifiedOrderHub({
  materials,
  materialRequests,
  projects,
  employees,
  bomTemplates: propBomTemplates,
  currentUser,
  onAddMaterialRequest,
  onUpdateMaterialRequestStatus,
  onAddConsumptionLog,
  onAddWireLog,
  onUpdateMaterialStock,
  onNavigateSubTab,
}: UnifiedOrderHubProps) {
  const currency = useAppStore((s) => s.currency);
  const exchangeRates = useAppStore((s) => s.exchangeRates);
  const storeBomTemplates = useAppStore((s) => s.bomTemplates);
  const bomTemplates = propBomTemplates?.length ? propBomTemplates : storeBomTemplates;

  const canRequestMr = can(currentUser, 'requestMaterial');
  const canDirectCheckout =
    can(currentUser, 'issueMaterial') ||
    can(currentUser, 'manageMaterials') ||
    can(currentUser, 'manageWireLog');
  const canApproveOrIssueMr = can(currentUser, 'issueMaterial');

  const activeProjects = useMemo(
    () => projects.filter((p) => !p.isArchived && p.status !== 'completed'),
    [projects]
  );
  const activeEmployees = useMemo(
    () => employees.filter((e) => !e.isExEmployee),
    [employees]
  );

  // Filter & Catalog States
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<UnifiedCatalogCategory>('all');
  const [showProjectBomPanel, setShowProjectBomPanel] = useState(false);

  // Cart State (persisted across tab switches in session)
  const [cartLines, setCartLines] = useState<UnifiedCartLine[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore invalid storage
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartLines));
    } catch {
      // ignore storage quota
    }
  }, [cartLines]);

  // Execution & Context States
  const [executionMode, setExecutionMode] = useState<OrderExecutionMode>(
    canRequestMr ? 'request_mr' : 'direct_checkout'
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedAssemblyId, setSelectedAssemblyId] = useState<string>('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [urgency, setUrgency] = useState<MaterialRequestUrgency>('Normal');
  const [orderDate, setOrderDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState<string>('');

  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  // Inline reject state for mini MR queue (avoids window.prompt)
  const [rejectingMrId, setRejectingMrId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId]
  );

  const selectedAssembly = useMemo(
    () => selectedProject?.assemblies?.find((a) => a.id === selectedAssemblyId) || null,
    [selectedProject, selectedAssemblyId]
  );

  const selectedEmployee = useMemo(
    () => activeEmployees.find((e) => e.id === selectedEmployeeId) || null,
    [activeEmployees, selectedEmployeeId]
  );

  // Build unified catalog including selected project's MaterialProcessing items
  const unifiedCatalog = useMemo(
    () => buildUnifiedCatalog(materials, selectedProject, true),
    [materials, selectedProject]
  );

  const filteredCatalog = useMemo(
    () => filterUnifiedCatalog(unifiedCatalog, searchQuery, categoryFilter),
    [unifiedCatalog, searchQuery, categoryFilter]
  );

  // Quick KPI counts
  const criticalLines = useMemo(() => buildCriticalRestockLines(materials), [materials]);
  const pendingMrCount = useMemo(
    () =>
      materialRequests.filter((mr) => mr.status === 'Submitted' || mr.status === 'Approved').length,
    [materialRequests]
  );

  // Project / BOM smart suggestions for the currently selected project
  const projectSuggestions = useMemo(
    () => buildProjectNeedsSuggestions(selectedProject, bomTemplates, materials, materialRequests),
    [selectedProject, bomTemplates, materials, materialRequests]
  );

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    cartLines.forEach((l) => map.set(l.materialId, l.qty));
    return map;
  }, [cartLines]);

  const cartSummary = useMemo(() => calculateCartSummary(cartLines), [cartLines]);

  const cartValidation = useMemo(
    () => validateCartForMode(cartLines, executionMode, materials),
    [cartLines, executionMode, materials]
  );

  const validationIssueMap = useMemo(() => {
    const map = new Map<string, string>();
    cartValidation.issues.forEach((i) => map.set(i.materialId, i.reason));
    return map;
  }, [cartValidation]);

  const recentMRs = useMemo(
    () =>
      [...materialRequests]
        .sort((a, b) => (b.requestedDate || '').localeCompare(a.requestedDate || ''))
        .slice(0, 4),
    [materialRequests]
  );

  const flashBanner = (msg: string, isError = false) => {
    if (isError) {
      setSubmitSuccess('');
      setSubmitError(msg);
    } else {
      setSubmitError('');
      setSubmitSuccess(msg);
      setTimeout(() => setSubmitSuccess(''), 4500);
    }
  };

  // Cart manipulation helpers
  const handleAddItem = (item: UnifiedCatalogItem, delta = 1) => {
    setSubmitError('');
    setCartLines((prev) => mergeCartLines(prev, [catalogItemToCartLine(item, delta)], 'add_qty'));
  };

  const handleSetItemQty = (materialId: string, nextQty: number) => {
    setSubmitError('');
    if (nextQty <= 0) {
      setCartLines((prev) => prev.filter((l) => l.materialId !== materialId));
      return;
    }
    setCartLines((prev) =>
      prev.map((l) => (l.materialId === materialId ? { ...l, qty: nextQty } : l))
    );
  };

  const handleRemoveLine = (materialId: string) => {
    setSubmitError('');
    setCartLines((prev) => prev.filter((l) => l.materialId !== materialId));
  };

  const handleClearCart = () => {
    setCartLines([]);
    setSubmitError('');
  };

  // 1-Click Accelerator Actions
  const handleAutoFillCritical = () => {
    if (criticalLines.length === 0) {
      flashBanner('All warehouse stock levels are currently healthy.');
      return;
    }
    setCartLines((prev) => mergeCartLines(prev, criticalLines, 'ensure_min'));
    setExecutionMode('request_mr');
    flashBanner(
      `${criticalLines.length} critical stock item(s) added to cart (Submit Order / MR mode).`
    );
  };

  const handleApplyPreset = (presetKey: QuickPresetKey, label: string) => {
    const presetLines = buildQuickPresetLines(presetKey, materials);
    if (presetLines.length === 0) {
      flashBanner(`No matching catalog items found for ${label}.`, true);
      return;
    }
    setCartLines((prev) => mergeCartLines(prev, presetLines, 'add_qty'));
    flashBanner(`${presetLines.length} ${label} item(s) added to cart.`);
  };

  const handleDuplicateLastMr = () => {
    const lastMr = recentMRs[0];
    if (!lastMr || lastMr.items.length === 0) {
      flashBanner('No Material Request history available to duplicate.', true);
      return;
    }
    const restoredLines: UnifiedCartLine[] = lastMr.items.map((line) => {
      const catItem = unifiedCatalog.find((c) => c.id === line.materialId);
      if (catItem) {
        return catalogItemToCartLine(catItem, line.qtyRequested);
      }
      return {
        materialId: line.materialId,
        materialName: line.materialName,
        unit: line.unit,
        qty: line.qtyRequested,
        isWire: Boolean(line.isWire || line.materialId === 'wire'),
        unitCost: 0,
        currentStock: 0,
        minStock: 0,
        category: line.materialId.startsWith('mp_') ? 'Project Material' : 'Other',
        source: line.materialId.startsWith('mp_') ? 'project_processing' : 'warehouse',
      };
    });

    setCartLines((prev) => mergeCartLines(prev, restoredLines, 'ensure_min'));
    if (lastMr.projectId && projects.some((p) => p.id === lastMr.projectId)) {
      setSelectedProjectId(lastMr.projectId);
    }
    setExecutionMode('request_mr');
    flashBanner(`Items from ${lastMr.mrNo} loaded into cart.`);
  };

  const handleInjectAllProjectNeeds = () => {
    if (!selectedProject) {
      flashBanner('Select a project first to pull BOM & Material requirements.', true);
      return;
    }
    if (projectSuggestions.length === 0) {
      flashBanner(`No new item shortages found for project ${selectedProject.name}.`);
      return;
    }
    const lines = projectSuggestions.map((s) =>
      catalogItemToCartLine(s.catalogItem, s.suggestedQty)
    );
    setCartLines((prev) => mergeCartLines(prev, lines, 'ensure_min'));
    setExecutionMode('request_mr');
    setShowProjectBomPanel(false);
    flashBanner(
      `${lines.length} requirement item(s) for ${selectedProject.name} added to cart.`
    );
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    setSubmitError('');
    setSubmitSuccess('');

    if (cartLines.length === 0) {
      setSubmitError('Order cart is empty. Select at least 1 item from the catalog.');
      return;
    }

    if (!cartValidation.valid) {
      setSubmitError(
        cartValidation.issues[0]?.reason || 'Please check item quantities and stock availability.'
      );
      return;
    }

    if (executionMode === 'request_mr') {
      if (!canRequestMr) {
        setSubmitError('Your account does not have permission to submit a Material Request.');
        return;
      }

      submitLockRef.current = true;
      setIsSubmitting(true);
      try {
        const targetProjectId = selectedProject ? selectedProject.id : 'general_stock';
        const targetProjectName = selectedProject ? selectedProject.name : 'General Warehouse Stock';

        await onAddMaterialRequest({
          projectId: targetProjectId,
          projectName: targetProjectName,
          assemblyId: selectedAssembly?.id || undefined,
          assemblyName: selectedAssembly?.name || undefined,
          urgency,
          status: 'Submitted',
          forEmployeeId: selectedEmployee?.id || undefined,
          forEmployeeName: selectedEmployee?.name || undefined,
          forEmployeePosition: selectedEmployee?.position || undefined,
          items: cartLines.map((line) => ({
            materialId: line.materialId,
            materialName: line.materialName,
            unit: line.unit,
            qtyRequested: line.qty,
            isWire: line.isWire || undefined,
            amountKg: line.isWire ? line.qty : undefined,
          })),
          requestedBy: currentUser.name,
          requestedById: currentUser.id,
          requestedDate: orderDate || new Date().toISOString().slice(0, 10),
          notes: notes.trim() || undefined,
        });

        setCartLines([]);
        setNotes('');
        setUrgency('Normal');
        flashBanner(
          `Material Request submitted (${cartLines.length} item(s)) to the approval queue.`
        );
      } catch (err: any) {
        setSubmitError(err?.message || 'Failed to submit Material Request.');
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    // Direct Checkout mode (Direct Workshop Issue)
    if (!canDirectCheckout) {
      setSubmitError(
        'Your account can only submit MRs. Switch to Submit Order / MR mode to send a request.'
      );
      return;
    }
    if (!selectedProject) {
      setSubmitError('Select an active Project to allocate direct consumption costs.');
      return;
    }
    if (!selectedEmployee) {
      setSubmitError('Select the Recipient / Employee taking the material or consumable.');
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const targetDate = orderDate || new Date().toISOString().slice(0, 10);
      const asmId = selectedAssembly?.id || selectedProject.assemblies?.[0]?.id || '';
      const asmName = selectedAssembly?.name || selectedProject.assemblies?.[0]?.name || '';

      for (const line of cartLines) {
        const lineUnitCost = line.unitCost || 0;
        const lineTotalCost = Math.round(line.qty * lineUnitCost);

        if (line.isWire) {
          if (onAddWireLog) {
            await onAddWireLog({
              date: targetDate,
              welderId: selectedEmployee.id,
              welderName: selectedEmployee.name,
              welderPosition: selectedEmployee.position,
              projectId: selectedProject.id,
              projectName: selectedProject.name,
              assemblyId: asmId,
              assemblyName: asmName,
              amountKg: line.qty,
              unitCost: lineUnitCost > 0 ? lineUnitCost : undefined,
              totalCost: lineTotalCost > 0 ? lineTotalCost : undefined,
              notes: notes.trim() || `Unified checkout (${line.materialName})`,
            });
          } else {
            await onAddConsumptionLog({
              date: targetDate,
              materialId: line.materialId,
              materialName: line.materialName,
              unit: line.unit,
              qtyUsed: line.qty,
              unitCost: lineUnitCost > 0 ? lineUnitCost : undefined,
              totalCost: lineTotalCost > 0 ? lineTotalCost : undefined,
              projectId: selectedProject.id,
              projectName: selectedProject.name,
              assemblyId: asmId || undefined,
              assemblyName: asmName || undefined,
              issuedBy: currentUser.name,
              employeeId: selectedEmployee.id,
              employeeName: selectedEmployee.name,
              employeePosition: selectedEmployee.position,
              category: 'Wire',
              notes: notes.trim() || 'Unified checkout',
            });
          }

          // Deduct stock if backed by real warehouse MaterialItem and not already deducted by onAddConsumptionLog
          if (onAddWireLog && line.source === 'warehouse' && line.materialId !== 'wire') {
            const liveMat = materials.find((m) => m.id === line.materialId);
            if (liveMat) {
              onUpdateMaterialStock(
                liveMat.id,
                Math.max(0, Number((liveMat.currentStock - line.qty).toFixed(2)))
              );
            }
          }
        } else {
          await onAddConsumptionLog({
            date: targetDate,
            materialId: line.materialId,
            materialName: line.materialName,
            unit: line.unit,
            qtyUsed: line.qty,
            unitCost: lineUnitCost > 0 ? lineUnitCost : undefined,
            totalCost: lineTotalCost > 0 ? lineTotalCost : undefined,
            projectId: selectedProject.id,
            projectName: selectedProject.name,
            assemblyId: asmId || undefined,
            assemblyName: asmName || undefined,
            issuedBy: currentUser.name,
            employeeId: selectedEmployee.id,
            employeeName: selectedEmployee.name,
            employeePosition: selectedEmployee.position,
            category:
              line.category === 'Project Material' ? 'Other' : line.category,
            notes: notes.trim() || 'Unified checkout',
          });
        }
      }

      const issuedCount = cartLines.length;
      setCartLines([]);
      setNotes('');
      flashBanner(
        `${issuedCount} item(s) issued to ${selectedEmployee.name} & charged to project ${selectedProject.name}.`
      );
    } catch (err: any) {
      setSubmitError(err?.message || 'Failed to record direct issue.');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Operational Summary Strip */}
      <div className="bg-base-surface border border-base-border rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-base-accent" />
            <h2 className="text-base font-condensed font-bold uppercase tracking-wide text-base-text">
              Unified Material &amp; Consumable Order
            </h2>
          </div>
          <p className="text-xs text-base-muted">
            Pick project materials, welding wire, consumables &amp; PPE in one cart — then submit an MR or issue directly to the workshop.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={() => setCategoryFilter('critical')}
            className="text-left px-3 py-2 rounded-lg bg-base-surface2 border border-base-border hover:border-amber-500/40 transition-colors cursor-pointer"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-base-muted">
              Critical Stock
            </div>
            <div className="text-base font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {criticalLines.length} items
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSubTab?.('materials')}
            className="text-left px-3 py-2 rounded-lg bg-base-surface2 border border-base-border hover:border-base-text/30 transition-colors cursor-pointer"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-base-muted">
              Active MRs
            </div>
            <div className="text-base font-mono font-bold tabular-nums text-base-text">
              {pendingMrCount} docs
            </div>
          </button>

          <div className="px-3 py-2 rounded-lg bg-base-surface2 border border-base-border">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-base-muted">
              Cart
            </div>
            <div className="text-base font-mono font-bold tabular-nums text-base-accent">
              {cartSummary.totalLines} items
            </div>
          </div>
        </div>
      </div>

      {/* Main Split-View: Left 8 Cols Catalog + Accelerators | Right 4 Cols Cart + Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN — UNIFIED CATALOG & 1-CLICK ACCELERATORS */}
        <div className="lg:col-span-8 space-y-3">
          {/* 1-Click Accelerator Toolbar */}
          <div className="bg-base-surface border border-base-border rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-base-accent" />
                1-Click Quick Fill
              </span>
              <span className="text-[11px] text-base-muted hidden sm:inline">
                Auto-fill cart from warehouse shortages, project BOMs, or shift kits
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAutoFillCritical}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Auto-Fill Critical Stock ({criticalLines.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowProjectBomPanel((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showProjectBomPanel
                    ? 'border-base-accent bg-base-accent text-base-accent-fg'
                    : 'border-base-border bg-base-surface2 text-base-text hover:bg-base-surface'
                }`}
              >
                <Boxes className="h-3.5 w-3.5" />
                <span>Pull Project / BOM Needs</span>
              </button>

              <button
                type="button"
                onClick={() => handleApplyPreset('welder_shift', 'Welder Shift Kit')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-base-border bg-base-surface2 text-base-text hover:border-base-accent/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3 w-3 text-base-accent" />
                <span>Welder Kit</span>
              </button>

              <button
                type="button"
                onClick={() => handleApplyPreset('fitter_shift', 'Fitter Shift Kit')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-base-border bg-base-surface2 text-base-text hover:border-base-accent/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3 w-3 text-base-accent" />
                <span>Fitter Kit</span>
              </button>

              <button
                type="button"
                onClick={() => handleApplyPreset('painting_prep', 'Painting Kit')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-base-border bg-base-surface2 text-base-text hover:border-base-accent/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3 w-3 text-base-accent" />
                <span>Painting Kit</span>
              </button>

              <button
                type="button"
                onClick={handleDuplicateLastMr}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-base-border bg-base-surface2 text-base-muted hover:text-base-text transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Copy className="h-3 w-3" />
                <span>Duplicate Last MR</span>
              </button>
            </div>

            {/* Expandable Smart Project/BOM Need Drawer */}
            {showProjectBomPanel && (
              <div className="mt-2 pt-3 border-t border-base-border space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                  <div className="flex items-center gap-2 flex-1">
                    <label className="text-xs font-semibold text-base-muted shrink-0">
                      Target Project:
                    </label>
                    <select
                      value={selectedProjectId}
                      onChange={(e) => {
                        setSelectedProjectId(e.target.value);
                        setSelectedAssemblyId('');
                      }}
                      className="flex-1 max-w-sm bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5 text-xs text-base-text focus:outline-none focus:border-base-accent"
                    >
                      <option value="">-- Select Active Project --</option>
                      {activeProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.client})
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedProject && projectSuggestions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleInjectAllProjectNeeds}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-base-accent text-base-accent-fg hover:bg-base-accent2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add All ({projectSuggestions.length} items)</span>
                    </button>
                  )}
                </div>

                {!selectedProject ? (
                  <p className="text-xs text-base-muted">
                    Select a project above to view Material Processing parts &amp; BOM requirements not yet covered by an MR.
                  </p>
                ) : projectSuggestions.length === 0 ? (
                  <p className="text-xs text-base-muted">
                    No unfulfilled Material Processing parts or warehouse BOM items remain for this project.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto border border-base-border rounded-lg divide-y divide-base-border">
                    {projectSuggestions.map((s) => (
                      <div
                        key={s.catalogItem.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-base-surface2/50"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-base-text truncate">
                            {s.catalogItem.name}
                          </div>
                          <div className="text-[11px] text-base-muted truncate">{s.reason}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-semibold tabular-nums text-base-text">
                            +{s.suggestedQty} {s.catalogItem.unit}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAddItem(s.catalogItem, s.suggestedQty)}
                            className="px-2 py-1 rounded border border-base-accent/40 text-base-accent hover:bg-base-accent-dim font-semibold cursor-pointer whitespace-nowrap"
                          >
                            + Add
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Unified Search + Category Filter Strip + Dense Catalog Table */}
          <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            {/* Search & Category Header */}
            <div className="p-3 border-b border-base-border space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-base-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search material name, welding wire, consumables, part code, or rack location..."
                    className="w-full bg-base-surface2 border border-base-border rounded-lg pl-9 pr-3 py-2 text-xs text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
                  />
                </div>
                {onNavigateSubTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateSubTab('materials')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-base-border bg-base-surface2 text-base-text hover:bg-base-surface transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Package className="h-3.5 w-3.5" />
                    <span>Manage Master Stock</span>
                  </button>
                )}
              </div>

              {/* Category Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {CATEGORY_FILTERS.map((cat) => {
                  const isActive = categoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-base-accent text-base-accent-fg border-base-accent'
                          : 'bg-base-surface2 text-base-muted border-base-border hover:text-base-text'
                      }`}
                    >
                      {cat.label}
                      {cat.id === 'critical' && criticalLines.length > 0 ? ` (${criticalLines.length})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Catalog Table */}
            {filteredCatalog.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Package className="h-8 w-8 text-base-muted mx-auto opacity-60" />
                <div className="text-sm font-semibold text-base-text">
                  No items match the current filter
                </div>
                <p className="text-xs text-base-muted">
                  {categoryFilter === 'project_material' && !selectedProject
                    ? 'Select a target Project in the cart on the right to view project Material Processing parts.'
                    : 'Try a different search keyword or select another category.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter('all');
                  }}
                  className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-base-border bg-base-surface2 text-base-text hover:bg-base-surface cursor-pointer"
                >
                  Reset Filter
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[580px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-base-surface2 border-b border-base-border text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    <tr>
                      <th className="py-2.5 px-3">Item &amp; Code</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3 text-right">Stock / Min</th>
                      <th className="py-2.5 px-3 text-right">Unit Price</th>
                      <th className="py-2.5 px-3 text-right w-36">Order</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-border text-xs">
                    {filteredCatalog.map((item) => {
                      const inCartQty = cartQtyMap.get(item.id) || 0;
                      const statusCfg = STOCK_STATUS_DISPLAY[item.stockStatus];

                      return (
                        <tr
                          key={item.id}
                          className={`hover:bg-base-surface2/60 transition-colors ${
                            inCartQty > 0 ? 'bg-base-accent-dim/40' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-base-text leading-snug">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-base-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                              {item.partNumber && (
                                <span className="font-mono">{item.partNumber}</span>
                              )}
                              {item.location && <span>• {item.location}</span>}
                              {item.notes && <span>• {item.notes}</span>}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="text-base-text font-medium">{item.categoryLabel}</div>
                            <span
                              className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${statusCfg.className}`}
                            >
                              {statusCfg.label}
                            </span>
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                            {item.source === 'project_processing' ? (
                              <span className="text-base-muted">Non-stock</span>
                            ) : (
                              <div>
                                <span
                                  className={`font-bold ${
                                    item.stockStatus === 'out'
                                      ? 'text-red-600 dark:text-red-400'
                                      : item.stockStatus === 'low'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-base-text'
                                  }`}
                                >
                                  {item.currentStock}
                                </span>{' '}
                                <span className="text-base-muted">
                                  / {item.minStock} {item.unit}
                                </span>
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-base-text">
                            {item.unitCost > 0
                              ? formatCurrency(item.unitCost, currency, exchangeRates)
                              : '—'}
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {inCartQty > 0 ? (
                              <div className="inline-flex items-center border border-base-accent/40 rounded-lg bg-base-surface2 overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => handleSetItemQty(item.id, inCartQty - 1)}
                                  className="p-1.5 hover:bg-base-surface text-base-text cursor-pointer"
                                  title="Decrease"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="px-2 font-mono font-bold tabular-nums text-base-text min-w-[2.25rem] text-center">
                                  {inCartQty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleAddItem(item, 1)}
                                  className="p-1.5 hover:bg-base-surface text-base-accent cursor-pointer"
                                  title="Increase"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleAddItem(item, 1)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-base-accent/40 text-base-accent hover:bg-base-accent hover:text-base-accent-fg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Order</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN — PERSISTENT UNIFIED CART + MINI APPROVAL QUEUE */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleSubmitOrder}
            className="bg-base-surface border border-base-border rounded-xl overflow-hidden"
          >
            {/* Cart Header */}
            <div className="px-4 py-3 border-b border-base-border flex items-center justify-between gap-2 bg-base-surface2/60">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-base-accent" />
                <h3 className="text-sm font-condensed font-bold uppercase tracking-wider text-base-text">
                  Order Cart ({cartSummary.totalLines})
                </h3>
              </div>
              {cartLines.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearCart}
                  className="text-[11px] font-semibold text-base-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="p-4 space-y-3.5">
              {/* Mode Switcher */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-base-muted">
                  Execution Mode
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-base-surface2 border border-base-border">
                  <button
                    type="button"
                    onClick={() => {
                      setExecutionMode('request_mr');
                      setSubmitError('');
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      executionMode === 'request_mr'
                        ? 'bg-base-accent text-base-accent-fg'
                        : 'text-base-muted hover:text-base-text'
                    }`}
                  >
                    Submit Order / MR
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExecutionMode('direct_checkout');
                      setSubmitError('');
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      executionMode === 'direct_checkout'
                        ? 'bg-base-accent text-base-accent-fg'
                        : 'text-base-muted hover:text-base-text'
                    }`}
                  >
                    Direct Checkout
                  </button>
                </div>
                <p className="text-[11px] text-base-muted leading-snug">
                  {executionMode === 'request_mr'
                    ? 'Creates a Material Request document (supports 0-stock restock or project parts).'
                    : 'Immediately deducts warehouse stock & logs costs to the Wire / Consumption Log.'}
                </p>
              </div>

              {/* Project, Assembly, Receiver Metadata */}
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-base-muted mb-1">
                    Project / Work Order{' '}
                    {executionMode === 'direct_checkout' ? (
                      <span className="text-red-500">*</span>
                    ) : (
                      '(Optional)'
                    )}
                  </label>
                  <select
                    value={selectedProjectId}
                    onChange={(e) => {
                      setSelectedProjectId(e.target.value);
                      setSelectedAssemblyId('');
                    }}
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-2.5 py-2 text-xs text-base-text focus:outline-none focus:border-base-accent"
                  >
                    <option value="">
                      {executionMode === 'request_mr'
                        ? 'General Warehouse Stock (Non-Project)'
                        : '-- Select Active Project --'}
                    </option>
                    {activeProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {p.client}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedProject && selectedProject.assemblies && selectedProject.assemblies.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-semibold text-base-muted mb-1">
                      Sub-Assembly / Task
                    </label>
                    <select
                      value={selectedAssemblyId}
                      onChange={(e) => setSelectedAssemblyId(e.target.value)}
                      className="w-full bg-base-surface2 border border-base-border rounded-lg px-2.5 py-2 text-xs text-base-text focus:outline-none focus:border-base-accent"
                    >
                      <option value="">-- General / All Assemblies --</option>
                      {selectedProject.assemblies.map((asm) => (
                        <option key={asm.id} value={asm.id}>
                          {asm.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-base-muted mb-1">
                      Recipient{' '}
                      {executionMode === 'direct_checkout' ? (
                        <span className="text-red-500">*</span>
                      ) : (
                        '(Optional)'
                      )}
                    </label>
                    <select
                      value={selectedEmployeeId}
                      onChange={(e) => setSelectedEmployeeId(e.target.value)}
                      className="w-full bg-base-surface2 border border-base-border rounded-lg px-2.5 py-2 text-xs text-base-text focus:outline-none focus:border-base-accent"
                    >
                      <option value="">
                        {executionMode === 'direct_checkout'
                          ? '-- Select Employee --'
                          : 'Requester themselves'}
                      </option>
                      {activeEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} ({emp.position})
                        </option>
                      ))}
                    </select>
                  </div>

                  {executionMode === 'request_mr' ? (
                    <div>
                      <label className="block text-[11px] font-semibold text-base-muted mb-1">
                        MR Urgency
                      </label>
                      <select
                        value={urgency}
                        onChange={(e) => setUrgency(e.target.value as MaterialRequestUrgency)}
                        className="w-full bg-base-surface2 border border-base-border rounded-lg px-2.5 py-2 text-xs text-base-text focus:outline-none focus:border-base-accent"
                      >
                        <option value="Normal">Normal</option>
                        <option value="Urgent">Urgent</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-base-muted mb-1">
                        Usage Date
                      </label>
                      <input
                        type="date"
                        value={orderDate}
                        onChange={(e) => setOrderDate(e.target.value)}
                        className="w-full bg-base-surface2 border border-base-border rounded-lg px-2.5 py-2 text-xs font-mono text-base-text focus:outline-none focus:border-base-accent"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Short note (e.g., Shift 1 needs / floor repair)..."
                    className="w-full bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5 text-xs text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
                  />
                </div>
              </div>

              {/* Cart Items List */}
              <div className="border-t border-base-border pt-3">
                {cartLines.length === 0 ? (
                  <div className="py-6 text-center space-y-1.5 bg-base-surface2/50 rounded-lg border border-dashed border-base-border px-3">
                    <Layers className="h-6 w-6 text-base-muted mx-auto opacity-60" />
                    <div className="text-xs font-semibold text-base-text">
                      Your cart is empty
                    </div>
                    <p className="text-[11px] text-base-muted">
                      Click <span className="font-semibold text-base-text">+ Order</span> in the left catalog or use the 1-Click Quick Fill buttons.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                    {cartLines.map((line) => {
                      const lineIssue = validationIssueMap.get(line.materialId);
                      const lineSubtotal = Math.round(line.qty * (line.unitCost || 0));

                      return (
                        <div
                          key={line.materialId}
                          className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                            lineIssue
                              ? 'border-red-500/40 bg-red-500/5'
                              : 'border-base-border bg-base-surface2/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-base-text truncate">
                                {line.materialName}
                              </div>
                              <div className="text-[11px] text-base-muted flex items-center gap-1.5">
                                <span>{line.category}</span>
                                {line.partNumber && (
                                  <span className="font-mono">• {line.partNumber}</span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(line.materialId)}
                              className="text-base-muted hover:text-red-600 dark:hover:text-red-400 p-0.5 cursor-pointer shrink-0"
                              title="Remove item"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0.1}
                                step="any"
                                value={line.qty}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value);
                                  handleSetItemQty(
                                    line.materialId,
                                    isNaN(val) ? 0 : val
                                  );
                                }}
                                className="w-20 bg-base-surface border border-base-border rounded px-2 py-1 text-xs font-mono font-bold tabular-nums text-base-text focus:outline-none focus:border-base-accent"
                              />
                              <span className="text-[11px] text-base-muted font-medium">
                                {line.unit}
                              </span>
                            </div>

                            <div className="text-right font-mono tabular-nums text-base-text font-semibold">
                              {lineSubtotal > 0
                                ? formatCurrency(lineSubtotal, currency, exchangeRates)
                                : '—'}
                            </div>
                          </div>

                          {lineIssue && (
                            <div className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                              {lineIssue}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mode Validation Hint to switch back to MR */}
              {!cartValidation.valid &&
                executionMode === 'direct_checkout' &&
                cartLines.length > 0 && (
                  <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                    <span>Some items are non-stock or lack stock for direct checkout.</span>
                    <button
                      type="button"
                      onClick={() => setExecutionMode('request_mr')}
                      className="px-2 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Switch to MR
                    </button>
                  </div>
                )}

              {/* Error / Success Alerts */}
              {submitError && (
                <div className="p-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              {submitSuccess && (
                <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitSuccess}</span>
                </div>
              )}

              {/* Totals & Primary CTA */}
              <div className="border-t border-base-border pt-3 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-base-muted">
                    Total ({cartSummary.totalLines} types •{' '}
                    <span className="font-mono tabular-nums">{cartSummary.totalQty}</span> units)
                  </span>
                  <span className="text-sm font-mono font-bold tabular-nums text-base-text">
                    {formatCurrency(cartSummary.estimatedCostIdr, currency, exchangeRates)}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || cartLines.length === 0}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-accent text-base-accent-fg hover:bg-base-accent2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {executionMode === 'request_mr' ? (
                    <>
                      <FileText className="h-4 w-4" />
                      <span>
                        {isSubmitting ? 'Submitting...' : 'Submit Material Request'}
                      </span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="h-4 w-4" />
                      <span>
                        {isSubmitting ? 'Processing...' : 'Issue & Log Consumption'}
                      </span>
                    </>
                  )}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </form>

          {/* Mini Approval & MR History Queue */}
          <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-base-border flex items-center justify-between gap-2 bg-base-surface2/60">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-base-muted" />
                <h4 className="text-xs font-condensed font-bold uppercase tracking-wider text-base-text">
                  Recent MR Queue
                </h4>
              </div>
              {onNavigateSubTab && (
                <button
                  type="button"
                  onClick={() => onNavigateSubTab('materials')}
                  className="text-[11px] font-semibold text-base-accent hover:underline cursor-pointer"
                >
                  View All
                </button>
              )}
            </div>

            {recentMRs.length === 0 ? (
              <div className="p-4 text-center text-xs text-base-muted">
                No Material Requests recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-base-border">
                {recentMRs.map((mr) => {
                  const mrStatusCfg = MR_STATUS_DISPLAY[mr.status] || MR_STATUS_DISPLAY.Submitted;
                  const isRejecting = rejectingMrId === mr.id;

                  return (
                    <div key={mr.id} className="p-3 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-base-text">
                            {mr.mrNo}
                          </div>
                          <div className="text-[11px] text-base-muted truncate">
                            {mr.projectName} • {mr.items.length} items
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${mrStatusCfg.className}`}
                        >
                          {mrStatusCfg.label}
                        </span>
                      </div>

                      {canApproveOrIssueMr &&
                        (mr.status === 'Submitted' || mr.status === 'Approved') && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {mr.status === 'Submitted' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateMaterialRequestStatus(mr.id, 'Approved', {
                                    approvedBy: currentUser.name,
                                  })
                                }
                                className="px-2 py-1 rounded text-[11px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/30 hover:bg-sky-500/20 cursor-pointer"
                              >
                                Approve
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateMaterialRequestStatus(mr.id, 'Issued', {
                                  approvedBy: mr.approvedBy || currentUser.name,
                                  issuedBy: currentUser.name,
                                })
                              }
                              className="px-2 py-1 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20 cursor-pointer"
                            >
                              Issue Stock
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingMrId(isRejecting ? null : mr.id);
                                setRejectReasonInput('');
                              }}
                              className="px-2 py-1 rounded text-[11px] font-semibold bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/30 hover:bg-red-500/20 cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        )}

                      {isRejecting && (
                        <div className="flex items-center gap-1.5 pt-1">
                          <input
                            type="text"
                            value={rejectReasonInput}
                            onChange={(e) => setRejectReasonInput(e.target.value)}
                            placeholder="Rejection reason..."
                            className="flex-1 bg-base-surface2 border border-base-border rounded px-2 py-1 text-[11px] text-base-text focus:outline-none focus:border-red-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateMaterialRequestStatus(mr.id, 'Rejected', {
                                rejectedReason: rejectReasonInput.trim() || 'Rejected by warehouse',
                              });
                              setRejectingMrId(null);
                              setRejectReasonInput('');
                            }}
                            className="px-2 py-1 rounded text-[11px] font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                          >
                            Submit
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectingMrId(null)}
                            className="p-1 text-base-muted hover:text-base-text cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
