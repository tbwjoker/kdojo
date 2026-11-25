import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  Activity,
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronRight,
  Flame,
  History,
  Play,
  Search,
  Tag,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type {
  LadderStock,
  MarketEvent,
  MetaInfo,
  OverviewBucket,
  SentimentDay,
  SentimentOverviewBucket,
  ThemeItem,
  ThemeMode,
} from '../api/types';
import { SentimentCurveChart } from '../components/SentimentCurveChart';
import { SentimentOverviewSlider } from '../components/SentimentOverviewSlider';
import { tip } from '../components/Tooltip';
import { EmptyState, SkeletonRows, TopProgressBar } from '../components/UiPrimitives';
import { YearMonthPicker } from '../components/YearMonthPicker';
import marketEventsRaw from '../data/marketEvents.json';
import {
  formatAmount,
  formatMarketAmountYi,
  formatMv,
  formatPct,
  formatRatePct,
  parseBoardLadder,
  pctColorClass,
} from '../utils/format';
import {
  getMonthRange,
  loadSavedSentimentView,
  parseFlexibleDateInput,
  saveSentimentView,
  snapDateToTradingIdx,
} from '../utils/sentimentDates';

const MARKET_EVENTS = marketEventsRaw as MarketEvent[];

interface SentimentPageProps {
  meta: MetaInfo | null;
  theme: ThemeMode;
  asOf?: string;
  revealReasons?: boolean;
  focusDate?: string | null;
  onFocusDateHandled?: () => void;
  onOpenMinuteReplay: (code: string, name: string, date: string) => void;
  onOpenStockChart: (code: string, name: string) => void;
}

type Preset = '20' | '60' | '120' | '250' | 'all';

function detectPreset(
  range: { start: number; end: number },
  total: number
): Preset | null {
  if (total === 0) return null;
  if (range.start === 0 && range.end === total) return 'all';
  if (range.end === total) {
    const span = range.end - range.start;
    if (span === Math.min(20, total)) return '20';
    if (span === Math.min(60, total)) return '60';
    if (span === Math.min(120, total)) return '120';
    if (span === Math.min(250, total)) return '250';
  }
  return null;
}

