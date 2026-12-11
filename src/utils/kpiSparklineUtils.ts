import { EvmsSCurvePoint } from './evmsEngine';

export interface SparklineGeometry {
  values: number[];
  linePath: string;
  areaPath: string;
  lastX: number;
  lastY: number;
  min: number;
  max: number;
  baselineY: number | null;
  delta: number | null;
}

export interface EvmsScorecardSparklines {
  progressSeries: number[];
  spiSeries: number[];
  cpiSeries: number[];
  burnSeries: number[];
}

/**
 * Extracts up to `maxPoints` trailing daily data points up to `evalDayNum`
 * from the EVMS S-Curve series for clean KPI card sparklines.
 */
export function extractEvmsSparklines(
  scurveSeries: EvmsSCurvePoint[] = [],
  evalDayNum?: number,
  maxPoints = 14
): EvmsScorecardSparklines {
  if (!scurveSeries.length) {
    return {
      progressSeries: [],
      spiSeries: [],
      cpiSeries: [],
      burnSeries: [],
    };
  }

  const eligible = scurveSeries.filter((pt) => {
    if (evalDayNum !== undefined && pt.dayNum > evalDayNum) return false;
    return pt.ev !== null || pt.ac !== null || pt.spi !== null || pt.cpi !== null;
  });

  const windowSlice = eligible.slice(-Math.max(2, maxPoints));

  const progressSeries: number[] = [];
  const spiSeries: number[] = [];
  const cpiSeries: number[] = [];
  const burnSeries: number[] = [];

  for (const pt of windowSlice) {
    if (pt.ev !== null && Number.isFinite(pt.ev)) {
      progressSeries.push(pt.ev);
    }
    if (pt.spi !== null && Number.isFinite(pt.spi)) {
      spiSeries.push(Number(pt.spi.toFixed(3)));
    }
    if (pt.cpi !== null && Number.isFinite(pt.cpi)) {
      cpiSeries.push(Number(pt.cpi.toFixed(3)));
    }
    if (pt.ac !== null && Number.isFinite(pt.ac)) {
      burnSeries.push(pt.ac);
    }
  }

  return {
    progressSeries,
    spiSeries,
    cpiSeries,
    burnSeries,
  };
}

/**
 * Builds deterministic SVG polyline & filled area geometry for any numeric array.
 */
export function buildSparklineGeometry(
  rawValues: number[],
  width = 104,
  height = 30,
  options?: { baselineValue?: number; paddingY?: number }
): SparklineGeometry | null {
  const values = rawValues.filter((v) => Number.isFinite(v));
  if (values.length < 2) return null;

  const padY = options?.paddingY ?? 3;
  const usableHeight = Math.max(4, height - padY * 2);

  let min = Math.min(...values);
  let max = Math.max(...values);
  if (options?.baselineValue !== undefined && Number.isFinite(options.baselineValue)) {
    min = Math.min(min, options.baselineValue);
    max = Math.max(max, options.baselineValue);
  }

  const range = max - min;
  const toY = (val: number) => {
    if (range <= 1e-9) return Number((height / 2).toFixed(2));
    const norm = (val - min) / range;
    return Number((padY + usableHeight * (1 - norm)).toFixed(2));
  };

  const stepX = width / Math.max(1, values.length - 1);
  const coords = values.map((val, idx) => ({
    x: Number((idx * stepX).toFixed(2)),
    y: toY(val),
  }));

  const linePath = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
    .join(' ');

  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${height} L ${coords[0].x} ${height} Z`;

  const baselineY =
    options?.baselineValue !== undefined && Number.isFinite(options.baselineValue)
      ? toY(options.baselineValue)
      : null;

  const first = values[0];
  const last = values[values.length - 1];
  const delta = Number((last - first).toFixed(4));

  return {
    values,
    linePath,
    areaPath,
    lastX: coords[coords.length - 1].x,
    lastY: coords[coords.length - 1].y,
    min,
    max,
    baselineY,
    delta,
  };
}
