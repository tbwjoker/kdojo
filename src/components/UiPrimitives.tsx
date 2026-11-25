import type { ComponentChildren } from 'preact';

interface EmptyStateProps {
  icon: ComponentChildren;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
}: EmptyStateProps) {
  return (
    <div class={`empty-state-box ${compact ? 'compact' : ''}`}>
      <div class="empty-state-icon">{icon}</div>
      <div class="empty-state-title">{title}</div>
      {description && <div class="empty-state-desc">{description}</div>}
      {actionLabel && onAction && (
        <button type="button" class="btn btn-sm empty-state-cta" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function TopProgressBar({ active }: { active: boolean }) {
  if (!active) return null;
  return <div class="kd-progress-bar" aria-hidden="true" />;
}

export function SkeletonCardGrid({ count = 6 }: { count?: number }) {
  return (
    <div class="kv-grid" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} class="kv-card">
          <div class="kd-skeleton" style={{ width: '48%', height: '10px', marginBottom: '8px' }} />
          <div class="kd-skeleton" style={{ width: '74%', height: '16px' }} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonSparkCards({ count = 5 }: { count?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} class="sent-card">
          <div style={{ flex: 1 }}>
            <div class="kd-skeleton" style={{ width: '44%', height: '10px', marginBottom: '7px' }} />
            <div class="kd-skeleton" style={{ width: '32%', height: '16px' }} />
          </div>
          <div class="kd-skeleton" style={{ width: '84px', height: '26px' }} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '4px 0' }} aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          style={{
            display: 'grid',
            gridTemplateColumns: '1.2fr 0.6fr 0.7fr 0.8fr',
            gap: '8px',
            padding: '7px 6px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div class="kd-skeleton" style={{ height: '13px', width: `${65 + (i % 3) * 10}%` }} />
          <div class="kd-skeleton" style={{ height: '13px', width: '70%' }} />
          <div class="kd-skeleton" style={{ height: '13px', width: '80%' }} />
          <div class="kd-skeleton" style={{ height: '13px', width: '75%' }} />
        </div>
      ))}
    </div>
  );
}

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}

export function ToggleSwitch({ checked, onChange, ariaLabel }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      class={`kd-switch ${checked ? 'checked' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span class="kd-switch-thumb" />
    </button>
  );
}
