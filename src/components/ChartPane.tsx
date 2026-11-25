import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  dispose,
  init,
  type AxisRange,
  type Chart,
  type Crosshair,
  type KLineData,
  type Overlay,
  type Period,
} from 'klinecharts';
import { AlertCircle, Scissors, Type } from 'lucide-preact';
import { backend } from '../api/backend';
import type {
  Bar,
  ChartPeriod,
  QuizMode,
  SavedDrawing,
  ThemeMode,
  UpColorMode,
} from '../api/types';
import type { ChartPaneConfig, DrawingToolId, SimTradeMark } from '../state/types';
import {
  buildChartStyles,
  computeTimeSharingYAxisRange,
  ensureChartExtensionsRegistered,
  type TimeSharingExtendData,
} from '../utils/chartSetup';
import { getChartPalette } from '../utils/chartTokens';
import {
  ADJUST_LABELS,
  chartPeriodToBackend,
  computePrevEndParam,
  formatAmount,
  formatPct,
  formatPrice,
  formatVolumeShares,
  isIntradayPeriod,
  msToShanghaiDate,
  msToShanghaiDateTime,
  msToShanghaiTime,
  parseEndParamToMs,
  pctColorClass,
} from '../utils/format';
import { TopProgressBar } from './UiPrimitives';

export interface ChartPaneHandle {
  getScreenshotUrl: () => string | null;
  clearDrawings: () => void;
  setDrawingsLock: (locked: boolean) => void;
  setDrawingsVisible: (visible: boolean) => void;
  pushStreamBar: (bar: Bar) => void;
}

interface ChartPaneProps {
  config: ChartPaneConfig;
  isActive: boolean;
  theme: ThemeMode;
  upColor: UpColorMode;
  /** Strictly cap data at endParam (YYYY-MM-DD or YYYY-MM-DD HH:MM) when replaying or blind testing */
  endParam?: string;
  /** Increment to force reload from backend (e.g. start/exit replay, period change in replay) */
  reloadNonce?: number;
  /** Drawing tool state (applied when this pane is active) */
  drawingTool: DrawingToolId;
  magnet: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  onDrawingFinished: () => void;
  /** Bar Replay picking mode */
  pickingReplayStart?: boolean;
  onPickReplayBar?: (bar: Bar) => void;
  onCancelPicking?: () => void;
  /** Blind test masking */
  blindMask?: {
    enabled: boolean;
    anchorDate: string;
    mode: QuizMode;
  } | null;
  /** Optional intraday forming bar appended to daily context chart (strictly <= cursorTime, never EOD) */
  formingBar?: Bar | null;
  /** Optional HUD badge label for forming bar (e.g. '截至 10:15') */
  formingCursorLabel?: string;
  /** Simulated trade markers plotted on chart during replay/blind */
  tradeMarks?: SimTradeMark[];
  /** Notify parent on activation, latest bar loaded, or symbol name resolved */
  onActivate: () => void;
  onDataLoaded?: (info: {
    code: string;
    name: string;
    lastBar: Bar | null;
    allBars: Bar[];
  }) => void;
  onHoverBar?: (bar: Bar | null) => void;
  registerHandle?: (paneId: string, handle: ChartPaneHandle | null) => void;
}

function toKLinePeriod(period: ChartPeriod): Period {
  switch (period) {
    case 'time':
    case '1m':
      return { type: 'minute', span: 1 };
    case '5m':
      return { type: 'minute', span: 5 };
    case '15m':
      return { type: 'minute', span: 15 };
    case '30m':
      return { type: 'minute', span: 30 };
    case '60m':
      return { type: 'minute', span: 60 };
    case '1d':
      return { type: 'day', span: 1 };
    case '1w':
      return { type: 'week', span: 1 };
    case '1M':
      return { type: 'month', span: 1 };
  }
}

function barToKLine(b: Bar): KLineData {
  return {
    timestamp: b.t,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
    turnover: b.amount, // KLineChart v10 uses turnover for monetary volume
    amount: b.amount,
    turnRate: b.turnover,
    preClose: b.preClose,
    limitUp: b.limitUp,
    limitDown: b.limitDown,
    isLimitUp: b.isLimitUp,
    board: b.board,
  };
}

function klineToBar(k: KLineData): Bar {
  return {
    t: k.timestamp,
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: Number(k.volume ?? 0),
    amount: Number(k.amount ?? k.turnover ?? 0),
    turnover: typeof k.turnRate === 'number' ? k.turnRate : undefined,
    preClose: typeof k.preClose === 'number' ? k.preClose : undefined,
    limitUp: typeof k.limitUp === 'number' ? k.limitUp : undefined,
    limitDown: typeof k.limitDown === 'number' ? k.limitDown : undefined,
    isLimitUp: Boolean(k.isLimitUp),
    board: typeof k.board === 'number' ? k.board : undefined,
  };
}

