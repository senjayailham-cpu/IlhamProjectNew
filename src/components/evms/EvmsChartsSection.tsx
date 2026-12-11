import React, { useMemo, useState, useEffect } from 'react';
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
  ReferenceDot,
  ScatterChart,
  Scatter,
  ZAxis,
  Cell,
} from 'recharts';
import {
  TrendingUp,
  Crosshair,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Pin,
  X,
  ArrowUpRight,
  Users,
  Flame,
  Package,
  Calendar,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  CurrencyCode,
  ExchangeRates,
  Project,
  TimesheetEntry,
  WireLog,
  MaterialConsumptionLog,
  Employee,
  MaterialItem,
} from '../../types';
import { EvmsPortfolioSummary } from '../../utils/evmsEngine';
import {
  enrichSCurveSeries,
  buildSCurveDayDrilldown,
  EnrichedSCurvePoint,
} from '../../utils/evmsSCurveDrilldown';
import { formatCurrency } from '../../utils/costEngine';
import { formatEvmsDelta, formatEvmsValue, getHealthBadgeStyle } from './evmsFormatters';

interface EvmsChartsSectionProps {
  summary: EvmsPortfolioSummary;
  currency: CurrencyCode;
  exchangeRates: ExchangeRates;
  monthLabel: string;
  openSpotlight?: (projectId: string) => void;
  projects?: Project[];
  timesheets?: TimesheetEntry[];
  wireLogs?: WireLog[];
  consumptionLogs?: MaterialConsumptionLog[];
  employees?: Employee[];
  materials?: MaterialItem[];
}

type SCurveSeriesKey = 'pv' | 'ev' | 'ac';

