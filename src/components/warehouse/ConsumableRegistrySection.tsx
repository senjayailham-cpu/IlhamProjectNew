import React from 'react';
import {
  CheckCircle2,
  Download,
  Filter,
  Flame,
  Package,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  Employee,
  MaterialItem,
  MaterialRequest,
  MaterialRequestStatus,
  Project,
  User,
} from '../../types';

interface ConsumableRegistrySectionProps {
  requests: MaterialRequest[];
  materials: MaterialItem[];
  projects: Project[];
  employees: Employee[];
  currentUser: User;
  registrySearchQuery: string;
  onRegistrySearchChange: (val: string) => void;
  registryProjectFilter: string;
  onRegistryProjectFilterChange: (val: string) => void;
  registryEmployeeFilter: string;
  onRegistryEmployeeFilterChange: (val: string) => void;
  registryConsumableTypeFilter: string;
  onRegistryConsumableTypeFilterChange: (val: string) => void;
  registryStatusFilter: string;
  onRegistryStatusFilterChange: (val: string) => void;
  registryStartDate: string;
  onRegistryStartDateChange: (val: string) => void;
  registryEndDate: string;
  onRegistryEndDateChange: (val: string) => void;
  onExportCSV: () => void;
  onUpdateMaterialRequestStatus?: (
    id: string,
    status: MaterialRequestStatus,
    extra?: { approvedBy?: string; rejectedReason?: string; issuedBy?: string }
  ) => void;
  onOpenStatusDialog: (dialog: {
    mrId: string;
    mrNo: string;
    actionType: 'Cancel' | 'Reject';
  }) => void;
}

