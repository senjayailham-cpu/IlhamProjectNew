import React from 'react';
import { BomTemplate } from '../../types';
import { ListTree, Plus, Search, X } from 'lucide-react';

interface BomTemplateSidebarProps {
  canEdit: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: 'all' | 'active' | 'draft' | 'archived';
  onStatusFilterChange: (st: 'all' | 'active' | 'draft' | 'archived') => void;
  modelFilter: string;
  onModelFilterChange: (model: string) => void;
  availableModels: string[];
  filteredTemplates: BomTemplate[];
  selectedTemplateId: string | null;
  onSelectTemplate: (id: string) => void;
  sidebarStats: { total: number; active: number; draft: number };
  onCreateTemplate: () => void;
}

export function BomTemplateSidebar({
  canEdit,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  modelFilter,
  onModelFilterChange,
  availableModels,
  filteredTemplates,
  selectedTemplateId,
  onSelectTemplate,
  sidebarStats,
  onCreateTemplate,
}: BomTemplateSidebarProps) {
  return (
    <aside className="w-full lg:w-68 shrink-0 flex flex-col gap-4">
      {/* Control Card */}
      <div className="bg-base-surface border border-base-border p-4 rounded-xl space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted">
            BOM Library
          </h2>
          <span className="text-[11px] font-mono tabular-nums text-base-muted">
            {sidebarStats.active} active · {sidebarStats.total} total
          </span>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={onCreateTemplate}
            className="w-full py-2 px-3.5 bg-base-accent hover:bg-base-accent-hover text-white font-condensed font-bold uppercase tracking-wider text-xs rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            New BOM Template
          </button>
        )}

        {/* Template Search */}
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-3 top-2.5 text-base-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Find template or GA..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-base-bg border border-base-border pl-8 pr-8 py-2 rounded-lg text-xs text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear template search"
              className="absolute right-2.5 top-2.5 text-base-muted hover:text-base-text cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Status Segmented Filter */}
        <div className="grid grid-cols-4 gap-1 bg-base-bg p-1 rounded-lg border border-base-border text-[11px] font-condensed font-bold uppercase">
          {(['active', 'all', 'draft', 'archived'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => onStatusFilterChange(st)}
              className={`py-1.5 px-1 rounded-md transition-colors text-center cursor-pointer whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-base-accent text-white'
                  : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        {/* Model Filter */}
        <div>
          <label className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1 block">
            Model Series
          </label>
          <select
            value={modelFilter}
            onChange={(e) => onModelFilterChange(e.target.value)}
            className="w-full bg-base-bg border border-base-border px-2.5 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
          >
            <option value="all">All Models</option>
            {availableModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Template List */}
      <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col max-h-[540px]">
        <div className="px-4 py-2.5 border-b border-base-border bg-base-surface2 flex items-center justify-between">
          <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
            Templates ({filteredTemplates.length})
          </span>
          {sidebarStats.draft > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-base-muted">
              {sidebarStats.draft} draft
            </span>
          )}
        </div>

        <div className="overflow-y-auto divide-y divide-base-border">
          {filteredTemplates.length === 0 ? (
            <div className="p-6 text-center text-base-muted">
              <ListTree className="h-6 w-6 mx-auto mb-2 opacity-40" />
              <p className="text-xs font-medium">No matching templates</p>
            </div>
          ) : (
            filteredTemplates.map((t, idx) => {
              const isSelected = selectedTemplateId === t.id;
              return (
                <button
                  type="button"
                  key={t.id || `tpl_${idx}`}
                  onClick={() => onSelectTemplate(t.id)}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer block ${
                    isSelected
                      ? 'bg-base-accent-dim/35 text-base-text'
                      : 'hover:bg-base-surface2/80 text-base-text'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`text-xs font-semibold line-clamp-2 ${
                        isSelected ? 'text-base-accent' : 'text-base-text'
                      }`}
                    >
                      {t.name}
                    </span>
                    <span className="text-[10px] font-condensed font-bold uppercase text-base-muted shrink-0">
                      {t.model}
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-base-muted font-mono tabular-nums">
                    <span className="truncate">
                      {t.gaNumber ? `GA ${t.gaNumber} · ` : ''}
                      {t.version} · {t.items ? t.items.length : 0} parts
                    </span>
                    <span className="shrink-0 text-base-text font-medium">
                      {(t.totalEstWeight || 0).toLocaleString()} kg
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
