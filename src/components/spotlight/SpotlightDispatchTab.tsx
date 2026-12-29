import React, { useMemo, useState, useEffect } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  MinusCircle,
  ArrowRight,
  Plus,
  Trash2,
  Copy,
  Check,
  Truck,
  RotateCcw,
} from 'lucide-react';
import {
  DispatchChecklistItem,
  InspectionRequest,
  ProblemReport,
  Project,
  ProjectStatus,
  User,
} from '../../types';
import {
  DispatchGateResult,
  DispatchGateTargetTab,
  evaluateDispatchReadiness,
  formatDispatchSummaryText,
} from '../../utils/dispatchUtils';
import { getLocalDateStr } from '../../utils/pureHelpers';

interface SpotlightDispatchTabProps {
  project: Project;
  inspections: InspectionRequest[];
  problemReports: ProblemReport[];
  currentUser: User | null;
  canEdit: boolean;
  onUpdateProject?: (
    updatedProj: Project,
    logParams?: {
      type: string;
      action: string;
      asmName?: string;
      task?: string;
      oldP?: number;
      newP?: number;
    }
  ) => void;
  onNavigateGate: (target: DispatchGateTargetTab) => void;
}

export function SpotlightDispatchTab({
  project,
  inspections,
  problemReports,
  currentUser,
  canEdit,
  onUpdateProject,
  onNavigateGate,
}: SpotlightDispatchTabProps) {
  const [newItemLabel, setNewItemLabel] = useState('');
  const [notesDraft, setNotesDraft] = useState(project.dispatchNotes || '');
  const [notesSaved, setNotesSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmOverride, setConfirmOverride] = useState(false);

  useEffect(() => {
    setNotesDraft(project.dispatchNotes || '');
    setConfirmOverride(false);
  }, [project.id, project.dispatchNotes]);

  const summary = useMemo(
    () => evaluateDispatchReadiness(project, { inspections, problemReports }),
    [project, inspections, problemReports]
  );

  const isCompleted = project.status === ProjectStatus.Completed;
  const canOverride =
    currentUser?.role === 'admin' ||
    currentUser?.role === 'manager' ||
    currentUser?.role === 'project control';

  const commitChecklist = (nextItems: DispatchChecklistItem[], action: string) => {
    if (!onUpdateProject) return;
    onUpdateProject(
      {
        ...project,
        dispatchChecklist: nextItems,
      },
      {
        type: 'project_edit',
        action,
      }
    );
  };

  const handleToggleItem = (itemId: string) => {
    if (!canEdit || !onUpdateProject) return;
    const nowDate = getLocalDateStr();
    const nextItems = summary.manualItems.map((item) => {
      if (item.id !== itemId) return item;
      const nextChecked = !item.checked;
      return {
        ...item,
        checked: nextChecked,
        checkedBy: nextChecked ? currentUser?.name || 'User' : undefined,
        checkedAt: nextChecked ? nowDate : undefined,
      };
    });
    const toggled = nextItems.find((i) => i.id === itemId);
    commitChecklist(
      nextItems,
      `${toggled?.checked ? 'Checked' : 'Unchecked'} dispatch item "${toggled?.label || ''}"`
    );
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newItemLabel.trim();
    if (!clean || !canEdit || !onUpdateProject) return;
    const nextItem: DispatchChecklistItem = {
      id: `disp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      label: clean,
      checked: false,
    };
    commitChecklist(
      [...summary.manualItems, nextItem],
      `Added dispatch checklist item "${clean}"`
    );
    setNewItemLabel('');
  };

  const handleDeleteItem = (itemId: string) => {
    if (!canEdit || !onUpdateProject) return;
    const target = summary.manualItems.find((i) => i.id === itemId);
    const nextItems = summary.manualItems.filter((i) => i.id !== itemId);
    commitChecklist(
      nextItems,
      `Removed dispatch checklist item "${target?.label || ''}"`
    );
  };

  const handleSaveNotes = () => {
    if (!canEdit || !onUpdateProject) return;
    const trimmed = notesDraft.trim();
    if (trimmed === (project.dispatchNotes || '').trim()) return;
    onUpdateProject(
      {
        ...project,
        dispatchNotes: trimmed,
      },
      {
        type: 'project_edit',
        action: 'Updated dispatch notes',
      }
    );
    setNotesSaved(true);
    window.setTimeout(() => setNotesSaved(false), 1800);
  };

  const handleCopySummary = async () => {
    const text = formatDispatchSummaryText(
      { ...project, dispatchNotes: notesDraft },
      summary
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const handleMarkCompleted = (override = false) => {
    if (!canEdit || !onUpdateProject) return;
    const today = getLocalDateStr();
    const trimmedNotes = notesDraft.trim();
    onUpdateProject(
      {
        ...project,
        status: ProjectStatus.Completed,
        completedDate: project.completedDate || today,
        dispatchedAt: today,
        dispatchedBy: currentUser?.name || 'User',
        dispatchChecklist: summary.manualItems,
        dispatchNotes: trimmedNotes,
      },
      {
        type: 'project_edit',
        action: override
          ? `Marked Work Order completed via dispatch override (${summary.blockingGates.length} gate(s) open)`
          : 'Cleared dispatch gate and marked Work Order completed',
      }
    );
    setConfirmOverride(false);
  };

  const handleReopenActive = () => {
    if (!canEdit || !onUpdateProject) return;
    onUpdateProject(
      {
        ...project,
        status: ProjectStatus.Active,
        completedDate: null,
        dispatchedAt: undefined,
        dispatchedBy: undefined,
      },
      {
        type: 'project_edit',
        action: 'Reopened Work Order from completed back to active',
      }
    );
  };

  const renderGateIcon = (gate: DispatchGateResult) => {
    switch (gate.status) {
      case 'pass':
        return <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
      case 'blocked':
        return <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />;
      case 'pending':
        return <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />;
      case 'na':
        return <MinusCircle className="h-4 w-4 text-base-muted shrink-0" />;
    }
  };

  const renderGateStatusText = (gate: DispatchGateResult) => {
    switch (gate.status) {
      case 'pass':
        return 'text-emerald-600 dark:text-emerald-400';
      case 'blocked':
        return 'text-red-600 dark:text-red-400';
      case 'pending':
        return 'text-amber-600 dark:text-amber-400';
      case 'na':
        return 'text-base-muted';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {/* Readiness Overview */}
      <div className="bg-base-surface2 border border-base-border rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Truck
                className={`h-4 w-4 shrink-0 ${
                  isCompleted || summary.isReadyToShip
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-base-accent'
                }`}
              />
              <h4 className="font-condensed font-extrabold uppercase tracking-wider text-sm text-base-text">
                {isCompleted
                  ? 'Dispatched / Completed'
                  : summary.isReadyToShip
                    ? 'Ready to Ship'
                    : `Blocked — ${summary.blockingGates.length} Gate${summary.blockingGates.length > 1 ? 's' : ''} Remaining`}
              </h4>
            </div>
            <p className="text-xs text-base-muted mt-1 font-mono tabular-nums">
              {summary.passedAutoCount}/{summary.totalAutoCount} auto checks ·{' '}
              {summary.manualCheckedCount}/{summary.manualTotalCount} checklist items
              {project.dispatchedAt
                ? ` · Cleared ${project.dispatchedAt}${project.dispatchedBy ? ` by ${project.dispatchedBy}` : ''}`
                : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-2xl font-mono font-bold tabular-nums ${
                isCompleted || summary.isReadyToShip
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-base-accent'
              }`}
            >
              {summary.readinessPct}%
            </span>
          </div>
        </div>

        <div className="h-2 bg-base-surface3 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isCompleted || summary.isReadyToShip ? 'bg-emerald-500' : 'bg-base-accent'
            }`}
            style={{ width: `${summary.readinessPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-surface hover:bg-base-surface3 text-base-text border border-base-border transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-base-muted" />
                <span>Copy Dispatch Summary</span>
              </>
            )}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && onUpdateProject && !isCompleted && (
              <>
                {summary.isReadyToShip ? (
                  <button
                    type="button"
                    onClick={() => handleMarkCompleted(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Mark Completed / Ready</span>
                  </button>
                ) : canOverride ? (
                  <button
                    type="button"
                    onClick={() => setConfirmOverride((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-accent text-base-accent-fg hover:bg-base-accent2 transition-colors cursor-pointer"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    <span>Complete with Override</span>
                  </button>
                ) : null}
              </>
            )}

            {canEdit && onUpdateProject && isCompleted && canOverride && (
              <button
                type="button"
                onClick={handleReopenActive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-surface hover:bg-base-surface3 text-base-muted2 hover:text-base-text border border-base-border transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reopen to Active</span>
              </button>
            )}
          </div>
        </div>

        {confirmOverride && !isCompleted && !summary.isReadyToShip && (
          <div className="mt-2 p-3 rounded-lg bg-base-surface border border-red-500/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <p className="text-xs text-base-text">
              <strong className="text-red-600 dark:text-red-400">
                {summary.blockingGates.length} blocking gate
                {summary.blockingGates.length > 1 ? 's' : ''}
              </strong>{' '}
              still open ({summary.blockingGates.map((g) => g.label).join(', ')}). Mark this
              Work Order completed anyway?
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmOverride(false)}
                className="px-2.5 py-1 rounded-md text-xs font-semibold text-base-muted2 hover:text-base-text border border-base-border cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleMarkCompleted(true)}
                className="px-2.5 py-1 rounded-md text-xs font-semibold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
              >
                Confirm Override
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Automated Gate Checks */}
      <div className="bg-base-surface2 border border-base-border rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-base-border flex items-center justify-between">
          <h5 className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-text">
            Automated Verification Gates
          </h5>
          <span className="text-[11px] font-mono tabular-nums text-base-muted">
            {summary.passedAutoCount}/{summary.totalAutoCount} passed
          </span>
        </div>
        <div className="divide-y divide-base-border">
          {summary.autoGates.map((gate) => (
            <div
              key={gate.id}
              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-base-surface3/30 transition-colors"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="mt-0.5">{renderGateIcon(gate)}</div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-base-text">
                      {gate.label}
                    </span>
                    {!gate.required && (
                      <span className="text-[10px] uppercase tracking-wider text-base-muted">
                        · Advisory
                      </span>
                    )}
                  </div>
                  <p
                    className={`text-[11px] font-mono tabular-nums mt-0.5 ${renderGateStatusText(
                      gate
                    )}`}
                  >
                    {gate.detail}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateGate(gate.targetTab)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-base-accent hover:underline shrink-0 cursor-pointer"
              >
                <span>{gate.actionLabel}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Pre-Delivery Manual Checklist */}
      <div className="bg-base-surface2 border border-base-border rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-base-border flex items-center justify-between">
          <h5 className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-text">
            Pre-Delivery Checklist
          </h5>
          <span className="text-[11px] font-mono tabular-nums text-base-muted">
            {summary.manualCheckedCount}/{summary.manualTotalCount} checked
          </span>
        </div>

        <div className="divide-y divide-base-border">
          {summary.manualItems.map((item) => (
            <div
              key={item.id}
              className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-base-surface3/30 transition-colors"
            >
              <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled={!canEdit || !onUpdateProject}
                  onChange={() => handleToggleItem(item.id)}
                  className="mt-0.5 h-4 w-4 rounded border-base-border2 accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed"
                />
                <div className="min-w-0">
                  <span
                    className={`text-xs block ${
                      item.checked
                        ? 'text-base-muted line-through'
                        : 'text-base-text font-medium'
                    }`}
                  >
                    {item.label}
                  </span>
                  {item.checked && (item.checkedBy || item.checkedAt) && (
                    <span className="text-[10px] text-base-muted font-mono tabular-nums">
                      {[item.checkedBy, item.checkedAt].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>
              </label>

              {canEdit && onUpdateProject && (
                <button
                  type="button"
                  onClick={() => handleDeleteItem(item.id)}
                  className="p-1.5 rounded-md text-base-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-base-surface3 transition-colors cursor-pointer shrink-0"
                  title="Remove checklist item"
                  aria-label={`Remove ${item.label}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}

          {summary.manualItems.length === 0 && (
            <div className="px-4 py-4 text-xs text-base-muted text-center">
              No pre-delivery items added.
            </div>
          )}
        </div>

        {canEdit && onUpdateProject && (
          <form
            onSubmit={handleAddItem}
            className="px-4 py-3 border-t border-base-border bg-base-surface flex items-center gap-2"
          >
            <input
              type="text"
              value={newItemLabel}
              onChange={(e) => setNewItemLabel(e.target.value)}
              placeholder="Add loose item or shipping check (e.g. spare liners packed)..."
              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-xs bg-base-bg border border-base-border2 text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
            />
            <button
              type="submit"
              disabled={!newItemLabel.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider bg-base-accent text-base-accent-fg hover:bg-base-accent2 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </form>
        )}
      </div>

      {/* Dispatch Notes */}
      <div className="bg-base-surface2 border border-base-border rounded-xl p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="dispatch-notes-input"
            className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-text"
          >
            Dispatch & Loading Notes
          </label>
          {notesSaved && (
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              Saved
            </span>
          )}
        </div>
        <textarea
          id="dispatch-notes-input"
          rows={2}
          value={notesDraft}
          disabled={!canEdit || !onUpdateProject}
          onChange={(e) => setNotesDraft(e.target.value)}
          onBlur={handleSaveNotes}
          placeholder="Trailer type, escort notes, loose crate count, handover contact..."
          className="w-full px-3 py-2 rounded-lg text-xs bg-base-bg border border-base-border2 text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent resize-none disabled:opacity-60"
        />
      </div>
    </div>
  );
}
