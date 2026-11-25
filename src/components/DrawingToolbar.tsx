import type { ComponentChildren } from 'preact';
import {
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  Magnet,
  Trash2,
  Type,
  Unlock,
} from 'lucide-preact';
import type { DrawingToolId } from '../state/types';
import {
  IconFibonacci,
  IconHorizLine,
  IconHorizRay,
  IconParallelChannel,
  IconPriceLine,
  IconPriceRange,
  IconRayLine,
  IconSegmentLine,
  IconTrendLine,
} from './DrawingIcons';
import { tip } from './Tooltip';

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
  label: string;
  shortcut?: string;
  icon: ComponentChildren;
}

const LINE_TOOLS: ToolDef[] = [
  { id: 'straightLine', label: '趋势线（双向延长）', icon: <IconTrendLine /> },
  { id: 'rayLine', label: '射线', icon: <IconRayLine /> },
  { id: 'segment', label: '线段', icon: <IconSegmentLine /> },
  { id: 'horizontalStraightLine', label: '水平线', icon: <IconHorizLine /> },
  { id: 'horizontalRayLine', label: '水平射线', icon: <IconHorizRay /> },
  { id: 'priceLine', label: '价格标注线', icon: <IconPriceLine /> },
];

const PATTERN_TOOLS: ToolDef[] = [
  { id: 'priceChannelLine', label: '平行通道', icon: <IconParallelChannel /> },
  { id: 'fibonacciLine', label: '斐波那契回调', icon: <IconFibonacci /> },
  { id: 'priceRangeRect', label: '价格区间测距', icon: <IconPriceRange /> },
  { id: 'textAnnotation', label: '文字标注', icon: <Type size={16} strokeWidth={1.65} /> },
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
    <aside class="drawing-rail" aria-label="画线工具栏" data-tour="drawing-rail">
      {/* Crosshair / Select Pointer */}
      <button
        type="button"
        class={`draw-tool-btn ${activeTool === 'cursor' ? 'active' : ''}`}
        onClick={() => onSelectTool('cursor')}
        {...tip('十字指针', 'Esc', 'right')}
      >
        <Crosshair size={16} strokeWidth={1.65} />
      </button>

      <div class="rail-sep" />

      {/* Trend & Horizontal Line Tools */}
      {LINE_TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          class={`draw-tool-btn ${activeTool === t.id ? 'active' : ''}`}
          onClick={() => onSelectTool(t.id)}
          {...tip(t.label, t.shortcut, 'right')}
        >
          {t.icon}
        </button>
      ))}

      <div class="rail-sep" />

      {/* Channel, Fibonacci, Range & Annotation */}
      {PATTERN_TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          class={`draw-tool-btn ${activeTool === t.id ? 'active' : ''}`}
          onClick={() => onSelectTool(t.id)}
          {...tip(t.label, t.shortcut, 'right')}
        >
          {t.icon}
        </button>
      ))}

      <div class="rail-spacer" />
      <div class="rail-sep" />

      {/* Magnet */}
      <button
        type="button"
        class={`draw-tool-btn ${magnet ? 'active' : ''}`}
        onClick={onToggleMagnet}
        {...tip(magnet ? '磁吸已开启（吸附 OHLC）' : '开启磁吸模式', undefined, 'right')}
      >
        <Magnet size={15} strokeWidth={1.65} />
      </button>

      {/* Lock all */}
      <button
        type="button"
        class={`draw-tool-btn ${locked ? 'active-warn' : ''}`}
        onClick={onToggleLock}
        {...tip(locked ? '已锁定画线（点击解锁）' : '锁定全部画线', undefined, 'right')}
      >
        {locked ? (
          <Lock size={15} strokeWidth={1.65} />
        ) : (
          <Unlock size={15} strokeWidth={1.65} />
        )}
      </button>

      {/* Hide all */}
      <button
        type="button"
        class={`draw-tool-btn ${hidden ? 'active-warn' : ''}`}
        onClick={onToggleHide}
        {...tip(hidden ? '已隐藏画线（点击显示）' : '隐藏全部画线', undefined, 'right')}
      >
        {hidden ? (
          <EyeOff size={15} strokeWidth={1.65} />
        ) : (
          <Eye size={15} strokeWidth={1.65} />
        )}
      </button>

      {/* Clear all */}
      <button
        type="button"
        class="draw-tool-btn danger"
        onClick={onClearAll}
        {...tip('清除当前标的全部画线', undefined, 'right')}
      >
        <Trash2 size={15} strokeWidth={1.65} />
      </button>
    </aside>
  );
}
