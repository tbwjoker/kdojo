import { useId } from 'preact/hooks';

interface SparklineProps {
  values: number[];
  color: string;
  width?: number;
  height?: number;
  zeroLine?: boolean;
}

export function Sparkline({
  values,
  color,
  width = 86,
  height = 28,
  zeroLine = false,
}: SparklineProps) {
  const gradId = useId();

  if (values.length < 2) {
    return <svg width={width} height={height} />;
  }

  const pad = 3;
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (zeroLine) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  const span = max - min || 1;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  const points = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * innerW;
    const y = pad + (1 - (v - min) / span) * innerH;
    return [x, y] as const;
  });

  const lineD = points
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const first = points[0];
  const last = points[points.length - 1];
  const baseY = zeroLine ? pad + (1 - (0 - min) / span) * innerH : height - pad;
  const areaD = `${lineD} L${last[0].toFixed(1)},${baseY.toFixed(1)} L${first[0].toFixed(1)},${baseY.toFixed(1)} Z`;

  return (
    <svg width={width} height={height} style={{ flexShrink: 0, overflow: 'visible' }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color={color} stop-opacity="0.22" />
          <stop offset="100%" stop-color={color} stop-opacity="0.01" />
        </linearGradient>
      </defs>
      {zeroLine && (
        <line
          x1={pad}
          y1={baseY}
          x2={width - pad}
          y2={baseY}
          stroke="var(--border-strong)"
          stroke-dasharray="2 2"
          stroke-width="1"
        />
      )}
      <path d={areaD} fill={`url(#${gradId})`} />
      <path
        d={lineD}
        fill="none"
        stroke={color}
        stroke-width="1.5"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill={color} />
    </svg>
  );
}
