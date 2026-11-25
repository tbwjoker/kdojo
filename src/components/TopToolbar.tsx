import { useEffect, useRef, useState } from 'preact/hooks';
import type { CandleType } from 'klinecharts';
import {
  BookMarked,
  Camera,
  ChevronDown,
  Columns2,
  EyeOff,
  LayoutGrid,
  Newspaper,
  PanelBottom,
  PanelRight,
  Rewind,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
} from 'lucide-preact';
import logoSvg from '../assets/logo.svg';
import type { AdjustMode, ChartPeriod } from '../api/types';
import type { AppView, ChartPaneConfig, LayoutMode } from '../state/types';
import { ADJUST_LABELS, PERIOD_ITEMS } from '../utils/format';
import { tip } from './Tooltip';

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
  onOpenNewsQuiz: () => void;
  onOpenMistakeBook: () => void;
  dueMistakeCount?: number;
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
  { value: 'ohlc', label: '美国线' },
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
  onOpenNewsQuiz,
  onOpenMistakeBook,
  dueMistakeCount = 0,
  onChangeLayout,
  onScreenshot,
  onToggleRight,
  onToggleBottom,
  onOpenSettings,
}: TopToolbarProps) {
  const [blindMenuOpen, setBlindMenuOpen] = useState(false);
  const [blindMenuPos, setBlindMenuPos] = useState<{ left: number; top: number }>({ left: 0, top: 44 });
  const blindBtnRef = useRef<HTMLButtonElement>(null);
  const blindMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!blindMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        blindMenuRef.current &&
        !blindMenuRef.current.contains(t) &&
        blindBtnRef.current &&
        !blindBtnRef.current.contains(t)
      ) {
        setBlindMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBlindMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [blindMenuOpen]);

  const toggleBlindMenu = () => {
    if (!blindMenuOpen && blindBtnRef.current) {
      const rect = blindBtnRef.current.getBoundingClientRect();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const left = Math.max(8, Math.min(vw - 248, rect.left));
      setBlindMenuPos({ left, top: rect.bottom + 6 });
    }
    setBlindMenuOpen((o) => !o);
  };

  return (
    <header class="top-bar" data-tauri-drag-region>
      {/* Brand Mark (Pure English KDojo + Dojo/Candlestick SVG) */}
      <div class="brand-mark" data-tauri-drag-region>
        <img src={logoSvg} alt="KDojo" class="brand-logo-img" draggable={false} />
        <span>KDojo</span>
      </div>

      {/* Primary View Switcher */}
      <div class="seg-group" role="tablist" aria-label="主视图切换">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'chart'}
          class={`seg-btn ${view === 'chart' ? 'active' : ''}`}
          onClick={() => onChangeView('chart')}
        >
          图表
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'sentiment'}
          class={`seg-btn ${view === 'sentiment' ? 'active' : ''}`}
          onClick={() => onChangeView('sentiment')}
        >
          情绪周期
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'training'}
          class={`seg-btn ${view === 'training' ? 'active' : ''}`}
          data-testid="nav-training"
          onClick={() => onChangeView('training')}
        >
          训练
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'stats'}
          class={`seg-btn ${view === 'stats' ? 'active' : ''}`}
          onClick={() => onChangeView('stats')}
        >
          统计
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'guide'}
          class={`seg-btn ${view === 'guide' ? 'active' : ''}`}
          data-tour="guide"
          onClick={() => onChangeView('guide')}
        >
          教程
        </button>
      </div>

      {view === 'chart' && (
        <>
          <div class="tb-divider" />

          <div class="tour-anchor-group" data-tour="search-period">
            {/* Raycast-style Symbol Search Trigger */}
            <button
              type="button"
              class="symbol-trigger"
              disabled={isBlindHidden}
              onClick={onOpenSearch}
              {...tip('搜索股票代码或名称', '⌘K')}
            >
              <Search size={13} strokeWidth={1.8} class="search-ic" />
              {isBlindHidden ? (
                <>
                  <span class="code">******</span>
                  <span class="name">盲测隐藏</span>
                </>
              ) : (
                <>
                  <span class="code">{activePane.code}</span>
                  <span class="name">{activePane.name}</span>
                  <kbd class="kbd trigger-kbd">⌘K</kbd>
                </>
              )}
            </button>

            <div class="tb-divider" />

            {/* Period Selector Strip */}
            <div class="period-strip" role="group" aria-label="周期切换">
              {PERIOD_ITEMS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  class={`period-btn ${activePane.period === item.key ? 'active' : ''}`}
                  disabled={isBlindActive}
                  onClick={() => onChangePeriod(item.key)}
                  {...tip(item.label)}
                >
                  {item.short}
                </button>
              ))}
            </div>
          </div>

          <div class="tb-divider" />

          {/* Adjust Mode */}
          <select
            class="tb-select"
            aria-label="复权方式"
            value={activePane.adjust}
            disabled={isBlindActive}
            onChange={(e) => onChangeAdjust((e.target as HTMLSelectElement).value as AdjustMode)}
            {...tip('复权方式（前复权以区间末日为基准，回放无未来泄露）')}
          >
            {(Object.keys(ADJUST_LABELS) as AdjustMode[]).map((k) => (
              <option key={k} value={k}>
                {ADJUST_LABELS[k]}
              </option>
            ))}
          </select>

          {/* Candle Type */}
          <select
            class="tb-select"
            aria-label="图表样式"
            value={activePane.candleType}
            disabled={activePane.period === 'time'}
            onChange={(e) =>
              onChangeCandleType((e.target as HTMLSelectElement).value as CandleType)
            }
            {...tip('K 线图样式')}
          >
            {CANDLE_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Technical Indicators */}
          <button
            type="button"
            class="tb-btn"
            data-tour="indicators"
            onClick={onOpenIndicators}
            {...tip('主图与副图技术指标管理')}
          >
            <SlidersHorizontal size={14} strokeWidth={1.7} />
            <span>指标</span>
          </button>

          <div class="tb-divider" />

          {/* Bar Replay */}
          <button
            type="button"
            class={`tb-btn ${isReplayActive ? 'active-warn' : ''}`}
            data-tour="replay"
            disabled={isBlindActive}
            onClick={onToggleReplay}
            {...tip('K 线回放与模拟 T+1 交易', 'Space')}
          >
            {isReplayActive ? (
              <span class="tb-status-dot" />
            ) : (
              <Rewind size={14} strokeWidth={1.75} />
            )}
            <span>{isReplayActive ? '回放中' : '回放'}</span>
          </button>

          {/* Blind Test Dropdown Menu (Daily/Minute Blind + News Quiz + Mistake Book) */}
          <div class="tb-dropdown-wrap">
            <button
              ref={blindBtnRef}
              type="button"
              class={`tb-btn ${isBlindActive || blindMenuOpen ? 'active-blind' : ''}`}
              data-tour="blind"
              data-testid="topbar-blind-menu"
              onClick={toggleBlindMenu}
              {...tip('盲测盘感训练 / 新闻辨析训练 / 错题复习')}
            >
              {isBlindActive ? (
                <span class="tb-status-dot" />
              ) : (
                <EyeOff size={14} strokeWidth={1.75} />
              )}
              <span>{isBlindActive ? '盲测中' : '盲测'}</span>
              <ChevronDown size={11} strokeWidth={2} />
            </button>

            {blindMenuOpen && (
              <div
                ref={blindMenuRef}
                class="tb-dropdown-menu"
                role="menu"
                style={{ left: `${blindMenuPos.left}px`, top: `${blindMenuPos.top}px` }}
              >
                <button
                  type="button"
                  role="menuitem"
                  class="tb-dropdown-item"
                  data-testid="menu-blind-chart"
                  onClick={() => {
                    setBlindMenuOpen(false);
                    onOpenBlindTest();
                  }}
                >
                  <EyeOff size={13} strokeWidth={1.8} class="text-accent" />
                  <div>
                    <div class="tb-dropdown-title">日线 / 分时盲测</div>
                    <div class="tb-dropdown-desc">隐藏代码与日期，训练盘感与买卖点</div>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class="tb-dropdown-item"
                  data-testid="menu-blind-news"
                  onClick={() => {
                    setBlindMenuOpen(false);
                    onOpenNewsQuiz();
                  }}
                >
                  <Newspaper size={13} strokeWidth={1.8} class="text-up" />
                  <div>
                    <div class="tb-dropdown-title">新闻辨析训练</div>
                    <div class="tb-dropdown-desc">10 条同期快讯中辨认真正催化</div>
                  </div>
                </button>
                <div class="tb-dropdown-sep" />
                <button
                  type="button"
                  role="menuitem"
                  class="tb-dropdown-item"
                  data-testid="menu-blind-mistakes"
                  onClick={() => {
                    setBlindMenuOpen(false);
                    onOpenMistakeBook();
                  }}
                >
                  <BookMarked size={13} strokeWidth={1.8} class="text-warn" />
                  <div style={{ flex: 1 }}>
                    <div class="tb-dropdown-title">
                      错题本复习
                      {dueMistakeCount > 0 && (
                        <span class="badge badge-up num" style={{ marginLeft: '6px' }}>
                          {dueMistakeCount} 待复习
                        </span>
                      )}
                    </div>
                    <div class="tb-dropdown-desc">回到当初出错那一步隐藏重测</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <div class="tb-spacer" data-tauri-drag-region />

          {/* Multi-Chart Layout Switcher (Compact Icons) */}
          <div class="seg-group" role="group" aria-label="多图布局">
            <button
              type="button"
              class={`seg-btn seg-btn-icon ${layoutMode === '1' ? 'active' : ''}`}
              disabled={isReplayActive || isBlindActive}
              onClick={() => onChangeLayout('1')}
              {...tip('单图布局')}
            >
              <Square size={13} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              class={`seg-btn seg-btn-icon ${layoutMode === '2' ? 'active' : ''}`}
              disabled={isReplayActive || isBlindActive}
              onClick={() => onChangeLayout('2')}
              {...tip('双图并排')}
            >
              <Columns2 size={13} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              class={`seg-btn seg-btn-icon ${layoutMode === '4' ? 'active' : ''}`}
              disabled={isReplayActive || isBlindActive}
              onClick={() => onChangeLayout('4')}
              {...tip('四图网格')}
            >
              <LayoutGrid size={13} strokeWidth={1.75} />
            </button>
          </div>

          <div class="tb-divider" />

          {/* Screenshot */}
          <button
            type="button"
            class="tb-btn tb-btn-icon"
            onClick={onScreenshot}
            {...tip('导出当前图表 PNG 截图')}
          >
            <Camera size={15} strokeWidth={1.7} />
          </button>

          {/* Toggle Bottom Panel */}
          <button
            type="button"
            class={`tb-btn tb-btn-icon ${bottomOpen ? 'active' : ''}`}
            onClick={onToggleBottom}
            {...tip(bottomOpen ? '收起底部日志面板' : '展开底部日志面板')}
          >
            <PanelBottom size={15} strokeWidth={1.7} />
          </button>

          {/* Toggle Right Panel */}
          <button
            type="button"
            class={`tb-btn tb-btn-icon ${rightOpen ? 'active' : ''}`}
            onClick={onToggleRight}
            {...tip(rightOpen ? '收起右侧信息面板' : '展开右侧信息面板')}
          >
            <PanelRight size={15} strokeWidth={1.7} />
          </button>
        </>
      )}

      {view !== 'chart' && <div class="tb-spacer" data-tauri-drag-region />}

      {isMockMode && (
        <span class="mock-pill" {...tip('当前处于浏览器演示模式，使用本地模拟数据')}>
          <span class="tb-status-dot" />
          演示数据
        </span>
      )}

      {/* Settings */}
      <button
        type="button"
        class="tb-btn tb-btn-icon"
        onClick={onOpenSettings}
        {...tip('设置与键盘快捷键')}
      >
        <Settings size={15} strokeWidth={1.7} />
      </button>
    </header>
  );
}
