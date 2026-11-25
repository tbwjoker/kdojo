import type { ComponentChildren } from 'preact';
import type { DrawingToolId } from '../state/types';

interface DrawingToolbarProps {
  activeTool: DrawingToolId;
  magnet: boolean;
  locked: boolean;
  hidden: boolean;
  onSelectTool: (tool: DrawingToolId) => void;
  onToggleMagnet: () => void;
  onToggleLock: () => void;
  onToggleHide: () => void;
  onClearAll: () => void;
}

interface ToolDef {
  id: DrawingToolId;
  title: string;
  icon: ComponentChildren;
}

const TOOLS: ToolDef[] = [
  {
    id: 'cursor',
    title: '十字指针 (Esc)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="12" y1="3" x2="12" y2="21" />
        <line x1="3" y1="12" x2="21" y2="12" />
      </svg>
    ),
  },
  {
    id: 'straightLine',
    title: '趋势线（双向延长）',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="3" y1="21" x2="21" y2="3" />
        <circle cx="8" cy="16" r="2" fill="currentColor" />
        <circle cx="16" cy="8" r="2" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: 'rayLine',
    title: '射线',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="5" y1="19" x2="20" y2="4" />
        <circle cx="5" cy="19" r="2" fill="currentColor" />
        <polyline points="14 4 20 4 20 10" />
      </svg>
    ),
  },
  {
    id: 'segment',
    title: '线段',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="5" y1="19" x2="19" y2="5" />
        <circle cx="5" cy="19" r="2" />
        <circle cx="19" cy="5" r="2" />
      </svg>
    ),
  },
  {
    id: 'horizontalStraightLine',
    title: '水平线',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="2" y1="12" x2="22" y2="12" />
        <circle cx="12" cy="12" r="2" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: 'horizontalRayLine',
    title: '水平射线',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="5" y1="12" x2="21" y2="12" />
        <circle cx="5" cy="12" r="2" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: 'priceLine',
    title: '价格线',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="4" y1="12" x2="16" y2="12" stroke-dasharray="3 2" />
        <rect x="15" y="8" width="7" height="8" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'priceChannelLine',
    title: '平行通道',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <line x1="3" y1="15" x2="17" y2="4" />
        <line x1="7" y1="20" x2="21" y2="9" />
      </svg>
    ),
  },
  {
    id: 'fibonacciLine',
    title: '斐波那契回调',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
        <line x1="3" y1="5" x2="21" y2="5" />
        <line x1="3" y1="10" x2="21" y2="10" stroke-dasharray="2 2" />
        <line x1="3" y1="14" x2="21" y2="14" stroke-dasharray="2 2" />
        <line x1="3" y1="19" x2="21" y2="19" />
      </svg>
    ),
  },
  {
    id: 'priceRangeRect',
    title: '矩形 / 价格区间测距',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <rect x="4" y="5" width="16" height="14" rx="1.5" fill="currentColor" fill-opacity="0.14" />
        <path d="M12 8v8M9 11l3-3 3 3" stroke-width="1.5" />
      </svg>
    ),
  },
  {
    id: 'textAnnotation',
    title: '文字标注',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M4 6h16M12 6v13M8 19h8" />
      </svg>
    ),
  },
];

export function DrawingToolbar({
  activeTool,
  magnet,
  locked,
  hidden,
  onSelectTool,
  onToggleMagnet,
  onToggleLock,
  onToggleHide,
  onClearAll,
}: DrawingToolbarProps) {
  return (
    <aside class="drawing-rail" aria-label="画线工具栏">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          class={`draw-tool-btn ${activeTool === t.id ? 'active' : ''}`}
          title={t.title}
          onClick={() => onSelectTool(t.id)}
        >
          {t.icon}
        </button>
      ))}

      <div class="rail-sep" />

      {/* Magnet */}
      <button
        type="button"
        class={`draw-tool-btn ${magnet ? 'active' : ''}`}
        title={magnet ? '磁吸已开启（吸附 OHLC）' : '开启磁吸'}
        onClick={onToggleMagnet}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M6 4v7a6 6 0 0 0 12 0V4" />
          <line x1="6" y1="8" x2="10" y2="8" />
          <line x1="14" y1="8" x2="18" y2="8" />
        </svg>
      </button>

      {/* Lock all */}
      <button
        type="button"
        class={`draw-tool-btn ${locked ? 'active-warn' : ''}`}
        title={locked ? '已锁定全部画线（点击解锁）' : '锁定全部画线'}
        onClick={onToggleLock}
      >
        {locked ? (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        ) : (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
          </svg>
        )}
      </button>

      {/* Hide all */}
      <button
        type="button"
        class={`draw-tool-btn ${hidden ? 'active-warn' : ''}`}
        title={hidden ? '已隐藏全部画线（点击显示）' : '隐藏全部画线'}
        onClick={onToggleHide}
      >
        {hidden ? (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
            <line x1="1" y1="1" x2="23" y2="23" />
          </svg>
        ) : (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>

      {/* Clear all */}
      <button
        type="button"
        class="draw-tool-btn danger"
        title="清除当前标的的全部画线"
        onClick={onClearAll}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6M14 11v6" />
        </svg>
      </button>
    </aside>
  );
}