export const EvmsChartsSection: React.FC<EvmsChartsSectionProps> = ({
  summary,
  currency,
  exchangeRates,
  monthLabel,
  openSpotlight,
  projects: rawProjects = [],
  timesheets = [],
  wireLogs = [],
  consumptionLogs = [],
  employees = [],
  materials = [],
}) => {
  const {
    unitMode,
    scurveSeries,
    evalDayNum,
    isCurrentSelectedMonth,
    projects,
    totalBac,
    selectedMonth,
  } = summary;

  // Respect prefers-reduced-motion
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Interactive series visibility & smooth replay key
  const [visibleSeries, setVisibleSeries] = useState<Record<SCurveSeriesKey, boolean>>({
    pv: true,
    ev: true,
    ac: true,
  });
  const [replayNonce, setReplayNonce] = useState(0);
  const [pinnedDayNum, setPinnedDayNum] = useState<number | null>(null);

  // Reset pinned day if month changes or pinned day falls out of bounds
  useEffect(() => {
    setPinnedDayNum((prev) => {
      if (prev === null) return null;
      return scurveSeries.some((pt) => pt.dayNum === prev) ? prev : null;
    });
  }, [selectedMonth, scurveSeries]);

  const enrichedSeries = useMemo(
    () => enrichSCurveSeries(scurveSeries, totalBac),
    [scurveSeries, totalBac]
  );

  const pinnedPoint: EnrichedSCurvePoint | null = useMemo(() => {
    if (pinnedDayNum === null) return null;
    return enrichedSeries.find((p) => p.dayNum === pinnedDayNum) || null;
  }, [enrichedSeries, pinnedDayNum]);

  const pinnedDrilldown = useMemo(() => {
    if (!pinnedPoint) return null;
    return buildSCurveDayDrilldown({
      point: pinnedPoint,
      projects: rawProjects,
      timesheets,
      wireLogs,
      consumptionLogs,
      employees,
      materials,
      evalDayNum,
      unitMode,
    });
  }, [
    pinnedPoint,
    rawProjects,
    timesheets,
    wireLogs,
    consumptionLogs,
    employees,
    materials,
    evalDayNum,
    unitMode,
  ]);

  const toggleSeries = (key: SCurveSeriesKey) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.pv && !next.ev && !next.ac) {
        return prev; // Keep at least one curve active
      }
      return next;
    });
  };

  // Scatter quadrant points (clamp extreme values nicely to keep quadrant balanced)
  const scatterData = useMemo(() => {
    return projects
      .filter((p) => p.pv > 0 || p.ev > 0 || p.ac > 0)
      .map((p) => ({
        projectId: p.projectId,
        name: p.projectName,
        client: p.client,
        spi: Math.min(1.6, Math.max(0.4, p.spi)),
        cpi: Math.min(1.6, Math.max(0.4, p.cpi)),
        rawSpi: p.spi,
        rawCpi: p.cpi,
        bac: p.bac,
        healthStatus: p.healthStatus,
        healthLabel: p.healthLabel,
        fill: getHealthBadgeStyle(p.healthStatus).dotColor,
      }));
  }, [projects]);

  const formatAxisVal = (v: number) => {
    if (unitMode === 'hours') {
      if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
      return `${v}`;
    }
    return formatEvmsValue(v, 'cost', currency, exchangeRates, true);
  };

  const handleSCurveChartClick = (chartState: any) => {
    if (!chartState) return;
    let clickedDay: number | null =
      chartState?.activePayload?.[0]?.payload?.dayNum ?? null;

    if (clickedDay === null && chartState?.activeLabel !== undefined) {
      const match = enrichedSeries.find(
        (pt) => pt.day === String(chartState.activeLabel)
      );
      if (match) clickedDay = match.dayNum;
    }

    if (clickedDay === null) return;
    setPinnedDayNum((prev) => (prev === clickedDay ? null : clickedDay));
  };

  const stepPinnedDay = (delta: number) => {
    if (!enrichedSeries.length) return;
    if (pinnedDayNum === null) {
      const startDay = evalDayNum > 0 ? evalDayNum : enrichedSeries[0].dayNum;
      setPinnedDayNum(startDay);
      return;
    }
    const idx = enrichedSeries.findIndex((p) => p.dayNum === pinnedDayNum);
    if (idx < 0) return;
    const nextIdx = Math.min(enrichedSeries.length - 1, Math.max(0, idx + delta));
    setPinnedDayNum(enrichedSeries[nextIdx].dayNum);
  };

  const renderSCurveTooltip = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null;
    const pt: EnrichedSCurvePoint = payload[0].payload;
    const hasActual = pt.ev !== null && pt.ac !== null;
    const isPinned = pinnedDayNum === pt.dayNum;

    return (
      <div className="bg-base-surface border border-base-border rounded-xl p-3.5 shadow-modal text-xs min-w-[264px] max-w-[310px] space-y-2.5 pointer-events-none drilldown-enter">
        <div className="flex items-center justify-between gap-3 border-b border-base-border pb-1.5">
          <div>
            <div className="font-condensed font-bold uppercase tracking-wider text-base-text">
              Day {pt.day} · {monthLabel}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-base-muted">
              {pt.dateStr}
            </div>
          </div>
          {pt.dayNum === evalDayNum ? (
            <span className="text-[10px] font-condensed font-bold uppercase text-base-accent">
              Evaluation Cutoff
            </span>
          ) : !hasActual ? (
            <span className="text-[10px] font-condensed font-bold uppercase text-base-muted">
              Forecast
            </span>
          ) : null}
        </div>

        <div className="space-y-1.5 font-mono tabular-nums">
          {/* PV Planned */}
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-base-muted font-sans flex items-center gap-1.5 shrink-0">
              <span className="w-2.5 h-0.5 bg-blue-500 inline-block rounded-xs" />
              PV Planned
            </span>
            <div className="text-right">
              <span className="font-bold text-base-text">
                {formatEvmsValue(pt.pv, unitMode, currency, exchangeRates, true)}
              </span>
              <span className="text-[10px] text-base-muted ml-1.5">
                ({pt.pvPctOfBac}%)
              </span>
              {pt.dailyPvDelta !== null && pt.dailyPvDelta > 0 && (
                <div className="text-[10px] text-blue-600 dark:text-blue-400">
                  +{formatEvmsValue(pt.dailyPvDelta, unitMode, currency, exchangeRates, true)} /day
                </div>
              )}
            </div>
          </div>

          {/* EV Earned */}
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-base-muted font-sans flex items-center gap-1.5 shrink-0">
              <span className="w-2.5 h-0.5 bg-emerald-500 inline-block rounded-xs" />
              EV Earned
            </span>
            <div className="text-right">
              <span className="font-bold text-base-green">
                {hasActual && pt.ev !== null
                  ? formatEvmsValue(pt.ev, unitMode, currency, exchangeRates, true)
                  : 'Upcoming'}
              </span>
              {hasActual && pt.evPctOfBac !== null && (
                <span className="text-[10px] text-base-muted ml-1.5">
                  ({pt.evPctOfBac}%)
                </span>
              )}
              {hasActual && pt.dailyEvDelta !== null && pt.dailyEvDelta > 0 && (
                <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                  +{formatEvmsValue(pt.dailyEvDelta, unitMode, currency, exchangeRates, true)} /day
                </div>
              )}
            </div>
          </div>

          {/* AC Actual */}
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-base-muted font-sans flex items-center gap-1.5 shrink-0">
              <span className="w-2.5 h-0.5 bg-amber-500 inline-block rounded-xs" />
              AC Actual
            </span>
            <div className="text-right">
              <span className="font-bold text-base-accent">
                {hasActual && pt.ac !== null
                  ? formatEvmsValue(pt.ac, unitMode, currency, exchangeRates, true)
                  : 'Upcoming'}
              </span>
              {hasActual && pt.acPctOfBac !== null && (
                <span className="text-[10px] text-base-muted ml-1.5">
                  ({pt.acPctOfBac}%)
                </span>
              )}
              {hasActual && pt.dailyAcDelta !== null && pt.dailyAcDelta > 0 && (
                <div className="text-[10px] text-amber-600 dark:text-amber-400">
                  +{formatEvmsValue(pt.dailyAcDelta, unitMode, currency, exchangeRates, true)} /day
                </div>
              )}
            </div>
          </div>
        </div>

        {hasActual && pt.spi !== null && pt.cpi !== null && pt.sv !== null && pt.cv !== null && (
          <div className="pt-2 border-t border-base-border grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
            <div className="flex justify-between gap-1">
              <span className="text-base-muted font-sans">SPI:</span>
              <span className={pt.spi >= 1 ? 'text-base-green font-bold' : 'text-base-red font-bold'}>
                {pt.spi.toFixed(2)} {pt.spi >= 1 ? 'Ahead' : 'Behind'}
              </span>
            </div>
            <div className="flex justify-between gap-1">
              <span className="text-base-muted font-sans">CPI:</span>
              <span className={pt.cpi >= 1 ? 'text-base-green font-bold' : 'text-base-red font-bold'}>
                {pt.cpi.toFixed(2)} {pt.cpi >= 1 ? 'Under' : 'Over'}
              </span>
            </div>
            <div className="flex justify-between col-span-2 pt-0.5">
              <span className="text-base-muted font-sans">Variance (SV / CV):</span>
              <span className="text-base-text font-semibold">
                {formatEvmsDelta(pt.sv, unitMode, currency, exchangeRates, true)} /{' '}
                {formatEvmsDelta(pt.cv, unitMode, currency, exchangeRates, true)}
              </span>
            </div>
          </div>
        )}

        <div className="pt-1.5 border-t border-base-border text-[10px] font-medium text-base-accent flex items-center justify-between gap-2">
          <span>
            {isPinned ? 'Pinned below · Click again to unpin' : 'Click point to drill down cost & projects'}
          </span>
          <Pin className="w-3 h-3 shrink-0" />
        </div>
      </div>
    );
  };

  const renderScatterTooltip = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null;
    const item = payload[0].payload;
    const style = getHealthBadgeStyle(item.healthStatus);

    return (
      <div className="bg-base-surface border border-base-border rounded-xl p-3 shadow-modal text-xs min-w-[200px] space-y-1.5">
        <div className="font-condensed font-bold text-sm text-base-text truncate max-w-[220px]">
          {item.name}
        </div>
        <div className="text-[11px] font-mono text-base-muted">
          {item.client} · {formatEvmsValue(item.bac, unitMode, currency, exchangeRates, true)}
        </div>
        <div className="pt-1 border-t border-base-border flex items-center justify-between font-mono text-xs tabular-nums">
          <span>SPI: <strong>{item.rawSpi.toFixed(2)}</strong></span>
          <span>CPI: <strong>{item.rawCpi.toFixed(2)}</strong></span>
        </div>
        <div className={`text-[11px] font-condensed font-bold uppercase ${style.textClass}`}>
          Status: {item.healthLabel} · Click point for Spotlight
        </div>
      </div>
    );
  };

  const chartAnimEnabled = !prefersReducedMotion;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left 7 Cols: Interactive Animated EVMS S-Curve + Pinned Day Drill-Down */}
      <div className="xl:col-span-7 bg-base-surface border border-base-border rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="font-condensed font-extrabold text-sm uppercase tracking-wider text-base-text flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-base-accent" />
              EVMS S-Curve (PV vs EV vs AC)
            </h3>
            <p className="text-xs text-base-muted">
              Cumulative baseline vs earned value &amp; actual spend · Click any day to drill down
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* Interactive Series Toggles */}
            <button
              type="button"
              onClick={() => toggleSeries('pv')}
              aria-pressed={visibleSeries.pv}
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                visibleSeries.pv
                  ? 'bg-base-surface2 border-base-border text-base-text'
                  : 'bg-transparent border-transparent text-base-muted opacity-55 hover:opacity-85'
              }`}
              title="Toggle Planned Value curve"
            >
              <span className="w-3 h-0.5 bg-blue-500 inline-block" />
              PV Planned
            </button>

            <button
              type="button"
              onClick={() => toggleSeries('ev')}
              aria-pressed={visibleSeries.ev}
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                visibleSeries.ev
                  ? 'bg-base-surface2 border-base-border text-base-text'
                  : 'bg-transparent border-transparent text-base-muted opacity-55 hover:opacity-85'
              }`}
              title="Toggle Earned Value curve"
            >
              <span className="w-3 h-0.5 bg-emerald-500 inline-block" />
              EV Earned
            </button>

            <button
              type="button"
              onClick={() => toggleSeries('ac')}
              aria-pressed={visibleSeries.ac}
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                visibleSeries.ac
                  ? 'bg-base-surface2 border-base-border text-base-text'
                  : 'bg-transparent border-transparent text-base-muted opacity-55 hover:opacity-85'
              }`}
              title="Toggle Actual Cost curve"
            >
              <span className="w-3 h-0.5 bg-amber-500 inline-block" />
              AC Actual
            </button>

            {summary.projectCount > 0 && evalDayNum > 0 && (
              <button
                type="button"
                onClick={() => setPinnedDayNum((prev) => (prev === evalDayNum ? null : evalDayNum))}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  pinnedDayNum === evalDayNum
                    ? 'bg-base-accent text-base-accent-fg border-base-accent'
                    : 'bg-base-surface2 border-base-border text-base-text hover:border-base-accent/50'
                }`}
                title="Inspect evaluation cutoff day breakdown"
              >
                <Pin className="w-3 h-3" />
                <span>{pinnedDayNum === evalDayNum ? 'Unpin Today' : 'Inspect Cutoff'}</span>
              </button>
            )}

            {summary.projectCount > 0 && (
              <button
                type="button"
                onClick={() => setReplayNonce((n) => n + 1)}
                className="p-1.5 rounded-md border border-base-border bg-base-surface2 text-base-muted hover:text-base-text transition-colors cursor-pointer shrink-0"
                title="Replay smooth curve animation"
                aria-label="Replay S-Curve chart animation"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="h-[290px] w-full">
          {summary.projectCount === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-base-muted border border-dashed border-base-border rounded-lg">
              No active projects in the selected period &amp; location.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                key={`${unitMode}-${selectedMonth}-${replayNonce}`}
                data={enrichedSeries}
                margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
                onClick={handleSCurveChartClick}
                className="cursor-pointer"
              >
                <defs>
                  <linearGradient id="evmsEvGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#10b981" stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="evmsAcGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.14} />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity={0.01} />
                  </linearGradient>
                </defs>

                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: 'var(--muted)' }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--border)' }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fontSize: 11, fill: 'var(--muted)' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={formatAxisVal}
                  width={68}
                />
                <Tooltip
                  cursor={{
                    stroke: 'var(--accent)',
                    strokeWidth: 1,
                    strokeDasharray: '3 3',
                    strokeOpacity: 0.65,
                  }}
                  content={renderSCurveTooltip}
                />

                {evalDayNum > 0 && (
                  <ReferenceLine
                    x={`${evalDayNum}`}
                    stroke="var(--accent)"
                    strokeDasharray="4 4"
                    label={{
                      value: isCurrentSelectedMonth ? 'Today' : `D-${evalDayNum}`,
                      position: 'top',
                      fill: 'var(--accent)',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                )}

                {pinnedPoint && (
                  <ReferenceLine
                    x={pinnedPoint.day}
                    stroke="var(--text)"
                    strokeOpacity={0.45}
                    strokeWidth={1.5}
                    label={{
                      value: `Pinned D${pinnedPoint.day}`,
                      position: 'insideTopRight',
                      fill: 'var(--text)',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                )}

                {visibleSeries.ev && (
                  <Area
                    type="monotone"
                    dataKey="ev"
                    fill="url(#evmsEvGradient)"
                    stroke="none"
                    connectNulls={false}
                    isAnimationActive={chartAnimEnabled}
                    animationBegin={140}
                    animationDuration={850}
                    animationEasing="ease-out"
                    tooltipType="none"
                  />
                )}

                {visibleSeries.ac && (
                  <Area
                    type="monotone"
                    dataKey="ac"
                    fill="url(#evmsAcGradient)"
                    stroke="none"
                    connectNulls={false}
                    isAnimationActive={chartAnimEnabled}
                    animationBegin={280}
                    animationDuration={850}
                    animationEasing="ease-out"
                    tooltipType="none"
                  />
                )}

                {visibleSeries.pv && (
                  <Line
                    type="monotone"
                    dataKey="pv"
                    name="PV (Planned)"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                    activeDot={{
                      r: 5,
                      fill: '#3b82f6',
                      stroke: 'var(--surface)',
                      strokeWidth: 2,
                    }}
                    isAnimationActive={chartAnimEnabled}
                    animationBegin={0}
                    animationDuration={800}
                    animationEasing="ease-out"
                  />
                )}

                {visibleSeries.ev && (
                  <Line
                    type="monotone"
                    dataKey="ev"
                    name="EV (Earned Value)"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{
                      r: 6,
                      fill: '#10b981',
                      stroke: 'var(--surface)',
                      strokeWidth: 2,
                    }}
                    connectNulls={false}
                    isAnimationActive={chartAnimEnabled}
                    animationBegin={140}
                    animationDuration={850}
                    animationEasing="ease-out"
                  />
                )}

                {visibleSeries.ac && (
                  <Line
                    type="monotone"
                    dataKey="ac"
                    name="AC (Actual Cost)"
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{
                      r: 6,
                      fill: '#f59e0b',
                      stroke: 'var(--surface)',
                      strokeWidth: 2,
                    }}
                    connectNulls={false}
                    isAnimationActive={chartAnimEnabled}
                    animationBegin={280}
                    animationDuration={850}
                    animationEasing="ease-out"
                  />
                )}

                {/* Highlight pinned point markers directly on the chart */}
                {pinnedPoint && visibleSeries.pv && (
                  <ReferenceDot
                    x={pinnedPoint.day}
                    y={pinnedPoint.pv}
                    r={5}
                    fill="#3b82f6"
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                )}
                {pinnedPoint && visibleSeries.ev && pinnedPoint.ev !== null && (
                  <ReferenceDot
                    x={pinnedPoint.day}
                    y={pinnedPoint.ev}
                    r={5.5}
                    fill="#10b981"
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                )}
                {pinnedPoint && visibleSeries.ac && pinnedPoint.ac !== null && (
                  <ReferenceDot
                    x={pinnedPoint.day}
                    y={pinnedPoint.ac}
                    r={5.5}
                    fill="#f59e0b"
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Interactive Pinned Day Drill-Down Panel */}
        {pinnedDrilldown && (
          <div
            className="border-t border-base-border pt-4 space-y-4 drilldown-enter"
            aria-label="S-Curve Day Drill-Down Breakdown"
          >
            {/* Header & Day Stepper Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Calendar className="w-4 h-4 text-base-accent shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-condensed font-extrabold text-sm uppercase tracking-wider text-base-text">
                      Day {pinnedDrilldown.point.day} Drill-Down · {pinnedDrilldown.point.dateStr}
                    </h4>
                    {pinnedDrilldown.point.dayNum === evalDayNum ? (
                      <span className="text-[11px] font-semibold text-base-accent">
                        Evaluation Cutoff
                      </span>
                    ) : pinnedDrilldown.isFuture ? (
                      <span className="text-[11px] font-semibold text-base-muted">
                        Scheduled Forecast
                      </span>
                    ) : (
                      <span className="text-[11px] text-base-muted">
                        Historical Actuals
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => stepPinnedDay(-1)}
                  disabled={pinnedDrilldown.point.dayNum <= 1}
                  className="p-1.5 rounded-md border border-base-border bg-base-surface2 text-base-text hover:bg-base-surface3 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  title="Previous day"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepPinnedDay(1)}
                  disabled={pinnedDrilldown.point.dayNum >= enrichedSeries.length}
                  className="p-1.5 rounded-md border border-base-border bg-base-surface2 text-base-text hover:bg-base-surface3 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  title="Next day"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                {evalDayNum > 0 && pinnedDrilldown.point.dayNum !== evalDayNum && (
                  <button
                    type="button"
                    onClick={() => setPinnedDayNum(evalDayNum)}
                    className="px-2 py-1 rounded-md border border-base-border bg-base-surface2 text-[11px] font-semibold text-base-text hover:border-base-accent/50 cursor-pointer whitespace-nowrap"
                  >
                    Jump to Cutoff
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPinnedDayNum(null)}
                  className="p-1.5 rounded-md border border-base-border bg-base-surface2 text-base-muted hover:text-base-text cursor-pointer transition-colors"
                  title="Close drill-down"
                  aria-label="Close day drill-down"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Cumulative vs Daily Performance Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-2.5 border-y border-base-border tabular-nums">
              <div>
                <div className="text-[11px] text-base-muted">PV Cumulative</div>
                <div className="font-mono font-bold text-sm text-base-text">
                  {formatEvmsValue(pinnedDrilldown.point.pv, unitMode, currency, exchangeRates, true)}
                </div>
                <div className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                  {pinnedDrilldown.point.dailyPvDelta !== null
                    ? `+${formatEvmsValue(pinnedDrilldown.point.dailyPvDelta, unitMode, currency, exchangeRates, true)} /day`
                    : `${pinnedDrilldown.point.pvPctOfBac}% of BAC`}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-base-muted">EV Cumulative</div>
                <div className="font-mono font-bold text-sm text-base-green">
                  {!pinnedDrilldown.isFuture && pinnedDrilldown.point.ev !== null
                    ? formatEvmsValue(pinnedDrilldown.point.ev, unitMode, currency, exchangeRates, true)
                    : '—'}
                </div>
                <div className="text-[11px] font-mono text-base-muted">
                  {!pinnedDrilldown.isFuture && pinnedDrilldown.point.dailyEvDelta !== null
                    ? `+${formatEvmsValue(pinnedDrilldown.point.dailyEvDelta, unitMode, currency, exchangeRates, true)} /day`
                    : pinnedDrilldown.point.evPctOfBac !== null
                      ? `${pinnedDrilldown.point.evPctOfBac}% of BAC`
                      : 'Scheduled'}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-base-muted">AC Cumulative</div>
                <div className="font-mono font-bold text-sm text-base-accent">
                  {!pinnedDrilldown.isFuture && pinnedDrilldown.point.ac !== null
                    ? formatEvmsValue(pinnedDrilldown.point.ac, unitMode, currency, exchangeRates, true)
                    : '—'}
                </div>
                <div className="text-[11px] font-mono text-base-muted">
                  {!pinnedDrilldown.isFuture && pinnedDrilldown.totalDayActualCost > 0
                    ? `${formatCurrency(pinnedDrilldown.totalDayActualCost, currency, exchangeRates)} logged`
                    : !pinnedDrilldown.isFuture && pinnedDrilldown.point.dailyAcDelta !== null
                      ? `+${formatEvmsValue(pinnedDrilldown.point.dailyAcDelta, unitMode, currency, exchangeRates, true)} /day`
                      : 'No actuals yet'}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-base-muted">Efficiency Ratios</div>
                {!pinnedDrilldown.isFuture &&
                pinnedDrilldown.point.spi !== null &&
                pinnedDrilldown.point.cpi !== null ? (
                  <>
                    <div className="font-mono font-bold text-sm flex items-center gap-2">
                      <span className={pinnedDrilldown.point.spi >= 1 ? 'text-base-green' : 'text-base-red'}>
                        SPI {pinnedDrilldown.point.spi.toFixed(2)}
                      </span>
                      <span className="text-base-border">·</span>
                      <span className={pinnedDrilldown.point.cpi >= 1 ? 'text-base-green' : 'text-base-red'}>
                        CPI {pinnedDrilldown.point.cpi.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-[11px] flex items-center gap-1 text-base-muted">
                      {pinnedDrilldown.point.spi >= 1 && pinnedDrilldown.point.cpi >= 1 ? (
                        <>
                          <CheckCircle2 className="w-3 h-3 text-base-green shrink-0" />
                          <span>On Track</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
                          <span>
                            {pinnedDrilldown.point.spi < 1 ? 'Behind' : 'Ahead'} ·{' '}
                            {pinnedDrilldown.point.cpi < 1 ? 'Over Budget' : 'Under Budget'}
                          </span>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="font-mono text-xs text-base-muted pt-1">Pending actuals</div>
                )}
              </div>
            </div>

            {/* Daily Cost Drivers OR Future Schedule Window */}
            {pinnedDrilldown.isFuture ? (
              <div className="space-y-2">
                <div className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                  Active Scheduled Scope for {pinnedDrilldown.point.dateStr} ({pinnedDrilldown.activeScheduledProjects.length})
                </div>
                {pinnedDrilldown.activeScheduledProjects.length === 0 ? (
                  <div className="text-xs text-base-muted">
                    No active projects scheduled within this future date window.
                  </div>
                ) : (
                  <div className="divide-y divide-base-border">
                    {pinnedDrilldown.activeScheduledProjects.map((p) => (
                      <button
                        key={p.projectId}
                        type="button"
                        onClick={() => openSpotlight?.(p.projectId)}
                        className="w-full py-2 flex items-center justify-between gap-2 text-left hover:bg-base-surface2/60 px-1.5 rounded transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-base-text truncate">{p.projectName}</div>
                          <div className="text-[11px] text-base-muted truncate">{p.client || 'Internal / Standard'}</div>
                        </div>
                        <span className="text-[11px] font-semibold text-base-accent flex items-center gap-1 shrink-0">
                          Inspect <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {/* 3 Cost Driver Columns (Hairline dividers, zero nested cards) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:divide-x sm:divide-base-border text-xs tabular-nums">
                  <div className="sm:pr-3 space-y-0.5">
                    <div className="text-[11px] text-base-muted flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span>Manpower Labor</span>
                    </div>
                    <div className="font-mono font-bold text-base-text">
                      {pinnedDrilldown.laborHours} hrs · {pinnedDrilldown.uniqueWorkers} crew
                    </div>
                    <div className="text-[11px] font-mono text-base-muted">
                      {formatCurrency(pinnedDrilldown.laborCost, currency, exchangeRates)} ({pinnedDrilldown.timesheetEntries} logs)
                    </div>
                  </div>

                  <div className="sm:px-3 space-y-0.5">
                    <div className="text-[11px] text-base-muted flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>Welding Wire</span>
                    </div>
                    <div className="font-mono font-bold text-base-text">
                      {pinnedDrilldown.wireKg} kg consumed
                    </div>
                    <div className="text-[11px] font-mono text-base-muted">
                      {formatCurrency(pinnedDrilldown.wireCost, currency, exchangeRates)}
                    </div>
                  </div>

                  <div className="sm:pl-3 space-y-0.5">
                    <div className="text-[11px] text-base-muted flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>Consumables &amp; Materials</span>
                    </div>
                    <div className="font-mono font-bold text-base-text">
                      {pinnedDrilldown.consumableQtyCount} issues
                    </div>
                    <div className="text-[11px] font-mono text-base-muted">
                      {formatCurrency(pinnedDrilldown.consumableCost, currency, exchangeRates)}
                    </div>
                  </div>
                </div>

                {/* Top Contributing Projects */}
                <div className="pt-2 border-t border-base-border space-y-1.5">
                  <div className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted flex items-center justify-between">
                    <span>Project Activity Drivers on {pinnedDrilldown.point.dateStr}</span>
                    {pinnedDrilldown.topProjects.length > 0 && (
                      <span className="font-mono tabular-nums">
                        Total: {formatCurrency(pinnedDrilldown.totalDayActualCost, currency, exchangeRates)}
                      </span>
                    )}
                  </div>

                  {pinnedDrilldown.topProjects.length === 0 ? (
                    <div className="text-xs text-base-muted py-1">
                      No timesheets, welding wire, or material issues recorded on {pinnedDrilldown.point.dateStr}.
                    </div>
                  ) : (
                    <div className="divide-y divide-base-border">
                      {pinnedDrilldown.topProjects.map((proj) => (
                        <button
                          key={proj.projectId}
                          type="button"
                          onClick={() => openSpotlight?.(proj.projectId)}
                          className="w-full py-2 px-1.5 flex items-center justify-between gap-3 text-left hover:bg-base-surface2/60 rounded transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-base-text truncate">
                              {proj.projectName}
                            </div>
                            <div className="text-[11px] text-base-muted font-mono tabular-nums truncate">
                              {proj.client ? `${proj.client} · ` : ''}
                              {proj.laborHours}h labor
                              {proj.wireKg > 0 ? ` · ${proj.wireKg}kg wire` : ''}
                              {proj.consumableCost > 0 ? ` · ${formatCurrency(proj.consumableCost, currency, exchangeRates)} mat.` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-mono font-bold tabular-nums text-base-text">
                              {unitMode === 'hours'
                                ? `${proj.laborHours}h`
                                : formatCurrency(proj.totalDayCost, currency, exchangeRates)}
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5 text-base-accent" />
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right 5 Cols: Portfolio Quadrant (CPI vs SPI) */}
      <div className="xl:col-span-5 bg-base-surface border border-base-border rounded-xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-condensed font-extrabold text-sm uppercase tracking-wider text-base-text flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-base-accent" />
              Portfolio Performance Quadrant
            </h3>
            <p className="text-xs text-base-muted">
              X-Axis: SPI (Schedule) · Y-Axis: CPI (Cost)
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-base-muted shrink-0">
            {scatterData.length} projects
          </div>
        </div>

        <div className="relative h-[240px] w-full">
          {/* Quadrant Corner Labels */}
          <div className="pointer-events-none absolute inset-x-10 top-1 flex justify-between text-[10px] font-condensed font-bold uppercase tracking-wider opacity-75">
            <span className="text-base-accent">Under Budget · Behind</span>
            <span className="text-base-green">Optimal (Under Budget · Ahead)</span>
          </div>
          <div className="pointer-events-none absolute inset-x-10 bottom-7 flex justify-between text-[10px] font-condensed font-bold uppercase tracking-wider opacity-75">
            <span className="text-base-red">Critical (Over Budget · Behind)</span>
            <span className="text-base-blue">Over Budget · Ahead</span>
          </div>

          {scatterData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-base-muted border border-dashed border-base-border rounded-lg">
              No projects with active EVMS metrics yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 22, right: 16, bottom: 10, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis
                  type="number"
                  dataKey="spi"
                  name="SPI"
                  domain={[0.4, 1.6]}
                  ticks={[0.5, 0.75, 1.0, 1.25, 1.5]}
                  tick={{ fontSize: 11, fill: 'var(--muted)' }}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="cpi"
                  name="CPI"
                  domain={[0.4, 1.6]}
                  ticks={[0.5, 0.75, 1.0, 1.25, 1.5]}
                  tick={{ fontSize: 11, fill: 'var(--muted)' }}
                  tickLine={false}
                  width={40}
                />
                <ZAxis type="number" dataKey="bac" range={[70, 260]} />
                <Tooltip cursor={{ strokeDasharray: '3 3' }} content={renderScatterTooltip} />
                <ReferenceLine x={1} stroke="var(--border2)" strokeWidth={1.5} strokeDasharray="4 4" />
                <ReferenceLine y={1} stroke="var(--border2)" strokeWidth={1.5} strokeDasharray="4 4" />
                <Scatter
                  data={scatterData}
                  isAnimationActive={chartAnimEnabled}
                  animationDuration={650}
                  animationEasing="ease-out"
                  onClick={(node: any) => {
                    if (node?.projectId && openSpotlight) {
                      openSpotlight(node.projectId);
                    }
                  }}
                  className="cursor-pointer"
                >
                  {scatterData.map((entry) => (
                    <Cell key={entry.projectId} fill={entry.fill} fillOpacity={0.88} />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Concise Quadrant Distribution Summary */}
        <div className="pt-2 border-t border-base-border grid grid-cols-4 gap-2 text-center text-xs tabular-nums">
          <div>
            <div className="font-mono font-bold text-base-green">{summary.healthCounts.optimal}</div>
            <div className="text-[11px] text-base-muted">Optimal</div>
          </div>
          <div>
            <div className="font-mono font-bold text-base-accent">{summary.healthCounts.efficient_behind}</div>
            <div className="text-[11px] text-base-muted">Behind</div>
          </div>
          <div>
            <div className="font-mono font-bold text-base-blue">{summary.healthCounts.overbudget_ahead}</div>
            <div className="text-[11px] text-base-muted">Over Budget</div>
          </div>
          <div>
            <div className="font-mono font-bold text-base-red">{summary.healthCounts.critical}</div>
            <div className="text-[11px] text-base-muted">Critical</div>
          </div>
        </div>
      </div>
    </div>
  );
};
