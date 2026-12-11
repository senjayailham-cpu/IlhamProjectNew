import React, { useId } from 'react';
import { buildSparklineGeometry } from '../../utils/kpiSparklineUtils';

interface MiniSparklineProps {
  values: number[];
  strokeColor?: string;
  baselineValue?: number;
  width?: number;
  height?: number;
  ariaLabel?: string;
}

export const MiniSparkline: React.FC<MiniSparklineProps> = ({
  values,
  strokeColor = 'var(--accent)',
  baselineValue,
  width = 104,
  height = 30,
  ariaLabel = '14-day trend sparkline',
}) => {
  const gradId = useId();
  const geom = buildSparklineGeometry(values, width, height, { baselineValue });

  if (!geom) {
    return (
      <div
        className="flex items-center justify-end text-[10px] font-mono text-base-muted/60 select-none"
        style={{ width, height }}
        aria-hidden="true"
      >
        <span className="w-full h-px bg-base-border" />
      </div>
    );
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0 select-none"
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
        </linearGradient>
      </defs>

      {geom.baselineY !== null && (
        <line
          x1={0}
          y1={geom.baselineY}
          x2={width}
          y2={geom.baselineY}
          stroke="var(--border2)"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
      )}

      <path d={geom.areaPath} fill={`url(#${gradId})`} />

      <path
        d={geom.linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle
        cx={geom.lastX}
        cy={geom.lastY}
        r="2.4"
        fill={strokeColor}
      />
    </svg>
  );
};

export default MiniSparkline;
