import React, { useMemo } from 'react';
import { Wallet, Target } from 'lucide-react';
import { CurrencyCode, ExchangeRates } from '../../types';
import { EvmsPortfolioSummary } from '../../utils/evmsEngine';
import { extractEvmsSparklines } from '../../utils/kpiSparklineUtils';
import { MiniSparkline } from './MiniSparkline';
import { formatEvmsDelta, formatEvmsValue, getIndexStatusMeta } from './evmsFormatters';

interface EvmsScorecardRowProps {
  summary: EvmsPortfolioSummary;
  currency: CurrencyCode;
  exchangeRates: ExchangeRates;
}

export const EvmsScorecardRow: React.FC<EvmsScorecardRowProps> = ({
  summary,
  currency,
  exchangeRates,
}) => {
  const { unitMode } = summary;
  const spiMeta = getIndexStatusMeta(summary.spi);
  const cpiMeta = getIndexStatusMeta(summary.cpi);

  const sparklines = useMemo(
    () => extractEvmsSparklines(summary.scurveSeries, summary.evalDayNum, 14),
    [summary.scurveSeries, summary.evalDayNum]
  );

  const spiTextLabel =
    summary.spi >= 1.02
      ? 'Ahead of Schedule'
      : summary.spi >= 0.95
        ? 'On Schedule'
        : 'Behind Schedule';

  const cpiTextLabel =
    summary.cpi >= 1.02
      ? 'Under Budget'
      : summary.cpi >= 0.95
        ? 'On Budget'
        : 'Over Budget';

  const vacStatusLabel = summary.vac >= 0 ? 'Projected Savings' : 'Projected Deficit';
  const vacPositive = summary.vac >= 0;

  const spiStroke =
    summary.spi >= 0.95 ? 'var(--ok)' : summary.spi >= 0.85 ? 'var(--warn)' : 'var(--danger)';
  const cpiStroke =
    summary.cpi >= 0.95 ? 'var(--ok)' : summary.cpi >= 0.85 ? 'var(--warn)' : 'var(--danger)';
  const eacStroke = vacPositive ? 'var(--info)' : 'var(--danger)';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* Card 1: BAC (Budget at Completion) */}
      <div className="bg-base-surface border border-base-border rounded-xl p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted">
            Total Budget (BAC)
          </span>
          <Wallet className="w-4 h-4 text-base-muted shrink-0" />
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div
              className="text-2xl sm:text-3xl font-mono font-bold tracking-tight text-base-text tabular-nums truncate"
              title={formatEvmsValue(summary.totalBac, unitMode, currency, exchangeRates, false)}
            >
              {formatEvmsValue(summary.totalBac, unitMode, currency, exchangeRates, true)}
            </div>
            <div className="text-xs text-base-muted flex items-center gap-1.5 flex-wrap">
              <span>{summary.projectCount} projects</span>
              <span>·</span>
              <span>{summary.activeCount} active</span>
            </div>
          </div>

          <MiniSparkline
            values={sparklines.progressSeries}
            strokeColor="var(--accent)"
            width={88}
            height={28}
            ariaLabel="Earned value cumulative trend"
          />
        </div>

        <div className="pt-2.5 border-t border-base-border flex items-center justify-between text-xs text-base-muted tabular-nums">
          <span>Earned Progress</span>
          <span className="font-mono font-semibold text-base-text">
            {summary.overallActualPct}% actual · {summary.overallPlannedPct}% planned
          </span>
        </div>
      </div>

      {/* Card 2: Schedule Performance (PV vs EV, SV & SPI) */}
      <div className="bg-base-surface border border-base-border rounded-xl p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted">
            Schedule Performance (SPI)
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[11px] font-condensed font-bold uppercase tracking-wider whitespace-nowrap ${spiMeta.bgClass} ${spiMeta.textClass}`}
          >
            {spiTextLabel}
          </span>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div>
            <div className={`text-2xl sm:text-3xl font-mono font-bold tabular-nums leading-none ${spiMeta.textClass}`}>
              {summary.spi.toFixed(2)}
            </div>
            <div className="text-[11px] text-base-muted mt-1.5 font-mono tabular-nums">
              SV:{' '}
              <span className={`font-bold ${summary.sv >= 0 ? 'text-base-green' : 'text-base-red'}`}>
                {formatEvmsDelta(summary.sv, unitMode, currency, exchangeRates, true)}
              </span>
            </div>
          </div>

          <MiniSparkline
            values={sparklines.spiSeries}
            strokeColor={spiStroke}
            baselineValue={1}
            width={92}
            height={30}
            ariaLabel="14-day SPI performance trend"
          />
        </div>

        <div className="pt-2.5 border-t border-base-border flex items-center justify-between text-xs tabular-nums">
          <span className="text-base-muted">
            PV: <strong className="font-mono text-base-text">{formatEvmsValue(summary.totalPv, unitMode, currency, exchangeRates, true)}</strong>
          </span>
          <span className="text-base-muted">
            EV: <strong className="font-mono text-base-text">{formatEvmsValue(summary.totalEv, unitMode, currency, exchangeRates, true)}</strong>
          </span>
        </div>
      </div>

      {/* Card 3: Cost Performance (AC vs EV, CV & CPI) */}
      <div className="bg-base-surface border border-base-border rounded-xl p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted">
            Cost Efficiency (CPI)
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[11px] font-condensed font-bold uppercase tracking-wider whitespace-nowrap ${cpiMeta.bgClass} ${cpiMeta.textClass}`}
          >
            {cpiTextLabel}
          </span>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div>
            <div className={`text-2xl sm:text-3xl font-mono font-bold tabular-nums leading-none ${cpiMeta.textClass}`}>
              {summary.cpi.toFixed(2)}
            </div>
            <div className="text-[11px] text-base-muted mt-1.5 font-mono tabular-nums">
              CV:{' '}
              <span className={`font-bold ${summary.cv >= 0 ? 'text-base-green' : 'text-base-red'}`}>
                {formatEvmsDelta(summary.cv, unitMode, currency, exchangeRates, true)}
              </span>
            </div>
          </div>

          <MiniSparkline
            values={sparklines.cpiSeries}
            strokeColor={cpiStroke}
            baselineValue={1}
            width={92}
            height={30}
            ariaLabel="14-day CPI efficiency trend"
          />
        </div>

        <div className="pt-2.5 border-t border-base-border flex items-center justify-between text-xs tabular-nums">
          <span className="text-base-muted">
            EV: <strong className="font-mono text-base-text">{formatEvmsValue(summary.totalEv, unitMode, currency, exchangeRates, true)}</strong>
          </span>
          <span className="text-base-muted">
            AC: <strong className="font-mono text-base-text">{formatEvmsValue(summary.totalAc, unitMode, currency, exchangeRates, true)}</strong>
          </span>
        </div>
      </div>

      {/* Card 4: Forecast at Completion (EAC, VAC & TCPI) */}
      <div className="bg-base-surface border border-base-border rounded-xl p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-muted">
            Estimate at Completion (EAC)
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[11px] font-condensed font-bold uppercase tracking-wider whitespace-nowrap ${
              vacPositive ? 'bg-base-green-dim text-base-green' : 'bg-base-red-dim text-base-red'
            }`}
          >
            {vacStatusLabel}
          </span>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div
              className="text-2xl sm:text-3xl font-mono font-bold tracking-tight text-base-text tabular-nums leading-none truncate"
              title={formatEvmsValue(summary.eac, unitMode, currency, exchangeRates, false)}
            >
              {formatEvmsValue(summary.eac, unitMode, currency, exchangeRates, true)}
            </div>
            <div className="text-[11px] text-base-muted mt-1.5 font-mono tabular-nums">
              VAC:{' '}
              <span className={`font-bold ${vacPositive ? 'text-base-green' : 'text-base-red'}`}>
                {formatEvmsDelta(summary.vac, unitMode, currency, exchangeRates, true)}
              </span>
            </div>
          </div>

          <MiniSparkline
            values={sparklines.burnSeries}
            strokeColor={eacStroke}
            width={88}
            height={30}
            ariaLabel="Actual burn trajectory"
          />
        </div>

        <div className="pt-2.5 border-t border-base-border flex items-center justify-between text-xs tabular-nums">
          <span className="text-base-muted flex items-center gap-1">
            <Target className="w-3.5 h-3.5" />
            TCPI: <strong className={`font-mono ${summary.tcpi > 1.1 ? 'text-base-red' : 'text-base-text'}`}>{summary.tcpi.toFixed(2)}</strong>
          </span>
          <span className="text-base-muted">
            Remaining ETC: <strong className="font-mono text-base-text">{formatEvmsValue(summary.etc, unitMode, currency, exchangeRates, true)}</strong>
          </span>
        </div>
      </div>
    </div>
  );
};
