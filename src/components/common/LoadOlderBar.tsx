import React, { useState } from 'react';
import { CalendarRange, CheckCircle2, History, Loader2, X } from 'lucide-react';
import {
  loadOlderRecords,
  loadRecordsByDateRange,
  PAGINATED_COLLECTION_CONFIG,
  PaginatedCollectionName,
  usePaginationStore,
} from '../../services/collectionPagination';

interface LoadOlderBarProps {
  collection: PaginatedCollectionName;
  /** Optional controlled/callback date filter applied after fetching a date range */
  dateFrom?: string;
  dateTo?: string;
  onApplyDateRange?: (from: string, to: string) => void;
  onClearDateRange?: () => void;
  /** Compact inline styling override */
  className?: string;
}

export const LoadOlderBar: React.FC<LoadOlderBarProps> = ({
  collection,
  dateFrom = '',
  dateTo = '',
  onApplyDateRange,
  onClearDateRange,
  className = '',
}) => {
  const cfg = PAGINATED_COLLECTION_CONFIG[collection];
  const state = usePaginationStore((s) => s.collections[collection]);

  const [rangeOpen, setRangeOpen] = useState(Boolean(dateFrom || dateTo));
  const [draftFrom, setDraftFrom] = useState(dateFrom || '');
  const [draftTo, setDraftTo] = useState(dateTo || '');

  React.useEffect(() => {
    setDraftFrom(dateFrom);
    setDraftTo(dateTo);
  }, [dateFrom, dateTo]);

  const handleLoadOlder = () => {
    void loadOlderRecords(collection);
  };

  const handleFetchRange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftFrom || !draftTo) return;
    const start = draftFrom <= draftTo ? draftFrom : draftTo;
    const end = draftFrom <= draftTo ? draftTo : draftFrom;
    await loadRecordsByDateRange(collection, start, end);
    if (onApplyDateRange) {
      onApplyDateRange(start, end);
    }
  };

  const handleClearRange = () => {
    setDraftFrom('');
    setDraftTo('');
    if (onClearDateRange) {
      onClearDateRange();
    }
  };

  const hasActiveRange = Boolean(dateFrom || dateTo);

  return (
    <div
      className={`bg-base-surface border border-base-border rounded-xl px-3.5 py-2.5 flex flex-col gap-2.5 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        {/* Status summary */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-muted">
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-base-text font-semibold">
            <History className="w-3.5 h-3.5 text-base-accent shrink-0" />
            {state.loadedCount.toLocaleString()} {cfg.label} loaded
          </span>
          {state.oldestDate && (
            <span className="text-[11px] font-mono tabular-nums text-base-muted">
              oldest: <span className="text-base-text font-medium">{state.oldestDate}</span>
            </span>
          )}
          {hasActiveRange && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-base-accent font-semibold">
              filtered: {dateFrom || '...'} → {dateTo || '...'}
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRangeOpen((prev) => !prev)}
            className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg border text-xs font-condensed font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              rangeOpen || hasActiveRange
                ? 'border-base-accent/60 bg-base-accent/10 text-base-accent'
                : 'border-base-border bg-base-surface2 text-base-muted hover:text-base-text hover:border-base-border2'
            }`}
          >
            <CalendarRange className="w-3.5 h-3.5" />
            <span>Date Range</span>
          </button>

          {state.hasMore ? (
            <button
              type="button"
              disabled={state.isLoading || state.isRangeLoading}
              onClick={handleLoadOlder}
              className="min-h-[36px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-base-surface2 hover:bg-base-surface3 border border-base-border hover:border-base-accent/60 text-base-text text-xs font-condensed font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {state.isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-base-accent" />
              ) : (
                <History className="w-3.5 h-3.5 text-base-accent" />
              )}
              <span>{state.isLoading ? 'Loading...' : `Load Older (+${cfg.pageSize})`}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-condensed font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 px-2 py-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              All Loaded
            </span>
          )}
        </div>
      </div>

      {/* Expandable Date Range Loader */}
      {rangeOpen && (
        <form
          onSubmit={handleFetchRange}
          className="pt-2.5 border-t border-base-border/60 flex flex-col sm:flex-row sm:items-end gap-2"
        >
          <div className="flex flex-1 flex-col sm:flex-row gap-2">
            <label className="flex-1 min-w-0 flex flex-col gap-1">
              <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                From Date
              </span>
              <input
                type="date"
                value={draftFrom}
                onChange={(e) => setDraftFrom(e.target.value)}
                required
                className="w-full min-h-[38px] sm:min-h-0 bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-base-text focus:border-base-accent outline-none"
              />
            </label>
            <label className="flex-1 min-w-0 flex flex-col gap-1">
              <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                To Date
              </span>
              <input
                type="date"
                value={draftTo}
                onChange={(e) => setDraftTo(e.target.value)}
                required
                className="w-full min-h-[38px] sm:min-h-0 bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-base-text focus:border-base-accent outline-none"
              />
            </label>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={state.isRangeLoading || !draftFrom || !draftTo}
              className="flex-1 sm:flex-none min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-base-accent hover:bg-base-accent/90 text-base-accent-fg text-xs font-condensed font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {state.isRangeLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CalendarRange className="w-3.5 h-3.5" />
              )}
              <span>{state.isRangeLoading ? 'Fetching...' : 'Load & Filter'}</span>
            </button>
            {(hasActiveRange || draftFrom || draftTo) && (
              <button
                type="button"
                onClick={handleClearRange}
                className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-base-border bg-base-surface2 hover:bg-base-surface3 text-base-muted hover:text-base-text text-xs font-condensed font-bold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                title="Clear date filter"
              >
                <X className="w-3.5 h-3.5" />
                <span className="sm:hidden">Clear</span>
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
