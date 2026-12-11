import { describe, it, expect } from 'vitest';
import { extractEvmsSparklines, buildSparklineGeometry } from '../kpiSparklineUtils';
import type { EvmsSCurvePoint } from '../evmsEngine';

const makePoint = (
  dayNum: number,
  ev: number | null,
  spi: number | null,
  cpi: number | null,
  ac: number | null
): EvmsSCurvePoint => ({
  day: `D${dayNum}`,
  dayNum,
  dateStr: `2026-01-${String(dayNum).padStart(2, '0')}`,
  pv: dayNum * 1000,
  ev,
  ac,
  cv: ev !== null && ac !== null ? ev - ac : null,
  sv: ev !== null ? ev - dayNum * 1000 : null,
  cpi,
  spi,
});

describe('kpiSparklineUtils', () => {
  it('returns empty arrays when scurveSeries is empty', () => {
    const res = extractEvmsSparklines([]);
    expect(res).toEqual({
      progressSeries: [],
      spiSeries: [],
      cpiSeries: [],
      burnSeries: [],
    });
  });

  it('filters out future points beyond evalDayNum and slices to trailing maxPoints', () => {
    const series: EvmsSCurvePoint[] = Array.from({ length: 20 }, (_, i) => {
      const day = i + 1;
      return makePoint(
        day,
        day <= 16 ? day * 500 : null,
        day <= 16 ? 0.9 + day * 0.01 : null,
        day <= 16 ? 1.0 + day * 0.005 : null,
        day <= 16 ? day * 450 : null
      );
    });

    const res = extractEvmsSparklines(series, 16, 5);
    expect(res.progressSeries).toEqual([6000, 6500, 7000, 7500, 8000]);
    expect(res.burnSeries).toEqual([5400, 5850, 6300, 6750, 7200]);
    expect(res.spiSeries).toHaveLength(5);
    expect(res.cpiSeries).toHaveLength(5);
  });

  it('returns null geometry when fewer than 2 finite values are provided', () => {
    expect(buildSparklineGeometry([])).toBeNull();
    expect(buildSparklineGeometry([42])).toBeNull();
    expect(buildSparklineGeometry([Number.NaN, 10])).toBeNull();
  });

  it('builds deterministic SVG paths and baselineY reference for SPI/CPI', () => {
    const geom = buildSparklineGeometry([0.8, 1.0, 1.2], 100, 30, {
      baselineValue: 1.0,
      paddingY: 3,
    });

    expect(geom).not.toBeNull();
    expect(geom!.linePath).toBe('M 0 27 L 50 15 L 100 3');
    expect(geom!.areaPath).toBe('M 0 27 L 50 15 L 100 3 L 100 30 L 0 30 Z');
    expect(geom!.baselineY).toBe(15);
    expect(geom!.delta).toBe(0.4);
  });

  it('centers flat series horizontally without dividing by zero', () => {
    const geom = buildSparklineGeometry([100, 100, 100], 80, 24);
    expect(geom).not.toBeNull();
    expect(geom!.linePath).toBe('M 0 12 L 40 12 L 80 12');
    expect(geom!.delta).toBe(0);
  });
});
