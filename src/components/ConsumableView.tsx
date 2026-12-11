import React, { useState, useMemo } from 'react';
import {
  WireLog,
  Employee,
  Project,
  User,
  MaterialConsumptionLog,
  MaterialItem,
  MaterialRequest,
  MaterialRequestUrgency,
} from '../types';
import {
  Trash2,
  Plus,
  Calendar,
  UserCheck,
  Folder,
  AlertCircle,
  Wrench,
  Package,
  ChevronUp,
  ChevronDown,
  X,
  ShoppingCart,
  AlertTriangle,
  ChevronRight,
  CheckCircle2,
} from 'lucide-react';
import { can } from '../utils/permissions';
import { getLocalDateStr } from '../utils/helpers';
import { useAppStore, useUIStore } from '../store';
import {
  escapeCsvCell,
  filterConsumableRequests,
  filterConsumableStock,
  getConsumableStockSummary,
} from '../utils/warehouseUtils';
import { showToast } from './Toast';
import { ConsumableStockTab } from './warehouse/ConsumableStockTab';
import { ConsumableRegistrySection } from './warehouse/ConsumableRegistrySection';

interface ConsumableViewProps {
  wireLogs?: WireLog[];
  consumptionLogs?: MaterialConsumptionLog[];
  materials?: MaterialItem[];
  projects?: Project[];
  employees?: Employee[];
  currentUser?: User;
  materialRequests?: MaterialRequest[];
  onDeleteWireLog: (id: string) => void;
  onAddMaterialRequest?: (mr: Omit<MaterialRequest, 'id' | 'mrNo'>) => void;
  onUpdateMaterialRequestStatus?: (
    id: string,
    status: 'Draft' | 'Submitted' | 'Approved' | 'Issued' | 'Rejected',
    extra?: { approvedBy?: string; rejectedReason?: string; issuedBy?: string }
  ) => void;
  onNavigateToKPI?: () => void;
  onNavigateToMaterials?: () => void;
  onAddMaterial?: (item: Omit<MaterialItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateMaterial?: (id: string, updates: Partial<MaterialItem>) => void;
  onDeleteMaterial?: (id: string) => void;
  orgSettings?: any;
  setDeleteConfirm?: (state: any) => void;
}

export default function ConsumableView({
  wireLogs: propWireLogs = [],
  consumptionLogs: propConsumptionLogs = [],
  materials: propMaterials = [],
  projects: propProjects = [],
  employees: propEmployees = [],
  currentUser: propUser,
  materialRequests: propMaterialRequests = [],
  onAddMaterialRequest,
  onUpdateMaterialRequestStatus,
  onNavigateToKPI,
  onNavigateToMaterials,
  onAddMaterial,
  onUpdateMaterial,
  onDeleteMaterial,
  setDeleteConfirm,
}: ConsumableViewProps) {
  const storeWireLogs = useAppStore((s) => s.wireLogs);
  const storeConsumptionLogs = useAppStore((s) => s.consumptionLogs);
  const storeMaterials = useAppStore((s) => s.materials);
  const storeProjects = useAppStore((s) => s.projects);
  const storeEmployees = useAppStore((s) => s.employees);
  const storeCurrentUser = useAppStore((s) => s.currentUser);
  const storeMaterialRequests = useAppStore((s) => s.materialRequests);
  const currency = useAppStore((s) => s.currency);
  const exchangeRates = useAppStore((s) => s.exchangeRates);

  const wireLogs = propWireLogs?.length ? propWireLogs : storeWireLogs;
  const consumptionLogs = propConsumptionLogs?.length
    ? propConsumptionLogs
    : storeConsumptionLogs;
  const materials = propMaterials?.length ? propMaterials : storeMaterials;
  const projects = propProjects?.length ? propProjects : storeProjects;
  const employees = propEmployees?.length ? propEmployees : storeEmployees;
  const currentUser =
    propUser || storeCurrentUser || { id: '', name: 'Guest', role: 'Viewer' as any };
  const materialRequests = propMaterialRequests?.length
    ? propMaterialRequests
    : storeMaterialRequests;

  const canRequestMaterial = can(currentUser, 'requestMaterial');

  // Sub-tabs
  const [mainTab, setMainTab] = useState<'checkout' | 'stock'>('checkout');

  // Stock tab filters
  const [stockSearchQuery, setStockSearchQuery] = useState('');
  const [stockCategoryFilter, setStockCategoryFilter] = useState<string>('all');
  const [stockHealthFilter, setStockHealthFilter] = useState<
    'all' | 'out' | 'low' | 'shortage'
  >('all');

  // Checkout Order Form State
  const [mainOrderDate, setMainOrderDate] = useState(() =>
    getLocalDateStr()
  );
  const [mainOrderEmployeeId, setMainOrderEmployeeId] = useState('');
  const [mainOrderEmployeeSearch, setMainOrderEmployeeSearch] = useState('');
  const [isMainOrderEmployeeFocused, setIsMainOrderEmployeeFocused] =
    useState(false);

  const [mainOrderMaterialId, setMainOrderMaterialId] = useState('');
  const [mainOrderMaterialSearch, setMainOrderMaterialSearch] = useState('');
  const [isMainOrderMaterialFocused, setIsMainOrderMaterialFocused] =
    useState(false);

  const [mainOrderQtyValue, setMainOrderQtyValue] = useState('');
  const [mainOrderProjectId, setMainOrderProjectId] = useState('');
  const [mainOrderProjectSearch, setMainOrderProjectSearch] = useState('');
  const [isMainOrderProjectFocused, setIsMainOrderProjectFocused] =
    useState(false);
  const [mainOrderAssemblyId, setMainOrderAssemblyId] = useState('');
  const [mainOrderUrgency, setMainOrderUrgency] =
    useState<MaterialRequestUrgency>('Normal');
  const [mainOrderNotes, setMainOrderNotes] = useState('');
  const [mainOrderError, setMainOrderError] = useState('');
  const [mainOrderItems, setMainOrderItems] = useState<
    {
      materialId: string;
      materialName: string;
      unit: string;
      qtyRequested: number;
      isWire: boolean;
      amountKg?: number;
      currentStock: number;
      minStock: number;
    }[]
  >([]);

  // Registry filters
  const [registrySearchQuery, setRegistrySearchQuery] = useState('');
  const [registryProjectFilter, setRegistryProjectFilter] = useState('');
  const [registryEmployeeFilter, setRegistryEmployeeFilter] = useState('');
  const [registryStatusFilter, setRegistryStatusFilter] = useState<string>('');
  const [registryConsumableTypeFilter, setRegistryConsumableTypeFilter] =
    useState<string>('all');
  const [registryStartDate, setRegistryStartDate] = useState('');
  const [registryEndDate, setRegistryEndDate] = useState('');
  const [isRecentOrdersExpanded, setIsRecentOrdersExpanded] = useState(false);

  // Status Reject / Cancel dialog
  const [statusDialog, setStatusDialog] = useState<{
    isOpen: boolean;
    mrId: string;
    mrNo: string;
    actionType: 'Cancel' | 'Reject';
    rejectReason: string;
    error: string;
  }>({
    isOpen: false,
    mrId: '',
    mrNo: '',
    actionType: 'Reject',
    rejectReason: '',
    error: '',
  });

  const consumableStockSummary = useMemo(
    () => getConsumableStockSummary(materials),
    [materials]
  );

  const filteredConsumableStock = useMemo(
    () =>
      filterConsumableStock(materials, {
        search: stockSearchQuery,
        category: stockCategoryFilter,
        healthFilter: stockHealthFilter,
      }),
    [materials, stockSearchQuery, stockCategoryFilter, stockHealthFilter]
  );

  const activeProjects = useMemo(
    () => projects.filter((p) => !p.isArchived && p.status !== 'completed'),
    [projects]
  );

  const selectedMainProjectObj = useMemo(
    () => projects.find((p) => p.id === mainOrderProjectId),
    [projects, mainOrderProjectId]
  );

  const filteredEmployeesForMainOrder = useMemo(() => {
    const q = mainOrderEmployeeSearch.toLowerCase().trim();
    if (!q) return employees;
    return employees.filter(
      (emp) =>
        emp.name.toLowerCase().includes(q) ||
        Boolean(emp.position && emp.position.toLowerCase().includes(q))
    );
  }, [employees, mainOrderEmployeeSearch]);

  const filteredProjectsForMainOrder = useMemo(() => {
    const q = mainOrderProjectSearch.toLowerCase().trim();
    if (!q) return activeProjects;
    return activeProjects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        Boolean(p.client && p.client.toLowerCase().includes(q))
    );
  }, [activeProjects, mainOrderProjectSearch]);

