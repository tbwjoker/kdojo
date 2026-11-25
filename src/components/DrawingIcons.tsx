/**
 * Specialized financial charting tool icons crafted with identical geometry
 * to Lucide icons (24x24 viewBox, strokeWidth 1.65, round caps & joins).
 */
const baseProps = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 1.65,
  'stroke-linecap': 'round' as const,
  'stroke-linejoin': 'round' as const,
};

export function IconTrendLine() {
  return (
    <svg {...baseProps}>
      <line x1="4" y1="20" x2="20" y2="4" />
      <circle cx="8" cy="16" r="1.8" fill="var(--bg-surface)" />
      <circle cx="16" cy="8" r="1.8" fill="var(--bg-surface)" />
    </svg>
  );
}

export function IconRayLine() {
  return (
    <svg {...baseProps}>
      <line x1="5" y1="19" x2="19.5" y2="4.5" />
      <circle cx="6.5" cy="17.5" r="1.8" fill="var(--bg-surface)" />
      <polyline points="14.5 4.5 19.5 4.5 19.5 9.5" />
    </svg>
  );
}

export function IconSegmentLine() {
  return (
    <svg {...baseProps}>
      <line x1="6.5" y1="17.5" x2="17.5" y2="6.5" />
      <circle cx="5.5" cy="18.5" r="1.8" />
      <circle cx="18.5" cy="5.5" r="1.8" />
    </svg>
  );
}

export function IconHorizLine() {
  return (
    <svg {...baseProps}>
      <line x1="3" y1="12" x2="21" y2="12" />
      <circle cx="12" cy="12" r="1.8" fill="var(--bg-surface)" />
    </svg>
  );
}

export function IconHorizRay() {
  return (
    <svg {...baseProps}>
      <line x1="6.5" y1="12" x2="20.5" y2="12" />
      <circle cx="5.5" cy="12" r="1.8" fill="var(--bg-surface)" />
      <polyline points="17 8.5 20.5 12 17 15.5" />
    </svg>
  );
}

export function IconPriceLine() {
  return (
    <svg {...baseProps}>
      <line x1="3" y1="12" x2="14" y2="12" stroke-dasharray="2.5 2.5" />
      <rect x="14.5" y="8.5" width="6.5" height="7" rx="1.5" />
    </svg>
  );
}

export function IconParallelChannel() {
  return (
    <svg {...baseProps}>
      <line x1="4" y1="14.5" x2="16.5" y2="4.5" />
      <line x1="7.5" y1="19.5" x2="20" y2="9.5" />
      <line x1="5.75" y1="17" x2="18.25" y2="7" stroke-dasharray="2 2.5" stroke-opacity="0.55" />
    </svg>
  );
}

export function IconFibonacci() {
  return (
    <svg {...baseProps}>
      <line x1="3.5" y1="5" x2="20.5" y2="5" />
      <line x1="3.5" y1="10" x2="20.5" y2="10" stroke-dasharray="2 2.5" />
      <line x1="3.5" y1="14.5" x2="20.5" y2="14.5" stroke-dasharray="2 2.5" />
      <line x1="3.5" y1="19" x2="20.5" y2="19" />
    </svg>
  );
}

export function IconPriceRange() {
  return (
    <svg {...baseProps}>
      <rect x="4" y="5" width="16" height="14" rx="2" fill="currentColor" fill-opacity="0.1" />
      <line x1="12" y1="8.5" x2="12" y2="15.5" />
      <polyline points="9.5 11 12 8.5 14.5 11" />
    </svg>
  );
}
