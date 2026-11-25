import type { CandleType } from 'klinecharts';
import type { AdjustMode, ChartPeriod } from '../api/types';
import type { AppView, ChartPaneConfig, LayoutMode } from '../state/types';
import { ADJUST_LABELS, PERIOD_ITEMS } from '../utils/format';

interface TopToolbarProps {
  view: AppView;
  onChangeView: (v: AppView) => void;
  activePane: ChartPaneConfig;
  isMockMode: boolean;
  isBlindHidden: boolean;
  isReplayActive: boolean;
  isBlindActive: boolean;
  layoutMode: LayoutMode;
  rightOpen: boolean;
  bottomOpen: boolean;
  onOpenSearch: () => void;
  onChangePeriod: (p: ChartPeriod) => void;
  onChangeAdjust: (a: AdjustMode) => void;
  onChangeCandleType: (t: CandleType) => void;
  onOpenIndicators: () => void;
  onToggleReplay: () => void;
  onOpenBlindTest: () => void;
  onChangeLayout: (m: LayoutMode) => void;
  onScreenshot: () => void;
  onToggleRight: () => void;
  onToggleBottom: () => void;
  onOpenSettings: () => void;
}

const CANDLE_TYPE_OPTIONS: Array<{ value: CandleType; label: string }> = [
  { value: 'candle_solid', label: '实心蜡烛' },
  { value: 'candle_stroke', label: '空心蜡烛' },
  { value: 'candle_up_stroke', label: '阳空阴实' },
  { value: 'ohlc', label: '美国线 OHLC' },
  { value: 'area', label: '面积图' },
];