/** Build cumulative intraday HUD bar from 09:30 up to endIdx (strictly <= cursor, never EOD) */
function buildCumulativeTimeHudBar(
  list: KLineData[],
  endIdx: number,
  preClose?: number
): Bar | null {
  if (list.length === 0 || endIdx < 0) return null;
  const clamped = Math.min(list.length - 1, endIdx);
  const first = list[0];
  const cur = list[clamped];
  let high = first.high;
  let low = first.low;
  let volume = 0;
  let amount = 0;
  for (let i = 0; i <= clamped; i++) {
    const k = list[i];
    if (k.high > high) high = k.high;
    if (k.low < low) low = k.low;
    volume += Number(k.volume ?? 0);
    amount += Number(k.amount ?? k.turnover ?? 0);
  }
  return {
    t: cur.timestamp,
    open: first.open,
    high,
    low,
    close: cur.close,
    volume,
    amount,
    preClose,
    isLimitUp: false,
    board: 0,
  };
}

function sanitizeFormingBar(bar: Bar): Bar {
  return {
    ...bar,
    isLimitUp: false,
    board: 0,
    turnover: undefined,
  };
}

const USER_DRAWING_GROUP = 'user_drawings';
const TIME_SHARING_TOTAL_BARS = 241;
const DEFAULT_OFFSET_RIGHT_PX = 48;

const DEFAULT_VISIBLE_BARS: Record<ChartPeriod, number> = {
  time: TIME_SHARING_TOTAL_BARS,
  '1m': 241,  // 约 1 个交易日
  '5m': 144,  // 约 3 个交易日 (48 * 3)
  '15m': 128, // 约 8 个交易日 (16 * 8)
  '30m': 120, // 约 15 个交易日 (8 * 15)
  '60m': 100, // 约 25 个交易日 (4 * 25)
  '1d': 120,  // 约半年日线
  '1w': 100,  // 约 2 年周线
  '1M': 60,   // 约 5 年月线
};

