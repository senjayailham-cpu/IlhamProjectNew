import React, { useState } from 'react';
import { BomTemplate } from '../../types';
import { ChevronDown, ChevronUp, ListTree, Plus, Search, X } from 'lucide-react';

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
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const selectedTemplate = filteredTemplates.find((t) => t.id === selectedTemplateId) || null;

  const handleSelectAndCollapse = (id: string) => {
    onSelectTemplate(id);
    setMobileDrawerOpen(false);
  };

  return (
    <aside className="w-full lg:w-68 shrink-0 flex flex-col gap-3 lg:gap-4">
      {/* ════════════════════════════════════════════════════════════════════
          MOBILE & TABLET COMPACT TEMPLATE PICKER (< lg)
         ════════════════════════════════════════════════════════════════════ */}
      <div className="lg:hidden bg-base-surface border border-base-border rounded-xl shadow-card overflow-hidden">
        <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen((v) => !v)}
            aria-expanded={mobileDrawerOpen}
            className="flex-1 min-w-0 min-h-[44px] text-left flex items-center justify-between gap-2 rounded-lg hover:bg-base-surface2/60 px-1.5 transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                <span>BOM Library</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{sidebarStats.active} active</span>
              </div>
              <div className="text-sm font-bold text-base-text truncate mt-0.5">
                {selectedTemplate ? selectedTemplate.name : `Select template (${filteredTemplates.length})`}
              </div>
              {selectedTemplate && (
                <div className="text-[11px] font-mono tabular-nums text-base-muted truncate">
                  {selectedTemplate.model}
                  {selectedTemplate.gaNumber ? ` · GA ${selectedTemplate.gaNumber}` : ''}
                  {` · ${selectedTemplate.items?.length || 0} parts · ${(selectedTemplate.totalEstWeight || 0).toLocaleString()} kg`}
                </div>
              )}
            </div>

            <span className="min-h-[36px] px-2.5 rounded-lg bg-base-bg border border-base-border text-xs font-condensed font-bold uppercase text-base-text flex items-center gap-1 shrink-0 whitespace-nowrap">
              <span>{mobileDrawerOpen ? 'Hide' : 'Switch'}</span>
              {mobileDrawerOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={onCreateTemplate}
              aria-label="New BOM Template"
              title="New BOM Template"
              className="min-h-[44px] min-w-[44px] px-3 bg-base-accent hover:bg-base-accent2 text-base-accent-fg rounded-lg flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline font-condensed font-bold uppercase text-xs whitespace-nowrap">New</span>
            </button>
          )}
        </div>

        {mobileDrawerOpen && (
          <div className="border-t border-base-border p-3 sm:p-4 bg-base-surface2/40 space-y-3">
            {/* Search & Model */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-base-muted pointer-events-none" />
                <input
                  type="text"
                  placeholder="Find template or GA..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className="w-full min-h-[42px] bg-base-bg border border-base-border pl-9 pr-9 py-2 rounded-lg text-xs text-base-text placeholder:text-base-muted focus:outline-none focus:border-base-accent"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear template search"
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-base-muted hover:text-base-text cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <select
                aria-label="Filter templates by model series"
                value={modelFilter}
                onChange={(e) => onModelFilterChange(e.target.value)}
                className="w-full min-h-[42px] bg-base-bg border border-base-border px-3 py-2 rounded-lg text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer"
              >
                <option value="all">All Models</option>
                {availableModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {/* Status Strip */}
            <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
              {(['active', 'all', 'draft', 'archived'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onStatusFilterChange(st)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-condensed font-bold uppercase whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    statusFilter === st
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'bg-base-bg border border-base-border text-base-muted hover:text-base-text'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            {/* Template Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-0.5">
              {filteredTemplates.length === 0 ? (
                <div className="col-span-full py-6 text-center text-base-muted">
                  <ListTree className="h-6 w-6 mx-auto mb-1.5 opacity-40" />
                  <p className="text-xs font-medium">No matching templates</p>
                </div>
              ) : (
                filteredTemplates.map((t, idx) => {
                  const isSelected = selectedTemplateId === t.id;
                  return (
                    <button
                      type="button"
                      key={t.id || `mtpl_${idx}`}
                      onClick={() => handleSelectAndCollapse(t.id)}
                      className={`w-full min-h-[60px] text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-base-accent-dim/25 border-base-accent text-base-text'
                          : 'bg-base-surface border-base-border hover:bg-base-surface2 text-base-text'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className={`text-xs font-semibold line-clamp-1 ${isSelected ? 'text-base-accent' : 'text-base-text'}`}>
                          {t.name}
                        </span>
                        <span className="text-[10px] font-condensed font-bold uppercase text-base-muted shrink-0">
                          {t.model}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-base-muted font-mono tabular-nums">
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
        )}
      </div>

      {/* ════════════════════════════════════════════════════════════════════
          DESKTOP FULL VERTICAL SIDEBAR (lg+)
         ════════════════════════════════════════════════════════════════════ */}
      <div className="hidden lg:flex flex-col gap-4">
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
              className="w-full py-2 px-3.5 bg-base-accent hover:bg-base-accent2 text-base-accent-fg font-condensed font-bold uppercase tracking-wider text-xs rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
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
                    ? 'bg-base-accent text-base-accent-fg'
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
      </div>
    </aside>
  );
}
