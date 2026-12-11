import React from 'react';

export function PageLoadingFallback() {
  return (
    <div
      className="space-y-5 py-2 animate-fade-in"
      role="status"
      aria-label="Loading module content"
    >
      {/* Header / Filter Strip Skeleton */}
      <div className="bg-base-surface border border-base-border rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-5 w-48 rounded-md bg-base-surface2" />
          <div className="h-3 w-72 max-w-full rounded bg-base-surface2/80" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-24 rounded-lg bg-base-surface2 border border-base-border" />
          <div className="h-9 w-28 rounded-lg bg-base-surface2 border border-base-border" />
        </div>
      </div>

      {/* 4-Card KPI Strip Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="bg-base-surface border border-base-border rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 rounded bg-base-surface2" />
              <div className="h-4 w-14 rounded bg-base-surface2" />
            </div>
            <div className="flex items-end justify-between gap-3">
              <div className="h-7 w-28 rounded-md bg-base-surface2" />
              <div className="h-7 w-20 rounded bg-base-surface2/70" />
            </div>
            <div className="pt-2.5 border-t border-base-border flex justify-between">
              <div className="h-3 w-20 rounded bg-base-surface2/80" />
              <div className="h-3 w-16 rounded bg-base-surface2/80" />
            </div>
          </div>
        ))}
      </div>

      {/* Primary Workspace Table / Panel Skeleton */}
      <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-base-border bg-base-surface2/60 flex items-center justify-between">
          <div className="h-4 w-36 rounded bg-base-surface3" />
          <div className="h-4 w-24 rounded bg-base-surface3" />
        </div>
        <div className="divide-y divide-base-border">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="px-5 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-base-surface2 shrink-0" />
                <div className="space-y-1.5 flex-1 max-w-sm">
                  <div className="h-3.5 w-3/4 rounded bg-base-surface2" />
                  <div className="h-2.5 w-1/2 rounded bg-base-surface2/70" />
                </div>
              </div>
              <div className="hidden sm:flex items-center gap-3 shrink-0">
                <div className="h-4 w-16 rounded bg-base-surface2" />
                <div className="h-6 w-20 rounded-md bg-base-surface2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default PageLoadingFallback;