export function ChartPane({
  config,
  isActive,
  theme,
  upColor,
  endParam,
  reloadNonce = 0,
  drawingTool,
  magnet,
  drawingsLocked,
  drawingsHidden,
  onDrawingFinished,
  pickingReplayStart = false,
  onPickReplayBar,
  onCancelPicking,
  blindMask = null,
  formingBar = null,
  formingCursorLabel,
  tradeMarks = [],
  onActivate,
  onDataLoaded,
  onHoverBar,
  registerHandle,
}: ChartPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const streamCbRef = useRef<((data: KLineData) => void) | null>(null);
  const loadSeqRef = useRef(0);
  const restoringDrawingsRef = useRef(false);
  const subPaneIdsRef = useRef<Map<string, string>>(new Map());
  const timeSharingExtRef = useRef<TimeSharingExtendData | null>(null);
  const userZoomByPeriodRef = useRef<Partial<Record<ChartPeriod, number>>>({});
  const timeZoomedByUserRef = useRef(false);
  const appliedInitialViewportRef = useRef(false);
  const hoveringRef = useRef(false);

  // Latest props inside refs for KLineChart closures
  const configRef = useRef(config);
  configRef.current = config;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const upColorRef = useRef(upColor);
  upColorRef.current = upColor;
  const endParamRef = useRef(endParam);
  endParamRef.current = endParam;
  const blindMaskRef = useRef(blindMask);
  blindMaskRef.current = blindMask;
  const formingBarRef = useRef<Bar | null>(formingBar ?? null);
  formingBarRef.current = formingBar ?? null;
  const pickingRef = useRef(pickingReplayStart);
  pickingRef.current = pickingReplayStart;
  const onPickRef = useRef(onPickReplayBar);
  onPickRef.current = onPickReplayBar;
  const onDataLoadedRef = useRef(onDataLoaded);
  onDataLoadedRef.current = onDataLoaded;
  const onHoverBarRef = useRef(onHoverBar);
  onHoverBarRef.current = onHoverBar;
  const onDrawEndPropRef = useRef(onDrawingFinished);
  onDrawEndPropRef.current = onDrawingFinished;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hudBar, setHudBar] = useState<Bar | null>(null);
  const [prevCloseForHud, setPrevCloseForHud] = useState<number | null>(null);
  const [resolvedName, setResolvedName] = useState(config.name);
  const [textDraftOpen, setTextDraftOpen] = useState(false);
  const [textDraftValue, setTextDraftValue] = useState('');

  // Persist user overlays to backend (KLineChart v10 marks completed overlays with currentStep === -1)
  const persistDrawings = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || blindMaskRef.current?.enabled || restoringDrawingsRef.current) return;
    const overlays = chart.getOverlays({ groupId: USER_DRAWING_GROUP });
    const serialized: SavedDrawing[] = overlays
      .filter((o) => o.points && o.points.length > 0 && o.currentStep === -1)
      .map((o) => ({
        name: o.name,
        groupId: USER_DRAWING_GROUP,
        paneId: o.paneId,
        lock: o.lock,
        visible: o.visible,
        mode: o.mode,
        points: o.points.map((p) => ({
          timestamp: p.timestamp,
          value: p.value,
          dataIndex: p.dataIndex,
        })),
        extendData: o.extendData,
      }));
    void backend.drawingsSave(configRef.current.code, serialized).catch(() => {});
  }, []);

  const attachOverlayCallbacks = useCallback(
    (
      chart: Chart,
      extra?: { onDone?: () => void }
    ): Partial<Pick<Overlay, 'onDrawEnd' | 'onPressedMoveEnd' | 'onRemoved' | 'onRightClick'>> => ({
      onDrawEnd: () => {
        persistDrawings();
        extra?.onDone?.();
      },
      onPressedMoveEnd: () => {
        persistDrawings();
      },
      onRemoved: () => {
        persistDrawings();
      },
      onRightClick: (ev) => {
        ev.preventDefault?.();
        chart.removeOverlay({ id: ev.overlay.id });
        persistDrawings();
      },
    }),
    [persistDrawings]
  );

  // Restore saved drawings for the active symbol
  const restoreDrawings = useCallback(
    async (code: string) => {
      const chart = chartRef.current;
      if (!chart) return;
      restoringDrawingsRef.current = true;
      try {
        chart.removeOverlay({ groupId: USER_DRAWING_GROUP });
        if (blindMaskRef.current?.enabled) return;
        const list = await backend.drawingsGet(code);
        if (!Array.isArray(list) || list.length === 0) return;
        if (configRef.current.code !== code) return;
        const cbs = attachOverlayCallbacks(chart);
        for (const item of list) {
          chart.createOverlay({
            name: item.name,
            groupId: USER_DRAWING_GROUP,
            paneId: item.paneId ?? 'candle_pane',
            lock: item.lock ?? false,
            visible: item.visible ?? true,
            mode: item.mode ?? 'normal',
            points: item.points,
            extendData: item.extendData,
            ...cbs,
          });
        }
      } catch {
        // ignore drawing restore failure
      } finally {
        restoringDrawingsRef.current = false;
      }
    },
    [attachOverlayCallbacks]
  );

  // Apply horizontal barSpace & right offset for the active period:
  // - 'time': auto-fit full A-share trading day (09:30–15:00, 241 bars, no trailing blank in normal mode)
  // - K-line periods: keep user's zoom if previously zoomed on this period; otherwise apply sensible default bar count
  const applyViewportForPeriod = useCallback(
    (chart: Chart, period: ChartPeriod, loadedCount: number): boolean => {
      const mainSize = chart.getSize('candle_pane', 'main');
      const mainWidth =
        mainSize && mainSize.width > 0
          ? mainSize.width
          : Math.max(0, (containerRef.current?.clientWidth ?? 0) - 64);
      if (mainWidth <= 0) return false;

      if (period === 'time') {
        const isCappedSession = Boolean(endParamRef.current);
        const totalSlots = isCappedSession
          ? Math.max(TIME_SHARING_TOTAL_BARS, loadedCount)
          : Math.max(1, loadedCount || TIME_SHARING_TOTAL_BARS);
        const barSpace = Math.max(0.5, Math.min(50, mainWidth / totalSlots));
        const remainingSlots = isCappedSession
          ? Math.max(0, totalSlots - Math.max(1, loadedCount))
          : 0;
        chart.setBarSpace(barSpace);
        chart.setOffsetRightDistance(remainingSlots * barSpace);
        return true;
      }

      const savedSpace = userZoomByPeriodRef.current[period];
      if (typeof savedSpace === 'number' && savedSpace > 0) {
        chart.setBarSpace(savedSpace);
        chart.setOffsetRightDistance(DEFAULT_OFFSET_RIGHT_PX);
        return true;
      }

      const target = DEFAULT_VISIBLE_BARS[period];
      const effectiveBars =
        loadedCount > 0 ? Math.min(target, Math.max(24, loadedCount)) : target;
      const usableWidth = Math.max(120, mainWidth - DEFAULT_OFFSET_RIGHT_PX);
      const barSpace = Math.max(1.5, Math.min(24, usableWidth / effectiveBars));
      chart.setBarSpace(barSpace);
      chart.setOffsetRightDistance(DEFAULT_OFFSET_RIGHT_PX);
      return true;
    },
    []
  );

  // Initialize KLineChart v10 instance once
  useEffect(() => {
    ensureChartExtensionsRegistered();
    const el = containerRef.current;
    if (!el) return;

    const chart = init(el, {
      locale: 'zh-CN',
      timezone: 'Asia/Shanghai',
      layout: {
        barSpaceLimit: {
          min: 0.5,
          max: 50,
        },
      },
      styles: buildChartStyles({
        theme,
        upColorMode: upColor,
        candleType: configRef.current.candleType,
        isTimeSharing: configRef.current.period === 'time',
      }),
    });
    if (!chart) return;
    chartRef.current = chart;

    const candleYAxisCreateRange = ({ defaultRange }: { defaultRange: AxisRange }) => {
      if (configRef.current.period === 'time' && timeSharingExtRef.current) {
        return computeTimeSharingYAxisRange(defaultRange, timeSharingExtRef.current);
      }
      return defaultRange;
    };

    chart.overrideYAxis({
      paneId: 'candle_pane',
      createRange: candleYAxisCreateRange,
    });
    chart.setOffsetRightDistance(DEFAULT_OFFSET_RIGHT_PX);

    // Configure v10 DataLoader
    chart.setDataLoader({
      getBars: async (params) => {
        const cfg = configRef.current;
        const capEnd = endParamRef.current;
        const backendPeriod = chartPeriodToBackend(cfg.period);
        const mySeq = params.type === 'init' ? ++loadSeqRef.current : loadSeqRef.current;

        if (params.type === 'init') {
          setLoading(true);
          setError(null);
        }

        try {
          let reqEnd = capEnd;
          let limit = cfg.period === 'time' ? 250 : 500;

          if (params.type === 'forward') {
            if (cfg.period === 'time' || params.timestamp === null) {
              params.callback([], { forward: false, backward: false });
              return;
            }
            reqEnd = computePrevEndParam(params.timestamp, backendPeriod);
            limit = 300;
          }

          const resp = await backend.getBars({
            code: cfg.code,
            period: backendPeriod,
            end: reqEnd,
            limit,
            adjust: cfg.adjust,
          });

          // Discard stale response if symbol/period changed
          if (mySeq !== loadSeqRef.current) {
            params.callback([], { forward: false, backward: false });
            return;
          }

          let bars = resp.bars;
          // Hard client-side guard against future leakage when capEnd is set
          if (capEnd) {
            const maxMs = parseEndParamToMs(capEnd);
            bars = bars.filter((b) => b.t <= maxMs);
          }

          if (params.type === 'forward' && params.timestamp !== null) {
            bars = bars.filter((b) => b.t < params.timestamp!);
          }

          // For daily context chart with an intraday forming bar, never allow EOD bar on forming date;
          // append the cursor-derived forming bar and align historical qfq scale on ex-dividend days.
          if (params.type === 'init' && cfg.period === '1d' && formingBarRef.current) {
            const safeForming = sanitizeFormingBar(formingBarRef.current);
            const formingDate = msToShanghaiDate(safeForming.t);
            bars = bars.filter((b) => msToShanghaiDate(b.t) < formingDate);
            if (bars.length > 0 && safeForming.preClose && safeForming.preClose > 0) {
              const lastHist = bars[bars.length - 1];
              if (
                lastHist.close > 0 &&
                Math.abs(safeForming.preClose - lastHist.close) / lastHist.close > 0.005
              ) {
                const mult = safeForming.preClose / lastHist.close;
                bars = bars.map((b) => ({
                  ...b,
                  open: Math.round(b.open * mult * 100) / 100,
                  high: Math.round(b.high * mult * 100) / 100,
                  low: Math.round(b.low * mult * 100) / 100,
                  close: Math.round(b.close * mult * 100) / 100,
                  preClose: b.preClose ? Math.round(b.preClose * mult * 100) / 100 : undefined,
                }));
              }
            }
            bars = [...bars, safeForming];
          }

          // For 'time' (日内分时), keep only bars from the active trading day
          let tsExt: TimeSharingExtendData | null = null;
          if (cfg.period === 'time' && bars.length > 0) {
            const activeDate = msToShanghaiDate(bars[bars.length - 1].t);
            bars = bars.filter((b) => msToShanghaiDate(b.t) === activeDate);
            try {
              const di = await backend.getDayInfo(cfg.code, activeDate);
              tsExt = {
                preClose: di.preClose,
                limitUp: di.limitUp,
                limitDown: di.limitDown,
                theme: themeRef.current,
                upColor: upColorRef.current,
              };
            } catch {
              const firstOpen = bars[0].open;
              tsExt = {
                preClose: firstOpen,
                limitUp: Math.round(firstOpen * 110) / 100,
                limitDown: Math.round(firstOpen * 90) / 100,
                theme: themeRef.current,
                upColor: upColorRef.current,
              };
            }
          }
          timeSharingExtRef.current = tsExt;

          const klineBars = bars.map(barToKLine);
          const canLoadMore =
            cfg.period === 'time'
              ? false
              : resp.hasMore && (params.type === 'init' || klineBars.length > 0);

          params.callback(klineBars, { forward: canLoadMore, backward: false });

          if (params.type === 'init') {
            setResolvedName(resp.name);
            const last = bars.length > 0 ? bars[bars.length - 1] : null;
            const prev = bars.length > 1 ? bars[bars.length - 2] : null;
            if (cfg.period === 'time' && klineBars.length > 0) {
              setHudBar(buildCumulativeTimeHudBar(klineBars, klineBars.length - 1, tsExt?.preClose));
            } else {
              setHudBar(last);
            }
            setPrevCloseForHud(
              tsExt?.preClose ?? last?.preClose ?? prev?.close ?? null
            );

            // Update TIMESHARING_LINES extendData & force Y-axis rebuild with time-sharing range
            if (cfg.period === 'time' && tsExt) {
              chart.overrideIndicator({
                name: 'TIMESHARING_LINES',
                paneId: 'candle_pane',
                extendData: tsExt,
              });
            }
            chart.overrideYAxis({
              paneId: 'candle_pane',
              createRange: candleYAxisCreateRange,
            });

            if (cfg.period === 'time') {
              timeZoomedByUserRef.current = false;
            }
            appliedInitialViewportRef.current = applyViewportForPeriod(
              chart,
              cfg.period,
              klineBars.length
            );
            if (!appliedInitialViewportRef.current) {
              window.requestAnimationFrame(() => {
                if (chartRef.current === chart && mySeq === loadSeqRef.current) {
                  appliedInitialViewportRef.current = applyViewportForPeriod(
                    chart,
                    cfg.period,
                    klineBars.length
                  );
                }
              });
            }

            onDataLoadedRef.current?.({
              code: resp.code,
              name: resp.name,
              lastBar: last,
              allBars: bars,
            });
            void restoreDrawings(cfg.code);
          }
        } catch (err) {
          if (mySeq === loadSeqRef.current) {
            setError(err instanceof Error ? err.message : '加载 K 线数据失败');
          }
          params.callback([], { forward: false, backward: false });
        } finally {
          if (params.type === 'init' && mySeq === loadSeqRef.current) {
            setLoading(false);
          }
        }
      },
      subscribeBar: ({ callback }) => {
        streamCbRef.current = callback;
      },
      unsubscribeBar: () => {
        streamCbRef.current = null;
      },
    });

    // Track user zoom per period so subsequent loads / period switches respect user preference
    chart.subscribeAction('onZoom', () => {
      const p = configRef.current.period;
      const barSpace = chart.getBarSpace().bar;
      if (p === 'time') {
        timeZoomedByUserRef.current = true;
      } else if (barSpace > 0) {
        userZoomByPeriodRef.current[p] = barSpace;
      }
    });

    // Crosshair move -> live OHLCV HUD
    chart.subscribeAction('onCrosshairChange', (raw) => {
      const ch = raw as Crosshair | undefined;
      const list = chart.getDataList();
      const isTime = configRef.current.period === 'time';
      if (ch && ch.kLineData) {
        hoveringRef.current = true;
        const b = klineToBar(ch.kLineData);
        const idx = ch.dataIndex ?? -1;
        if (isTime && idx >= 0 && list.length > 0) {
          setHudBar(buildCumulativeTimeHudBar(list, idx, timeSharingExtRef.current?.preClose));
        } else {
          setHudBar(b);
        }
        const prev = idx > 0 ? list[idx - 1] : null;
        setPrevCloseForHud(
          timeSharingExtRef.current?.preClose ?? b.preClose ?? prev?.close ?? null
        );
        onHoverBarRef.current?.(b);
      } else {
        hoveringRef.current = false;
        const last = list.length > 0 ? klineToBar(list[list.length - 1]) : null;
        const prev = list.length > 1 ? list[list.length - 2] : null;
        if (isTime && list.length > 0) {
          setHudBar(
            buildCumulativeTimeHudBar(list, list.length - 1, timeSharingExtRef.current?.preClose)
          );
        } else {
          setHudBar(last);
        }
        setPrevCloseForHud(
          timeSharingExtRef.current?.preClose ?? last?.preClose ?? prev?.close ?? null
        );
        onHoverBarRef.current?.(null);
      }
    });

    // Candle bar click -> pick Bar Replay start point
    chart.subscribeAction('onCandleBarClick', (raw) => {
      if (!pickingRef.current) return;
      const payload = raw as { data?: KLineData } | undefined;
      if (payload?.data) {
        onPickRef.current?.(klineToBar(payload.data));
      }
    });

    const ro = new ResizeObserver(() => {
      chart.resize();
      const p = configRef.current.period;
      const len = chart.getDataList().length;
      if (len > 0) {
        if (p === 'time' && !timeZoomedByUserRef.current) {
          applyViewportForPeriod(chart, 'time', len);
        } else if (p !== 'time' && !appliedInitialViewportRef.current) {
          appliedInitialViewportRef.current = applyViewportForPeriod(chart, p, len);
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      streamCbRef.current = null;
      dispose(el);
      chartRef.current = null;
    };
  }, [applyViewportForPeriod, restoreDrawings]);

  // Register imperative handle for parent (screenshot, drawing controls, stream push)
  useEffect(() => {
    if (!registerHandle) return;
    const handle: ChartPaneHandle = {
      getScreenshotUrl: () => {
        const chart = chartRef.current;
        if (!chart) return null;
        const bg = getChartPalette(theme, upColor).canvasBg;
        return chart.getConvertPictureUrl(true, 'png', bg);
      },
      clearDrawings: () => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.removeOverlay({ groupId: USER_DRAWING_GROUP });
        void backend.drawingsSave(configRef.current.code, []).catch(() => {});
      },
      setDrawingsLock: (locked) => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.overrideOverlay({ groupId: USER_DRAWING_GROUP, lock: locked });
        persistDrawings();
      },
      setDrawingsVisible: (visible) => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.overrideOverlay({ groupId: USER_DRAWING_GROUP, visible });
        persistDrawings();
      },
      pushStreamBar: (bar) => {
        const cb = streamCbRef.current;
        const chart = chartRef.current;
        if (cb) {
          cb(barToKLine(bar));
        }
        if (chart) {
          const list = chart.getDataList();
          if (configRef.current.period === 'time') {
            if (!timeZoomedByUserRef.current) {
              applyViewportForPeriod(chart, 'time', list.length);
            }
            if (!hoveringRef.current && list.length > 0) {
              setHudBar(
                buildCumulativeTimeHudBar(list, list.length - 1, timeSharingExtRef.current?.preClose)
              );
            }
          } else if (!hoveringRef.current) {
            setHudBar(bar);
          }
          const prev = list.length > 1 ? list[list.length - 2] : null;
          setPrevCloseForHud(
            timeSharingExtRef.current?.preClose ?? bar.preClose ?? prev?.close ?? null
          );
        } else {
          setHudBar(bar);
        }
      },
    };
    registerHandle(config.id, handle);
    return () => registerHandle(config.id, null);
  }, [config.id, theme, registerHandle, persistDrawings, applyViewportForPeriod]);

  // Update styles whenever theme, upColor, candleType, or period ('time' vs candle) changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(
      buildChartStyles({
        theme,
        upColorMode: upColor,
        candleType: config.candleType,
        isTimeSharing: config.period === 'time',
      })
    );
    if (config.period === 'time' && timeSharingExtRef.current) {
      timeSharingExtRef.current = {
        ...timeSharingExtRef.current,
        theme,
        upColor,
      };
      chart.overrideIndicator({
        name: 'TIMESHARING_LINES',
        paneId: 'candle_pane',
        extendData: timeSharingExtRef.current,
      });
    }
  }, [theme, upColor, config.candleType, config.period]);

  // Update date formatter (Shanghai time + Blind Test T-n masking)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const isTime = config.period === 'time';
    const isIntraday = isIntradayPeriod(config.period);

    chart.setFormatter({
      formatDate: ({ timestamp, type }) => {
        const mask = blindMaskRef.current;
        if (mask?.enabled) {
          if (mask.mode === 'minute') {
            return msToShanghaiTime(timestamp);
          }
          const list = chart.getDataList();
          const idx = list.findIndex((d) => d.timestamp === timestamp);
          if (idx >= 0) {
            const anchorMs = parseEndParamToMs(mask.anchorDate);
            let anchorIdx = list.findIndex((d) => d.timestamp >= anchorMs - 24 * 3600 * 1000 && msToShanghaiDate(d.timestamp) === mask.anchorDate);
            if (anchorIdx < 0) anchorIdx = list.length - 1;
            const diff = idx - anchorIdx;
            if (diff === 0) return 'T0';
            return diff > 0 ? `T+${diff}` : `T${diff}`;
          }
          return 'T?';
        }

        if (isTime) return msToShanghaiTime(timestamp);
        if (isIntraday) {
          return type === 'xAxis'
            ? `${msToShanghaiDate(timestamp).slice(5)} ${msToShanghaiTime(timestamp)}`
            : msToShanghaiDateTime(timestamp);
        }
        return msToShanghaiDate(timestamp);
      },
    });
  }, [config.period, blindMask]);

  // Sync symbol, period, adjust, and explicit reload triggers
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    setResolvedName(config.name);
    const curSym = chart.getSymbol();
    const curPer = chart.getPeriod();
    const nextPer = toKLinePeriod(config.period);
    const symChanged = !curSym || curSym.ticker !== config.code;
    const perChanged = !curPer || curPer.type !== nextPer.type || curPer.span !== nextPer.span;

    if (symChanged) {
      chart.setSymbol({
        ticker: config.code,
        pricePrecision: 2,
        volumePrecision: 0,
      });
    }
    if (perChanged) {
      chart.setPeriod(nextPer);
    }
    if (!symChanged && !perChanged) {
      chart.resetData();
    }
  }, [config.code, config.period, config.adjust, reloadNonce]);

  // Live-update intraday forming bar on daily context pane without full reset
  useEffect(() => {
    if (config.period !== '1d' || !formingBar) return;
    const chart = chartRef.current;
    const cb = streamCbRef.current;
    if (!chart || !cb) return;
    const list = chart.getDataList();
    if (list.length === 0) return;
    const safeForming = sanitizeFormingBar(formingBar);
    cb(barToKLine(safeForming));
    if (!hoveringRef.current) {
      setHudBar(safeForming);
      const updated = chart.getDataList();
      const prev = updated.length > 1 ? updated[updated.length - 2] : null;
      setPrevCloseForHud(safeForming.preClose ?? prev?.close ?? null);
    }
  }, [config.period, formingBar]);

  // Sync Main & Sub Indicators + Custom Indicators (LIMIT_UP_MARK, TIMESHARING_LINES, REPLAY_TRADES)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const isTime = config.period === 'time';

    // 1. Main pane indicators
    const existingMain = chart.getIndicators({ paneId: 'candle_pane' });
    const wantedMain = new Map<string, number[]>();
    if (!isTime) {
      for (const ind of config.mainIndicators) {
        wantedMain.set(ind.name, ind.calcParams);
      }
      if (config.showLimitUpMark) {
        wantedMain.set('LIMIT_UP_MARK', []);
      }
    } else {
      wantedMain.set('TIMESHARING_LINES', []);
    }
    if (tradeMarks.length > 0) {
      wantedMain.set('REPLAY_TRADES', []);
    }

    // Remove unwanted main indicators
    for (const ex of existingMain) {
      if (!wantedMain.has(ex.name)) {
        chart.removeIndicator({ paneId: 'candle_pane', name: ex.name });
      }
    }
    // Add or update wanted main indicators
    for (const [name, calcParams] of wantedMain.entries()) {
      const has = existingMain.some((e) => e.name === name);
      const extendData =
        name === 'TIMESHARING_LINES'
          ? timeSharingExtRef.current
          : name === 'REPLAY_TRADES'
          ? tradeMarks
          : undefined;
      if (!has) {
        chart.createIndicator(
          {
            name,
            paneId: 'candle_pane',
            calcParams: calcParams.length > 0 ? calcParams : undefined,
            extendData,
          },
          true
        );
      } else {
        chart.overrideIndicator({
          name,
          paneId: 'candle_pane',
          calcParams: calcParams.length > 0 ? calcParams : undefined,
          extendData,
        });
      }
    }

    // 2. Sub-pane indicators
    const wantedSubs = isTime
      ? [{ name: 'VOL', isMain: false, calcParams: [5, 10, 20] }]
      : config.subIndicators;
    const wantedSubNames = new Set(wantedSubs.map((s) => s.name));

    for (const [name, paneId] of Array.from(subPaneIdsRef.current.entries())) {
      if (!wantedSubNames.has(name)) {
        chart.removeIndicator({ paneId, name });
        subPaneIdsRef.current.delete(name);
      }
    }

    for (const sub of wantedSubs) {
      const existingPaneId = subPaneIdsRef.current.get(sub.name);
      if (!existingPaneId) {
        const newPaneId = `sub_${sub.name}_${config.id}`;
        const created = chart.createIndicator(
          {
            name: sub.name,
            paneId: newPaneId,
            calcParams: sub.calcParams,
          },
          false
        );
        if (created) {
          subPaneIdsRef.current.set(sub.name, newPaneId);
          chart.setPaneOptions({ id: newPaneId, height: 96, minHeight: 58 });
        }
      } else {
        chart.overrideIndicator({
          name: sub.name,
          paneId: existingPaneId,
          calcParams: sub.calcParams,
        });
      }
    }
  }, [
    config.id,
    config.period,
    config.mainIndicators,
    config.subIndicators,
    config.showLimitUpMark,
    tradeMarks,
  ]);

  // Activate drawing tool on the active pane
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isActive) return;
    if (drawingTool === 'cursor') {
      setTextDraftOpen(false);
      // Cancel any unfinished in-progress drawing overlay
      const inProgress = chart
        .getOverlays({ groupId: USER_DRAWING_GROUP })
        .filter((o) => o.currentStep !== -1);
      for (const o of inProgress) {
        chart.removeOverlay({ id: o.id });
      }
      return;
    }
    if (drawingTool === 'textAnnotation') {
      setTextDraftValue('');
      setTextDraftOpen(true);
      return;
    }
    setTextDraftOpen(false);
    const cbs = attachOverlayCallbacks(chart, {
      onDone: () => onDrawEndPropRef.current(),
    });
    chart.createOverlay({
      name: drawingTool,
      groupId: USER_DRAWING_GROUP,
      paneId: 'candle_pane',
      mode: magnet ? 'weak_magnet' : 'normal',
      lock: drawingsLocked,
      visible: !drawingsHidden,
      ...cbs,
    });
  }, [drawingTool, isActive, magnet, drawingsLocked, drawingsHidden, attachOverlayCallbacks]);

  const placeTextAnnotation = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const text = textDraftValue.trim() || '关键位';
    setTextDraftOpen(false);
    const cbs = attachOverlayCallbacks(chart, {
      onDone: () => onDrawEndPropRef.current(),
    });
    chart.createOverlay({
      name: 'textAnnotation',
      groupId: USER_DRAWING_GROUP,
      paneId: 'candle_pane',
      mode: magnet ? 'weak_magnet' : 'normal',
      lock: drawingsLocked,
      visible: !drawingsHidden,
      extendData: text,
      ...cbs,
    });
  };

  // Fallback click handler for Replay Picking Mode (clicks in empty vertical space of a bar)
  const handlePaneClick = (e: MouseEvent) => {
    onActivate();
    if (!pickingReplayStart || !chartRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const converted = chartRef.current.convertFromPixel([{ x, y }], { paneId: 'candle_pane' });
    const pt = Array.isArray(converted) ? converted[0] : converted;
    const list = chartRef.current.getDataList();
    if (pt && typeof pt.dataIndex === 'number' && pt.dataIndex >= 0 && pt.dataIndex < list.length) {
      onPickReplayBar?.(klineToBar(list[pt.dataIndex]));
    }
  };

  // Compute HUD percentage change
  const hudPct =
    hudBar && prevCloseForHud && prevCloseForHud > 0
      ? ((hudBar.close - prevCloseForHud) / prevCloseForHud) * 100
      : hudBar && hudBar.open > 0
      ? ((hudBar.close - hudBar.open) / hudBar.open) * 100
      : null;

  const isBlindHidden = Boolean(blindMask?.enabled);
  const periodLabel =
    config.period === 'time'
      ? '分时'
      : config.period === '1d'
      ? '日线'
      : config.period === '1w'
      ? '周线'
      : config.period === '1M'
      ? '月线'
      : config.period;

  return (
    <div
      class={`chart-pane ${isActive ? 'active-pane' : ''} ${
        pickingReplayStart ? 'picking-mode' : ''
      }`}
      onClick={handlePaneClick}
    >
      <TopProgressBar active={loading} />

      {/* Clean TradingView-style OHLCV Info Bar */}
      <div class="chart-hud" data-testid={`chart-hud-${config.id}`}>
        <span class="hud-identity">
          {isBlindHidden ? (
            <>
              <span class="hud-name">盲测标的</span>
              <span class="hud-code">******</span>
            </>
          ) : (
            <>
              <span class="hud-name">{resolvedName}</span>
              <span class="hud-code">{config.code}</span>
            </>
          )}
          <span class="hud-pill">{periodLabel}</span>
          <span class="hud-pill">{ADJUST_LABELS[config.adjust]}</span>
          {formingCursorLabel && formingBar && hudBar?.t === formingBar.t && (
            <span class="badge badge-warn num" data-testid="forming-bar-badge">
              {formingCursorLabel}
            </span>
          )}
          {hudBar?.isLimitUp && !(formingBar && hudBar.t === formingBar.t) && (
            <span class="badge badge-up">
              {hudBar.board && hudBar.board >= 2 ? `${hudBar.board}连板` : '涨停'}
            </span>
          )}
        </span>

        {hudBar && (
          <>
            <span class="hud-sep" />
            <span class="hud-ohlc">
              {!isBlindHidden ? (
                <span class="hud-time">
                  {isIntradayPeriod(config.period)
                    ? msToShanghaiDateTime(hudBar.t)
                    : msToShanghaiDate(hudBar.t)}
                </span>
              ) : config.period === 'time' ? (
                <span class="hud-time">{msToShanghaiTime(hudBar.t)}</span>
              ) : null}
              <span class="hud-kv">
                开<b class={pctColorClass(hudPct)}>{formatPrice(hudBar.open)}</b>
              </span>
              <span class="hud-kv">
                高<b class={pctColorClass(hudPct)}>{formatPrice(hudBar.high)}</b>
              </span>
              <span class="hud-kv">
                低<b class={pctColorClass(hudPct)}>{formatPrice(hudBar.low)}</b>
              </span>
              <span class="hud-kv">
                收<b class={pctColorClass(hudPct)}>{formatPrice(hudBar.close)}</b>
              </span>
              <span class={`hud-kv ${pctColorClass(hudPct)}`}>
                <b class={pctColorClass(hudPct)}>{formatPct(hudPct)}</b>
              </span>
              <span class="hud-kv">
                量<b>{formatVolumeShares(hudBar.volume)}</b>
              </span>
              <span class="hud-kv">
                额<b>{formatAmount(hudBar.amount)}</b>
              </span>
              {hudBar.turnover !== undefined && !(formingBar && hudBar.t === formingBar.t) && (
                <span class="hud-kv">
                  换<b>{hudBar.turnover.toFixed(2)}%</b>
                </span>
              )}
            </span>
          </>
        )}
      </div>

      {/* Text Annotation Quick Input */}
      {textDraftOpen && (
        <div
          class="pane-float-banner accent"
          onClick={(e) => e.stopPropagation()}
        >
          <Type size={14} strokeWidth={1.8} class="text-accent" />
          <span>文字标注</span>
          <input
            type="text"
            class="input input-sm"
            style={{ width: '164px' }}
            placeholder="输入标注文字..."
            value={textDraftValue}
            autoFocus
            onInput={(e) => setTextDraftValue((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') placeTextAnnotation();
              if (e.key === 'Escape') {
                setTextDraftOpen(false);
                onDrawingFinished();
              }
            }}
          />
          <button type="button" class="btn btn-sm btn-primary" onClick={placeTextAnnotation}>
            放置
          </button>
          <button
            type="button"
            class="btn btn-sm"
            onClick={() => {
              setTextDraftOpen(false);
              onDrawingFinished();
            }}
          >
            取消
          </button>
        </div>
      )}

      {/* Replay Start Point Picking Banner */}
      {pickingReplayStart && (
        <div class="pane-float-banner warn" onClick={(e) => e.stopPropagation()}>
          <Scissors size={14} strokeWidth={1.8} class="text-warn" />
          <span>点击图表任意 K 线作为回放起点，或在下方控制条指定日期</span>
          {onCancelPicking && (
            <button
              type="button"
              class="btn btn-sm"
              onClick={onCancelPicking}
            >
              取消
            </button>
          )}
        </div>
      )}

      {error && (
        <div class="pane-error-badge">
          <AlertCircle size={14} strokeWidth={1.8} />
          <span>{error}</span>
        </div>
      )}

      <div ref={containerRef} class="chart-canvas-host" />
    </div>
  );
}