export function TopToolbar({
  view,
  onChangeView,
  activePane,
  isMockMode,
  isBlindHidden,
  isReplayActive,
  isBlindActive,
  layoutMode,
  rightOpen,
  bottomOpen,
  onOpenSearch,
  onChangePeriod,
  onChangeAdjust,
  onChangeCandleType,
  onOpenIndicators,
  onToggleReplay,
  onOpenBlindTest,
  onChangeLayout,
  onScreenshot,
  onToggleRight,
  onToggleBottom,
  onOpenSettings,
}: TopToolbarProps) {
  return (
    <header class="top-bar">
      {/* Brand + View Switcher */}
      <div class="brand-mark">
        <span class="brand-logo">复</span>
        <span>KDojo</span>
      </div>

      <div class="nav-pills" role="tablist">
        <button
          type="button"
          class={`nav-pill ${view === 'chart' ? 'active' : ''}`}
          onClick={() => onChangeView('chart')}
        >
          图表
        </button>
        <button
          type="button"
          class={`nav-pill ${view === 'sentiment' ? 'active' : ''}`}
          onClick={() => onChangeView('sentiment')}
        >
          情绪周期
        </button>
        <button
          type="button"
          class={`nav-pill ${view === 'stats' ? 'active' : ''}`}
          onClick={() => onChangeView('stats')}
        >
          统计
        </button>
      </div>

      {view === 'chart' && (
        <>
          <div class="tb-divider" />

          {/* Symbol search button */}
          <button
            type="button"
            class="symbol-trigger"
            disabled={isBlindHidden}
            onClick={onOpenSearch}
            title="搜索股票代码或名称（图表界面直接敲键盘即可弹出，或 Ctrl/⌘+K）"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            {isBlindHidden ? (
              <>
                <span class="code">******</span>
                <span class="name">盲测隐藏</span>
              </>
            ) : (
              <>
                <span class="code">{activePane.code}</span>
                <span class="name">{activePane.name}</span>
              </>
            )}
          </button>

          <div class="tb-divider" />

          {/* Period buttons */}
          <div class="period-strip" role="group" aria-label="周期">
            {PERIOD_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                class={`period-btn ${activePane.period === item.key ? 'active' : ''}`}
                disabled={isBlindActive}
                onClick={() => onChangePeriod(item.key)}
                title={item.label}
              >
                {item.short}
              </button>
            ))}
          </div>

          <div class="tb-divider" />

          {/* Adjust mode */}
          <select
            class="tb-select"
            aria-label="复权方式"
            value={activePane.adjust}
            onChange={(e) => onChangeAdjust((e.target as HTMLSelectElement).value as AdjustMode)}
            title="复权方式（前复权参照本次区间最后交易日，回放不泄露未来）"
          >
            {(Object.keys(ADJUST_LABELS) as AdjustMode[]).map((k) => (
              <option key={k} value={k}>
                {ADJUST_LABELS[k]}
              </option>
            ))}
          </select>

          {/* Chart candle type */}
          <select
            class="tb-select"
            aria-label="图表类型"
            value={activePane.candleType}
            disabled={activePane.period === 'time'}
            onChange={(e) =>
              onChangeCandleType((e.target as HTMLSelectElement).value as CandleType)
            }
            title="图表类型"
          >
            {CANDLE_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Indicators */}
          <button
            type="button"
            class="tb-btn"
            onClick={onOpenIndicators}
            title="技术指标管理（主图/副图/参数修改）"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 17l6-6 4 4 8-8" />
              <path d="M17 7h4v4" />
            </svg>
            <span>指标</span>
          </button>

          <div class="tb-divider" />

          {/* Bar Replay */}
          <button
            type="button"
            class={`tb-btn ${isReplayActive ? 'active-warn' : ''}`}
            disabled={isBlindActive}
            onClick={onToggleReplay}
            title="K 线回放（Bar Replay，支持模拟 T+1 买卖）"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="11 19 2 12 11 5 11 19" />
              <polygon points="22 19 13 12 22 5 22 19" />
            </svg>
            <span>{isReplayActive ? '回放中' : '回放'}</span>
          </button>

          {/* Blind Test */}
          <button
            type="button"
            class={`tb-btn ${isBlindActive ? 'active-purple' : ''}`}
            onClick={onOpenBlindTest}
            title="盲测训练（随机出题，隐藏名称与真实日期）"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
            <span>{isBlindActive ? '盲测中' : '盲测训练'}</span>
          </button>

          <div class="tb-spacer" />

          {/* Multi-Chart Layout Switcher */}
          <div class="nav-pills" title="多图布局（各图独立代码与周期）">
            <button
              type="button"
              class={`nav-pill ${layoutMode === '1' ? 'active' : ''}`}
              disabled={isReplayActive || isBlindActive}
              onClick={() => onChangeLayout('1')}
              title="单图布局"
            >
              单图
            </button>
            <button
              type="button"
              class={`nav-pill ${layoutMode === '2' ? 'active' : ''}`}
              disabled={isReplayActive || isBlindActive}
              onClick={() => onChangeLayout('2')}
              title="双图布局"
            >
              双图
            </button>
            <button
              type="button"
              class={`nav-pill ${layoutMode === '4' ? 'active' : ''}`}
              disabled={isReplayActive || isBlindActive}
              onClick={() => onChangeLayout('4')}
              title="四图布局"
            >
              四图
            </button>
          </div>

          <div class="tb-divider" />

          {/* Screenshot */}
          <button
            type="button"
            class="tb-btn tb-btn-icon"
            onClick={onScreenshot}
            title="导出当前图表截图 (PNG)"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </button>

          {/* Toggle Bottom Panel */}
          <button
            type="button"
            class={`tb-btn tb-btn-icon ${bottomOpen ? 'active' : ''}`}
            onClick={onToggleBottom}
            title={bottomOpen ? '收起底部日志面板' : '展开底部日志面板'}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="3" y1="15" x2="21" y2="15" />
            </svg>
          </button>

          {/* Toggle Right Panel */}
          <button
            type="button"
            class={`tb-btn tb-btn-icon ${rightOpen ? 'active' : ''}`}
            onClick={onToggleRight}
            title={rightOpen ? '收起右侧信息面板' : '展开右侧信息面板'}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="15" y1="3" x2="15" y2="21" />
            </svg>
          </button>
        </>
      )}

      {view !== 'chart' && <div class="tb-spacer" />}

      {isMockMode && (
        <span class="mock-pill" title="当前在浏览器中运行，使用内置模拟数据引擎">
          演示数据
        </span>
      )}

      {/* Settings */}
      <button
        type="button"
        class="tb-btn tb-btn-icon"
        onClick={onOpenSettings}
        title="设置与快捷键"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>
    </header>
  );
}
