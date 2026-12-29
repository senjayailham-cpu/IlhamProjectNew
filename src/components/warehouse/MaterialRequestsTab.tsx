import React from 'react';
import {
  CheckCircle2,
  Layers,
  ListFilter,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  MaterialRequest,
  Project,
} from '../../types';
import { LoadOlderBar } from '../common/LoadOlderBar';

interface MaterialRequestsTabProps {
  requests: MaterialRequest[];
  totalRequestsCount: number;
  projects: Project[];
  canRequestMaterial: boolean;
  canIssueMaterial: boolean;
  canDeleteMaterials: boolean;
  mrStatusFilter: string;
  onStatusFilterChange: (val: string) => void;
  mrProjectFilter: string;
  onProjectFilterChange: (val: string) => void;
  mrSearch: string;
  onMrSearchChange: (val: string) => void;
  mrDateFrom?: string;
  mrDateTo?: string;
  onApplyDateRange?: (from: string, to: string) => void;
  onClearDateRange?: () => void;
  onOpenNewRequest: () => void;
  rejectingMrId: string | null;
  onSetRejectingMrId: (id: string | null) => void;
  rejectReason: string;
  onRejectReasonChange: (val: string) => void;
  onRejectMRSubmit: () => void;
  onApproveMR: (mrId: string) => void;
  onIssueMR: (mr: MaterialRequest) => void;
  onDeleteRequest: (mr: MaterialRequest) => void;
}

