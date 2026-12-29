import React from 'react';
import { BomTemplate } from '../../types';
import { BomSchematicAnalytics, BomZoneKey } from '../../utils/bomUtils';
import { Box, Filter, X } from 'lucide-react';

interface BomSchematicPanelProps {
  template: BomTemplate;
  analytics: BomSchematicAnalytics;
  activeUnits: number;
  selectedZone: BomZoneKey | null;
  onSelectZone: (zone: BomZoneKey | null) => void;
  onClose: () => void;
  onFilterByZone?: (zone: BomZoneKey | null) => void;
  activeZoneFilter: BomZoneKey | null;
}

export function BomSchematicPanel({
  template,
  analytics,
  activeUnits,
  selectedZone,
  onSelectZone,
  onClose,
  onFilterByZone,
  activeZoneFilter,
}: BomSchematicPanelProps) {
  const activeZone = selectedZone ? analytics.zones[selectedZone] : null;
  const zoneOrder: BomZoneKey[] = ['floor', 'wall', 'canopy', 'subframe'];

  return (
    <section className="bg-base-surface border border-base-border p-3.5 sm:p-5 rounded-xl space-y-4">
      <div className="flex items-start sm:items-center justify-between gap-3 border-b border-base-border pb-3">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <Box className="h-4 w-4 text-base-accent shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <h3 className="font-condensed font-bold text-sm uppercase tracking-wider text-base-text leading-snug">
              Structural Weight Breakdown & COG Estimate
            </h3>
            <p className="text-xs text-base-muted mt-0.5">
              Calculated from {template.items?.length || 0} BOM component(s) for {template.model} ({activeUnits}{' '}
              {activeUnits === 1 ? 'unit' : 'units'})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close structural schematic"
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-base-muted hover:text-base-text rounded-lg hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Interactive Isometric SVG Dump Body Diagram */}
        <div className="lg:col-span-7 bg-base-bg p-3 sm:p-4 rounded-xl border border-base-border flex flex-col items-center justify-center relative min-h-[210px] sm:min-h-[260px]">
          <span className="self-start text-[11px] font-medium text-base-muted mb-2">
            Tap a structural zone to inspect components and mass
          </span>

          <svg viewBox="0 0 500 230" className="w-full max-w-md h-auto">
            <defs>
              <linearGradient id="floorGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f97316" stopOpacity="0.82" />
                <stop offset="100%" stopColor="#ea580c" stopOpacity="0.92" />
              </linearGradient>
              <linearGradient id="wallGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.82" />
                <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.92" />
              </linearGradient>
              <linearGradient id="canopyGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.82" />
                <stop offset="100%" stopColor="#047857" stopOpacity="0.92" />
              </linearGradient>
              <linearGradient id="subframeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.82" />
                <stop offset="100%" stopColor="#6d28d9" stopOpacity="0.92" />
              </linearGradient>
            </defs>

            {/* Subframe */}
            <polygon
              points="120,175 340,175 370,200 150,200"
              fill="url(#subframeGrad)"
              stroke={selectedZone === 'subframe' ? '#ffffff' : '#6d28d9'}
              strokeWidth={selectedZone === 'subframe' ? 3 : 1.5}
              opacity={selectedZone && selectedZone !== 'subframe' ? 0.5 : 1}
              className="cursor-pointer transition-opacity"
              onClick={() => onSelectZone(selectedZone === 'subframe' ? null : 'subframe')}
            />
            <text x="240" y="191" fill="#ffffff" fontSize="10" fontWeight="bold" textAnchor="middle" className="pointer-events-none">
              Subframe ({analytics.zones.subframe.sharePct}%)
            </text>

            {/* Floor Bed Plate */}
            <polygon
              points="100,135 320,135 380,175 120,175"
              fill="url(#floorGrad)"
              stroke={selectedZone === 'floor' ? '#ffffff' : '#ea580c'}
              strokeWidth={selectedZone === 'floor' ? 3 : 1.5}
              opacity={selectedZone && selectedZone !== 'floor' ? 0.5 : 1}
              className="cursor-pointer transition-opacity"
              onClick={() => onSelectZone(selectedZone === 'floor' ? null : 'floor')}
            />
            <text x="235" y="158" fill="#ffffff" fontSize="10.5" fontWeight="bold" textAnchor="middle" className="pointer-events-none">
              Floor Bed ({analytics.zones.floor.sharePct}%)
            </text>

            {/* Left & Right Side Walls */}
            <polygon
              points="100,135 120,175 120,95 100,65"
              fill="url(#wallGrad)"
              stroke={selectedZone === 'wall' ? '#ffffff' : '#1d4ed8'}
              strokeWidth={selectedZone === 'wall' ? 3 : 1.5}
              opacity={selectedZone && selectedZone !== 'wall' ? 0.5 : 1}
              className="cursor-pointer transition-opacity"
              onClick={() => onSelectZone(selectedZone === 'wall' ? null : 'wall')}
            />
            <polygon
              points="320,135 380,175 380,95 320,65"
              fill="url(#wallGrad)"
              stroke={selectedZone === 'wall' ? '#ffffff' : '#1d4ed8'}
              strokeWidth={selectedZone === 'wall' ? 3 : 1.5}
              opacity={selectedZone && selectedZone !== 'wall' ? 0.5 : 1}
              className="cursor-pointer transition-opacity"
              onClick={() => onSelectZone(selectedZone === 'wall' ? null : 'wall')}
            />
            <text x="350" y="120" fill="#ffffff" fontSize="10" fontWeight="bold" textAnchor="middle" className="pointer-events-none">
              Walls ({analytics.zones.wall.sharePct}%)
            </text>

            {/* Canopy & Headboard */}
            <polygon
              points="100,65 320,65 280,25 60,25"
              fill="url(#canopyGrad)"
              stroke={selectedZone === 'canopy' ? '#ffffff' : '#047857'}
              strokeWidth={selectedZone === 'canopy' ? 3 : 1.5}
              opacity={selectedZone && selectedZone !== 'canopy' ? 0.5 : 1}
              className="cursor-pointer transition-opacity"
              onClick={() => onSelectZone(selectedZone === 'canopy' ? null : 'canopy')}
            />
            <text x="190" y="48" fill="#ffffff" fontSize="10.5" fontWeight="bold" textAnchor="middle" className="pointer-events-none">
              Canopy ({analytics.zones.canopy.sharePct}%)
            </text>

            {/* Static Clean COG Marker */}
            <circle cx="230" cy="148" r="6" fill="#dc2626" stroke="#ffffff" strokeWidth="2" />
            <text x="230" y="132" fill="#dc2626" fontSize="9.5" fontWeight="bold" textAnchor="middle" className="pointer-events-none">
              Est. COG
            </text>
          </svg>
        </div>

        {/* Real Measured Stats & Zone Inspector */}
        <div className="lg:col-span-5 space-y-3">
          <div className="p-3.5 bg-base-bg border border-base-border rounded-xl space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-condensed font-bold uppercase text-base-muted">Measured BOM Mass</span>
              <span className="text-base-accent font-mono tabular-nums font-bold text-sm">
                {analytics.totalWeightKg.toLocaleString()} kg
              </span>
            </div>

            {analytics.hasMeasuredData ? (
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-base-border text-xs">
                <div>
                  <span className="text-[11px] text-base-muted block">Est. Front Axle Bias</span>
                  <span className="font-mono tabular-nums font-bold text-base-green">{analytics.frontAxlePct}%</span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-base-muted block">Est. Rear Axle Bias</span>
                  <span className="font-mono tabular-nums font-bold text-base-accent">{analytics.rearAxlePct}%</span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-base-muted">
                Add weight per piece to BOM items to calculate axle load balance.
              </p>
            )}
          </div>

          {/* Real Zone List */}
          <div className="bg-base-bg border border-base-border rounded-xl divide-y divide-base-border">
            {zoneOrder.map((zKey) => {
              const zone = analytics.zones[zKey];
              const isSelected = selectedZone === zKey;
              return (
                <button
                  key={zKey}
                  type="button"
                  onClick={() => onSelectZone(isSelected ? null : zKey)}
                  className={`w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                    isSelected ? 'bg-base-accent-dim/30' : 'hover:bg-base-surface2'
                  }`}
                >
                  <div className="min-w-0">
                    <span className={`font-semibold block truncate ${isSelected ? 'text-base-accent' : 'text-base-text'}`}>
                      {zone.label}
                    </span>
                    <span className="text-[11px] text-base-muted font-mono tabular-nums">
                      {zone.partCount} {zone.partCount === 1 ? 'part' : 'parts'}
                    </span>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <span className="font-bold text-base-text block">{zone.weightKg.toLocaleString()} kg</span>
                    <span className="text-[11px] text-base-muted">{zone.sharePct}%</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Zone Drilldown */}
          {activeZone && (
            <div className="p-3 bg-base-bg border border-base-accent/40 rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold text-base-text truncate">
                  {activeZone.label} ({activeZone.partCount})
                </span>
                {onFilterByZone && (
                  <button
                    type="button"
                    onClick={() => onFilterByZone(activeZoneFilter === activeZone.key ? null : activeZone.key)}
                    className="min-h-[38px] px-3 py-1.5 bg-base-accent text-base-accent-fg rounded-lg text-[11px] font-condensed font-bold uppercase flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Filter className="h-3.5 w-3.5" />
                    {activeZoneFilter === activeZone.key ? 'Clear Filter' : 'Filter List'}
                  </button>
                )}
              </div>
              {activeZone.items.length > 0 ? (
                <ul className="space-y-1 max-h-28 overflow-y-auto text-[11px] text-base-muted">
                  {activeZone.items.slice(0, 6).map((it) => (
                    <li key={it.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        <strong className="font-mono text-base-text">{it.partNumber}</strong> · {it.description}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {((it.totalWeight || (it.quantity || 0) * (it.weightPerUnit || 0)) * activeUnits).toLocaleString()} kg
                      </span>
                    </li>
                  ))}
                  {activeZone.items.length > 6 && (
                    <li className="text-base-accent font-medium">
                      +{activeZone.items.length - 6} more part(s) in this zone
                    </li>
                  )}
                </ul>
              ) : (
                <p className="text-[11px] text-base-muted">No BOM components classified under this zone.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