export function SentimentPage({
  meta,
  theme,
  asOf,
  revealReasons = true,
  focusDate,
  onFocusDateHandled,
  onOpenMinuteReplay,
  onOpenStockChart,
}: SentimentPageProps) {
  const [series, setSeries] = useState<SentimentDay[]>([]);
  const [overview, setOverview] = useState<SentimentOverviewBucket[]>([]);
  const [overviewBucket, setOverviewBucket] = useState<OverviewBucket>('week');

  const [viewRange, setViewRange] = useState<{ start: number; end: number }>({ start: 0, end: 120 });
  const [startInput, setStartInput] = useState('');
  const [endInput, setEndInput] = useState('');
  const startDirtyRef = useRef(false);
  const endDirtyRef = useRef(false);
  const initializedRef = useRef(false);

  const [ymPickerOpen, setYmPickerOpen] = useState(false);
  const [activeEventDate, setActiveEventDate] = useState<string | null>(null);
  const [dateHint, setDateHint] = useState<{ text: string; kind: 'info' | 'warn' } | null>(null);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState('');
  const [rightSubTab, setRightSubTab] = useState<'ladder' | 'themes'>('ladder');
  const [ladder, setLadder] = useState<LadderStock[]>([]);
  const [themes, setThemes] = useState<ThemeItem[]>([]);
  const [expandedTheme, setExpandedTheme] = useState<string | null>(null);
  const [ladderFilter, setLadderFilter] = useState<'all' | 'limitup' | 'broken'>('all');
  const [loading, setLoading] = useState(false);
  const [ladderLoading, setLadderLoading] = useState(false);
  const [themesLoading, setThemesLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allDates = useMemo(() => series.map((d) => d.date), [series]);
  const activePreset = useMemo(() => detectPreset(viewRange, series.length), [viewRange, series.length]);

  const showHint = useCallback((text: string, kind: 'info' | 'warn' = 'info') => {
    setDateHint({ text, kind });
  }, []);

  // Auto-dismiss transient hint
  useEffect(() => {
    if (!dateHint) return;
    const t = window.setTimeout(() => setDateHint(null), 3600);
    return () => window.clearTimeout(t);
  }, [dateHint]);

  const loadLadder = useCallback((date: string) => {
    if (date) setSelectedDate(date);
  }, []);

  useEffect(() => {
    if (!selectedDate) return;
    let alive = true;
    setLadderLoading(true);
    setThemesLoading(true);
    setLadder([]);
    setThemes([]);
    Promise.all([
      backend.getLadder(selectedDate, revealReasons, asOf).catch(() => [] as LadderStock[]),
      backend.getThemes(selectedDate, asOf).catch(() => [] as ThemeItem[]),
    ])
      .then(([list, themeList]) => {
        if (!alive) return;
        setLadder(list);
        setThemes(revealReasons ? themeList : themeList.map((item) => ({ ...item, reason: undefined })));
        setExpandedTheme((prev) =>
          prev && themeList.some((item) => item.plate === prev) ? prev : themeList[0]?.plate ?? null
        );
      })
      .finally(() => {
        if (!alive) return;
        setLadderLoading(false);
        setThemesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedDate, asOf, revealReasons]);

  // Sync start/end text inputs whenever viewRange updates
  const syncInputsFromRange = useCallback(
    (range: { start: number; end: number }, list: SentimentDay[]) => {
      if (list.length === 0) return;
      const s = Math.max(0, Math.min(range.start, list.length - 1));
      const e = Math.max(s + 1, Math.min(range.end, list.length));
      setStartInput(list[s].date);
      setEndInput(list[e - 1].date);
      startDirtyRef.current = false;
      endDirtyRef.current = false;
    },
    []
  );

  const updateViewRange = useCallback(
    (next: { start: number; end: number }, clearEvent = true) => {
      if (series.length === 0) return;
      const s = Math.max(0, Math.min(next.start, series.length - 1));
      const e = Math.max(s + 1, Math.min(next.end, series.length));
      const clamped = { start: s, end: e };
      setViewRange(clamped);
      syncInputsFromRange(clamped, series);
      if (clearEvent) setActiveEventDate(null);
    },
    [series, syncInputsFromRange]
  );

  // Jump to a specific date with framing window and select its ladder
  const jumpToEventOrDate = useCallback(
    (targetDate: string, list: SentimentDay[], eventKey?: string) => {
      if (list.length === 0) return;
      const dates = list.map((d) => d.date);
      const snapped = snapDateToTradingIdx(dates, targetDate, 'nearest');
      if (snapped.idx < 0) return;

      const winStart = Math.max(0, snapped.idx - 15);
      const winEnd = Math.min(list.length, Math.max(winStart + 25, snapped.idx + 35));
      const next = { start: winStart, end: winEnd };
      setViewRange(next);
      syncInputsFromRange(next, list);
      setActiveEventDate(eventKey ?? null);
      void loadLadder(snapped.date);

      if (!snapped.exact) {
        showHint(`非交易日 ${targetDate} 已吸附至最近交易日 ${snapped.date}`, 'info');
      }
    },
    [loadLadder, showHint, syncInputsFromRange]
  );

  // Load full sentiment series once meta is ready
  useEffect(() => {
    if (!meta) return;
    let alive = true;
    setLoading(true);
    setError(null);

    backend
      .getSentiment(meta.dailyRange[0], meta.dailyRange[1])
      .then((list) => {
        if (!alive) return;
        setSeries(list);
        if (list.length === 0) return;

        initializedRef.current = true;
        // Priority 1: explicit deep-link focusDate (e.g., from Training page)
        if (focusDate) {
          jumpToEventOrDate(focusDate, list, MARKET_EVENTS.some((ev) => ev.date === focusDate) ? focusDate : undefined);
          onFocusDateHandled?.();
          return;
        }

        // Priority 2: restore saved range from localStorage
        const saved = loadSavedSentimentView();
        if (saved && saved.startDate && saved.endDate) {
          const dates = list.map((d) => d.date);
          const sSnap = snapDateToTradingIdx(dates, saved.startDate, 'ceil');
          const eSnap = snapDateToTradingIdx(dates, saved.endDate, 'floor');
          let sIdx = sSnap.idx;
          let eIdx = Math.max(sIdx + 1, eSnap.idx + 1);
          if (sIdx < 0 || eIdx <= sIdx) {
            const span = Math.min(list.length, 120);
            sIdx = Math.max(0, list.length - span);
            eIdx = list.length;
          }
          const restored = { start: sIdx, end: Math.min(list.length, eIdx) };
          setViewRange(restored);
          syncInputsFromRange(restored, list);
          const selDate =
            saved.selectedDate && dates.includes(saved.selectedDate)
              ? saved.selectedDate
              : list[restored.end - 1].date;
          void loadLadder(selDate);
          return;
        }

        // Priority 3: default 120 trading days
        const span = Math.min(list.length, 120);
        const defRange = { start: Math.max(0, list.length - span), end: list.length };
        setViewRange(defRange);
        syncInputsFromRange(defRange, list);
        void loadLadder(list[list.length - 1].date);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : '加载市场情绪周期失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [meta]);

  // Handle focusDate changes while already mounted
  useEffect(() => {
    if (!focusDate || series.length === 0) return;
    jumpToEventOrDate(
      focusDate,
      series,
      MARKET_EVENTS.some((ev) => ev.date === focusDate) ? focusDate : undefined
    );
    onFocusDateHandled?.();
  }, [focusDate, series, jumpToEventOrDate, onFocusDateHandled]);

  // Load overview curve for full-history slider
  useEffect(() => {
    if (!meta) return;
    let alive = true;
    backend
      .getSentimentOverview(overviewBucket)
      .then((res) => {
        if (alive) setOverview(res);
      })
      .catch(() => {
        if (alive) setOverview([]);
      });
    return () => {
      alive = false;
    };
  }, [meta, overviewBucket]);

  // Persist last viewed range in localStorage
  useEffect(() => {
    if (!initializedRef.current || series.length === 0) return;
    const s = series[Math.max(0, Math.min(viewRange.start, series.length - 1))]?.date;
    const e = series[Math.max(0, Math.min(viewRange.end - 1, series.length - 1))]?.date;
    if (s && e) {
      saveSentimentView({
        startDate: s,
        endDate: e,
        preset: activePreset,
        selectedDate: selectedDate || e,
      });
    }
  }, [viewRange, selectedDate, activePreset, series]);

  const applyPreset = (p: Preset) => {
    if (series.length === 0) return;
    const span = p === 'all' ? series.length : Math.min(series.length, Number(p));
    const next = { start: Math.max(0, series.length - span), end: series.length };
    updateViewRange(next);
    setDateHint(null);
  };

  // Apply explicit ISO date range [rawStart, rawEnd] with smart trading-day snapping
  const applyDateRange = useCallback(
    (rawStart: string, rawEnd: string, isPeriodShorthand: boolean) => {
      if (series.length === 0) return;
      const firstAvail = allDates[0];
      const lastAvail = allDates[allDates.length - 1];

      let sIso = rawStart;
      let eIso = rawEnd;
      if (sIso > eIso) {
        [sIso, eIso] = [eIso, sIso];
      }

      const snapNotes: string[] = [];

      // Boundary clamping check
      if (eIso < firstAvail) {
        const next = { start: 0, end: Math.min(series.length, 30) };
        updateViewRange(next);
        void loadLadder(firstAvail);
        showHint(`所选日期早于数据起点，已吸附至 ${firstAvail}`, 'warn');
        return;
      }
      if (sIso > lastAvail) {
        const next = { start: Math.max(0, series.length - 30), end: series.length };
        updateViewRange(next);
        void loadLadder(lastAvail);
        showHint(`所选日期晚于数据终点，已吸附至 ${lastAvail}`, 'warn');
        return;
      }

      const sSnap = snapDateToTradingIdx(allDates, sIso, isPeriodShorthand ? 'ceil' : 'nearest');
      const eSnap = snapDateToTradingIdx(allDates, eIso, isPeriodShorthand ? 'floor' : 'nearest');

      let sIdx = sSnap.idx;
      let eIdx = eSnap.idx;

      if (sIdx > eIdx) {
        // Range fell entirely inside a holiday gap -> snap both to nearest trading day
        const midSnap = snapDateToTradingIdx(allDates, sIso, 'nearest');
        sIdx = midSnap.idx;
        eIdx = midSnap.idx;
      }

      if (!isPeriodShorthand) {
        if (!sSnap.exact) snapNotes.push(`${sIso} → ${sSnap.date}`);
        if (eIso !== sIso && !eSnap.exact) snapNotes.push(`${eIso} → ${eSnap.date}`);
      } else {
        if (sIso < firstAvail) snapNotes.push(`起点吸附至 ${firstAvail}`);
        if (eIso > lastAvail) snapNotes.push(`终点吸附至 ${lastAvail}`);
      }

      // If single day or ultra-narrow (<2 bars), frame a 40-day window centered on that day and select it
      if (sIdx === eIdx) {
        const winS = Math.max(0, sIdx - 15);
        const winE = Math.min(series.length, Math.max(winS + 20, sIdx + 25));
        updateViewRange({ start: winS, end: winE });
        void loadLadder(allDates[sIdx]);
        showHint(
          snapNotes.length > 0
            ? `非交易日已吸附 (${snapNotes.join('，')})，已定位至 ${allDates[sIdx]}`
            : `已定位至 ${allDates[sIdx]}`,
          'info'
        );
        return;
      }

      updateViewRange({ start: sIdx, end: eIdx + 1 });
      void loadLadder(allDates[eIdx]);
      if (snapNotes.length > 0) {
        showHint(`非交易日自动吸附：${snapNotes.join('，')}`, 'info');
      } else {
        setDateHint(null);
      }
    },
    [series, allDates, updateViewRange, loadLadder, showHint]
  );

  const handleCommitDateInputs = (source: 'start' | 'end' | 'both') => {
    if (series.length === 0) return;
    const pStart = parseFlexibleDateInput(startInput);
    const pEnd = parseFlexibleDateInput(endInput);

    if (source === 'start') {
      if (!pStart) {
        showHint('日期格式无法识别，支持 2024-09-24 / 20240924 / 2024-09 / 2024', 'warn');
        return;
      }
      if ((pStart.kind === 'year' || pStart.kind === 'month') && !endDirtyRef.current) {
        applyDateRange(pStart.start, pStart.end, true);
        setYmPickerOpen(false);
        return;
      }
      if (pEnd) {
        if (pStart.start > pEnd.end && !endDirtyRef.current) {
          // User typed a newer date in start box -> jump to that date cleanly
          applyDateRange(pStart.start, pStart.end, false);
        } else {
          applyDateRange(pStart.start, pEnd.end, pStart.kind !== 'day' || pEnd.kind !== 'day');
        }
        setYmPickerOpen(false);
        return;
      }
      applyDateRange(pStart.start, pStart.end, pStart.kind !== 'day');
      setYmPickerOpen(false);
      return;
    }

    if (source === 'end') {
      if (!pEnd) {
        showHint('日期格式无法识别，支持 2024-09-24 / 20240924 / 2024-09 / 2024', 'warn');
        return;
      }
      if ((pEnd.kind === 'year' || pEnd.kind === 'month') && !startDirtyRef.current) {
        applyDateRange(pEnd.start, pEnd.end, true);
        setYmPickerOpen(false);
        return;
      }
      if (pStart) {
        if (pEnd.end < pStart.start && !startDirtyRef.current) {
          // User typed an older date in end box -> show 60 trading days ending on that date
          const snapEnd = snapDateToTradingIdx(allDates, pEnd.end, 'nearest');
          const winStart = Math.max(0, snapEnd.idx - 59);
          updateViewRange({ start: winStart, end: snapEnd.idx + 1 });
          void loadLadder(snapEnd.date);
          if (!snapEnd.exact) {
            showHint(`非交易日 ${pEnd.end} 已吸附至最近交易日 ${snapEnd.date}`, 'info');
          }
        } else {
          applyDateRange(pStart.start, pEnd.end, pStart.kind !== 'day' || pEnd.kind !== 'day');
        }
        setYmPickerOpen(false);
        return;
      }
      applyDateRange(pEnd.start, pEnd.end, pEnd.kind !== 'day');
      setYmPickerOpen(false);
      return;
    }

    // source === 'both' (Apply button)
    if (!pStart && !pEnd) {
      showHint('请输入有效日期：2024-09-24 / 20240924 / 2024-09 / 2024', 'warn');
      return;
    }
    const s = pStart ?? pEnd!;
    const e = pEnd ?? pStart!;
    applyDateRange(s.start, e.end, s.kind !== 'day' || e.kind !== 'day');
    setYmPickerOpen(false);
  };

  const selectedDay = series.find((d) => d.date === selectedDate) ?? null;
  const boardChips = selectedDay ? parseBoardLadder(selectedDay.boardLadder) : [];
  const filteredLadder = ladder.filter((item) => {
    if (ladderFilter === 'limitup') return item.isLimitUp;
    if (ladderFilter === 'broken') return item.broken;
    return true;
  });

  // Options for ladder date selector: visible window dates (plus selectedDate if outside)
  const ladderDateOptions = useMemo(() => {
    if (series.length === 0) return [];
    const s = Math.max(0, Math.min(viewRange.start, series.length - 1));
    const e = Math.max(s + 1, Math.min(viewRange.end, series.length));
    const visibleSlice = series.slice(s, e).reverse().slice(0, 180);
    if (selectedDate && !visibleSlice.some((d) => d.date === selectedDate)) {
      const found = series.find((d) => d.date === selectedDate);
      if (found) return [found, ...visibleSlice];
    }
    return visibleSlice;
  }, [series, viewRange, selectedDate]);

  return (
    <div class="full-page">
      <TopProgressBar active={loading || ladderLoading || themesLoading} />

      <div class="page-toolbar">
        <span class="page-title">
          <Activity size={15} strokeWidth={1.8} class="text-up" />
          A 股市场情绪周期
        </span>

        <div class="seg-group" role="group" aria-label="区间预设">
          {(
            [
              ['20', '20日'],
              ['60', '60日'],
              ['120', '120日'],
              ['250', '近1年'],
              ['all', '全部'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              class={`seg-btn num ${activePreset === k ? 'active' : ''}`}
              onClick={() => applyPreset(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div class="tb-divider" />

        {/* Flexible Date Input + Year/Month Quick Jump Popover */}
        <div class="date-jump-wrap">
          <button
            type="button"
            class={`btn btn-sm ${ymPickerOpen ? 'btn-active' : ''}`}
            data-ym-trigger
            data-testid="ym-picker-trigger"
            onClick={() => setYmPickerOpen((o) => !o)}
            {...tip('按年份/月份快速定位（两次点击即达）')}
          >
            <Calendar size={12} strokeWidth={1.9} />
            <span>年月</span>
          </button>

          <input
            type="text"
            class="input input-sm mono date-text-input"
            data-ym-trigger
            data-testid="sentiment-start-input"
            aria-label="开始日期"
            placeholder="2024-09-24 / 2024"
            value={startInput}
            onClick={() => setYmPickerOpen(true)}
            onInput={(e) => {
              startDirtyRef.current = true;
              setStartInput((e.target as HTMLInputElement).value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCommitDateInputs('start');
              }
            }}
            {...tip('支持 2024-09-24 / 20240924 / 2024-09 / 2024，回车生效')}
          />

          <span class="text-muted">至</span>

          <input
            type="text"
            class="input input-sm mono date-text-input"
            data-ym-trigger
            data-testid="sentiment-end-input"
            aria-label="结束日期"
            placeholder="2024-10-08 / 2024-10"
            value={endInput}
            onClick={() => setYmPickerOpen(true)}
            onInput={(e) => {
              endDirtyRef.current = true;
              setEndInput((e.target as HTMLInputElement).value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCommitDateInputs('end');
              }
            }}
            {...tip('支持 2024-09-24 / 20240924 / 2024-09 / 2024，回车生效')}
          />

          <button
            type="button"
            class="btn btn-sm btn-primary"
            data-testid="sentiment-apply-date"
            disabled={loading || series.length === 0}
            onClick={() => handleCommitDateInputs('both')}
          >
            <Search size={12} strokeWidth={2} />
            定位
          </button>

          {ymPickerOpen && (
            <YearMonthPicker
              open={ymPickerOpen}
              activeDate={startInput || selectedDate || meta?.dailyRange[1] || ''}
              dataRange={meta?.dailyRange ?? null}
              onSelectYear={(y) => applyDateRange(`${y}-01-01`, `${y}-12-31`, true)}
              onSelectMonth={(y, m) => {
                const r = getMonthRange(y, m);
                applyDateRange(r.start, r.end, true);
              }}
              onClose={() => setYmPickerOpen(false)}
            />
          )}
        </div>

        {dateHint ? (
          <span
            class={`badge ${dateHint.kind === 'warn' ? 'badge-warn' : 'badge-accent'}`}
            style={{ marginLeft: 'auto' }}
            data-testid="sentiment-date-hint"
          >
            {dateHint.text}
          </span>
        ) : (
          <span class="text-muted" style={{ fontSize: '11px', marginLeft: 'auto' }}>
            支持键入 2024 / 2024-09 / 20240924 回车定位 · 滚轮缩放 · 拖拽平移
          </span>
        )}
      </div>

      {/* Historical Market Events Quick Bar */}
      <div class="events-ribbon" aria-label="历史行情事件快捷跳转">
        <span class="events-ribbon-label">
          <History size={12} strokeWidth={1.9} class="text-accent" />
          历史事件
        </span>
        <div class="events-chips-scroll">
          {MARKET_EVENTS.map((ev) => {
            const isActive = activeEventDate === ev.date;
            return (
              <button
                key={ev.date}
                type="button"
                class={`event-chip tag-${ev.tag} ${isActive ? 'active' : ''}`}
                data-testid={`event-chip-${ev.date}`}
                onClick={() => jumpToEventOrDate(ev.date, series, ev.date)}
                {...tip(`${ev.date} ${ev.title}：${ev.summary}`)}
              >
                <span class="event-chip-dot" />
                <span class="mono">{ev.date}</span>
                <span class="event-chip-title">{ev.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 16px',
            background: 'var(--up-soft)',
            borderBottom: '1px solid var(--up-border)',
            color: 'var(--up-text)',
            fontSize: '12px',
          }}
        >
          <AlertCircle size={14} strokeWidth={1.8} />
          <span>{error}</span>
        </div>
      )}

      <div class="sentiment-grid">
        {/* Left: 3 synchronized multi-year curves + bottom full-history overview slider */}
        <div class="sentiment-left-wrap">
          <div class="sentiment-left">
            {series.length > 0 ? (
              <>
                <SentimentCurveChart
                  title="涨停家数 vs 跌停家数"
                  subtitle="红柱涨停 · 绿线跌停"
                  data={series}
                  kind="limits"
                  theme={theme}
                  selectedDate={selectedDate}
                  hoveredIdx={hoveredIdx}
                  viewRange={viewRange}
                  onHoverIdx={setHoveredIdx}
                  onSelectDate={(d) => void loadLadder(d)}
                  onChangeViewRange={(r) => updateViewRange(r)}
                  height={172}
                />
                <SentimentCurveChart
                  title="炸板率 & 连板高度"
                  subtitle="琥珀线炸板率(右轴) · 紫柱最高连板(左轴)"
                  data={series}
                  kind="broken_board"
                  theme={theme}
                  selectedDate={selectedDate}
                  hoveredIdx={hoveredIdx}
                  viewRange={viewRange}
                  onHoverIdx={setHoveredIdx}
                  onSelectDate={(d) => void loadLadder(d)}
                  onChangeViewRange={(r) => updateViewRange(r)}
                  height={172}
                />
                <SentimentCurveChart
                  title="昨日涨停 / 连板今日溢价"
                  subtitle="红绿柱昨涨停均涨幅 · 蓝线昨连板均涨幅"
                  data={series}
                  kind="yday_ret"
                  theme={theme}
                  selectedDate={selectedDate}
                  hoveredIdx={hoveredIdx}
                  viewRange={viewRange}
                  onHoverIdx={setHoveredIdx}
                  onSelectDate={(d) => void loadLadder(d)}
                  onChangeViewRange={(r) => updateViewRange(r)}
                  height={172}
                />
              </>
            ) : loading ? (
              <>
                {[0, 1, 2].map((i) => (
                  <div key={i} class="curve-card" style={{ padding: '14px' }}>
                    <div class="kd-skeleton" style={{ width: '180px', height: '14px', marginBottom: '12px' }} />
                    <div class="kd-skeleton" style={{ width: '100%', height: '160px' }} />
                  </div>
                ))}
              </>
            ) : (
              <EmptyState
                icon={<Activity size={20} strokeWidth={1.6} />}
                title="暂无市场情绪数据"
                description="请检查本地行情数据目录中是否已生成情绪数据"
              />
            )}
          </div>

          {/* Full-history overview minimap range slider */}
          {series.length > 0 && (
            <div class="sentiment-overview-dock">
              <SentimentOverviewSlider
                overview={overview}
                bucket={overviewBucket}
                onChangeBucket={setOverviewBucket}
                series={series}
                viewRange={viewRange}
                theme={theme}
                onChangeViewRange={(r) => updateViewRange(r)}
                onResetAll={() => applyPreset('all')}
              />
            </div>
          )}
        </div>

        {/* Right: Selected Day Summary + Ladder / Themes Sub-tabs + 1-click Minute Replay */}
        <aside class="sentiment-right">
          <div class="panel-section-head">
            <div>
              <div class="panel-section-title">
                {rightSubTab === 'ladder' ? '当日连板梯队' : '当日题材排行'}
              </div>
              <div class="panel-section-sub">
                {rightSubTab === 'ladder'
                  ? '悬停题材看原因 · 点股看日K · 点分时回放'
                  : '按涨停数降序 · 点击题材展开涨停股与龙头'}
              </div>
            </div>
            <select
              class="tb-select tb-select-sm mono"
              value={selectedDate}
              onChange={(e) => void loadLadder((e.target as HTMLSelectElement).value)}
            >
              {ladderDateOptions.map((d) => (
                <option key={d.date} value={d.date}>
                  {d.date} (涨停{d.nLimitUp})
                </option>
              ))}
            </select>
          </div>

          <div class="seg-group" style={{ width: '100%' }} role="tablist" aria-label="右侧子标签">
            <button
              type="button"
              role="tab"
              aria-selected={rightSubTab === 'ladder'}
              data-testid="sentiment-subtab-ladder"
              class={`seg-btn ${rightSubTab === 'ladder' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setRightSubTab('ladder')}
            >
              <Flame size={12} strokeWidth={1.8} />
              <span>梯队 ({ladder.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightSubTab === 'themes'}
              data-testid="sentiment-subtab-themes"
              class={`seg-btn ${rightSubTab === 'themes' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setRightSubTab('themes')}
            >
              <Tag size={12} strokeWidth={1.8} />
              <span>题材 ({themes.length})</span>
            </button>
          </div>

          {selectedDay && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                <div class="kv-card">
                  <div class="kv-label">涨停 / 跌停</div>
                  <div class="kv-value" style={{ fontSize: '13px' }}>
                    <span class="text-up">{selectedDay.nLimitUp}</span> /{' '}
                    <span class="text-down">{selectedDay.nLimitDown}</span>
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">炸板率</div>
                  <div class="kv-value text-warn" style={{ fontSize: '13px' }}>
                    {formatRatePct(selectedDay.brokenRate)}
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">高度 / 成交</div>
                  <div class="kv-value" style={{ fontSize: '12px' }}>
                    <span class="text-board">{selectedDay.maxBoard}板</span>{' '}
                    <span class="text-muted" style={{ fontSize: '10.5px' }}>
                      {formatMarketAmountYi(selectedDay.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {boardChips.length > 0 && rightSubTab === 'ladder' && (
                <div class="chips-wrap num">
                  {boardChips.map(([b, cnt]) => (
                    <span key={b} class={`ladder-chip ${b >= 3 ? 'hot' : ''}`}>
                      {b === 1 ? '首板' : `${b}板`} <b>{cnt}</b>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}

          {rightSubTab === 'ladder' ? (
            <>
              <div class="seg-group" style={{ width: '100%' }}>
                {(
                  [
                    ['all', `全部 ${ladder.length}`],
                    ['limitup', `涨停 ${ladder.filter((x) => x.isLimitUp).length}`],
                    ['broken', `炸板 ${ladder.filter((x) => x.broken).length}`],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    class={`seg-btn num ${ladderFilter === k ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setLadderFilter(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div style={{ flex: 1, overflowY: 'auto' }}>
                {ladderLoading && ladder.length === 0 ? (
                  <SkeletonRows rows={9} />
                ) : filteredLadder.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Flame size={18} strokeWidth={1.6} />}
                    title="当日无符合条件的个股"
                    description="可切换上方筛选维度查看当日完整梯队"
                    actionLabel={ladderFilter !== 'all' ? '显示全部' : undefined}
                    onAction={ladderFilter !== 'all' ? () => setLadderFilter('all') : undefined}
                  />
                ) : (
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>股票 / 题材</th>
                        <th>梯队</th>
                        <th class="td-right">涨幅</th>
                        <th class="td-right">成交/换手</th>
                        <th class="td-right">回放</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLadder.map((s) => (
                        <tr key={s.code} class="clickable" onClick={() => onOpenStockChart(s.code, s.name)}>
                          <td style={{ whiteSpace: 'normal' }}>
                            <div
                              style={{ fontWeight: 600, color: 'var(--text-bright)' }}
                              {...(s.reason ? tip(`涨停归因：${s.reason}`, undefined, 'top') : {})}
                            >
                              {s.name}
                            </div>
                            <div class="text-muted mono" style={{ fontSize: '10px' }}>
                              {s.code} · {formatMv(s.circMv)}
                            </div>
                            {s.plates && s.plates.length > 0 && (
                              <div class="theme-pills-wrap" style={{ marginTop: '3px' }}>
                                {s.plates.map((pl) => (
                                  <span
                                    key={pl.name}
                                    class="theme-pill theme-pill-xs"
                                    onClick={(e) => e.stopPropagation()}
                                    {...(pl.reason || s.reason
                                      ? tip(`${pl.name}：${pl.reason || s.reason}`, undefined, 'top')
                                      : {})}
                                  >
                                    {pl.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td>
                            {s.broken ? (
                              <span class="badge badge-warn">炸板</span>
                            ) : s.board >= 2 ? (
                              <span class="badge badge-up">{s.board}连板</span>
                            ) : (
                              <span class="badge badge-up">首板</span>
                            )}
                          </td>
                          <td class={`td-right ${pctColorClass(s.pctChg)}`} style={{ fontWeight: 600 }}>
                            {formatPct(s.pctChg)}
                          </td>
                          <td class="td-right">
                            <div>{formatAmount(s.amount)}</div>
                            <div class="text-muted" style={{ fontSize: '10px' }}>
                              换 {s.turnover === null ? '—' : `${s.turnover.toFixed(1)}%`}
                            </div>
                          </td>
                          <td class="td-right">
                            <button
                              type="button"
                              class="btn btn-sm btn-primary"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenMinuteReplay(s.code, s.name, selectedDate);
                              }}
                            >
                              <Play size={10} strokeWidth={2.2} fill="currentColor" />
                              分时
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          ) : (
            <div style={{ flex: 1, overflowY: 'auto' }} data-testid="sentiment-themes-list">
              {themesLoading && themes.length === 0 ? (
                <SkeletonRows rows={6} />
              ) : themes.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Tag size={18} strokeWidth={1.6} />}
                  title={meta?.extras?.themes ? '当日无题材归因记录' : '未导入题材数据'}
                  description={
                    meta?.extras?.themes
                      ? `${selectedDate} 未匹配到涨停题材聚合，可切换 2019 年后的交易日`
                      : '本地数据目录未检测到 extras/xgb_limitup.parquet，导入后自动展示每日题材排行'
                  }
                />
              ) : (
                <div class="theme-rank-list">
                  {themes.map((th, idx) => {
                    const isOpen = expandedTheme === th.plate;
                    const leaderCodes = new Set(th.leaders.map((l) => l.code));
                    const extraStocks = ladder.filter(
                      (s) =>
                        s.isLimitUp &&
                        !leaderCodes.has(s.code) &&
                        s.plates?.some((p) => p.name === th.plate)
                    );
                    return (
                      <div key={th.plate} class={`theme-rank-card ${isOpen ? 'open' : ''}`}>
                        <button
                          type="button"
                          class="theme-rank-head"
                          data-testid={`theme-card-${idx}`}
                          onClick={() => setExpandedTheme(isOpen ? null : th.plate)}
                        >
                          <span class="theme-rank-idx num">{idx + 1}</span>
                          <span class="theme-rank-name">{th.plate}</span>
                          <span class="badge badge-up num">{th.count}家涨停</span>
                          <span class="badge badge-board num">最高{th.maxBoard}板</span>
                          <span class="text-muted" style={{ marginLeft: 'auto', display: 'inline-flex' }}>
                            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </span>
                        </button>

                        {th.reason && (
                          <div class="theme-rank-reason">{th.reason}</div>
                        )}

                        {isOpen && (
                          <div class="theme-rank-body">
                            <div class="kv-label" style={{ marginBottom: '4px' }}>
                              前排龙头（按连板高度与首封时间排序）
                            </div>
                            <div class="theme-leaders-list">
                              {th.leaders.map((ld) => (
                                <div
                                  key={ld.code}
                                  class="theme-leader-row"
                                  onClick={() => onOpenStockChart(ld.code, ld.name)}
                                >
                                  <div style={{ minWidth: 0 }}>
                                    <span style={{ fontWeight: 600, color: 'var(--text-bright)' }}>
                                      {ld.name}
                                    </span>{' '}
                                    <span class="mono text-muted" style={{ fontSize: '10.5px' }}>
                                      {ld.code.slice(0, 6)}
                                    </span>
                                  </div>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                    <span class="badge badge-up num">
                                      {ld.board >= 2 ? `${ld.board}板` : '首板'}
                                    </span>
                                    {ld.firstLimitTime && (
                                      <span class="mono text-muted" style={{ fontSize: '10.5px' }}>
                                        首封 {ld.firstLimitTime.slice(0, 5)}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      class="btn btn-sm btn-ghost"
                                      style={{ height: '20px', padding: '0 6px', fontSize: '10.5px' }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenMinuteReplay(ld.code, ld.name, selectedDate);
                                      }}
                                    >
                                      <Play size={9} strokeWidth={2.2} fill="currentColor" />
                                      分时
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>

                            {extraStocks.length > 0 && (
                              <div style={{ marginTop: '8px' }}>
                                <div class="kv-label" style={{ marginBottom: '4px' }}>
                                  同题材其他涨停 ({extraStocks.length})
                                </div>
                                <div class="chips-wrap">
                                  {extraStocks.map((ex) => (
                                    <button
                                      key={ex.code}
                                      type="button"
                                      class="ladder-chip"
                                      onClick={() => onOpenStockChart(ex.code, ex.name)}
                                      {...(ex.reason ? tip(ex.reason, undefined, 'top') : {})}
                                    >
                                      {ex.name} <b>{ex.board}板</b>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