  const selectedMainMaterialObj = useMemo(() => {
    if (mainOrderMaterialId === 'wire') {
      return {
        id: 'wire',
        name: 'Welding Wire AWS A5.18 ER70S-6',
        category: 'Wire' as const,
        unit: 'kg' as const,
        currentStock: 1000,
        minStock: 10,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
    return materials.find((m) => m.id === mainOrderMaterialId);
  }, [materials, mainOrderMaterialId]);

  const isWireSelected = useMemo(
    () =>
      selectedMainMaterialObj?.category === 'Wire' ||
      selectedMainMaterialObj?.id === 'wire',
    [selectedMainMaterialObj]
  );

  const filteredMaterialsForMainOrder = useMemo(() => {
    const matList = materials.filter((m) =>
      ['PPE', 'Welding Consumable', 'Wire'].includes(m.category)
    );
    const hasWire = matList.some(
      (m) => m.category === 'Wire' || m.id === 'wire'
    );
    if (!hasWire) {
      matList.push({
        id: 'wire',
        name: 'Welding Wire AWS A5.18 ER70S-6',
        category: 'Wire',
        unit: 'kg',
        currentStock: 1000,
        minStock: 10,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    const q = mainOrderMaterialSearch.toLowerCase().trim();
    if (!q) return matList;
    return matList.filter((m) => m.name.toLowerCase().includes(q));
  }, [materials, mainOrderMaterialSearch]);

  const summaryTotals = useMemo(() => {
    const totalWire = wireLogs.reduce((s, w) => s + w.amountKg, 0);
    const totalPpe = consumptionLogs
      .filter((c) => c.category === 'PPE')
      .reduce((s, c) => s + c.qtyUsed, 0);
    const totalAcc = consumptionLogs
      .filter((c) => c.category === 'Welding Consumable')
      .reduce((s, c) => s + c.qtyUsed, 0);
    const uniqueEmployeesCount = new Set([
      ...wireLogs.map((w) => w.welderId),
      ...consumptionLogs.filter((c) => c.employeeId).map((c) => c.employeeId!),
    ]).size;

    return {
      totalWire,
      totalPpe,
      totalAcc,
      uniqueEmployeesCount,
    };
  }, [wireLogs, consumptionLogs]);

  const filteredConsumableRequests = useMemo(
    () =>
      filterConsumableRequests(materialRequests, materials, {
        search: registrySearchQuery,
        status: registryStatusFilter,
        consumableType: registryConsumableTypeFilter,
        projectId: registryProjectFilter,
        employeeId: registryEmployeeFilter,
        startDate: registryStartDate,
        endDate: registryEndDate,
      }),
    [
      materialRequests,
      materials,
      registrySearchQuery,
      registryStatusFilter,
      registryConsumableTypeFilter,
      registryProjectFilter,
      registryEmployeeFilter,
      registryStartDate,
      registryEndDate,
    ]
  );

  const recentRequests = useMemo(
    () => filterConsumableRequests(materialRequests, materials).slice(0, 5),
    [materialRequests, materials]
  );

  const mainOrderMaterialWarningError = useMemo(() => {
    if (isWireSelected || !selectedMainMaterialObj) return null;
    if (selectedMainMaterialObj.currentStock === 0) {
      return {
        type: 'error',
        message: 'Out of stock — restock in Consumable Stock before checkout',
      };
    }
    if (selectedMainMaterialObj.currentStock < selectedMainMaterialObj.minStock) {
      return {
        type: 'warning',
        message: `Low stock (${selectedMainMaterialObj.currentStock} left)`,
      };
    }
    return null;
  }, [isWireSelected, selectedMainMaterialObj]);

  const handleAddMainOrderItem = () => {
    setMainOrderError('');
    if (!mainOrderMaterialId) {
      setMainOrderError('Please select a material first.');
      return;
    }
    const selectedMat = selectedMainMaterialObj;
    if (!selectedMat) {
      setMainOrderError('Material not found.');
      return;
    }
    const qty = parseFloat(mainOrderQtyValue);
    if (isNaN(qty) || qty <= 0) {
      setMainOrderError('Please input a valid quantity.');
      return;
    }
    const isWire = selectedMat.category === 'Wire' || selectedMat.id === 'wire';
    if (!isWire && selectedMat.currentStock === 0) {
      setMainOrderError('Cannot add an out-of-stock item.');
      return;
    }
    if (mainOrderItems.some((item) => item.materialId === selectedMat.id)) {
      setMainOrderError('This item is already in the request list.');
      return;
    }

    setMainOrderItems((prev) => [
      ...prev,
      {
        materialId: selectedMat.id,
        materialName: selectedMat.name,
        unit: selectedMat.unit,
        qtyRequested: qty,
        isWire,
        amountKg: isWire ? qty : undefined,
        currentStock: selectedMat.currentStock,
        minStock: selectedMat.minStock,
      },
    ]);
    setMainOrderMaterialId('');
    setMainOrderMaterialSearch('');
    setMainOrderQtyValue('');
  };

  const handleRemoveMainOrderItem = (materialId: string) => {
    setMainOrderItems((prev) =>
      prev.filter((item) => item.materialId !== materialId)
    );
  };

  const handleMainOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setMainOrderError('');

    if (!mainOrderEmployeeId) {
      setMainOrderError('Please select a receiver employee.');
      return;
    }
    const emp = employees.find((item) => item.id === mainOrderEmployeeId);
    if (!emp) {
      setMainOrderError('Receiver employee not found.');
      return;
    }
    if (!mainOrderProjectId) {
      setMainOrderError('Please select a project.');
      return;
    }
    const proj = projects.find((p) => p.id === mainOrderProjectId);
    if (!proj) {
      setMainOrderError('Project not found.');
      return;
    }
    if (!mainOrderAssemblyId) {
      setMainOrderError('Please select an assembly.');
      return;
    }
    const asm = proj.assemblies?.find((a) => a.id === mainOrderAssemblyId);
    if (!asm) {
      setMainOrderError('Assembly not found.');
      return;
    }

    const finalItems = [...mainOrderItems];
    if (finalItems.length === 0 && mainOrderMaterialId && mainOrderQtyValue) {
      const qty = parseFloat(mainOrderQtyValue);
      const selectedMat = selectedMainMaterialObj;
      if (selectedMat && !isNaN(qty) && qty > 0) {
        const isWire = selectedMat.category === 'Wire' || selectedMat.id === 'wire';
        if (isWire || selectedMat.currentStock > 0) {
          finalItems.push({
            materialId: selectedMat.id,
            materialName: selectedMat.name,
            unit: selectedMat.unit,
            qtyRequested: qty,
            isWire,
            amountKg: isWire ? qty : undefined,
            currentStock: selectedMat.currentStock,
            minStock: selectedMat.minStock,
          });
        }
      }
    }

    if (finalItems.length === 0) {
      setMainOrderError('Please select and add at least one item to submit.');
      return;
    }

    onAddMaterialRequest?.({
      projectId: proj.id,
      projectName: proj.name,
      assemblyId: asm.id,
      assemblyName: asm.name,
      urgency: mainOrderUrgency,
      status: 'Submitted',
      forEmployeeId: emp.id,
      forEmployeeName: emp.name,
      forEmployeePosition: emp.position,
      items: finalItems.map((item) => ({
        materialId: item.materialId,
        materialName: item.materialName,
        unit: item.unit as any,
        qtyRequested: item.qtyRequested,
        isWire: item.isWire,
        amountKg: item.amountKg,
      })),
      requestedBy: currentUser.name,
      requestedById: currentUser.id,
      requestedDate: mainOrderDate,
      notes: mainOrderNotes,
    });

    showToast('Consumable order submitted — pending approval.', 'success');
    setMainOrderItems([]);
    setMainOrderQtyValue('');
    setMainOrderMaterialId('');
    setMainOrderMaterialSearch('');
    setMainOrderNotes('');
    setMainOrderUrgency('Normal');
  };

  const handleExportCSV = () => {
    const headers = [
      'MR No',
      'Date',
      'For Employee',
      'Position',
      'Items Requested',
      'Project',
      'Assembly',
      'Urgency',
      'Status',
      'Notes',
    ];

    const rows = filteredConsumableRequests.map((mr) => {
      const itemsText = mr.items
        .map((i) => `${i.qtyRequested} ${i.unit} of ${i.materialName}`)
        .join('; ');
      return [
        escapeCsvCell(mr.mrNo),
        escapeCsvCell(mr.requestedDate),
        escapeCsvCell(mr.forEmployeeName || mr.requestedBy),
        escapeCsvCell(mr.forEmployeePosition),
        escapeCsvCell(itemsText),
        escapeCsvCell(mr.projectName),
        escapeCsvCell(mr.assemblyName),
        escapeCsvCell(mr.urgency),
        escapeCsvCell(mr.status),
        escapeCsvCell(mr.notes),
      ];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute(
      'download',
      `epc_consumables_orders_registry_${getLocalDateStr()}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Consumable registry exported to CSV.', 'success');
  };

  const hasShortages =
    consumableStockSummary.out > 0 || consumableStockSummary.low > 0;

  return (
    <div className="space-y-5 max-w-7xl mx-auto px-4 md:px-0 relative">
      {/* SUB-TAB CONTROL */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-base-border pb-3.5">
        <div className="inline-flex bg-base-surface2 border border-base-border p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setMainTab('checkout')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mainTab === 'checkout'
                ? 'bg-amber-500 text-slate-950 font-black'
                : 'text-base-muted hover:text-base-text'
            }`}
          >
            Checkout &amp; Registry
          </button>
          <button
            type="button"
            onClick={() => setMainTab('stock')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              mainTab === 'stock'
                ? 'bg-amber-500 text-slate-950 font-black'
                : 'text-base-muted hover:text-base-text'
            }`}
          >
            <span>Consumable Stock</span>
            {hasShortages && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  mainTab === 'stock' ? 'text-slate-950' : 'text-red-500'
                }`}
              >
                ({consumableStockSummary.out + consumableStockSummary.low})
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-base-muted hidden md:inline">
            Shopfloor checkout logging for welding spools, PPE, and consumables.
          </span>
          {onNavigateToKPI && (
            <button
              type="button"
              onClick={onNavigateToKPI}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-base-surface2 border border-base-border hover:bg-base-surface3 text-base-text rounded-lg text-xs font-condensed font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <span>Usage KPI</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {mainTab === 'checkout' ? (
        <div className="space-y-5">
          {/* CONSOLIDATED SHORTAGE STRIP (consumables only) */}
          {hasShortages && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="text-xs min-w-0">
                  <span className="font-bold text-base-text">
                    Consumable stock alert:
                  </span>{' '}
                  {consumableStockSummary.out > 0 && (
                    <span className="text-red-600 dark:text-red-400 font-semibold font-mono tabular-nums">
                      {consumableStockSummary.out} out of stock
                    </span>
                  )}
                  {consumableStockSummary.out > 0 &&
                    consumableStockSummary.low > 0 && (
                      <span className="text-base-muted"> · </span>
                    )}
                  {consumableStockSummary.low > 0 && (
                    <span className="text-amber-700 dark:text-amber-300 font-semibold font-mono tabular-nums">
                      {consumableStockSummary.low} low stock
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setStockHealthFilter('shortage');
                    setMainTab('stock');
                  }}
                  className="px-3 py-1.5 bg-base-surface border border-base-border hover:bg-base-surface2 text-base-text rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Review Stock Shortages
                </button>
                {canRequestMaterial && (
                  <button
                    type="button"
                    onClick={() =>
                      useUIStore.getState().openQuickOrder({
                        category: 'low_stock',
                        items: [
                          ...consumableStockSummary.outItems,
                          ...consumableStockSummary.lowItems,
                        ].map((m) => ({
                          materialId: m.id,
                          qty: Math.max(
                            1,
                            (m.minStock > 0 ? m.minStock * 2 : 5) -
                              m.currentStock
                          ),
                        })),
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>Restock Order</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STATS OVERVIEW CARDS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-base-surface border border-base-border p-4 rounded-xl">
              <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
                Total Wire Consumed
              </span>
              <span className="text-xl font-mono font-black tabular-nums text-amber-600 dark:text-amber-400 block mt-1">
                {summaryTotals.totalWire.toFixed(1)}{' '}
                <span className="font-sans text-xs font-normal text-base-muted">
                  kg
                </span>
              </span>
            </div>
            <div className="bg-base-surface border border-base-border p-4 rounded-xl">
              <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
                PPE Kits Issued
              </span>
              <span className="text-xl font-mono font-black tabular-nums text-amber-600 dark:text-amber-400 block mt-1">
                {summaryTotals.totalPpe}{' '}
                <span className="font-sans text-xs font-normal text-base-muted">
                  pcs
                </span>
              </span>
            </div>
            <div className="bg-base-surface border border-base-border p-4 rounded-xl">
              <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
                Accessories Issued
              </span>
              <span className="text-xl font-mono font-black tabular-nums text-amber-600 dark:text-amber-400 block mt-1">
                {summaryTotals.totalAcc}{' '}
                <span className="font-sans text-xs font-normal text-base-muted">
                  items
                </span>
              </span>
            </div>
            <div className="bg-base-surface border border-base-border p-4 rounded-xl">
              <span className="block text-[11px] font-condensed font-bold text-base-muted uppercase tracking-wider">
                Active Personnel
              </span>
              <span className="text-xl font-mono font-black tabular-nums text-amber-600 dark:text-amber-400 block mt-1">
                {summaryTotals.uniqueEmployeesCount}{' '}
                <span className="font-sans text-xs font-normal text-base-muted">
                  staff
                </span>
              </span>
            </div>
          </div>

          {/* CONSUMABLE & PPE CHECKOUT REQUEST FORM */}
          <div className="bg-base-surface border border-base-border p-5 rounded-xl space-y-5">
            <div className="flex items-center justify-between border-b border-base-border pb-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-amber-500" />
                <span className="font-condensed font-extrabold uppercase text-xs text-base-text tracking-wider">
                  Consumable &amp; PPE Checkout Request
                </span>
              </div>
              {mainOrderItems.length > 0 && (
                <span className="text-xs font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400">
                  {mainOrderItems.length} item(s) queued
                </span>
              )}
            </div>

            <form
              onSubmit={handleMainOrderSubmit}
              className="space-y-5 text-xs font-medium"
            >
              {/* General Info Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-base-muted flex items-center gap-1.5 uppercase font-bold text-[11px] font-condensed tracking-wider">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Request Date</span>
                  </label>
                  <input
                    type="date"
                    value={mainOrderDate}
                    onChange={(e) => setMainOrderDate(e.target.value)}
                    className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-base-text outline-none text-xs font-semibold focus:border-base-accent"
                  />
                </div>

                {/* Receiver Employee */}
                <div className="space-y-1.5 relative">
                  <label className="text-base-muted flex items-center gap-1.5 uppercase font-bold text-[11px] font-condensed tracking-wider">
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Receiver Employee *</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Type employee name..."
                    value={
                      isMainOrderEmployeeFocused
                        ? mainOrderEmployeeSearch
                        : employees.find((e) => e.id === mainOrderEmployeeId)
                            ?.name || ''
                    }
                    onChange={(e) => {
                      setMainOrderEmployeeSearch(e.target.value);
                      if (!e.target.value.trim()) setMainOrderEmployeeId('');
                    }}
                    onFocus={() => {
                      setIsMainOrderEmployeeFocused(true);
                      setMainOrderEmployeeSearch('');
                    }}
                    onBlur={() =>
                      setTimeout(() => setIsMainOrderEmployeeFocused(false), 200)
                    }
                    className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-semibold placeholder:font-normal"
                  />

                  {isMainOrderEmployeeFocused && (
                    <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-base-surface border border-base-border rounded-lg shadow-xl z-30 divide-y divide-base-border">
                      {filteredEmployeesForMainOrder.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-base-muted">
                          No matching employee found
                        </div>
                      ) : (
                        filteredEmployeesForMainOrder.map((emp) => (
                          <button
                            key={emp.id}
                            type="button"
                            onMouseDown={() => {
                              setMainOrderEmployeeId(emp.id);
                              setMainOrderEmployeeSearch(emp.name);
                              setIsMainOrderEmployeeFocused(false);
                            }}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-amber-500 hover:text-slate-950 transition-colors flex flex-col cursor-pointer"
                          >
                            <span className="font-bold">{emp.name}</span>
                            <span className="text-[11px] opacity-80">
                              {emp.position || 'Workshop Staff'}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Project */}
                <div className="space-y-1.5 relative">
                  <label className="text-base-muted flex items-center gap-1.5 uppercase font-bold text-[11px] font-condensed tracking-wider">
                    <Folder className="h-3.5 w-3.5" />
                    <span>Allocated Project *</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Search active project..."
                    value={
                      isMainOrderProjectFocused
                        ? mainOrderProjectSearch
                        : selectedMainProjectObj
                          ? `[${selectedMainProjectObj.client}] ${selectedMainProjectObj.name}`
                          : ''
                    }
                    onChange={(e) => {
                      setMainOrderProjectSearch(e.target.value);
                      if (!e.target.value.trim()) {
                        setMainOrderProjectId('');
                        setMainOrderAssemblyId('');
                      }
                    }}
                    onFocus={() => {
                      setIsMainOrderProjectFocused(true);
                      setMainOrderProjectSearch('');
                    }}
                    onBlur={() =>
                      setTimeout(() => setIsMainOrderProjectFocused(false), 200)
                    }
                    className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-semibold placeholder:font-normal"
                  />

                  {isMainOrderProjectFocused && (
                    <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-base-surface border border-base-border rounded-lg shadow-xl z-30 divide-y divide-base-border">
                      {filteredProjectsForMainOrder.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-base-muted">
                          No matching projects found
                        </div>
                      ) : (
                        filteredProjectsForMainOrder.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onMouseDown={() => {
                              setMainOrderProjectId(p.id);
                              setMainOrderProjectSearch(
                                `[${p.client}] ${p.name}`
                              );
                              setIsMainOrderProjectFocused(false);
                              setMainOrderAssemblyId('');
                            }}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-amber-500 hover:text-slate-950 transition-colors flex flex-col cursor-pointer"
                          >
                            <span className="font-bold">{p.name}</span>
                            <span className="text-[11px] opacity-80">
                              Client: {p.client}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Sub-Assembly */}
                <div className="space-y-1.5">
                  <label className="text-base-muted flex items-center gap-1.5 uppercase font-bold text-[11px] font-condensed tracking-wider">
                    <Wrench className="h-3.5 w-3.5" />
                    <span>Target Sub-Assembly *</span>
                  </label>
                  <select
                    value={mainOrderAssemblyId}
                    onChange={(e) => setMainOrderAssemblyId(e.target.value)}
                    disabled={!mainOrderProjectId}
                    className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-base-text outline-none text-xs font-semibold focus:border-base-accent disabled:opacity-50"
                  >
                    <option value="">-- Choose Sub-Assembly --</option>
                    {selectedMainProjectObj?.assemblies?.map((asm) => (
                      <option key={asm.id} value={asm.id}>
                        {asm.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Urgency */}
                <div className="space-y-1.5">
                  <label className="text-base-muted flex items-center gap-1.5 uppercase font-bold text-[11px] font-condensed tracking-wider">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Urgency *</span>
                  </label>
                  <select
                    value={mainOrderUrgency}
                    onChange={(e) =>
                      setMainOrderUrgency(
                        e.target.value as MaterialRequestUrgency
                      )
                    }
                    className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-base-text outline-none text-xs font-semibold focus:border-base-accent"
                  >
                    <option value="Normal">Normal (Routine)</option>
                    <option value="Urgent">Urgent</option>
                    <option value="Critical">Critical (Immediate Stop)</option>
                  </select>
                </div>

                {/* Notes */}
                <div className="space-y-1.5">
                  <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider block">
                    Notes / Instructions
                  </label>
                  <input
                    type="text"
                    value={mainOrderNotes}
                    onChange={(e) => setMainOrderNotes(e.target.value)}
                    placeholder="Order context or replacement notes..."
                    className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-base-text outline-none focus:border-base-accent text-xs font-medium"
                  />
                </div>
              </div>

              {/* ITEM ADDER ROW */}
              <div className="border-t border-base-border pt-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                  <div className="md:col-span-6 relative">
                    <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider block mb-1">
                      Consumable Item *
                    </label>
                    <input
                      type="text"
                      placeholder="Search wire, PPE, or consumable catalog..."
                      value={
                        isMainOrderMaterialFocused
                          ? mainOrderMaterialSearch
                          : selectedMainMaterialObj?.name || ''
                      }
                      onChange={(e) => {
                        setMainOrderMaterialSearch(e.target.value);
                        if (!e.target.value.trim()) setMainOrderMaterialId('');
                      }}
                      onFocus={() => {
                        setIsMainOrderMaterialFocused(true);
                        setMainOrderMaterialSearch('');
                      }}
                      onBlur={() =>
                        setTimeout(
                          () => setIsMainOrderMaterialFocused(false),
                          200
                        )
                      }
                      className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-semibold placeholder:font-normal"
                    />

                    {isMainOrderMaterialFocused && (
                      <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-base-surface border border-base-border rounded-lg shadow-xl z-30 divide-y divide-base-border">
                        {filteredMaterialsForMainOrder.length === 0 ? (
                          <div className="px-3 py-2 text-xs text-base-muted">
                            No items found in catalog
                          </div>
                        ) : (
                          filteredMaterialsForMainOrder.map((mat) => {
                            const isOut = mat.currentStock === 0;
                            return (
                              <button
                                key={mat.id}
                                type="button"
                                onMouseDown={() => {
                                  setMainOrderMaterialId(mat.id);
                                  setMainOrderMaterialSearch(mat.name);
                                  setIsMainOrderMaterialFocused(false);
                                }}
                                className={`w-full text-left px-3 py-2 text-xs hover:bg-amber-500 hover:text-slate-950 transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                                  isOut ? 'text-red-500' : ''
                                }`}
                              >
                                <span className="font-semibold truncate">
                                  {mat.name}
                                  {isOut ? ' (Out of stock)' : ''}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums shrink-0">
                                  {mat.currentStock} {mat.unit}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}

                    {selectedMainMaterialObj && (
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-base-muted">
                        <span className="font-mono tabular-nums">
                          Stock:{' '}
                          <strong className="text-base-text">
                            {selectedMainMaterialObj.currentStock}
                          </strong>{' '}
                          / Min: {selectedMainMaterialObj.minStock}{' '}
                          {selectedMainMaterialObj.unit}
                        </span>
                        {mainOrderMaterialWarningError && (
                          <span
                            className={
                              mainOrderMaterialWarningError.type === 'error'
                                ? 'text-red-500 font-semibold'
                                : 'text-amber-600 dark:text-amber-400 font-semibold'
                            }
                          >
                            {mainOrderMaterialWarningError.message}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-3">
                    <label className="text-base-muted uppercase font-bold text-[11px] font-condensed tracking-wider block mb-1">
                      {isWireSelected
                        ? 'Amount (kg) *'
                        : `Qty (${selectedMainMaterialObj?.unit || 'pcs'}) *`}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder={isWireSelected ? 'e.g. 15.0' : 'e.g. 2'}
                      value={mainOrderQtyValue}
                      onChange={(e) => setMainOrderQtyValue(e.target.value)}
                      className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-base-text font-mono tabular-nums font-bold outline-none text-xs focus:border-base-accent"
                    />
                  </div>

                  <div className="md:col-span-3 md:pt-5">
                    <button
                      type="button"
                      onClick={handleAddMainOrderItem}
                      disabled={
                        !mainOrderMaterialId ||
                        !mainOrderQtyValue ||
                        parseFloat(mainOrderQtyValue) <= 0 ||
                        (!isWireSelected &&
                          selectedMainMaterialObj?.currentStock === 0)
                      }
                      className="w-full h-9 bg-base-surface2 border border-base-border hover:bg-amber-500 hover:border-amber-500 hover:text-slate-950 disabled:opacity-40 text-base-text font-condensed font-bold uppercase tracking-wider rounded-lg transition-colors text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add to List</span>
                    </button>
                  </div>
                </div>

                {mainOrderItems.length > 0 && (
                  <div className="border border-base-border rounded-xl overflow-x-auto bg-base-surface">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-base-surface2 text-base-muted font-condensed font-bold uppercase tracking-wider border-b border-base-border text-[11px]">
                          <th className="px-3.5 py-2">Item Name</th>
                          <th className="px-3.5 py-2 text-right">Qty</th>
                          <th className="px-3.5 py-2">Unit</th>
                          <th className="px-3.5 py-2 text-right">Stock</th>
                          <th className="px-3.5 py-2 text-center w-16">
                            Remove
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-base-border text-base-text">
                        {mainOrderItems.map((item) => {
                          const isLowStock = item.currentStock < item.minStock;
                          return (
                            <tr key={item.materialId}>
                              <td className="px-3.5 py-2.5 font-semibold">
                                {item.materialName}
                                {isLowStock && item.currentStock > 0 && (
                                  <span className="ml-2 text-[11px] text-amber-600 dark:text-amber-400 font-normal">
                                    · Low Stock
                                  </span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                                {item.qtyRequested}
                              </td>
                              <td className="px-3.5 py-2.5 uppercase text-base-muted text-[11px] font-mono">
                                {item.unit}
                              </td>
                              <td className="px-3.5 py-2.5 text-right text-[11px] font-mono tabular-nums text-base-muted">
                                {item.currentStock} / min {item.minStock}
                              </td>
                              <td className="px-3.5 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRemoveMainOrderItem(item.materialId)
                                  }
                                  className="p-1 hover:bg-red-500/10 rounded text-base-muted hover:text-red-500 transition-colors cursor-pointer"
                                  title="Remove from list"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {mainOrderError && (
                <div className="flex items-start gap-2 text-red-500 bg-red-500/10 border border-red-500/20 p-3 rounded-lg">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="text-xs font-semibold">{mainOrderError}</span>
                </div>
              )}

              <div className="pt-2 border-t border-base-border flex justify-end">
                <button
                  type="submit"
                  disabled={
                    !mainOrderEmployeeId ||
                    !mainOrderProjectId ||
                    !mainOrderAssemblyId ||
                    (mainOrderItems.length === 0 &&
                      (!mainOrderMaterialId ||
                        !mainOrderQtyValue ||
                        parseFloat(mainOrderQtyValue) <= 0))
                  }
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-45 text-slate-950 font-condensed font-black text-xs uppercase tracking-wider rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    Submit Checkout Request (
                    {mainOrderItems.length > 0
                      ? mainOrderItems.length
                      : mainOrderMaterialId && mainOrderQtyValue
                        ? 1
                        : 0}{' '}
                    Items)
                  </span>
                </button>
              </div>
            </form>
          </div>

          {/* COLLAPSIBLE RECENT REQUESTS */}
          <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setIsRecentOrdersExpanded((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between bg-base-surface2/40 hover:bg-base-surface2 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-amber-500" />
                <span className="font-condensed font-extrabold uppercase text-xs text-base-text tracking-wider">
                  Recent Consumable Requests
                </span>
                <span className="text-xs font-mono tabular-nums text-base-muted">
                  ({recentRequests.length})
                </span>
              </div>
              {isRecentOrdersExpanded ? (
                <ChevronUp className="h-4 w-4 text-base-muted" />
              ) : (
                <ChevronDown className="h-4 w-4 text-base-muted" />
              )}
            </button>

            {isRecentOrdersExpanded && (
              <div className="p-4 border-t border-base-border space-y-3">
                {recentRequests.length === 0 ? (
                  <p className="text-xs text-base-muted py-1">
                    No consumable requests submitted yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-base-border">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-base-surface2 text-base-muted font-condensed font-bold uppercase tracking-wider border-b border-base-border text-[11px]">
                          <th className="px-3.5 py-2">MR No</th>
                          <th className="px-3.5 py-2">Date</th>
                          <th className="px-3.5 py-2">Requested Items</th>
                          <th className="px-3.5 py-2">Urgency</th>
                          <th className="px-3.5 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-base-border text-base-text">
                        {recentRequests.map((req) => (
                          <tr key={req.id}>
                            <td className="px-3.5 py-2.5 font-mono font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                              {req.mrNo}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums text-base-muted whitespace-nowrap">
                              {req.requestedDate}
                            </td>
                            <td className="px-3.5 py-2.5 font-medium max-w-xs truncate">
                              {req.items
                                .map((i) => `${i.qtyRequested}x ${i.materialName}`)
                                .join(', ')}
                            </td>
                            <td className="px-3.5 py-2.5 text-[11px] uppercase font-semibold">
                              {req.urgency}
                            </td>
                            <td className="px-3.5 py-2.5 text-[11px] uppercase font-semibold">
                              {req.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {onNavigateToMaterials && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={onNavigateToMaterials}
                      className="text-xs font-semibold text-base-accent hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>Open All Material Requests</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* REGISTRY SECTION */}
          <ConsumableRegistrySection
            requests={filteredConsumableRequests}
            materials={materials}
            projects={projects}
            employees={employees}
            currentUser={currentUser}
            registrySearchQuery={registrySearchQuery}
            onRegistrySearchChange={setRegistrySearchQuery}
            registryProjectFilter={registryProjectFilter}
            onRegistryProjectFilterChange={setRegistryProjectFilter}
            registryEmployeeFilter={registryEmployeeFilter}
            onRegistryEmployeeFilterChange={setRegistryEmployeeFilter}
            registryConsumableTypeFilter={registryConsumableTypeFilter}
            onRegistryConsumableTypeFilterChange={
              setRegistryConsumableTypeFilter
            }
            registryStatusFilter={registryStatusFilter}
            onRegistryStatusFilterChange={setRegistryStatusFilter}
            registryStartDate={registryStartDate}
            onRegistryStartDateChange={setRegistryStartDate}
            registryEndDate={registryEndDate}
            onRegistryEndDateChange={setRegistryEndDate}
            onExportCSV={handleExportCSV}
            onUpdateMaterialRequestStatus={onUpdateMaterialRequestStatus}
            onOpenStatusDialog={(dialog) =>
              setStatusDialog({
                isOpen: true,
                mrId: dialog.mrId,
                mrNo: dialog.mrNo,
                actionType: dialog.actionType,
                rejectReason: '',
                error: '',
              })
            }
          />
        </div>
      ) : (
        <ConsumableStockTab
          items={filteredConsumableStock}
          summary={consumableStockSummary}
          stockSearchQuery={stockSearchQuery}
          onStockSearchChange={setStockSearchQuery}
          stockCategoryFilter={stockCategoryFilter}
          onStockCategoryFilterChange={setStockCategoryFilter}
          stockHealthFilter={stockHealthFilter}
          onStockHealthFilterChange={setStockHealthFilter}
          currency={currency}
          exchangeRates={exchangeRates}
          canRequestMaterial={canRequestMaterial}
          onAddMaterial={onAddMaterial}
          onUpdateMaterial={onUpdateMaterial}
          onDeleteMaterial={onDeleteMaterial}
          setDeleteConfirm={setDeleteConfirm}
        />
      )}

      {/* REJECT / CANCEL ORDER MODAL */}
      {statusDialog.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-base-surface border border-base-border rounded-xl shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between">
              <span className="font-condensed font-extrabold uppercase text-xs text-base-text tracking-wider flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-red-500" />
                <span>
                  {statusDialog.actionType === 'Reject'
                    ? `Reject Order ${statusDialog.mrNo}`
                    : `Cancel Order ${statusDialog.mrNo}`}
                </span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setStatusDialog((prev) => ({
                    ...prev,
                    isOpen: false,
                    error: '',
                  }))
                }
                className="p-1 hover:bg-base-surface3 rounded cursor-pointer text-base-muted hover:text-base-text transition-colors"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {statusDialog.actionType === 'Reject' ? (
                <div className="space-y-3">
                  <p className="text-base-text font-medium leading-relaxed">
                    Please provide a reason for rejecting order{' '}
                    <strong className="text-amber-600 dark:text-amber-400 font-bold">
                      {statusDialog.mrNo}
                    </strong>
                    .
                  </p>
                  <div className="space-y-1">
                    <label className="text-base-muted block uppercase font-bold text-[11px] font-condensed tracking-wider">
                      Rejection Reason *
                    </label>
                    <textarea
                      placeholder="e.g., Item unavailable or incorrect size chosen."
                      value={statusDialog.rejectReason}
                      onChange={(e) =>
                        setStatusDialog((prev) => ({
                          ...prev,
                          rejectReason: e.target.value,
                          error: '',
                        }))
                      }
                      className="w-full px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-red-500 text-base-text font-medium min-h-[80px]"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-base-text font-medium leading-relaxed">
                  Are you sure you want to cancel order{' '}
                  <strong className="text-amber-600 dark:text-amber-400 font-bold">
                    {statusDialog.mrNo}
                  </strong>
                  ? Reserved items will be released.
                </p>
              )}

              {statusDialog.error && (
                <div className="p-2.5 bg-red-500/10 border border-red-500/20 rounded-lg text-xs text-red-500 font-semibold flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{statusDialog.error}</span>
                </div>
              )}
            </div>

            <div className="px-4 py-3 bg-base-surface2 border-t border-base-border flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  setStatusDialog((prev) => ({
                    ...prev,
                    isOpen: false,
                    error: '',
                  }))
                }
                className="px-4 py-2 border border-base-border text-base-text font-condensed font-bold uppercase tracking-wider rounded-lg hover:bg-base-surface3 text-xs cursor-pointer"
              >
                Go Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (statusDialog.actionType === 'Reject') {
                    if (!statusDialog.rejectReason.trim()) {
                      setStatusDialog((prev) => ({
                        ...prev,
                        error: 'Please enter a rejection reason.',
                      }));
                      return;
                    }
                    onUpdateMaterialRequestStatus?.(
                      statusDialog.mrId,
                      'Rejected',
                      { rejectedReason: statusDialog.rejectReason.trim() }
                    );
                  } else {
                    onUpdateMaterialRequestStatus?.(
                      statusDialog.mrId,
                      'Rejected',
                      { rejectedReason: 'Cancelled by supervisor' }
                    );
                  }
                  setStatusDialog((prev) => ({
                    ...prev,
                    isOpen: false,
                    error: '',
                  }));
                  showToast('Order updated.', 'info');
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-condensed font-bold uppercase tracking-wider rounded-lg text-xs cursor-pointer"
              >
                {statusDialog.actionType === 'Reject'
                  ? 'Reject Order'
                  : 'Cancel Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
