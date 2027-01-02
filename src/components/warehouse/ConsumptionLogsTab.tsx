import React from 'react';
import {
  Activity,
  Check,
  FileSpreadsheet,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  MaterialConsumptionLog,
  MaterialItem,
  Project,
  User,
} from '../../types';
import { LoadOlderBar } from '../common/LoadOlderBar';

interface ConsumptionLogsTabProps {
  logs: MaterialConsumptionLog[];
  totalLogsCount: number;
  materials: MaterialItem[];
  projects: Project[];
  currentUser: User;
  canManageMaterials: boolean;
  logSearch: string;
  onLogSearchChange: (val: string) => void;
  isAddingLog: boolean;
  onSetIsAddingLog: (open: boolean) => void;
  logDate: string;
  onLogDateChange: (val: string) => void;
  logMaterialId: string;
  onLogMaterialIdChange: (val: string) => void;
  logQty: string;
  onLogQtyChange: (val: string) => void;
  logProjectId: string;
  onLogProjectIdChange: (val: string) => void;
  logAssemblyId: string;
  onLogAssemblyIdChange: (val: string) => void;
  logNotes: string;
  onLogNotesChange: (val: string) => void;
  logError: string;
  stockWarning: string | null;
  stockWarningPending: boolean;
  onCancelWarning: () => void;
  isBusy: boolean;
  onExportLogs: () => void;
  onManualLogSubmit: () => void;
  logDateFrom?: string;
  logDateTo?: string;
  onApplyDateRange?: (from: string, to: string) => void;
  onClearDateRange?: () => void;
}

