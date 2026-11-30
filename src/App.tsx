import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CandleType } from 'klinecharts';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-preact';
import logoSvg from './assets/logo.svg';
import { backend } from './api/backend';
import type {
  AdjustMode,
  Bar,
  ChartPeriod,
  JournalAction,
  JournalEntry,
  JournalStats,
  MetaInfo,
  MistakeEntry,
  QuizMode,
  QuizPool,
  SentimentPhase,
  Settings,
  StockPlate,
  StockRole,
  SymbolItem,
  WatchlistItem,
} from './api/types';
import { BlindLaunchModal, BlindRevealModal } from './components/BlindTestModal';
import { BottomPanel } from './components/BottomPanel';
import { ChartPane, type ChartPaneHandle } from './components/ChartPane';
import { DrawingToolbar } from './components/DrawingToolbar';
import { FirstRunWizard } from './components/FirstRunWizard';
import { IndicatorModal } from './components/IndicatorModal';
import { JournalDetailModal } from './components/JournalDetailModal';
import { ManualJournalModal } from './components/ManualJournalModal';
import {
  isOnboardingDone,
  markOnboardingDone,
  ONBOARDING_STEPS,
  OnboardingTour,
} from './components/OnboardingTour';
import { ReplayBar, type JournalTagExtra } from './components/ReplayBar';
import { RightPanel } from './components/RightPanel';
import { SettingsModal } from './components/SettingsModal';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { TooltipHost } from './components/Tooltip';
import { TopToolbar } from './components/TopToolbar';
import { GuidePage } from './pages/GuidePage';
import { SentimentPage } from './pages/SentimentPage';
import { StatsPage, type StatsSubTab } from './pages/StatsPage';
import { TrainingPage, type TrainingStageKey } from './pages/TrainingPage';
import type {
  AppView,
  BlindSession,
  BottomTab,
  ChartPaneConfig,
  DrawingToolId,
  LayoutMode,
  ReplaySession,
  RightTab,
  ToastMessage,
} from './state/types';
import { DEFAULT_MAIN_INDICATORS, DEFAULT_SUB_INDICATORS } from './utils/chartSetup';
import {
  chartPeriodToBackend,
  getAShareMinuteTimes,
  isIntradayPeriod,
  msToShanghaiDate,
  msToShanghaiTime,
  parseEndParamToMs,
  shanghaiToMs,
  shiftCalendarDays,
} from './utils/format';
import { createInitialAccount, fillPendingOrderAtOpen, getAccountSummary } from './utils/simAccount';

