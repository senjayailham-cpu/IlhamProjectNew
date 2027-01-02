import React, { useState, useMemo } from 'react';
import {
  WireLog,
  Employee,
  Project,
  User,
  MaterialConsumptionLog,
  MaterialItem,
  MaterialRequest,
} from '../types';
import {
  AlertCircle,
  X,
  ShoppingCart,
  AlertTriangle,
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
import { LoadOlderBar } from './common/LoadOlderBar';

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
  onUpdateMaterialRequestStatus,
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

  // Registry filters
  const [registrySearchQuery, setRegistrySearchQuery] = useState('');
  const [registryProjectFilter, setRegistryProjectFilter] = useState('');
  const [registryEmployeeFilter, setRegistryEmployeeFilter] = useState('');
  const [registryStatusFilter, setRegistryStatusFilter] = useState<string>('');
  const [registryConsumableTypeFilter, setRegistryConsumableTypeFilter] =
    useState<string>('all');
  const [registryStartDate, setRegistryStartDate] = useState('');
  const [registryEndDate, setRegistryEndDate] = useState('');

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
    <div className="space-y-4 sm:space-y-5 max-w-7xl mx-auto relative">
      {/* SUB-NAVIGATION BAR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-base-border pb-3">
        <div className="flex flex-nowrap bg-base-surface2 border border-base-border p-1 rounded-xl overflow-x-auto scrollbar-none w-full sm:w-auto self-start">
          <button
            type="button"
            onClick={() => setMainTab('checkout')}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            className={`px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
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

        <span className="text-xs text-base-muted hidden md:inline">
          Consumables registry, stock control, and issue tracking
        </span>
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

              <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setStockHealthFilter('shortage');
                    setMainTab('stock');
                  }}
                  className="flex-1 sm:flex-none min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 bg-base-surface border border-base-border hover:bg-base-surface2 text-base-text rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 text-center"
                >
                  Review Shortages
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
                    className="flex-1 sm:flex-none min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>Restock Order</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STATS OVERVIEW CARDS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
            <div className="bg-base-surface border border-base-border p-3 sm:p-4 rounded-xl">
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
            <div className="bg-base-surface border border-base-border p-3 sm:p-4 rounded-xl">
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
            <div className="bg-base-surface border border-base-border p-3 sm:p-4 rounded-xl">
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
            <div className="bg-base-surface border border-base-border p-3 sm:p-4 rounded-xl">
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

          <LoadOlderBar
            collection="wireLogs"
            dateFrom={registryStartDate}
            dateTo={registryEndDate}
            onApplyDateRange={(from, to) => {
              setRegistryStartDate(from);
              setRegistryEndDate(to);
            }}
            onClearDateRange={() => {
              setRegistryStartDate('');
              setRegistryEndDate('');
            }}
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