export const ConsumptionLogsTab: React.FC<ConsumptionLogsTabProps> = ({
  logs,
  totalLogsCount,
  materials,
  projects,
  currentUser,
  canManageMaterials,
  logSearch,
  onLogSearchChange,
  isAddingLog,
  onSetIsAddingLog,
  logDate,
  onLogDateChange,
  logMaterialId,
  onLogMaterialIdChange,
  logQty,
  onLogQtyChange,
  logProjectId,
  onLogProjectIdChange,
  logAssemblyId,
  onLogAssemblyIdChange,
  logNotes,
  onLogNotesChange,
  logError,
  stockWarning,
  stockWarningPending,
  onCancelWarning,
  isBusy,
  onExportLogs,
  onManualLogSubmit,
  logDateFrom = '',
  logDateTo = '',
  onApplyDateRange,
  onClearDateRange,
}) => {
  const selectedLogProjectObj = projects.find((p) => p.id === logProjectId);

  return (
    <div className="space-y-4">
      {isAddingLog && (
        <div className="bg-base-surface border border-base-accent/50 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-base-border pb-3">
            <h3 className="font-condensed font-black uppercase text-sm text-base-text tracking-wide flex items-center gap-2">
              <Activity className="h-4 w-4 text-base-accent" />
              <span>Log Manual Stock Consumption</span>
            </h3>
            <button
              type="button"
              onClick={() => onSetIsAddingLog(false)}
              className="p-1.5 rounded-lg hover:bg-base-surface2 text-base-muted hover:text-base-text cursor-pointer"
              aria-label="Close manual log form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {logError && (
            <div className="p-2.5 text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg font-medium">
              {logError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                Consumption Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={logDate}
                onChange={(e) => onLogDateChange(e.target.value)}
                className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                Select Material <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={logMaterialId}
                onChange={(e) => onLogMaterialIdChange(e.target.value)}
                className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text"
              >
                <option value="">-- Choose Material --</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.partNumber ? `[${m.partNumber}] ` : ''}
                    {m.name} ({m.unit} · Stock: {m.currentStock})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                Quantity Used <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="0.1"
                step="any"
                required
                placeholder="e.g. 5"
                value={logQty}
                onChange={(e) => onLogQtyChange(e.target.value)}
                className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold tabular-nums text-base-text font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                Project Allocation <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={logProjectId}
                onChange={(e) => {
                  onLogProjectIdChange(e.target.value);
                  onLogAssemblyIdChange('');
                }}
                className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text"
              >
                <option value="">-- Choose Target Project --</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                Sub-Assembly (Optional)
              </label>
              <select
                value={logAssemblyId}
                onChange={(e) => onLogAssemblyIdChange(e.target.value)}
                disabled={!logProjectId}
                className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-semibold text-base-text disabled:opacity-50"
              >
                <option value="">-- Select Assembly --</option>
                {selectedLogProjectObj?.assemblies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                Authorized Staff
              </label>
              <input
                type="text"
                disabled
                value={currentUser?.name || 'Staff'}
                className="w-full bg-base-surface3 border border-base-border rounded-lg px-3 py-2 text-xs outline-none font-semibold text-base-text opacity-75"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] uppercase font-bold text-base-muted mb-1 font-condensed tracking-wider">
                Notes / Purpose
              </label>
              <input
                type="text"
                placeholder="Specific weld-outs, workshop replacements, or batch notes..."
                value={logNotes}
                onChange={(e) => onLogNotesChange(e.target.value)}
                className="w-full bg-base-surface2 border border-base-border rounded-lg px-3 py-2 text-xs focus:border-base-accent outline-none font-medium text-base-text"
              />
            </div>

            <div className="md:col-span-3 pt-2 border-t border-base-border">
              {stockWarning && (
                <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 mb-3">
                  {stockWarning}
                </div>
              )}
              <div className="flex justify-end gap-2">
                {stockWarningPending ? (
                  <>
                    <button
                      type="button"
                      onClick={onCancelWarning}
                      className="px-4 py-2 border border-base-border hover:bg-base-surface2 rounded-lg text-xs font-condensed font-bold uppercase transition-colors cursor-pointer text-base-text whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={onManualLogSubmit}
                      disabled={isBusy}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-condensed font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Check className="h-4 w-4" />
                      <span>Save Anyway</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSetIsAddingLog(false)}
                      className="px-4 py-2 border border-base-border hover:bg-base-surface2 rounded-lg text-xs font-condensed font-bold uppercase transition-colors cursor-pointer text-base-text whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={onManualLogSubmit}
                      disabled={isBusy}
                      className="px-4 py-2 bg-base-accent text-white hover:bg-base-accent/90 rounded-lg text-xs font-condensed font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Check className="h-4 w-4" />
                      <span>Save Log Entry</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LOGS FILTER BAR */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-base-surface border border-base-border p-3.5 rounded-xl">
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="relative w-full md:w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-base-muted pointer-events-none" />
            <input
              type="text"
              placeholder="Search material, project, MR ref, issuer..."
              value={logSearch}
              onChange={(e) => onLogSearchChange(e.target.value)}
              className="w-full bg-base-surface2 border border-base-border rounded-lg pl-9 pr-3 py-2 text-xs focus:border-base-accent outline-none font-medium text-base-text"
            />
          </div>
          {logSearch && (
            <button
              type="button"
              onClick={() => onLogSearchChange('')}
              className="text-xs font-semibold text-base-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex items-center justify-between md:justify-end gap-2.5 w-full md:w-auto">
          <span className="text-[11px] font-mono tabular-nums text-base-muted whitespace-nowrap">
            Showing {logs.length} of {totalLogsCount}
          </span>
          <button
            type="button"
            onClick={onExportLogs}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-condensed font-bold uppercase tracking-wide flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Export Excel</span>
          </button>

          {canManageMaterials && (
            <button
              type="button"
              onClick={() => onSetIsAddingLog(true)}
              className="px-3.5 py-2 bg-base-accent text-white hover:bg-base-accent/90 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Add Log Entry</span>
            </button>
          )}
        </div>
      </div>

      {/* TABLET & MOBILE LOG CARDS (< lg) */}
      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
        {logs.length === 0 ? (
          <div className="col-span-full bg-base-surface border border-base-border rounded-xl px-6 py-10 text-center text-xs text-base-muted">
            No consumption audit logs matched current search.
          </div>
        ) : (
          logs.map((log) => (
            <div
              key={`log_card_${log.id}`}
              className="bg-base-surface border border-base-border rounded-xl p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-base-text leading-snug">
                    {log.materialName}
                  </div>
                  <div className="text-[11px] text-base-muted font-mono tabular-nums mt-0.5">
                    {log.date} · Issued by {log.issuedBy}
                  </div>
                </div>
                <span className="font-mono font-bold tabular-nums text-sm text-amber-600 dark:text-amber-400 shrink-0 whitespace-nowrap">
                  -{log.qtyUsed}{' '}
                  <span className="text-[11px] font-normal text-base-muted">{log.unit}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-base-surface2/60 border border-base-border rounded-lg px-3 py-2">
                <div className="min-w-0">
                  <span className="font-semibold text-base-text block truncate">{log.projectName}</span>
                  {log.assemblyName && (
                    <span className="text-[11px] text-base-accent block truncate">{log.assemblyName}</span>
                  )}
                </div>
                <span className="font-mono text-[11px] font-bold text-base-accent shrink-0">
                  {log.mrNo || 'Manual Entry'}
                </span>
              </div>

              {log.notes && (
                <p className="text-[11px] text-base-muted leading-relaxed">
                  {log.notes}
                </p>
              )}
            </div>
          ))
        )}
      </div>

      {/* AUDITED LOG TABLE (>= lg) */}
      <div className="hidden lg:block overflow-x-auto overflow-y-auto max-h-[65vh] rounded-xl border border-base-border bg-base-surface">
        <table className="w-full text-left border-collapse text-xs min-w-[820px]">
          <thead className="sticky top-0 z-10 bg-base-surface2">
            <tr className="text-base-muted font-condensed font-bold uppercase tracking-wider border-b border-base-border text-[11px]">
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Material Name</th>
              <th className="px-4 py-2.5 text-right">Qty Dispensed</th>
              <th className="px-4 py-2.5">Project &amp; Assembly</th>
              <th className="px-4 py-2.5">Issued By</th>
              <th className="px-4 py-2.5">MR Reference</th>
              <th className="px-4 py-2.5">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-base-border text-base-text">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-10 text-center text-base-muted">
                  No consumption audit logs matched current search.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="hover:bg-base-surface2/40 transition-colors">
                  <td className="px-4 py-2.5 font-mono tabular-nums text-base-muted whitespace-nowrap">
                    {log.date}
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-base-text">
                    {log.materialName}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 whitespace-nowrap">
                    -{log.qtyUsed}{' '}
                    <span className="text-[11px] font-normal text-base-muted">
                      {log.unit}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="block font-semibold text-base-text">
                      {log.projectName}
                    </span>
                    {log.assemblyName && (
                      <span className="block text-[11px] text-base-accent">
                        {log.assemblyName}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-base-text">{log.issuedBy}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {log.mrNo ? (
                      <span className="font-mono font-bold text-xs text-base-accent">
                        {log.mrNo}
                      </span>
                    ) : (
                      <span className="text-base-muted text-[11px]">Manual Entry</span>
                    )}
                  </td>
                  <td
                    className="px-4 py-2.5 max-w-xs truncate text-base-muted"
                    title={log.notes}
                  >
                    {log.notes || '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <LoadOlderBar
        collection="consumptionLogs"
        dateFrom={logDateFrom}
        dateTo={logDateTo}
        onApplyDateRange={onApplyDateRange}
        onClearDateRange={onClearDateRange}
      />
    </div>
  );
};