function buildIntradaySlotsForPeriod(period: ChartPeriod): string[] {
  if (period === 'time' || period === '1m') return getAShareMinuteTimes();
  const span =
    period === '5m' ? 5 : period === '15m' ? 15 : period === '30m' ? 30 : 60;
  const slots: string[] = [];
  for (let m = 9 * 60 + 30 + span; m <= 11 * 60 + 30; m += span) {
    slots.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  for (let m = 13 * 60 + span; m <= 15 * 60; m += span) {
    slots.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return slots;
}

function buildHigherPeriodDays(days: string[], period: '1w' | '1M'): string[] {
  const map = new Map<string, string>();
  for (const d of days) {
    let key: string;
    if (period === '1M') {
      key = d.slice(0, 7);
    } else {
      const dt = new Date(`${d}T00:00:00Z`);
      const dow = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() - (dow - 1));
      key = dt.toISOString().slice(0, 10);
    }
    map.set(key, d);
  }
  return Array.from(map.values());
}

/** Synthesize today's intraday forming daily bar strictly from 1m bars <= cursorTime (never EOD) */
function buildFormingDailyBar(
  date: string,
  minuteBars: Bar[],
  preClose?: number
): Bar | null {
  const dayBars = minuteBars.filter((b) => msToShanghaiDate(b.t) === date);
  if (dayBars.length === 0) return null;
  let high = dayBars[0].high;
  let low = dayBars[0].low;
  let volume = 0;
  let amount = 0;
  for (const b of dayBars) {
    if (b.high > high) high = b.high;
    if (b.low < low) low = b.low;
    volume += b.volume;
    amount += b.amount;
  }
  return {
    t: shanghaiToMs(date, '15:00'),
    open: dayBars[0].open,
    high,
    low,
    close: dayBars[dayBars.length - 1].close,
    volume,
    amount,
    preClose,
    isLimitUp: false,
    board: 0,
  };
}

function mergeMinuteIntoFormingBar(
  prev: Bar | null | undefined,
  date: string,
  bar: Bar,
  preClose?: number
): Bar {
  const targetTs = shanghaiToMs(date, '15:00');
  const barDate = msToShanghaiDate(bar.t);
  if (!prev || barDate !== date || prev.t !== targetTs) {
    return {
      t: targetTs,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
      amount: bar.amount,
      preClose: preClose ?? prev?.preClose,
      isLimitUp: false,
      board: 0,
    };
  }
  return {
    ...prev,
    high: Math.max(prev.high, bar.high),
    low: Math.min(prev.low, bar.low),
    close: bar.close,
    volume: prev.volume + bar.volume,
    amount: prev.amount + bar.amount,
    isLimitUp: false,
    board: 0,
  };
}

function createDefaultPanes(): ChartPaneConfig[] {
  const presets: Array<{ id: string; code: string; name: string; period: ChartPeriod }> = [
    { id: 'pane-0', code: '601127.SH', name: '赛力斯', period: '1d' },
    { id: 'pane-1', code: '300750.SZ', name: '宁德时代', period: '5m' },
    { id: 'pane-2', code: '300059.SZ', name: '东方财富', period: '1d' },
    { id: 'pane-3', code: '688981.SH', name: '中芯国际', period: '15m' },
  ];
  return presets.map((p) => ({
    ...p,
    adjust: 'qfq',
    candleType: 'candle_solid',
    showLimitUpMark: true,
    mainIndicators: DEFAULT_MAIN_INDICATORS.map((x) => ({ ...x, calcParams: [...x.calcParams] })),
    subIndicators: DEFAULT_SUB_INDICATORS.map((x) => ({ ...x, calcParams: [...x.calcParams] })),
  }));
}

export default function App() {
  // Boot & Settings
  const [booting, setBooting] = useState(true);
  const [settings, setSettings] = useState<Settings>({
    dataDir: null,
    theme: 'dark',
    upColor: 'red',
    coach: { enabled: false, baseUrl: '', model: '' },
  });
  const [meta, setMeta] = useState<MetaInfo | null>(null);
  const [forceWizard, setForceWizard] = useState(false);

  // Navigation & Layout
  const [view, setView] = useState<AppView>('chart');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('1');
  const [panes, setPanes] = useState<ChartPaneConfig[]>(createDefaultPanes);
  const [activePaneId, setActivePaneId] = useState<string>('pane-0');
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>('watchlist');
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomTab>('journal');
  const [bottomHeight, setBottomHeight] = useState(206);

  // Drawing rail state
  const [drawingTool, setDrawingTool] = useState<DrawingToolId>('cursor');
  const [magnet, setMagnet] = useState(true);
  const [drawingsLocked, setDrawingsLocked] = useState(false);
  const [drawingsHidden, setDrawingsHidden] = useState(false);

  // Chart data tracking & handles
  const paneHandlesRef = useRef<Map<string, ChartPaneHandle>>(new Map());
  const [paneReloadNonce, setPaneReloadNonce] = useState<Record<string, number>>({});
  const [latestBarDateByPane, setLatestBarDateByPane] = useState<Record<string, string>>({});
  const [prevTradingDayCache, setPrevTradingDayCache] = useState<Record<string, string>>({});

  // Watchlist & Journal
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [journalStats, setJournalStats] = useState<JournalStats | null>(null);
  const [journalLoading, setJournalLoading] = useState(false);
  const [selectedJournalEntry, setSelectedJournalEntry] = useState<JournalEntry | null>(null);

  // Modals
  const [searchModal, setSearchModal] = useState<{
    open: boolean;
    initialQuery: string;
    mode: 'switch' | 'watchlist';
  }>({ open: false, initialQuery: '', mode: 'switch' });
  const [indicatorModalOpen, setIndicatorModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [manualJournalOpen, setManualJournalOpen] = useState(false);
  const [manualJournalInitialRole, setManualJournalInitialRole] = useState<StockRole | undefined>(undefined);
  const [sentimentFocusDate, setSentimentFocusDate] = useState<string | null>(null);
  const [trainingFocusStage, setTrainingFocusStage] = useState<TrainingStageKey | null>(null);
  const [statsFocusSubTab, setStatsFocusSubTab] = useState<StatsSubTab | null>(null);
  const [coachHasKey, setCoachHasKey] = useState(false);
  const [dueMistakeCount, setDueMistakeCount] = useState(0);
  const [mistakeRefreshNonce, setMistakeRefreshNonce] = useState(0);
  const [coachHistoryRefreshNonce, setCoachHistoryRefreshNonce] = useState(0);
  const [blindStockPlates, setBlindStockPlates] = useState<StockPlate[]>([]);
  const [blindStockReason, setBlindStockReason] = useState<string | null>(null);
  const [blindLaunchOpen, setBlindLaunchOpen] = useState(false);
  const [blindLaunchLoading, setBlindLaunchLoading] = useState(false);
  const [blindRevealOpen, setBlindRevealOpen] = useState(false);

  // Interactive Onboarding Tour
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const tourAutoCheckedRef = useRef(false);
  const [lastBlindOpts, setLastBlindOpts] = useState<{
    mode: QuizMode;
    pool: QuizPool;
    start?: string;
    end?: string;
    maxSteps: number;
    tags?: string[];
    hideThemes?: boolean;
  }>({ mode: 'daily', pool: 'all', maxSteps: 20, hideThemes: false });

  // Bar Replay & Blind Test sessions
  const [replay, setReplay] = useState<ReplaySession | null>(null);
  const [replayFormingBar, setReplayFormingBar] = useState<Bar | null>(null);
  const [blind, setBlind] = useState<BlindSession | null>(null);
  const [blindConfidence, setBlindConfidence] = useState<number>(3);
  const [blindPhase, setBlindPhase] = useState<SentimentPhase | undefined>(undefined);
  const [blindRole, setBlindRole] = useState<StockRole | undefined>(undefined);
  const steppingRef = useRef(false);
  const replaySwitchSeqRef = useRef(0);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pushToast = useCallback((text: string, type: ToastMessage['type'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const activePane = useMemo(
    () => panes.find((p) => p.id === activePaneId) ?? panes[0],
    [panes, activePaneId]
  );

  const visiblePanes = useMemo(() => {
    if (replay || blind) return [activePane];
    const count = layoutMode === '1' ? 1 : layoutMode === '2' ? 2 : 4;
    return panes.slice(0, count);
  }, [panes, layoutMode, replay, blind, activePane]);

  const bumpPaneReload = useCallback((paneId: string) => {
    setPaneReloadNonce((prev) => ({ ...prev, [paneId]: (prev[paneId] ?? 0) + 1 }));
  }, []);

  const updateActivePane = useCallback(
    (patch: Partial<ChartPaneConfig>) => {
      setPanes((prev) =>
        prev.map((p) => (p.id === activePaneId ? { ...p, ...patch } : p))
      );
    },
    [activePaneId]
  );

  // Apply theme to HTML root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);

  const loadWorkspaceData = useCallback(async () => {
    setJournalLoading(true);
    try {
      const [m, wl, jl, js, dueM, hasKey] = await Promise.all([
        backend.getMeta(),
        backend.watchlistGet().catch(() => [] as WatchlistItem[]),
        backend.journalList(5000).catch(() => [] as JournalEntry[]),
        backend.journalStats().catch(() => null),
        backend.mistakesList(true).catch(() => [] as MistakeEntry[]),
        backend.coachHasKey().catch(() => false),
      ]);
      setMeta(m);
      setWatchlist(wl);
      setJournalEntries(jl);
      setJournalStats(js);
      setDueMistakeCount(dueM.length);
      setCoachHasKey(hasKey);
      // Sync initial pane-0 to first watchlist item if available
      if (wl.length > 0) {
        setPanes((prev) =>
          prev.map((p, idx) =>
            wl[idx] ? { ...p, code: wl[idx].code, name: wl[idx].name } : p
          )
        );
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载基础数据失败', 'error');
    } finally {
      setJournalLoading(false);
    }
  }, [pushToast]);

  const refreshJournal = useCallback(async () => {
    setJournalLoading(true);
    try {
      const [jl, js, dueM] = await Promise.all([
        backend.journalList(5000),
        backend.journalStats(),
        backend.mistakesList(true).catch(() => [] as MistakeEntry[]),
      ]);
      setJournalEntries(jl);
      setJournalStats(js);
      setDueMistakeCount(dueM.length);
      setMistakeRefreshNonce((n) => n + 1);
    } catch {
      // ignore
    } finally {
      setJournalLoading(false);
    }
  }, []);

  // Boot app: check settings -> wizard or main desktop
  useEffect(() => {
    let alive = true;
    backend
      .getSettings()
      .then(async (s) => {
        if (!alive) return;
        setSettings(s);
        if (s.dataDir) {
          await loadWorkspaceData();
        }
      })
      .catch((err) => {
        if (alive) pushToast(err instanceof Error ? err.message : '初始化设置失败', 'error');
      })
      .finally(() => {
        if (alive) setBooting(false);
      });
    return () => {
      alive = false;
    };
  }, [loadWorkspaceData, pushToast]);

  // Auto-launch interactive onboarding tour on first entry to main workspace (after dataDir setup)
  useEffect(() => {
    if (booting || !settings.dataDir || forceWizard) return;
    if (tourAutoCheckedRef.current) return;
    if (isOnboardingDone()) {
      tourAutoCheckedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      if (tourAutoCheckedRef.current) return;
      tourAutoCheckedRef.current = true;
      setView('chart');
      setRightOpen(true);
      setTourStep(0);
      setTourOpen(true);
    }, 360);
    return () => window.clearTimeout(timer);
  }, [booting, settings.dataDir, forceWizard]);

  const handleStartTour = useCallback(() => {
    setSettingsModalOpen(false);
    setSearchModal((s) => ({ ...s, open: false }));
    setIndicatorModalOpen(false);
    setBlindLaunchOpen(false);
    setBlindRevealOpen(false);
    setManualJournalOpen(false);
    setSelectedJournalEntry(null);
    setView('chart');
    setRightOpen(true);
    setTourStep(0);
    setTourOpen(true);
  }, []);

  const handleChangeTourStep = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, next));
    if (ONBOARDING_STEPS[clamped]?.requiresRightPanel) {
      setRightOpen(true);
    }
    setTourStep(clamped);
  }, []);

  const handleCompleteTour = useCallback(() => {
    markOnboardingDone();
    setTourOpen(false);
  }, []);

  // Register imperative pane handles
  const registerPaneHandle = useCallback((paneId: string, handle: ChartPaneHandle | null) => {
    if (handle) paneHandlesRef.current.set(paneId, handle);
    else paneHandlesRef.current.delete(paneId);
  }, []);

  // Compute cursorDate & sentimentDate strictly honoring Replay / Blind rules
  const cursorDate = useMemo(() => {
    if (blind) return blind.cursorDate;
    if (replay && replay.phase === 'active') return replay.cursorDate;
    return latestBarDateByPane[activePane.id] ?? meta?.dailyRange[1] ?? '';
  }, [blind, replay, latestBarDateByPane, activePane.id, meta]);

  const isIntradaySentimentPrev = useMemo(() => {
    if (blind) return blind.mode === 'minute';
    if (replay && replay.phase === 'active') return isIntradayPeriod(replay.period);
    return false;
  }, [blind, replay]);

  // Resolve previous trading day strictly < cursorDate whenever needed
  useEffect(() => {
    if (!isIntradaySentimentPrev || !cursorDate || prevTradingDayCache[cursorDate]) return;
    let alive = true;
    backend
      .getTradingDays(shiftCalendarDays(cursorDate, -25), cursorDate)
      .then((days) => {
        if (!alive) return;
        const before = days.filter((d) => d < cursorDate);
        const prev = before.length > 0 ? before[before.length - 1] : shiftCalendarDays(cursorDate, -1);
        setPrevTradingDayCache((c) => ({ ...c, [cursorDate]: prev }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isIntradaySentimentPrev, cursorDate, prevTradingDayCache]);

  const sentimentDate = isIntradaySentimentPrev
    ? prevTradingDayCache[cursorDate] ?? shiftCalendarDays(cursorDate || '2025-01-02', -1)
    : cursorDate;

  const cursorTime = blind
    ? blind.cursorTime
    : replay && replay.phase === 'active'
    ? replay.cursorTime
    : undefined;

  const cursorClock = cursorTime ?? '15:00';
  const asOf = (blind || replay?.phase === 'active') && cursorDate
    ? `${cursorDate} ${cursorClock.length === 5 ? `${cursorClock}:00` : cursorClock}`
    : undefined;

  const isCursorUnclosed = Boolean(
    (replay?.phase === 'active' &&
      isIntradayPeriod(replay.period) &&
      (replay.cursorTime ?? '15:00') < '15:00') ||
      (blind &&
        blind.mode === 'minute' &&
        (!blind.revealed || (blind.cursorTime ?? '15:00') < '15:00'))
  );

  const isBlindHidden = Boolean(blind && !blind.revealed);
  const coachReady = Boolean(settings.coach?.enabled && coachHasKey);

  // Never leak the active unrevealed blind session's stock/date/outcomes via BottomPanel or StatsPage
  const visibleJournalEntries = useMemo(() => {
    if (!isBlindHidden || !blind) return journalEntries;
    const hiddenMistakeId = blind.mistakeReview?.entryId;
    return journalEntries.filter(
      (e) =>
        (!e.quizId || e.quizId !== blind.quizId) &&
        (hiddenMistakeId === undefined || e.id !== hiddenMistakeId)
    );
  }, [journalEntries, isBlindHidden, blind]);

  // Resolve blind-tested stock's themes (plates.name only before reveal; hidden if hideThemes=true; full reasons on reveal)
  useEffect(() => {
    if (!blind) {
      setBlindStockPlates([]);
      setBlindStockReason(null);
      return;
    }
    if (!blind.revealed && blind.hideThemes) {
      setBlindStockPlates([]);
      setBlindStockReason(null);
      return;
    }
    const targetDate = isCursorUnclosed ? sentimentDate : blind.cursorDate;
    if (!targetDate) return;
    let alive = true;
    setBlindStockPlates([]);
    setBlindStockReason(null);
    backend
      .getLadder(targetDate, blind.revealed, asOf)
      .then((list) => {
        if (!alive) return;
        const match = list.find((s) => s.code === blind.code);
        if (!match) {
          setBlindStockPlates([]);
          setBlindStockReason(null);
          return;
        }
        setBlindStockPlates(
          blind.revealed
            ? match.plates ?? []
            : (match.plates ?? []).map((p) => ({ name: p.name }))
        );
        setBlindStockReason(blind.revealed ? match.reason ?? null : null);
      })
      .catch(() => {
        if (alive) {
          setBlindStockPlates([]);
          setBlindStockReason(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [blind?.code, blind?.cursorDate, blind?.mode, blind?.revealed, blind?.hideThemes, sentimentDate, isCursorUnclosed, asOf]);

  // ========== Watchlist actions ==========
  const watchlistCodes = useMemo(() => new Set(watchlist.map((w) => w.code)), [watchlist]);

  const handleToggleWatchlistCode = useCallback(
    async (code: string, name?: string) => {
      const exists = watchlist.some((w) => w.code === code);
      const nextCodes = exists
        ? watchlist.filter((w) => w.code !== code).map((w) => w.code)
        : [code, ...watchlist.map((w) => w.code)];
      try {
        const updated = await backend.watchlistSet(nextCodes);
        setWatchlist(updated);
        pushToast(exists ? `已移出自选：${name ?? code}` : `已加入自选：${name ?? code}`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '更新自选失败', 'error');
      }
    },
    [watchlist, pushToast]
  );

  const handleSwitchSymbol = useCallback(
    (code: string, name?: string) => {
      if (isBlindHidden) return;
      if (replay) setReplay(null);
      if (blind) setBlind(null);
      updateActivePane({ code, name: name ?? code });
      setView('chart');
    },
    [isBlindHidden, replay, blind, updateActivePane]
  );

  // ========== Drawing Controls ==========
  const handleToggleLockDrawings = () => {
    const next = !drawingsLocked;
    setDrawingsLocked(next);
    paneHandlesRef.current.get(activePane.id)?.setDrawingsLock(next);
    pushToast(next ? '已锁定全部画线' : '已解锁全部画线');
  };

  const handleToggleHideDrawings = () => {
    const next = !drawingsHidden;
    setDrawingsHidden(next);
    paneHandlesRef.current.get(activePane.id)?.setDrawingsVisible(!next);
    pushToast(next ? '已隐藏画线' : '已显示画线');
  };

  const handleClearDrawings = () => {
    paneHandlesRef.current.get(activePane.id)?.clearDrawings();
    pushToast(`已清除 ${activePane.name} 的全部画线`);
  };

  const handleScreenshot = () => {
    const url = paneHandlesRef.current.get(activePane.id)?.getScreenshotUrl();
    if (!url) {
      pushToast('截图生成失败', 'error');
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = `kdojo_${isBlindHidden ? 'blind' : activePane.code}_${activePane.period}_${Date.now()}.png`;
    a.click();
    pushToast('图表截图已导出 PNG', 'success');
  };

  // ========== BAR REPLAY ENGINE ==========
  const resolvePrevTradingDay = useCallback(async (date: string): Promise<string> => {
    const days = await backend.getTradingDays(shiftCalendarDays(date, -25), date);
    const before = days.filter((d) => d < date);
    return before.length > 0 ? before[before.length - 1] : shiftCalendarDays(date, -1);
  }, []);

  const buildReplayTimeline = useCallback(
    async (
      period: ChartPeriod,
      startDate: string,
      startTime?: string,
      opts?: { floorToCursor?: boolean }
    ): Promise<ReplaySession['timeline']> => {
      const maxDate = meta?.dailyRange[1] ?? shiftCalendarDays(startDate, 365);
      const floorToCursor = Boolean(opts?.floorToCursor);

      if (period === 'time') {
        const times = getAShareMinuteTimes();
        let sIdx = 0;
        if (startTime) {
          if (floorToCursor) {
            for (let i = 0; i < times.length; i++) {
              if (times[i] <= startTime) sIdx = i;
              else break;
            }
          } else {
            const exact = times.indexOf(startTime);
            sIdx = exact >= 0 ? exact : 0;
          }
        }
        return times.slice(sIdx).map((t) => ({
          ms: shanghaiToMs(startDate, t),
          end: `${startDate} ${t}`,
          date: startDate,
          time: t,
          open: 0,
          close: 0,
        }));
      }

      if (period === '1d' || period === '1w' || period === '1M') {
        // Switching from mid-day intraday (< 15:00) to daily/weekly/monthly MUST NOT leak the unclosed current day
        const effectiveStart =
          floorToCursor && startTime && startTime < '15:00'
            ? await resolvePrevTradingDay(startDate)
            : startDate;
        const days = await backend.getTradingDays(effectiveStart, maxDate);
        if (days.length === 0) return [];

        if (period === '1d') {
          return days.map((d) => ({
            ms: shanghaiToMs(d, '15:00'),
            end: d,
            date: d,
            open: 0,
            close: 0,
          }));
        }

        // For 1w / 1M: keep timeline[0] anchored strictly at days[0] so switching mid-week/mid-month never leaks future days
        const hd = buildHigherPeriodDays(days, period);
        const anchorDay = days[0];
        const seq = hd.length > 0 && hd[0] > anchorDay ? [anchorDay, ...hd] : hd;
        return seq.map((d) => ({
          ms: shanghaiToMs(d, '15:00'),
          end: d,
          date: d,
          open: 0,
          close: 0,
        }));
      }

      // Intraday 1m / 5m / 15m / 30m / 60m across up to 25 trading days forward
      const days = await backend.getTradingDays(startDate, maxDate);
      if (days.length === 0) return [];

      const slots = buildIntradaySlotsForPeriod(period);
      const daySlice = days.slice(0, period === '1m' ? 5 : 25);
      const tl: ReplaySession['timeline'] = [];

      if (floorToCursor && startTime) {
        let floorIdx = -1;
        for (let i = 0; i < slots.length; i++) {
          if (slots[i] <= startTime) floorIdx = i;
          else break;
        }
        if (floorIdx < 0) {
          // Cursor is earlier than the first completed bar of startDate (e.g. 09:32 -> 15m/60m); anchor at prev trading day close
          const prevDay = await resolvePrevTradingDay(startDate);
          tl.push({
            ms: shanghaiToMs(prevDay, '15:00'),
            end: `${prevDay} 15:00`,
            date: prevDay,
            time: '15:00',
            open: 0,
            close: 0,
          });
        }
        for (const d of daySlice) {
          const startSlotIdx = d === startDate && floorIdx >= 0 ? floorIdx : 0;
          for (let i = startSlotIdx; i < slots.length; i++) {
            const t = slots[i];
            tl.push({
              ms: shanghaiToMs(d, t),
              end: `${d} ${t}`,
              date: d,
              time: t,
              open: 0,
              close: 0,
            });
          }
        }
        return tl;
      }

      for (const d of daySlice) {
        for (const t of slots) {
          if (d === startDate && startTime && t < startTime) continue;
          tl.push({
            ms: shanghaiToMs(d, t),
            end: `${d} ${t}`,
            date: d,
            time: t,
            open: 0,
            close: 0,
          });
        }
      }
      return tl;
    },
    [meta, resolvePrevTradingDay]
  );

  const startReplayAt = useCallback(
    async (
      code: string,
      name: string,
      period: ChartPeriod,
      startDate: string,
      startTime?: string,
      preserveAccount?: ReplaySession['account'],
      opts?: { floorToCursor?: boolean; fallbackClose?: number }
    ) => {
      const seq = ++replaySwitchSeqRef.current;
      try {
        const timeline = await buildReplayTimeline(period, startDate, startTime, {
          floorToCursor: opts?.floorToCursor,
        });
        if (seq !== replaySwitchSeqRef.current) return;
        if (timeline.length === 0) {
          pushToast('所选起始日期之后无可用交易日', 'warn');
          return;
        }
        const first = timeline[0];
        const isIntradayReplay = isIntradayPeriod(period);
        // Fetch current bar(s) strictly <= first.end to get exact starting close & intraday forming bar
        const [resp, preDayInfo, prevDay] = await Promise.all([
          backend.getBars({
            code,
            period: chartPeriodToBackend(period),
            end: first.end,
            limit: isIntradayReplay ? 250 : 2,
            adjust: activePane.adjust,
          }),
          isIntradayReplay
            ? backend.getDayInfo(code, first.date).catch(() => null)
            : Promise.resolve(null),
          isIntradayReplay
            ? resolvePrevTradingDay(first.date).catch(() => shiftCalendarDays(first.date, -1))
            : Promise.resolve(null),
        ]);
        if (seq !== replaySwitchSeqRef.current) return;
        const firstMaxMs = parseEndParamToMs(first.end);
        const safeBars = resp.bars.filter((b) => b.t <= firstMaxMs);
        const curBar = safeBars[safeBars.length - 1];
        const lastClose = curBar?.close ?? opts?.fallbackClose ?? 0;

        if (prevDay) {
          setPrevTradingDayCache((c) => ({ ...c, [first.date]: prevDay }));
        }
        setReplayFormingBar(
          isIntradayReplay
            ? buildFormingDailyBar(first.date, safeBars, preDayInfo?.preClose)
            : null
        );

        setBlind(null);
        setView('chart');
        setLayoutMode('1');
        updateActivePane({ code, name, period });

        setReplay({
          phase: 'active',
          code,
          name: resp.name || name,
          period,
          cursorEnd: first.end,
          cursorDate: first.date,
          cursorTime: first.time,
          cursorMs: curBar?.t ?? first.ms,
          lastClose,
          playing: false,
          speed: 2,
          timeline,
          timelineIdx: 0,
          account: preserveAccount ?? createInitialAccount(),
        });
        bumpPaneReload(activePane.id);
        pushToast(
          curBar
            ? `已开启回放：${resp.name || name} @ ${first.time ? `${first.date} ${first.time}` : first.date}`
            : `已切换回放周期至 ${period}（${first.date} 暂无该周期历史数据）`,
          curBar ? 'success' : 'warn'
        );
      } catch (err) {
        if (seq === replaySwitchSeqRef.current) {
          pushToast(err instanceof Error ? err.message : '启动回放失败', 'error');
        }
      }
    },
    [activePane.adjust, activePane.id, buildReplayTimeline, bumpPaneReload, pushToast, updateActivePane]
  );

  const handleReplayChangePeriod = useCallback(
    (nextPeriod: ChartPeriod) => {
      if (!replay || replay.phase !== 'active') return;
      // Pause immediately so playback interval cannot advance while switching period
      setReplay((r) => (r ? { ...r, playing: false } : null));
      const frontierTime = isIntradayPeriod(replay.period)
        ? replay.cursorTime ?? '15:00'
        : '15:00';
      void startReplayAt(
        replay.code,
        replay.name,
        nextPeriod,
        replay.cursorDate,
        frontierTime,
        replay.account,
        { floorToCursor: true, fallbackClose: replay.lastClose }
      );
    },
    [replay, startReplayAt]
  );

  const handleToggleReplay = () => {
    if (replay) {
      setReplay(null);
      setReplayFormingBar(null);
      bumpPaneReload(activePane.id);
      return;
    }
    setLayoutMode('1');
    setReplay({
      phase: 'picking',
      code: activePane.code,
      name: activePane.name,
      period: activePane.period,
      cursorEnd: '',
      cursorDate: cursorDate,
      cursorMs: 0,
      lastClose: 0,
      playing: false,
      speed: 2,
      timeline: [],
      timelineIdx: 0,
      account: createInitialAccount(),
    });
  };

  const handlePickReplayBar = (bar: Bar) => {
    if (!replay || replay.phase !== 'picking') return;
    const d = msToShanghaiDate(bar.t);
    const t = isIntradayPeriod(activePane.period) ? msToShanghaiTime(bar.t) : undefined;
    void startReplayAt(activePane.code, activePane.name, activePane.period, d, t);
  };

  const stepReplayForward = useCallback(async () => {
    if (steppingRef.current) return;
    if (!replay || replay.phase !== 'active') return;
    const nextIdx = replay.timelineIdx + 1;
    if (nextIdx >= replay.timeline.length) {
      setReplay((r) => (r ? { ...r, playing: false } : null));
      pushToast('已回放至最新一根 K 线');
      return;
    }

    steppingRef.current = true;
    try {
      const nextSlot = replay.timeline[nextIdx];
      // Strictly fetch with end = nextSlot.end (never leaks future!)
      const resp = await backend.getBars({
        code: replay.code,
        period: chartPeriodToBackend(replay.period),
        end: nextSlot.end,
        limit: 2,
        adjust: activePane.adjust,
      });
      const maxMs = parseEndParamToMs(nextSlot.end);
      const safeBars = resp.bars.filter((b) => b.t <= maxMs);
      const newBar = safeBars[safeBars.length - 1];
      if (!newBar) {
        setReplay((r) => (r ? { ...r, timelineIdx: nextIdx } : null));
        return;
      }

      // Push bar smoothly into KLineChart without losing zoom/scroll
      paneHandlesRef.current.get(activePane.id)?.pushStreamBar(newBar);
      if (isIntradayPeriod(replay.period)) {
        setReplayFormingBar((prev) =>
          mergeMinuteIntoFormingBar(prev, nextSlot.date, newBar, prev?.preClose)
        );
      }

      setReplay((prev) => {
        if (!prev || prev.phase !== 'active') return prev;
        let nextAccount = prev.account;
        if (prev.account.pendingOrder) {
          const fill = fillPendingOrderAtOpen(
            prev.account,
            prev.account.pendingOrder,
            newBar.open,
            nextSlot.date,
            nextSlot.time,
            newBar.t
          );
          nextAccount = fill.account;
          if (fill.message) {
            pushToast(fill.message, fill.filled ? 'success' : 'warn');
          }
        }
        const reachedEnd = nextIdx >= prev.timeline.length - 1;
        return {
          ...prev,
          timelineIdx: nextIdx,
          cursorEnd: nextSlot.end,
          cursorDate: nextSlot.date,
          cursorTime: nextSlot.time,
          cursorMs: newBar.t,
          lastClose: newBar.close,
          playing: reachedEnd ? false : prev.playing,
          account: nextAccount,
        };
      });
    } catch (err) {
      setReplay((r) => (r ? { ...r, playing: false } : null));
      pushToast(err instanceof Error ? err.message : '回放推进失败', 'error');
    } finally {
      steppingRef.current = false;
    }
  }, [replay, activePane.adjust, activePane.id, pushToast]);

  const handleReplayTrade = useCallback(
    async (
      action: 'buy' | 'sell',
      shares: number,
      note: string,
      confidence: number,
      extra?: JournalTagExtra
    ) => {
      if (!replay || replay.phase !== 'active') return;
      const summary = getAccountSummary(replay.account, replay.lastClose, replay.cursorDate);
      if (action === 'sell' && summary.sellableShares === 0) {
        pushToast('A 股 T+1 限制：当日买入次日才可卖出', 'warn');
        return;
      }

      // Queue pending order to execute at NEXT bar's open price
      setReplay((prev) =>
        prev
          ? {
              ...prev,
              account: {
                ...prev.account,
                pendingOrder: {
                  action,
                  shares,
                  placedDate: prev.cursorDate,
                  placedTime: prev.cursorTime,
                  note,
                  confidence,
                },
              },
            }
          : null
      );

      // SPEC: Every buy/sell in Bar Replay writes a journal_add entry (mode='free')
      try {
        await backend.journalAdd({
          mode: 'free',
          code: replay.code,
          date: replay.cursorDate,
          stepDate: replay.cursorDate,
          stepTime: replay.cursorTime,
          action,
          confidence,
          note: note || `回放模拟${action === 'buy' ? '买入' : '卖出'} ${shares} 股`,
          sentimentPhase: extra?.sentimentPhase,
          role: extra?.role,
        });
        void refreshJournal();
        pushToast(
          `已挂单${action === 'buy' ? '买入' : '卖出'} ${shares} 股（将在下一根开盘成交）并写入日志`,
          'info'
        );
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '写入交易日志失败', 'error');
      }
    },
    [replay, pushToast, refreshJournal]
  );

  // Playback interval for Bar Replay
  useEffect(() => {
    if (!replay || replay.phase !== 'active' || !replay.playing) return;
    const ms = Math.max(90, Math.round(1000 / replay.speed));
    const timer = window.setInterval(() => {
      void stepReplayForward();
    }, ms);
    return () => window.clearInterval(timer);
  }, [replay?.phase, replay?.playing, replay?.speed, stepReplayForward]);

  // ========== BLIND TEST ENGINE ==========
  const startBlindTest = useCallback(
    async (opts: {
      mode: QuizMode;
      pool: QuizPool;
      start?: string;
      end?: string;
      maxSteps: number;
      tags?: string[];
      hideThemes?: boolean;
    }) => {
      setBlindLaunchLoading(true);
      setLastBlindOpts(opts);
      setBlindPhase(undefined);
      setBlindRole(undefined);
      try {
        const quiz = await backend.randomQuiz({
          mode: opts.mode,
          pool: opts.pool,
          start: opts.start,
          end: opts.end,
        });

        let timeline: BlindSession['timeline'] = [];
        let period: ChartPeriod = '1d';
        let startIdx = 0;

        if (opts.mode === 'daily') {
          const maxD = meta?.dailyRange[1] ?? shiftCalendarDays(quiz.date, 90);
          const daysAfter = await backend.getTradingDays(quiz.date, maxD);
          const seq = daysAfter.slice(0, opts.maxSteps + 1);
          if (seq.length < 2) {
            throw new Error('该题起点之后交易日不足，请重新出题');
          }
          timeline = seq.map((d) => ({
            ms: shanghaiToMs(d, '15:00'),
            end: d,
            date: d,
            open: 0,
            close: 0,
          }));
          period = '1d';
          startIdx = 0;
        } else {
          // Minute blind test: 241 intraday bars; Quiz.startTime is the blind starting cursor
          // (bars <= startTime are visible, bars > startTime stay hidden).
          const times = getAShareMinuteTimes();
          timeline = times.map((t) => ({
            ms: shanghaiToMs(quiz.date, t),
            end: `${quiz.date} ${t}`,
            date: quiz.date,
            time: t,
            open: 0,
            close: 0,
          }));
          period = 'time';
          const reqStart = quiz.startTime?.trim().slice(0, 5);
          if (reqStart) {
            const exactIdx = times.indexOf(reqStart);
            if (exactIdx >= 0) {
              startIdx = exactIdx;
            } else {
              const geIdx = times.findIndex((t) => t >= reqStart);
              startIdx = geIdx >= 0 ? geIdx : timeline.length - 1;
            }
          } else {
            startIdx = 0;
          }
        }

        const first = timeline[startIdx];
        const isMinuteBlind = opts.mode === 'minute';
        const [resp, preDayInfo, prevDay] = await Promise.all([
          backend.getBars({
            code: quiz.code,
            period: chartPeriodToBackend(period),
            end: first.end,
            limit: isMinuteBlind ? 250 : 2,
            adjust: 'qfq',
          }),
          isMinuteBlind
            ? backend.getDayInfo(quiz.code, quiz.date).catch(() => null)
            : Promise.resolve(null),
          isMinuteBlind
            ? resolvePrevTradingDay(quiz.date).catch(() => shiftCalendarDays(quiz.date, -1))
            : Promise.resolve(null),
        ]);
        const firstMaxMs = parseEndParamToMs(first.end);
        const safeBars = resp.bars.filter((b) => b.t <= firstMaxMs);
        const curBar = safeBars[safeBars.length - 1];
        const initialFormingBar = isMinuteBlind
          ? buildFormingDailyBar(quiz.date, safeBars, preDayInfo?.preClose)
          : null;

        if (prevDay) {
          setPrevTradingDayCache((c) => ({ ...c, [quiz.date]: prevDay }));
        }

        setReplay(null);
        setReplayFormingBar(null);
        setBlindLaunchOpen(false);
        setBlindRevealOpen(false);
        setView('chart');
        setLayoutMode('1');
        updateActivePane({
          code: quiz.code,
          name: resp.name || quiz.code,
          period,
          adjust: 'qfq',
        });

        setBlind({
          quizId: quiz.quizId,
          mode: opts.mode,
          pool: opts.pool,
          startTime: isMinuteBlind ? first.time : undefined,
          tags: opts.tags,
          code: quiz.code,
          name: resp.name || quiz.code,
          anchorDate: quiz.date,
          period,
          cursorDate: first.date,
          cursorTime: first.time,
          cursorEnd: first.end,
          cursorMs: curBar?.t ?? first.ms,
          lastClose: curBar?.close ?? 0,
          formingBar: initialFormingBar,
          stepIdx: startIdx,
          maxSteps: timeline.length - 1,
          playing: false,
          speed: isMinuteBlind ? 5 : 1,
          revealed: false,
          timeline,
          records: [],
          account: createInitialAccount(),
          showDailyContext: isMinuteBlind,
          hideThemes: Boolean(opts.hideThemes),
        });

        setRightTab('sentiment');
        bumpPaneReload(activePane.id);
        pushToast(
          opts.mode === 'daily'
            ? '日线盲测已开始（名称与日期已隐藏，按 B/H/S/F 或 Shift+→ 推进）'
            : `分时盲测已开始（起始光标 ${first.time ?? '09:30'}，右侧仅展示昨日市场情绪）`,
          'success'
        );
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '盲测出题失败', 'error');
      } finally {
        setBlindLaunchLoading(false);
      }
    },
    [meta, updateActivePane, bumpPaneReload, activePane.id, pushToast]
  );

  // ========== MISTAKE BOOK BLIND REVIEW ENGINE ==========
  const startMistakeReview = useCallback(
    async (entry: MistakeEntry) => {
      setBlindLaunchLoading(true);
      setBlindPhase(undefined);
      setBlindRole(undefined);
      const reviewMode: QuizMode = entry.mode === 'minute' ? 'minute' : 'daily';
      const stepDate = entry.stepDate || entry.date;
      try {
        let timeline: BlindSession['timeline'] = [];
        let period: ChartPeriod = '1d';
        let startIdx = 0;

        if (reviewMode === 'daily') {
          const maxD = meta?.dailyRange[1] ?? shiftCalendarDays(stepDate, 45);
          const daysAfter = await backend.getTradingDays(stepDate, maxD);
          const seq = daysAfter.slice(0, 6);
          if (seq.length < 2) {
            throw new Error('该错题日期之后交易日不足，无法进入复习盲测');
          }
          timeline = seq.map((d) => ({
            ms: shanghaiToMs(d, '15:00'),
            end: d,
            date: d,
            open: 0,
            close: 0,
          }));
          period = '1d';
          startIdx = 0;
        } else {
          const times = getAShareMinuteTimes();
          timeline = times.map((t) => ({
            ms: shanghaiToMs(stepDate, t),
            end: `${stepDate} ${t}`,
            date: stepDate,
            time: t,
            open: 0,
            close: 0,
          }));
          period = 'time';
          const targetTime = entry.stepTime?.slice(0, 5) || '09:45';
          const exactIdx = times.findIndex((t) => t >= targetTime);
          startIdx = exactIdx >= 0 ? exactIdx : Math.min(15, timeline.length - 1);
        }

        const first = timeline[startIdx];
        const isMinuteReview = reviewMode === 'minute';
        const [resp, preDayInfo, prevDay] = await Promise.all([
          backend.getBars({
            code: entry.code,
            period: chartPeriodToBackend(period),
            end: first.end,
            limit: isMinuteReview ? 250 : 2,
            adjust: 'qfq',
          }),
          isMinuteReview
            ? backend.getDayInfo(entry.code, stepDate).catch(() => null)
            : Promise.resolve(null),
          isMinuteReview
            ? resolvePrevTradingDay(stepDate).catch(() => shiftCalendarDays(stepDate, -1))
            : Promise.resolve(null),
        ]);
        const firstMaxMs = parseEndParamToMs(first.end);
        const safeBars = resp.bars.filter((b) => b.t <= firstMaxMs);
        const curBar = safeBars[safeBars.length - 1];
        const initialFormingBar = isMinuteReview
          ? buildFormingDailyBar(stepDate, safeBars, preDayInfo?.preClose)
          : null;

        if (prevDay) {
          setPrevTradingDayCache((c) => ({ ...c, [stepDate]: prevDay }));
        }

        setReplay(null);
        setReplayFormingBar(null);
        setBlindLaunchOpen(false);
        setBlindRevealOpen(false);
        setView('chart');
        setLayoutMode('1');
        updateActivePane({
          code: entry.code,
          name: resp.name || entry.name || entry.code,
          period,
          adjust: 'qfq',
        });

        setBlind({
          quizId: `mistake-review-${entry.id}-${Date.now()}`,
          mode: reviewMode,
          pool: entry.pool ?? 'all',
          startTime: isMinuteReview ? first.time : undefined,
          tags: ['mistake_review'],
          code: entry.code,
          name: resp.name || entry.name || entry.code,
          anchorDate: stepDate,
          period,
          cursorDate: first.date,
          cursorTime: first.time,
          cursorEnd: first.end,
          cursorMs: curBar?.t ?? first.ms,
          lastClose: curBar?.close ?? 0,
          formingBar: initialFormingBar,
          stepIdx: startIdx,
          maxSteps: timeline.length - 1,
          playing: false,
          speed: isMinuteReview ? 5 : 1,
          revealed: false,
          timeline,
          records: [],
          account: createInitialAccount(),
          showDailyContext: isMinuteReview,
          hideThemes: false,
          mistakeReview: {
            entryId: entry.id,
            stage: entry.review.stage,
            originalAction: entry.action,
            originalNote: entry.note,
            originalStepDate: stepDate,
          },
        });

        setRightTab('sentiment');
        bumpPaneReload(activePane.id);
        pushToast(
          `已进入错题复习（Stage ${entry.review.stage}，名称与日期已隐藏），请重新做出判断`,
          'info'
        );
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '启动错题复习失败', 'error');
      } finally {
        setBlindLaunchLoading(false);
      }
    },
    [meta, updateActivePane, bumpPaneReload, activePane.id, pushToast]
  );

  const revealBlind = useCallback(async () => {
    if (!blind) return;
    setBlind((b) => (b ? { ...b, playing: false, revealed: true } : null));
    // Re-evaluate any minute journal outcomes on reveal
    const updatedRecords = await Promise.all(
      blind.records.map(async (r) => {
        if (!r.journalId || r.correct !== null) return r;
        try {
          const out = await backend.journalOutcome(r.journalId);
          return {
            ...r,
            entryRule: out.entryRule,
            exitDate: out.exitDate,
            fillable: out.fillable,
            nextOpenRet: out.nextOpenRet,
            nextCloseRet: out.nextCloseRet,
            signedRet: out.signedRet ?? null,
            thresholdPct: out.thresholdPct ?? null,
            legacyCorrect: out.legacyCorrect ?? null,
            scoring: out.scoring ?? null,
            correct: out.correct,
          };
        } catch {
          return r;
        }
      })
    );
    setBlind((b) => (b ? { ...b, playing: false, revealed: true, records: updatedRecords } : null));
    setBlindRevealOpen(true);
    void refreshJournal();
  }, [blind, refreshJournal]);

  const stepBlindForward = useCallback(async () => {
    if (steppingRef.current || !blind || blind.revealed) return;
    const nextIdx = blind.stepIdx + 1;
    if (nextIdx >= blind.timeline.length) {
      await revealBlind();
      return;
    }

    steppingRef.current = true;
    try {
      const nextSlot = blind.timeline[nextIdx];
      const resp = await backend.getBars({
        code: blind.code,
        period: chartPeriodToBackend(blind.period),
        end: nextSlot.end,
        limit: 2,
        adjust: 'qfq',
      });
      const maxMs = parseEndParamToMs(nextSlot.end);
      const safeBars = resp.bars.filter((b) => b.t <= maxMs);
      const newBar = safeBars[safeBars.length - 1];
      if (newBar) {
        paneHandlesRef.current.get(activePane.id)?.pushStreamBar(newBar);
      }

      let finishedNow = false;
      setBlind((prev) => {
        if (!prev) return prev;
        let nextAccount = prev.account;
        if (prev.account.pendingOrder && newBar) {
          const fill = fillPendingOrderAtOpen(
            prev.account,
            prev.account.pendingOrder,
            newBar.open,
            nextSlot.date,
            nextSlot.time,
            newBar.t
          );
          nextAccount = fill.account;
        }
        const atEnd = nextIdx >= prev.timeline.length - 1;
        if (atEnd) finishedNow = true;
        const nextFormingBar =
          prev.mode === 'minute' && newBar
            ? mergeMinuteIntoFormingBar(
                prev.formingBar,
                nextSlot.date,
                newBar,
                prev.formingBar?.preClose
              )
            : prev.formingBar;
        return {
          ...prev,
          stepIdx: nextIdx,
          cursorEnd: nextSlot.end,
          cursorDate: nextSlot.date,
          cursorTime: nextSlot.time,
          cursorMs: newBar?.t ?? nextSlot.ms,
          lastClose: newBar?.close ?? prev.lastClose,
          formingBar: nextFormingBar,
          playing: atEnd ? false : prev.playing,
          account: nextAccount,
        };
      });

      if (finishedNow) {
        await revealBlind();
      }
    } catch (err) {
      setBlind((b) => (b ? { ...b, playing: false } : null));
      pushToast(err instanceof Error ? err.message : '盲测推进失败', 'error');
    } finally {
      steppingRef.current = false;
    }
  }, [blind, activePane.id, revealBlind, pushToast]);

  const handleBlindJudge = useCallback(
    async (
      action: JournalAction | 'skip',
      confidence: number,
      note: string,
      extra?: JournalTagExtra
    ) => {
      if (!blind || blind.revealed || steppingRef.current) return;

      if (action === 'skip') {
        await stepBlindForward();
        return;
      }

      const sentimentPhase = extra?.sentimentPhase;
      const role = extra?.role;

      let journalId: number | undefined;
      try {
        const res = await backend.journalAdd({
          quizId: blind.quizId,
          mode: blind.mode,
          code: blind.code,
          date: blind.anchorDate,
          stepDate: blind.cursorDate,
          stepTime: blind.cursorTime,
          action,
          confidence,
          note,
          pool: blind.pool,
          tags: blind.tags,
          sentimentPhase,
          role,
        });
        journalId = res.id;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '提交盲测判断失败', 'error');
        return;
      }

      // Queue simulated position order for buy / sell
      if (action === 'buy' || action === 'sell') {
        setBlind((prev) => {
          if (!prev) return prev;
          const summary = getAccountSummary(prev.account, prev.lastClose, prev.cursorDate);
          const canSell = action === 'sell' && summary.sellableShares > 0;
          if (action === 'sell' && !canSell) return prev;
          return {
            ...prev,
            account: {
              ...prev.account,
              pendingOrder: {
                action,
                shares: action === 'buy' ? 100 : summary.sellableShares,
                placedDate: prev.cursorDate,
                placedTime: prev.cursorTime,
                note,
                confidence,
              },
            },
          };
        });
      }

      if (blind.mode === 'daily') {
        // Daily blind: advance 1 trading day & evaluate outcome immediately
        await stepBlindForward();
        const out = journalId ? await backend.journalOutcome(journalId).catch(() => null) : null;

        let mistakeRevRes: { correct: boolean; review: Awaited<ReturnType<typeof backend.mistakeReview>> } | null = null;
        if (blind.mistakeReview && !blind.mistakeReview.done && out?.available && out.correct !== null) {
          try {
            const nextRev = await backend.mistakeReview(blind.mistakeReview.entryId, out.correct);
            mistakeRevRes = { correct: out.correct, review: nextRev };
          } catch {
            // ignore mistake review update error
          }
        }

        setBlind((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            revealed: mistakeRevRes ? true : prev.revealed,
            playing: mistakeRevRes ? false : prev.playing,
            mistakeReview:
              prev.mistakeReview && mistakeRevRes
                ? { ...prev.mistakeReview, done: true, result: mistakeRevRes }
                : prev.mistakeReview,
            records: [
              ...prev.records,
              {
                step: prev.records.length + 1,
                date: blind.cursorDate,
                action,
                confidence,
                note,
                sentimentPhase,
                role,
                nextOpenRet: out?.nextOpenRet ?? null,
                entryRule: out?.entryRule,
                exitDate: out?.exitDate,
                fillable: out?.fillable,
                nextCloseRet: out?.nextCloseRet ?? null,
                signedRet: out?.signedRet ?? null,
                thresholdPct: out?.thresholdPct ?? null,
                legacyCorrect: out?.legacyCorrect ?? null,
                scoring: out?.scoring ?? null,
                correct: out?.correct ?? null,
                journalId,
              },
            ],
          };
        });
        if (mistakeRevRes) {
          setBlindRevealOpen(true);
          pushToast(
            mistakeRevRes.correct
              ? `错题复习答对！已升级至 Stage ${mistakeRevRes.review.stage}（下次 ${mistakeRevRes.review.dueDate}）`
              : `错题复习答错，已重置回 Stage 0（下次 ${mistakeRevRes.review.dueDate}）`,
            mistakeRevRes.correct ? 'success' : 'warn'
          );
        }
        void refreshJournal();
      } else {
        // Minute blind: if in mistake review mode, evaluate & update mistake_review immediately and reveal!
        if (blind.mistakeReview && !blind.mistakeReview.done && journalId) {
          const out = await backend.journalOutcome(journalId).catch(() => null);
          let mistakeRevRes: { correct: boolean; review: Awaited<ReturnType<typeof backend.mistakeReview>> } | null = null;
          if (out?.available && out.correct !== null) {
            try {
              const nextRev = await backend.mistakeReview(blind.mistakeReview.entryId, out.correct);
              mistakeRevRes = { correct: out.correct, review: nextRev };
            } catch {
              // ignore
            }
          }
          setBlind((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              playing: false,
              revealed: true,
              mistakeReview:
                prev.mistakeReview && mistakeRevRes
                  ? { ...prev.mistakeReview, done: true, result: mistakeRevRes }
                  : prev.mistakeReview,
              records: [
                ...prev.records,
                {
                  step: prev.records.length + 1,
                  date: prev.cursorDate,
                  time: prev.cursorTime,
                  action,
                  confidence,
                  note,
                  sentimentPhase,
                  role,
                  nextOpenRet: out?.nextOpenRet ?? null,
                  entryRule: out?.entryRule,
                  exitDate: out?.exitDate,
                  fillable: out?.fillable,
                  nextCloseRet: out?.nextCloseRet ?? null,
                  signedRet: out?.signedRet ?? null,
                  thresholdPct: out?.thresholdPct ?? null,
                  legacyCorrect: out?.legacyCorrect ?? null,
                  scoring: out?.scoring ?? null,
                  correct: out?.correct ?? null,
                  journalId,
                },
              ],
            };
          });
          setBlindRevealOpen(true);
          if (mistakeRevRes) {
            pushToast(
              mistakeRevRes.correct
                ? `错题复习答对！已升级至 Stage ${mistakeRevRes.review.stage}（下次 ${mistakeRevRes.review.dueDate}）`
                : `错题复习答错，已重置回 Stage 0（下次 ${mistakeRevRes.review.dueDate}）`,
              mistakeRevRes.correct ? 'success' : 'warn'
            );
          }
          void refreshJournal();
          return;
        }

        // Standard minute blind: record intraday decision (outcome evaluated on reveal so next-day isn't leaked intraday!)
        setBlind((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            playing: false,
            records: [
              ...prev.records,
              {
                step: prev.records.length + 1,
                date: prev.cursorDate,
                time: prev.cursorTime,
                action,
                confidence,
                note,
                sentimentPhase,
                role,
                nextOpenRet: null,
                nextCloseRet: null,
                correct: null,
                journalId,
              },
            ],
          };
        });
        pushToast(
          `已在 ${blind.cursorTime} 记录「${action === 'buy' ? '买入（下分钟开盘）' : '观望'}」，可继续回放或点击揭晓`,
          'success'
        );
      }
    },
    [blind, stepBlindForward, pushToast, refreshJournal]
  );

  // Playback interval for Blind Test
  useEffect(() => {
    if (!blind || blind.revealed || !blind.playing) return;
    const ms = Math.max(90, Math.round(1000 / blind.speed));
    const timer = window.setInterval(() => {
      void stepBlindForward();
    }, ms);
    return () => window.clearInterval(timer);
  }, [blind?.playing, blind?.revealed, blind?.speed, stepBlindForward]);

  // ========== Open Intraday / Daily Replay from Sentiment / Ladder / Training ==========
  const handleOpenMinuteReplay = useCallback(
    (code: string, name: string, date: string) => {
      void startReplayAt(code, name, 'time', date, '09:30');
    },
    [startReplayAt]
  );

  const handleStartLeaderReplay = useCallback(
    (code: string, name: string, startDate: string) => {
      void startReplayAt(code, name, '1d', startDate);
    },
    [startReplayAt]
  );

  // ========== Bottom Panel Vertical Resize ==========
  const handleStartBottomResize = (e: MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = bottomHeight;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(120, Math.min(460, startH + (startY - ev.clientY)));
      setBottomHeight(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ========== Global Keyboard Shortcuts (TV-style type-to-search, Space, Shift+→, Esc, Blind B/H/S/F) ==========
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;

      // Ctrl/Cmd + K -> Symbol search
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!isBlindHidden && view === 'chart') {
          setSearchModal({ open: true, initialQuery: '', mode: 'switch' });
        }
        return;
      }

      if (e.key === 'Escape') {
        if (searchModal.open) {
          setSearchModal((s) => ({ ...s, open: false }));
          return;
        }
        if (indicatorModalOpen) {
          setIndicatorModalOpen(false);
          return;
        }
        if (settingsModalOpen) {
          setSettingsModalOpen(false);
          return;
        }
        if (blindLaunchOpen) {
          setBlindLaunchOpen(false);
          return;
        }
        if (blindRevealOpen) {
          setBlindRevealOpen(false);
          return;
        }
        if (selectedJournalEntry) {
          setSelectedJournalEntry(null);
          return;
        }
        if (manualJournalOpen) {
          setManualJournalOpen(false);
          return;
        }
        if (drawingTool !== 'cursor') {
          setDrawingTool('cursor');
          return;
        }
        if (replay?.phase === 'picking') {
          setReplay(null);
          return;
        }
        return;
      }

      if (inInput) return;
      const anyModal =
        tourOpen ||
        searchModal.open ||
        indicatorModalOpen ||
        settingsModalOpen ||
        manualJournalOpen ||
        blindLaunchOpen ||
        blindRevealOpen ||
        Boolean(selectedJournalEntry);
      if (anyModal) return;

      // Replay / Blind playback shortcuts
      if (e.code === 'Space') {
        if (replay?.phase === 'active') {
          e.preventDefault();
          setReplay((r) => (r ? { ...r, playing: !r.playing } : null));
          return;
        }
        if (blind && !blind.revealed) {
          e.preventDefault();
          setBlind((b) => (b ? { ...b, playing: !b.playing } : null));
          return;
        }
      }

      if (e.shiftKey && e.key === 'ArrowRight') {
        if (replay?.phase === 'active') {
          e.preventDefault();
          setReplay((r) => (r ? { ...r, playing: false } : null));
          void stepReplayForward();
          return;
        }
        if (blind && !blind.revealed) {
          e.preventDefault();
          setBlind((b) => (b ? { ...b, playing: false } : null));
          void stepBlindForward();
          return;
        }
      }

      // Blind test quick judgments: B / H / S / F and 1-5 confidence
      if (blind && !blind.revealed && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k >= '1' && k <= '5') {
          e.preventDefault();
          setBlindConfidence(Number(k));
          return;
        }
        if (k === 'b') {
          e.preventDefault();
          void handleBlindJudge('buy', blindConfidence, '', { sentimentPhase: blindPhase, role: blindRole });
          return;
        }
        if (k === 'f') {
          e.preventDefault();
          void handleBlindJudge('flat', blindConfidence, '', { sentimentPhase: blindPhase, role: blindRole });
          return;
        }
        if (blind.mode === 'daily' && k === 'h') {
          e.preventDefault();
          void handleBlindJudge('hold', blindConfidence, '', { sentimentPhase: blindPhase, role: blindRole });
          return;
        }
        if (blind.mode === 'daily' && k === 's') {
          e.preventDefault();
          void handleBlindJudge('sell', blindConfidence, '', { sentimentPhase: blindPhase, role: blindRole });
          return;
        }
      }

      // TradingView-style: typing directly on chart opens symbol search!
      if (
        view === 'chart' &&
        !isBlindHidden &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.length === 1 &&
        /^[a-zA-Z0-9]$/.test(e.key)
      ) {
        e.preventDefault();
        setSearchModal({ open: true, initialQuery: e.key, mode: 'switch' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    view,
    isBlindHidden,
    tourOpen,
    searchModal.open,
    indicatorModalOpen,
    settingsModalOpen,
    manualJournalOpen,
    blindLaunchOpen,
    blindRevealOpen,
    selectedJournalEntry,
    drawingTool,
    replay,
    blind,
    stepReplayForward,
    stepBlindForward,
    handleBlindJudge,
    blindConfidence,
    blindPhase,
    blindRole,
  ]);

  // ========== Render Booting / First-Run Wizard ==========
  if (booting) {
    return (
      <div class="boot-splash">
        <img src={logoSvg} alt="KDojo" width={40} height={40} />
        <div class="boot-bar" aria-hidden="true" />
      </div>
    );
  }

  if (!settings.dataDir || forceWizard) {
    return (
      <FirstRunWizard
        canCancel={Boolean(settings.dataDir)}
        onCancel={() => setForceWizard(false)}
        onCompleted={(nextSettings, nextMeta) => {
          setSettings(nextSettings);
          setMeta(nextMeta);
          setForceWizard(false);
          void loadWorkspaceData();
          pushToast('数据目录配置成功', 'success');
        }}
      />
    );
  }

  const activeEndParam =
    blind
      ? blind.cursorEnd
      : replay?.phase === 'active'
      ? replay.cursorEnd
      : undefined;

  const activeTradeMarks = blind
    ? blind.account.trades
    : replay?.phase === 'active'
    ? replay.account.trades
    : [];

  // In minute blind test with daily context enabled, display 2 side-by-side panes (prev 60d daily | intraday分时)
  const showMinuteBlindSplit = Boolean(blind && blind.mode === 'minute' && blind.showDailyContext);
  const minuteDailyContextPane: ChartPaneConfig | null = showMinuteBlindSplit
    ? {
        ...activePane,
        id: 'blind-daily-ctx',
        period: '1d',
        adjust: 'qfq',
        candleType: 'candle_solid',
      }
    : null;

  return (
    <div class="app-shell">
      <TopToolbar
        view={view}
        onChangeView={setView}
        activePane={activePane}
        isMockMode={backend.isMockMode()}
        isBlindHidden={isBlindHidden}
        isReplayActive={Boolean(replay)}
        isBlindActive={Boolean(blind)}
        layoutMode={layoutMode}
        rightOpen={rightOpen}
        bottomOpen={bottomOpen}
        onOpenSearch={() => setSearchModal({ open: true, initialQuery: '', mode: 'switch' })}
        onChangePeriod={(p) => {
          if (replay?.phase === 'active') {
            handleReplayChangePeriod(p);
          } else {
            updateActivePane({ period: p });
          }
        }}
        onChangeAdjust={(a: AdjustMode) => updateActivePane({ adjust: a })}
        onChangeCandleType={(t: CandleType) => updateActivePane({ candleType: t })}
        onOpenIndicators={() => setIndicatorModalOpen(true)}
        onToggleReplay={handleToggleReplay}
        onOpenBlindTest={() => setBlindLaunchOpen(true)}
        onOpenNewsQuiz={() => {
          setTrainingFocusStage('news');
          setView('training');
        }}
        onOpenMistakeBook={() => {
          setStatsFocusSubTab('mistakes');
          setView('stats');
        }}
        dueMistakeCount={dueMistakeCount}
        onChangeLayout={(m) => {
          setLayoutMode(m);
          if (m === '1') setActivePaneId(panes[0].id);
        }}
        onScreenshot={handleScreenshot}
        onToggleRight={() => setRightOpen((o) => !o)}
        onToggleBottom={() => setBottomOpen((o) => !o)}
        onOpenSettings={() => setSettingsModalOpen(true)}
      />

      {/* ========== VIEW 1: CHART DESKTOP WORKSPACE ========== */}
      {view === 'chart' && (
        <div class="workspace-body">
          <DrawingToolbar
            activeTool={drawingTool}
            magnet={magnet}
            locked={drawingsLocked}
            hidden={drawingsHidden}
            onSelectTool={setDrawingTool}
            onToggleMagnet={() => setMagnet((m) => !m)}
            onToggleLock={handleToggleLockDrawings}
            onToggleHide={handleToggleHideDrawings}
            onClearAll={handleClearDrawings}
          />

          <div class="center-column">
            <div
              class={`charts-area ${
                showMinuteBlindSplit ? 'layout-2' : `layout-${replay || blind ? '1' : layoutMode}`
              }`}
            >
              {showMinuteBlindSplit && minuteDailyContextPane && (
                <ChartPane
                  key="blind-daily-ctx"
                  config={minuteDailyContextPane}
                  isActive={false}
                  theme={settings.theme}
                  upColor={settings.upColor}
                  endParam={sentimentDate}
                  formingBar={blind?.formingBar ?? null}
                  formingCursorLabel={blind?.cursorTime ? `截至 ${blind.cursorTime}` : undefined}
                  reloadNonce={paneReloadNonce[activePane.id] ?? 0}
                  drawingTool="cursor"
                  magnet={false}
                  drawingsLocked={true}
                  drawingsHidden={true}
                  onDrawingFinished={() => {}}
                  blindMask={{
                    enabled: isBlindHidden,
                    anchorDate: blind?.anchorDate ?? sentimentDate,
                    mode: 'daily',
                  }}
                  onActivate={() => {}}
                />
              )}

              {visiblePanes.map((pane) => {
                const isThisActive = pane.id === activePane.id;
                return (
                  <ChartPane
                    key={pane.id}
                    config={pane}
                    isActive={isThisActive}
                    theme={settings.theme}
                    upColor={settings.upColor}
                    endParam={isThisActive ? activeEndParam : undefined}
                    reloadNonce={paneReloadNonce[pane.id] ?? 0}
                    drawingTool={isThisActive ? drawingTool : 'cursor'}
                    magnet={magnet}
                    drawingsLocked={drawingsLocked}
                    drawingsHidden={drawingsHidden}
                    onDrawingFinished={() => setDrawingTool('cursor')}
                    pickingReplayStart={Boolean(isThisActive && replay?.phase === 'picking')}
                    onPickReplayBar={handlePickReplayBar}
                    onCancelPicking={() => setReplay(null)}
                    blindMask={
                      isThisActive && blind
                        ? {
                            enabled: !blind.revealed,
                            anchorDate: blind.anchorDate,
                            mode: blind.mode,
                          }
                        : null
                    }
                    tradeMarks={isThisActive ? activeTradeMarks : []}
                    onActivate={() => setActivePaneId(pane.id)}
                    onDataLoaded={({ code, name, lastBar }) => {
                      if (name && name !== pane.name) {
                        setPanes((prev) =>
                          prev.map((x) => (x.id === pane.id && x.code === code ? { ...x, name } : x))
                        );
                      }
                      if (lastBar) {
                        const d = msToShanghaiDate(lastBar.t);
                        setLatestBarDateByPane((prev) =>
                          prev[pane.id] === d ? prev : { ...prev, [pane.id]: d }
                        );
                      }
                    }}
                    registerHandle={registerPaneHandle}
                  />
                );
              })}
            </div>

            {/* Bar Replay & Blind Test Control Bar */}
            <ReplayBar
              replay={replay}
              blind={blind}
              defaultDate={cursorDate ? shiftCalendarDays(cursorDate, -30) : '2025-06-02'}
              onStartReplayAtDate={(d) =>
                void startReplayAt(activePane.code, activePane.name, activePane.period, d)
              }
              onReplayTogglePlay={() =>
                setReplay((r) => (r ? { ...r, playing: !r.playing } : null))
              }
              onReplayStep={() => {
                setReplay((r) => (r ? { ...r, playing: false } : null));
                void stepReplayForward();
              }}
              onReplaySpeed={(speed) => setReplay((r) => (r ? { ...r, speed } : null))}
              onReplayChangePeriod={handleReplayChangePeriod}
              onReplayJumpRealtime={() => {
                setReplay(null);
                setReplayFormingBar(null);
                bumpPaneReload(activePane.id);
                pushToast('已跳回实时最新行情');
              }}
              onReplayExit={() => {
                setReplay(null);
                setReplayFormingBar(null);
                bumpPaneReload(activePane.id);
              }}
              onReplayTrade={(action, shares, note, conf, extra) =>
                void handleReplayTrade(action, shares, note, conf, extra)
              }
              onReplayChangeLotSize={(lotSize) =>
                setReplay((r) => (r ? { ...r, account: { ...r.account, lotSize } } : null))
              }
              blindPlates={blindStockPlates}
              blindConfidence={blindConfidence}
              onChangeBlindConfidence={setBlindConfidence}
              blindPhase={blindPhase}
              onChangeBlindPhase={setBlindPhase}
              blindRole={blindRole}
              onChangeBlindRole={setBlindRole}
              onBlindTogglePlay={() =>
                setBlind((b) => (b ? { ...b, playing: !b.playing } : null))
              }
              onBlindStep={() => {
                setBlind((b) => (b ? { ...b, playing: false } : null));
                void stepBlindForward();
              }}
              onBlindSpeed={(speed) => setBlind((b) => (b ? { ...b, speed } : null))}
              onBlindJudge={(action, conf, note, extra) =>
                void handleBlindJudge(action, conf, note, extra)
              }
              onBlindReveal={() => void revealBlind()}
              onBlindRestart={() => void startBlindTest(lastBlindOpts)}
              onBlindExit={() => {
                setBlind(null);
                setBlindRevealOpen(false);
                bumpPaneReload(activePane.id);
                void refreshJournal();
              }}
              onBlindToggleDailyContext={() =>
                setBlind((b) => (b ? { ...b, showDailyContext: !b.showDailyContext } : null))
              }
            />

            {/* Bottom Journal & Stats Panel */}
            {bottomOpen && (
              <BottomPanel
                height={bottomHeight}
                activeTab={bottomTab}
                onChangeTab={setBottomTab}
                entries={visibleJournalEntries}
                stats={journalStats}
                loading={journalLoading}
                onRefresh={() => void refreshJournal()}
                onSelectEntry={setSelectedJournalEntry}
                onDeleteEntry={async (id) => {
                  try {
                    await backend.journalDelete(id);
                    await refreshJournal();
                    pushToast(`已删除记录 #${id}`);
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : '删除失败', 'error');
                  }
                }}
                onJumpSymbol={(code, name) => handleSwitchSymbol(code, name)}
                onStartBlindTest={() => setBlindLaunchOpen(true)}
                canAddManualJournal={!isBlindHidden && Boolean(activePane.code && cursorDate)}
                onOpenManualJournal={() => {
                  setManualJournalInitialRole(undefined);
                  setManualJournalOpen(true);
                }}
                onCollapse={() => setBottomOpen(false)}
                onStartResize={handleStartBottomResize}
              />
            )}
          </div>

          {/* Right 5-Tab Panel */}
          {rightOpen && (
            <RightPanel
              activeTab={rightTab}
              onChangeTab={setRightTab}
              activeCode={activePane.code}
              activeName={activePane.name}
              cursorDate={cursorDate}
              cursorTime={cursorTime}
              asOf={asOf}
              sentimentDate={sentimentDate}
              isIntradaySentimentPrev={isIntradaySentimentPrev}
              isCursorUnclosed={isCursorUnclosed}
              formingBar={blind?.mode === 'minute' ? blind.formingBar : replayFormingBar}
              isBlindHidden={isBlindHidden}
              isReplayOrBlind={Boolean(replay || blind)}
              hideThemesInBlind={Boolean(blind?.hideThemes)}
              activeStockPlates={blind ? blindStockPlates : undefined}
              activeStockReason={blind ? blindStockReason : undefined}
              watchlist={watchlist}
              onSelectSymbol={handleSwitchSymbol}
              onAddWatchlist={() =>
                setSearchModal({ open: true, initialQuery: '', mode: 'watchlist' })
              }
              onToggleCurrentWatchlist={() =>
                void handleToggleWatchlistCode(activePane.code, activePane.name)
              }
              onRemoveWatchlist={(code) => void handleToggleWatchlistCode(code)}
              onOpenMinuteReplayFromLadder={handleOpenMinuteReplay}
            />
          )}
        </div>
      )}

      {/* ========== VIEW 2: FULLSCREEN SENTIMENT CYCLE PAGE ========== */}
      {view === 'sentiment' && (
        <SentimentPage
          meta={meta}
          theme={settings.theme}
          asOf={asOf}
          revealReasons={!isBlindHidden}
          focusDate={sentimentFocusDate}
          onFocusDateHandled={() => setSentimentFocusDate(null)}
          onOpenMinuteReplay={handleOpenMinuteReplay}
          onOpenStockChart={(code, name) => handleSwitchSymbol(code, name)}
        />
      )}

      {/* ========== VIEW 2.5: TRAINING PLAN PAGE ========== */}
      {view === 'training' && (
        <TrainingPage
          meta={meta}
          asOf={asOf}
          theme={settings.theme}
          upColor={settings.upColor}
          cursorDate={cursorDate}
          isReplayActive={replay?.phase === 'active'}
          journalEntries={journalEntries}
          coachReady={coachReady}
          dueMistakeCount={dueMistakeCount}
          focusStage={trainingFocusStage}
          onFocusStageHandled={() => setTrainingFocusStage(null)}
          onStartTrainingBlind={(opts) => void startBlindTest(opts)}
          onStartLeaderReplay={handleStartLeaderReplay}
          onOpenSentimentDate={(date) => {
            if (date) setSentimentFocusDate(date);
            setView('sentiment');
          }}
          onOpenManualJournalWithRole={(role) => {
            setManualJournalInitialRole(role);
            setManualJournalOpen(true);
          }}
          onSelectJournalEntry={setSelectedJournalEntry}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenMistakeBook={() => {
            setStatsFocusSubTab('mistakes');
            setView('stats');
          }}
          onJournalUpdated={() => void refreshJournal()}
          onToast={pushToast}
        />
      )}

      {/* ========== VIEW 3: FULLSCREEN STATS & JOURNAL PAGE ========== */}
      {view === 'stats' && (
        <StatsPage
          entries={visibleJournalEntries}
          stats={journalStats}
          loading={journalLoading}
          theme={settings.theme}
          coachReady={coachReady}
          dueMistakeCount={dueMistakeCount}
          focusSubTab={statsFocusSubTab}
          onFocusSubTabHandled={() => setStatsFocusSubTab(null)}
          mistakeRefreshNonce={mistakeRefreshNonce}
          coachHistoryRefreshNonce={coachHistoryRefreshNonce}
          onRefresh={() => void refreshJournal()}
          onSelectEntry={setSelectedJournalEntry}
          onDeleteEntry={async (id) => {
            try {
              await backend.journalDelete(id);
              await refreshJournal();
              pushToast(`已删除记录 #${id}`);
            } catch (err) {
              pushToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          }}
          onOpenStockChart={(code, name) => handleSwitchSymbol(code, name)}
          onStartBlindTest={() => setBlindLaunchOpen(true)}
          onStartMistakeReview={(entry) => void startMistakeReview(entry)}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onToast={pushToast}
        />
      )}

      {/* ========== VIEW 4: IN-APP GUIDE PAGE ========== */}
      {view === 'guide' && (
        <GuidePage
          onReplayTour={handleStartTour}
          onBackToChart={() => setView('chart')}
        />
      )}

      {/* ========== MODALS ========== */}
      <SymbolSearchModal
        open={searchModal.open}
        initialQuery={searchModal.initialQuery}
        mode={searchModal.mode}
        watchlistCodes={watchlistCodes}
        onSelect={(item: SymbolItem) => {
          if (searchModal.mode === 'watchlist') {
            if (!watchlistCodes.has(item.code)) {
              void handleToggleWatchlistCode(item.code, item.name);
            }
          } else {
            handleSwitchSymbol(item.code, item.name);
          }
          setSearchModal((s) => ({ ...s, open: false }));
        }}
        onAddWatchlist={(item) => void handleToggleWatchlistCode(item.code, item.name)}
        onClose={() => setSearchModal((s) => ({ ...s, open: false }))}
      />

      <IndicatorModal
        open={indicatorModalOpen}
        pane={activePane}
        onUpdatePane={updateActivePane}
        onClose={() => setIndicatorModalOpen(false)}
      />

      <BlindLaunchModal
        open={blindLaunchOpen}
        meta={meta}
        loading={blindLaunchLoading}
        onStart={(opts) => void startBlindTest(opts)}
        onClose={() => setBlindLaunchOpen(false)}
      />

      <BlindRevealModal
        open={blindRevealOpen}
        blind={blind}
        asOf={asOf}
        coachReady={coachReady}
        onOpenSettings={() => setSettingsModalOpen(true)}
        onRestart={() => void startBlindTest(lastBlindOpts)}
        onExit={() => {
          setBlind(null);
          setBlindRevealOpen(false);
          bumpPaneReload(activePane.id);
          void refreshJournal();
        }}
        onClose={() => setBlindRevealOpen(false)}
      />

      <SettingsModal
        open={settingsModalOpen}
        settings={settings}
        meta={meta}
        coachHasKey={coachHasKey}
        onCoachHasKeyChange={setCoachHasKey}
        onUpdateSettings={(next) => {
          const dirChanged = next.dataDir !== settings.dataDir;
          setSettings(next);
          if (dirChanged) {
            void loadWorkspaceData();
            bumpPaneReload(activePane.id);
          }
        }}
        onOpenWizard={() => setForceWizard(true)}
        onReplayTour={handleStartTour}
        onOpenGuide={() => setView('guide')}
        onClose={() => setSettingsModalOpen(false)}
      />

      <ManualJournalModal
        open={manualJournalOpen}
        code={activePane.code}
        name={activePane.name}
        date={cursorDate}
        stepTime={replay?.phase === 'active' ? replay.cursorTime : undefined}
        isReplay={replay?.phase === 'active'}
        initialRole={manualJournalInitialRole}
        onSaved={() => {
          void refreshJournal();
          setBottomTab('journal');
          pushToast('已记录判断并写入日志', 'success');
        }}
        onError={(msg) => pushToast(msg, 'error')}
        onClose={() => {
          setManualJournalOpen(false);
          setManualJournalInitialRole(undefined);
        }}
      />

      <JournalDetailModal
        entry={selectedJournalEntry}
        coachReady={coachReady}
        onOpenSettings={() => setSettingsModalOpen(true)}
        onCoachReviewed={() => setCoachHistoryRefreshNonce((n) => n + 1)}
        onClose={() => setSelectedJournalEntry(null)}
        onDelete={async (id) => {
          try {
            await backend.journalDelete(id);
            await refreshJournal();
            pushToast(`已删除记录 #${id}`);
          } catch (err) {
            pushToast(err instanceof Error ? err.message : '删除失败', 'error');
          }
        }}
      />

      {/* Toasts */}
      <div class="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} class={`toast-item ${t.type}`}>
            {t.type === 'success' && <CheckCircle2 size={14} strokeWidth={2} class="toast-ic" />}
            {t.type === 'error' && <AlertCircle size={14} strokeWidth={2} class="toast-ic" />}
            {t.type === 'warn' && <AlertTriangle size={14} strokeWidth={2} class="toast-ic" />}
            {t.type === 'info' && <Info size={14} strokeWidth={2} class="toast-ic" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>

      {/* Interactive Onboarding Spotlight Tour */}
      <OnboardingTour
        open={tourOpen}
        stepIndex={tourStep}
        onChangeStep={handleChangeTourStep}
        onFinish={handleCompleteTour}
        onSkip={handleCompleteTour}
      />

      {/* Global Tooltip Portal */}
      <TooltipHost />
    </div>
  );
}
