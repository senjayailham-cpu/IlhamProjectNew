import React from 'react';
import {
  MaterialItem,
  MaterialRequest,
  MaterialRequestStatus,
  MaterialConsumptionLog,
  WireLog,
  Project,
  Employee,
  TimesheetEntry,
  User,
  OrgSettings,
} from '../types';
import MaterialsView from '../components/MaterialsView';
import ConsumableView from '../components/ConsumableView';
import { MaterialAnalyticsView } from '../components/MaterialAnalyticsView';
import { can } from '../utils/permissions';
import { useUIStore } from '../store';
import { Package, Droplets, BarChart2, ShoppingCart } from 'lucide-react';

interface WarehouseConsumablesHubProps {
  subTab: 'materials' | 'consumable' | 'kpi';
  onSubTabChange: (tab: 'materials' | 'consumable' | 'kpi') => void;
  orgSettings?: OrgSettings;
  materials: MaterialItem[];
  materialRequests: MaterialRequest[];
  consumptionLogs: MaterialConsumptionLog[];
  wireLogs: WireLog[];
  projects: Project[];
  employees: Employee[];
  timesheets: TimesheetEntry[];
  currentUser: User;
  onAddMaterial: (mat: Omit<MaterialItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateMaterialStock: (id: string, newStock: number) => void;
  onUpdateMaterial: (id: string, updates: Partial<MaterialItem>) => void;
  onDeleteMaterial: (id: string) => void;
  onAddMaterialRequest: (req: Omit<MaterialRequest, 'id' | 'mrNo'>) => void;
  onUpdateMaterialRequestStatus: (
    id: string,
    status: MaterialRequestStatus,
    extra?: { approvedBy?: string; rejectedReason?: string; issuedBy?: string }
  ) => void;
  onDeleteMaterialRequest: (id: string) => void;
  onAddConsumptionLog: (log: Omit<MaterialConsumptionLog, 'id'>) => Promise<void>;
  onDeleteWireLog: (id: string) => void;
  setDeleteConfirm?: (confirm: any) => void;
}

export default function WarehouseConsumablesHub({
  subTab,
  onSubTabChange,
  orgSettings,
  materials,
  materialRequests,
  consumptionLogs,
  wireLogs,
  projects,
  employees,
  timesheets,
  currentUser,
  onAddMaterial,
  onUpdateMaterialStock,
  onUpdateMaterial,
  onDeleteMaterial,
  onAddMaterialRequest,
  onUpdateMaterialRequestStatus,
  onDeleteMaterialRequest,
  onAddConsumptionLog,
  onDeleteWireLog,
  setDeleteConfirm,
}: WarehouseConsumablesHubProps) {
  const consumableLabel = orgSettings?.terminology?.wireConsumableLabel || 'Consumables & Wire';
  const openQuickOrder = useUIStore((s) => s.openQuickOrder);
  const canRequestMaterial = can(currentUser, 'requestMaterial');
  const pendingMrCount = materialRequests.filter((mr) => mr.status === 'Submitted').length;

  return (
    <div className="space-y-5">
      {/* Unified Warehouse & Consumables Sub-Navigation */}
      <div className="bg-base-surface border border-base-border rounded-xl p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-nowrap items-center gap-1 bg-base-surface2 border border-base-border p-1 rounded-xl overflow-x-auto scrollbar-none w-full sm:w-auto">
          <button
            type="button"
            onClick={() => onSubTabChange('materials')}
            className={`flex items-center gap-2 px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'materials'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            <span>Stock &amp; Requests</span>
            {pendingMrCount > 0 && (
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  subTab === 'materials' ? 'opacity-90' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                ({pendingMrCount})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('consumable')}
            className={`flex items-center gap-2 px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'consumable'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <Droplets className="h-3.5 w-3.5" />
            <span>{consumableLabel} &amp; PPE</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('kpi')}
            className={`flex items-center gap-2 px-3.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'kpi'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" />
            <span>Analytics</span>
          </button>
        </div>

        <div className="flex items-center sm:ml-auto shrink-0">
          {canRequestMaterial && (
            <button
              type="button"
              onClick={() =>
                openQuickOrder({
                  category: subTab === 'consumable' ? 'consumable' : 'all',
                })
              }
              className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-base-accent hover:bg-base-accent/90 text-base-accent-fg text-xs font-condensed font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              <span>Quick Order</span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'materials' && (
        <MaterialsView
          materials={materials}
          materialRequests={materialRequests}
          consumptionLogs={consumptionLogs}
          projects={projects}
          currentUser={currentUser}
          onAddMaterial={onAddMaterial}
          onUpdateMaterialStock={onUpdateMaterialStock}
          onUpdateMaterial={onUpdateMaterial}
          onDeleteMaterial={onDeleteMaterial}
          onAddMaterialRequest={onAddMaterialRequest}
          onUpdateMaterialRequestStatus={onUpdateMaterialRequestStatus}
          onDeleteMaterialRequest={onDeleteMaterialRequest}
          onAddConsumptionLog={onAddConsumptionLog}
          setDeleteConfirm={setDeleteConfirm}
        />
      )}

      {subTab === 'consumable' && (
        <ConsumableView
          orgSettings={orgSettings}
          wireLogs={wireLogs}
          consumptionLogs={consumptionLogs}
          materials={materials}
          projects={projects}
          employees={employees}
          currentUser={currentUser}
          materialRequests={materialRequests}
          onDeleteWireLog={onDeleteWireLog}
          onAddMaterialRequest={onAddMaterialRequest}
          onUpdateMaterialRequestStatus={onUpdateMaterialRequestStatus}
          onNavigateToKPI={() => onSubTabChange('kpi')}
          onNavigateToMaterials={() => onSubTabChange('materials')}
          onAddMaterial={onAddMaterial}
          onUpdateMaterial={onUpdateMaterial}
          onDeleteMaterial={onDeleteMaterial}
          setDeleteConfirm={setDeleteConfirm}
        />
      )}

      {subTab === 'kpi' && (
        <MaterialAnalyticsView
          defaultFocus="usage"
          wireLogs={wireLogs}
          consumptionLogs={consumptionLogs}
          projects={projects}
          employees={employees}
          currentUser={currentUser}
          timesheets={timesheets}
        />
      )}
    </div>
  );
}