export const ConsumableRegistrySection: React.FC<ConsumableRegistrySectionProps> = ({
  requests,
  materials,
  projects,
  employees,
  currentUser,
  registrySearchQuery,
  onRegistrySearchChange,
  registryProjectFilter,
  onRegistryProjectFilterChange,
  registryEmployeeFilter,
  onRegistryEmployeeFilterChange,
  registryConsumableTypeFilter,
  onRegistryConsumableTypeFilterChange,
  registryStatusFilter,
  onRegistryStatusFilterChange,
  registryStartDate,
  onRegistryStartDateChange,
  registryEndDate,
  onRegistryEndDateChange,
  onExportCSV,
  onUpdateMaterialRequestStatus,
  onOpenStatusDialog,
}) => {
  const activeEmployeeFilterObj = employees.find(
    (e) => e.id === registryEmployeeFilter
  );

  const hasFilters =
    registrySearchQuery.trim() !== '' ||
    registryProjectFilter !== '' ||
    registryEmployeeFilter !== '' ||
    registryConsumableTypeFilter !== 'all' ||
    registryStatusFilter !== '' ||
    registryStartDate !== '' ||
    registryEndDate !== '';

  const resetFilters = () => {
    onRegistrySearchChange('');
    onRegistryProjectFilterChange('');
    onRegistryEmployeeFilterChange('');
    onRegistryConsumableTypeFilterChange('all');
    onRegistryStatusFilterChange('');
    onRegistryStartDateChange('');
    onRegistryEndDateChange('');
  };

  return (
    <div
      id="consumables-registry-section"
      className="bg-base-surface border border-base-border p-5 rounded-xl space-y-4"
    >
      {/* HEADER CONTROLS */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-base-border pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Filter className="h-4 w-4 text-amber-500 shrink-0" />
          <span className="font-condensed font-extrabold uppercase text-xs text-base-text tracking-wider">
            Consumable Orders &amp; KPI Registry
          </span>
          <span className="text-xs font-mono tabular-nums text-base-muted">
            ({requests.length} orders)
          </span>
          {activeEmployeeFilterObj && (
            <button
              type="button"
              onClick={() => onRegistryEmployeeFilterChange('')}
              className="inline-flex items-center gap-1 text-[11px] text-base-accent font-semibold hover:underline cursor-pointer"
              title="Clear employee filter"
            >
              <span>· Employee: {activeEmployeeFilterObj.name}</span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-base-accent hover:underline cursor-pointer whitespace-nowrap"
            >
              Reset Filters
            </button>
          )}
          <button
            type="button"
            onClick={onExportCSV}
            disabled={requests.length === 0}
            className="px-3 py-1.5 bg-base-surface2 hover:bg-base-surface3 border border-base-border text-base-text transition-colors cursor-pointer font-condensed font-bold text-xs rounded-lg uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* REGISTRY FILTERS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-base-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Search MR, employee, item..."
            value={registrySearchQuery}
            onChange={(e) => onRegistrySearchChange(e.target.value)}
            className="w-full min-h-[40px] pl-9 pr-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs outline-none focus:border-base-accent text-base-text font-medium"
          />
        </div>

        <select
          value={registryProjectFilter}
          onChange={(e) => onRegistryProjectFilterChange(e.target.value)}
          className="w-full min-h-[40px] px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text font-semibold focus:border-base-accent outline-none"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={registryEmployeeFilter}
          onChange={(e) => onRegistryEmployeeFilterChange(e.target.value)}
          className="w-full min-h-[40px] px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text font-semibold focus:border-base-accent outline-none"
        >
          <option value="">All Employees</option>
          {employees.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.name} {emp.position ? `(${emp.position})` : ''}
            </option>
          ))}
        </select>

        <select
          value={registryConsumableTypeFilter}
          onChange={(e) => onRegistryConsumableTypeFilterChange(e.target.value)}
          className="w-full min-h-[40px] px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text font-semibold focus:border-base-accent outline-none"
        >
          <option value="all">All Groups</option>
          <option value="wire">Welding Wire (kg)</option>
          <option value="ppe">PPE Kits</option>
          <option value="welding_consumable">Welding Accessories</option>
        </select>

        <select
          value={registryStatusFilter}
          onChange={(e) => onRegistryStatusFilterChange(e.target.value)}
          className="w-full min-h-[40px] px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text font-semibold focus:border-base-accent outline-none"
        >
          <option value="">All Statuses</option>
          <option value="Submitted">Submitted (Pending)</option>
          <option value="Approved">Approved (Ready)</option>
          <option value="Issued">Issued (KPI Counted)</option>
          <option value="Rejected">Rejected</option>
        </select>

        <input
          type="date"
          aria-label="Start Date"
          value={registryStartDate}
          onChange={(e) => onRegistryStartDateChange(e.target.value)}
          className="w-full min-h-[40px] px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text font-semibold focus:border-base-accent outline-none"
        />

        <input
          type="date"
          aria-label="End Date"
          value={registryEndDate}
          onChange={(e) => onRegistryEndDateChange(e.target.value)}
          className="w-full min-h-[40px] px-3 py-2 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text font-semibold focus:border-base-accent outline-none"
        />
      </div>

      {/* TABLET & MOBILE REGISTRY CARD VIEW (< lg) */}
      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
        {requests.length === 0 ? (
          <div className="col-span-full bg-base-surface border border-base-border rounded-xl px-6 py-10 text-center text-xs text-base-muted">
            No consumable orders match current filters or search query.
          </div>
        ) : (
          requests.map((mr) => {
            const urgencyClass =
              mr.urgency === 'Critical'
                ? 'text-red-500 font-bold'
                : mr.urgency === 'Urgent'
                  ? 'text-amber-600 dark:text-amber-400 font-bold'
                  : 'text-base-muted';

            const statusClass =
              mr.status === 'Submitted'
                ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20'
                : mr.status === 'Approved'
                  ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                  : mr.status === 'Issued'
                    ? 'text-teal-600 dark:text-teal-400 bg-teal-500/10 border-teal-500/20'
                    : mr.status === 'Rejected'
                      ? 'text-red-500 bg-red-500/10 border-red-500/20'
                      : 'text-base-muted bg-base-surface2 border-base-border';

            return (
              <div
                key={`reg_card_${mr.id}`}
                className="bg-base-surface border border-base-border rounded-xl p-4 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold tabular-nums text-xs text-base-accent">
                          {mr.mrNo}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-base-muted">
                          {mr.requestedDate}
                        </span>
                        <span className={`text-[11px] uppercase ${urgencyClass}`}>
                          {mr.urgency}
                        </span>
                      </div>
                      <div className="font-bold text-sm text-base-text mt-0.5 truncate">
                        {mr.forEmployeeName || mr.requestedBy}
                        {mr.forEmployeePosition ? ` · ${mr.forEmployeePosition}` : ''}
                      </div>
                      <div className="text-[11px] text-base-muted truncate">
                        {[mr.projectName, mr.assemblyName].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md border uppercase ${statusClass}`}
                        title={mr.rejectedReason}
                      >
                        {mr.status}
                      </span>
                      {mr.status === 'Issued' && (
                        <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                          KPI Counted
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-base-surface2/60 border border-base-border rounded-lg p-2.5 space-y-1.5">
                    {mr.items.map((item, idx) => {
                      const isWireItem = item.isWire || item.materialId === 'wire';
                      const mat = materials.find((m) => m.id === item.materialId);
                      const cat = isWireItem ? 'Wire' : mat?.category || 'Accessory';
                      const IconComp = isWireItem
                        ? Flame
                        : cat === 'PPE'
                          ? ShieldAlert
                          : Package;

                      return (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 text-xs py-0.5 border-b border-base-border/25 last:border-0"
                        >
                          <span className="flex items-center gap-1.5 font-medium text-base-text min-w-0">
                            <IconComp className="h-3.5 w-3.5 text-base-muted shrink-0" />
                            <span className="truncate">{item.materialName}</span>
                          </span>
                          <span className="font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
                            {item.qtyRequested} {item.unit}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {(mr.status === 'Submitted' || mr.status === 'Approved') && (
                  <div className="flex items-center flex-wrap gap-2 pt-1 border-t border-base-border/50">
                    {mr.status === 'Submitted' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMaterialRequestStatus?.(mr.id, 'Approved', {
                              approvedBy: currentUser.name,
                            })
                          }
                          className="flex-1 min-h-[42px] px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-condensed font-bold text-xs uppercase tracking-wider rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenStatusDialog({
                              mrId: mr.id,
                              mrNo: mr.mrNo,
                              actionType: 'Reject',
                            })
                          }
                          className="min-h-[42px] px-4 bg-red-500/15 hover:bg-red-500 text-red-500 hover:text-white font-condensed font-bold text-xs uppercase tracking-wider rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {mr.status === 'Approved' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMaterialRequestStatus?.(mr.id, 'Issued', {
                              issuedBy: currentUser.name,
                            })
                          }
                          className="flex-1 min-h-[42px] px-3 bg-teal-600 hover:bg-teal-700 text-white font-condensed font-bold text-xs uppercase tracking-wider rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Issue Material
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenStatusDialog({
                              mrId: mr.id,
                              mrNo: mr.mrNo,
                              actionType: 'Cancel',
                            })
                          }
                          className="min-h-[42px] px-4 bg-red-500/15 hover:bg-red-500 text-red-500 hover:text-white font-condensed font-bold text-xs uppercase tracking-wider rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* REGISTRY TABLE (>= lg) */}
      <div className="hidden lg:block overflow-x-auto overflow-y-auto max-h-[60vh] rounded-xl border border-base-border bg-base-surface">
        <table className="w-full text-left border-collapse text-xs min-w-[960px]">
          <thead className="sticky top-0 z-10 bg-base-surface2">
            <tr className="text-base-muted font-condensed font-bold uppercase tracking-wider border-b border-base-border text-[11px]">
              <th className="px-3.5 py-2.5">MR No</th>
              <th className="px-3.5 py-2.5">Date</th>
              <th className="px-3.5 py-2.5">Receiver</th>
              <th className="px-3.5 py-2.5">Requested Items</th>
              <th className="px-3.5 py-2.5">Project &amp; Assembly</th>
              <th className="px-3.5 py-2.5">Urgency</th>
              <th className="px-3.5 py-2.5">Status</th>
              <th className="px-3.5 py-2.5 text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-base-border text-base-text">
            {requests.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-6 py-10 text-center text-base-muted">
                  No consumable orders match current filters or search query.
                </td>
              </tr>
            ) : (
              requests.map((mr) => {
                const urgencyClass =
                  mr.urgency === 'Critical'
                    ? 'text-red-500 font-bold'
                    : mr.urgency === 'Urgent'
                      ? 'text-amber-600 dark:text-amber-400 font-bold'
                      : 'text-base-muted';

                const statusClass =
                  mr.status === 'Submitted'
                    ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20'
                    : mr.status === 'Approved'
                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : mr.status === 'Issued'
                        ? 'text-teal-600 dark:text-teal-400 bg-teal-500/10 border-teal-500/20'
                        : mr.status === 'Rejected'
                          ? 'text-red-500 bg-red-500/10 border-red-500/20'
                          : 'text-base-muted bg-base-surface2 border-base-border';

                return (
                  <tr key={mr.id} className="hover:bg-base-surface2/40 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-bold tabular-nums text-base-accent whitespace-nowrap">
                      {mr.mrNo}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-base-muted whitespace-nowrap">
                      {mr.requestedDate}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="block font-semibold text-base-text">
                        {mr.forEmployeeName || mr.requestedBy}
                      </span>
                      {mr.forEmployeePosition && (
                        <span className="block text-[11px] text-base-muted">
                          {mr.forEmployeePosition}
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 min-w-[210px] space-y-1">
                      {mr.items.map((item, idx) => {
                        const isWireItem = item.isWire || item.materialId === 'wire';
                        const mat = materials.find((m) => m.id === item.materialId);
                        const cat = isWireItem ? 'Wire' : mat?.category || 'Accessory';
                        const IconComp = isWireItem
                          ? Flame
                          : cat === 'PPE'
                            ? ShieldAlert
                            : Package;

                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 py-0.5 border-b border-base-border/25 last:border-0"
                          >
                            <span className="flex items-center gap-1.5 font-medium text-base-text min-w-0">
                              <IconComp className="h-3.5 w-3.5 text-base-muted shrink-0" />
                              <span
                                className="truncate max-w-[150px]"
                                title={item.materialName}
                              >
                                {item.materialName}
                              </span>
                            </span>
                            <span className="font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
                              {item.qtyRequested} {item.unit}
                            </span>
                          </div>
                        );
                      })}
                    </td>
                    <td className="px-3.5 py-2.5 max-w-[200px]">
                      <span className="block font-semibold text-base-text truncate">
                        {mr.assemblyName || '—'}
                      </span>
                      <span
                        className="block text-[11px] text-base-muted truncate"
                        title={mr.projectName}
                      >
                        {mr.projectName}
                      </span>
                    </td>
                    <td
                      className={`px-3.5 py-2.5 text-[11px] uppercase whitespace-nowrap ${urgencyClass}`}
                    >
                      {mr.urgency}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md border uppercase ${statusClass}`}
                      >
                        {mr.status}
                      </span>
                      {mr.status === 'Issued' && (
                        <span className="block text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                          KPI Counted
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {mr.status === 'Submitted' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateMaterialRequestStatus?.(mr.id, 'Approved', {
                                  approvedBy: currentUser.name,
                                })
                              }
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-condensed font-bold text-[11px] uppercase tracking-wider rounded-md transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenStatusDialog({
                                  mrId: mr.id,
                                  mrNo: mr.mrNo,
                                  actionType: 'Reject',
                                })
                              }
                              className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500 text-red-500 hover:text-white font-condensed font-bold text-[11px] uppercase tracking-wider rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {mr.status === 'Approved' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateMaterialRequestStatus?.(mr.id, 'Issued', {
                                  issuedBy: currentUser.name,
                                })
                              }
                              className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white font-condensed font-bold text-[11px] uppercase tracking-wider rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Issue Material
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenStatusDialog({
                                  mrId: mr.id,
                                  mrNo: mr.mrNo,
                                  actionType: 'Cancel',
                                })
                              }
                              className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500 text-red-500 hover:text-white font-condensed font-bold text-[11px] uppercase tracking-wider rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {mr.status === 'Issued' && (
                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold whitespace-nowrap">
                            Completed
                          </span>
                        )}
                        {mr.status === 'Rejected' && (
                          <span
                            className="text-[11px] text-red-500 font-semibold whitespace-nowrap"
                            title={mr.rejectedReason}
                          >
                            Rejected
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