export const MaterialRequestsTab: React.FC<MaterialRequestsTabProps> = ({
  requests,
  totalRequestsCount,
  projects,
  canRequestMaterial,
  canIssueMaterial,
  canDeleteMaterials,
  mrStatusFilter,
  onStatusFilterChange,
  mrProjectFilter,
  onProjectFilterChange,
  mrSearch,
  onMrSearchChange,
  mrDateFrom = '',
  mrDateTo = '',
  onApplyDateRange,
  onClearDateRange,
  onOpenNewRequest,
  rejectingMrId,
  onSetRejectingMrId,
  rejectReason,
  onRejectReasonChange,
  onRejectMRSubmit,
  onApproveMR,
  onIssueMR,
  onDeleteRequest,
}) => {
  const hasActiveFilters =
    mrStatusFilter !== 'All' ||
    mrProjectFilter !== 'All' ||
    mrSearch.trim() !== '' ||
    Boolean(mrDateFrom || mrDateTo);

  return (
    <div className="space-y-4">

      {/* REJECT REASON BAR */}
      {rejectingMrId && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 space-y-3">
          <h4 className="font-condensed font-black text-xs text-red-500 uppercase tracking-wide">
            Reject Material Request
          </h4>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <input
              type="text"
              required
              placeholder="Specify reason for rejection..."
              value={rejectReason}
              onChange={(e) => onRejectReasonChange(e.target.value)}
              className="flex-1 min-w-0 min-h-[40px] bg-base-surface border border-base-border rounded-lg px-3 py-2 text-xs outline-none focus:border-red-500 font-medium text-base-text"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onRejectMRSubmit}
                className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white font-condensed font-bold text-xs uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Confirm Reject
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetRejectingMrId(null);
                  onRejectReasonChange('');
                }}
                className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 bg-base-surface border border-base-border text-xs font-condensed font-bold uppercase rounded-lg cursor-pointer hover:bg-base-surface2 text-base-text whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FILTER BAR */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-base-surface border border-base-border p-3 sm:p-3.5 rounded-xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="relative sm:col-span-2 lg:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-base-muted pointer-events-none" />
            <input
              type="text"
              placeholder="Search MR no, item, requester..."
              value={mrSearch}
              onChange={(e) => onMrSearchChange(e.target.value)}
              className="w-full min-h-[40px] bg-base-surface2 border border-base-border rounded-lg pl-8 pr-3 py-2 text-xs focus:border-base-accent outline-none font-medium text-base-text"
            />
          </div>

          <div className="flex items-center gap-1.5 w-full lg:w-auto">
            <ListFilter className="h-3.5 w-3.5 text-base-muted shrink-0 hidden lg:inline" />
            <select
              value={mrStatusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="w-full lg:w-auto min-h-[40px] bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text"
            >
              <option value="All">All Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Submitted">Submitted (Pending)</option>
              <option value="Approved">Approved</option>
              <option value="Issued">Issued</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          <select
            value={mrProjectFilter}
            onChange={(e) => onProjectFilterChange(e.target.value)}
            className="w-full lg:w-52 min-h-[40px] bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text"
          >
            <option value="All">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.client})
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                onStatusFilterChange('All');
                onProjectFilterChange('All');
                onMrSearchChange('');
                onClearDateRange?.();
              }}
              className="sm:col-span-2 lg:col-span-1 justify-self-start text-xs font-semibold text-base-accent hover:underline cursor-pointer whitespace-nowrap"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-3">
          <span className="text-[11px] font-mono tabular-nums text-base-muted whitespace-nowrap">
            Showing {requests.length} of {totalRequestsCount}
          </span>
          {canRequestMaterial && (
            <button
              type="button"
              onClick={onOpenNewRequest}
              className="min-h-[40px] px-4 py-2 bg-base-accent text-white hover:bg-base-accent/90 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>New Request</span>
            </button>
          )}
        </div>
      </div>

      {/* REQUESTS LIST & TABLE */}
      {requests.length === 0 ? (
        <div className="bg-base-surface border border-base-border rounded-xl p-10 text-center text-base-muted text-xs space-y-2">
          <p className="font-semibold text-base-text">No matching material requests</p>
          <p>Adjust filters or draft a new Material Request using the button above.</p>
        </div>
      ) : (
        <>
          {/* TABLET & MOBILE CARD VIEW (< lg) */}
          <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
            {requests.map((mr) => {
              const matchingProject = projects.find((p) => p.id === mr.projectId);
              const workOrderNo = matchingProject?.client;

              const urgencyClass =
                mr.urgency === 'Critical'
                  ? 'text-red-500 font-bold'
                  : mr.urgency === 'Urgent'
                    ? 'text-amber-600 dark:text-amber-400 font-bold'
                    : 'text-base-muted font-medium';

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
                  key={`mr_card_${mr.id}`}
                  className="bg-base-surface border border-base-border rounded-xl p-4 space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold tabular-nums text-xs text-base-accent">
                            {mr.mrNo}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-base-muted">
                            {mr.requestedDate}
                          </span>
                          <span className={`text-[11px] uppercase ${urgencyClass}`}>
                            {mr.urgency}
                          </span>
                        </div>
                        <div className="font-bold text-sm text-base-text truncate mt-0.5" title={mr.projectName}>
                          {mr.projectName}
                        </div>
                        <div className="text-[11px] text-base-muted truncate">
                          {[workOrderNo, mr.assemblyName, `Req: ${mr.requestedBy}`].filter(Boolean).join(' · ')}
                        </div>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold uppercase tracking-wide shrink-0 ${statusClass}`}
                        title={mr.rejectedReason || undefined}
                      >
                        {mr.status}
                      </span>
                    </div>

                    <div className="bg-base-surface2/60 border border-base-border rounded-lg p-2.5 space-y-1.5">
                      {mr.items.map((it, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between items-center text-xs py-0.5 border-b border-base-border/30 last:border-0 gap-2"
                        >
                          <span className="font-medium text-base-text truncate" title={it.materialName}>
                            {it.materialName}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-base-text shrink-0 whitespace-nowrap">
                            {it.qtyRequested}{' '}
                            <span className="text-[11px] font-normal text-base-muted">{it.unit}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {canIssueMaterial && (mr.status === 'Submitted' || mr.status === 'Approved' || canDeleteMaterials) && (
                    <div className="flex items-center flex-wrap gap-2 pt-1 border-t border-base-border/50">
                      {mr.status === 'Submitted' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onApproveMR(mr.id)}
                            className="flex-1 min-h-[42px] px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-condensed font-bold uppercase text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetRejectingMrId(mr.id)}
                            className="min-h-[42px] px-3 bg-red-500/15 hover:bg-red-500 hover:text-white text-red-500 font-condensed font-bold uppercase text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <X className="h-4 w-4" />
                            <span>Reject</span>
                          </button>
                        </>
                      )}

                      {mr.status === 'Approved' && (
                        <button
                          type="button"
                          onClick={() => onIssueMR(mr)}
                          className="flex-1 min-h-[42px] px-3 bg-teal-600 hover:bg-teal-700 text-white font-condensed font-bold uppercase text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Layers className="h-4 w-4" />
                          <span>Issue Material</span>
                        </button>
                      )}

                      {canDeleteMaterials && (
                        <button
                          type="button"
                          onClick={() => onDeleteRequest(mr)}
                          className="min-h-[42px] min-w-[42px] flex items-center justify-center text-base-muted hover:text-red-500 rounded-lg border border-base-border hover:bg-red-500/10 cursor-pointer shrink-0 ml-auto"
                          title="Delete Material Request"
                          aria-label={`Delete ${mr.mrNo}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE VIEW (>= lg) */}
          <div className="hidden lg:block overflow-x-auto overflow-y-auto max-h-[65vh] rounded-xl border border-base-border bg-base-surface">
            <table className="w-full border-collapse text-left text-xs min-w-[980px]">
              <thead>
                <tr className="bg-base-surface2 border-b border-base-border text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted sticky top-0 z-10">
                  <th className="py-2.5 px-3.5">MR No</th>
                  <th className="py-2.5 px-3.5">Date</th>
                  <th className="py-2.5 px-3.5">WO / Project</th>
                  <th className="py-2.5 px-3.5">Requested Items</th>
                  <th className="py-2.5 px-3.5">Requestor</th>
                  <th className="py-2.5 px-3.5">Urgency</th>
                  <th className="py-2.5 px-3.5">Status</th>
                  <th className="py-2.5 px-3.5 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-base-border text-base-text">
                {requests.map((mr) => {
                  const matchingProject = projects.find((p) => p.id === mr.projectId);
                  const workOrderNo = matchingProject?.client;

                  const urgencyClass =
                    mr.urgency === 'Critical'
                      ? 'text-red-500 font-bold'
                      : mr.urgency === 'Urgent'
                        ? 'text-amber-600 dark:text-amber-400 font-bold'
                        : 'text-base-muted font-medium';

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
                      <td className="py-2.5 px-3.5 font-mono font-bold tabular-nums text-base-accent whitespace-nowrap">
                        {mr.mrNo}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono tabular-nums text-base-muted whitespace-nowrap">
                        {mr.requestedDate}
                      </td>
                      <td className="py-2.5 px-3.5 max-w-[220px]">
                        <div className="font-semibold text-base-text truncate" title={mr.projectName}>
                          {mr.projectName}
                        </div>
                        <div className="text-[11px] text-base-muted truncate">
                          {[workOrderNo, mr.assemblyName].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 min-w-[220px] max-w-[300px]">
                        <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                          {mr.items.map((it, idx) => (
                            <div
                              key={idx}
                              className="flex justify-between items-center text-xs py-0.5 border-b border-base-border/30 last:border-0 gap-2"
                            >
                              <span
                                className="font-medium text-base-text truncate"
                                title={it.materialName}
                              >
                                {it.materialName}
                              </span>
                              <span className="font-mono font-bold tabular-nums text-base-text shrink-0 whitespace-nowrap">
                                {it.qtyRequested}{' '}
                                <span className="text-[11px] font-normal text-base-muted">
                                  {it.unit}
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-base-text font-medium whitespace-nowrap">
                        {mr.requestedBy}
                      </td>
                      <td className={`py-2.5 px-3.5 text-[11px] uppercase whitespace-nowrap ${urgencyClass}`}>
                        {mr.urgency}
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold uppercase tracking-wide inline-block ${statusClass}`}
                          title={mr.rejectedReason || undefined}
                        >
                          {mr.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {canIssueMaterial && mr.status === 'Submitted' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onApproveMR(mr.id)}
                                className="py-1 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-condensed font-bold uppercase text-[11px] rounded-md transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetRejectingMrId(mr.id)}
                                className="py-1 px-2.5 bg-red-500/15 hover:bg-red-500 hover:text-white text-red-500 font-condensed font-bold uppercase text-[11px] rounded-md transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Reject</span>
                              </button>
                            </>
                          )}

                          {canIssueMaterial && mr.status === 'Approved' && (
                            <button
                              type="button"
                              onClick={() => onIssueMR(mr)}
                              className="py-1 px-2.5 bg-teal-600 hover:bg-teal-700 text-white font-condensed font-bold uppercase text-[11px] rounded-md transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Layers className="h-3.5 w-3.5" />
                              <span>Issue</span>
                            </button>
                          )}

                          {canIssueMaterial && canDeleteMaterials && (
                            <button
                              type="button"
                              onClick={() => onDeleteRequest(mr)}
                              className="p-1.5 text-base-muted hover:text-red-500 rounded-md hover:bg-red-500/10 cursor-pointer shrink-0"
                              title="Delete Material Request"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <LoadOlderBar
        collection="materialRequests"
        dateFrom={mrDateFrom}
        dateTo={mrDateTo}
        onApplyDateRange={onApplyDateRange}
        onClearDateRange={onClearDateRange}
      />
    </div>
  );
};
