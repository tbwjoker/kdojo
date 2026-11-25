import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  Activity,
  Bookmark,
  ChevronDown,
  ChevronUp,
  EyeOff,
  FileBarChart2,
  Flame,
  Lock,
  Newspaper,
  Play,
  Plus,
  Search,
  Star,
  Tag,
  X,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type {
  Bar,
  DayInfo,
  LadderStock,
  NewsItem,
  SentimentDay,
  StockPlate,
  WatchlistItem,
} from '../api/types';
import type { RightTab } from '../state/types';
import {
  formatAmount,
  formatMarketAmountYi,
  formatMv,
  formatPct,
  formatPrice,
  formatRatePct,
  formatVolumeShares,
  normalizeRateRatio,
  parseBoardLadder,
  pctColorClass,
  shiftCalendarDays,
} from '../utils/format';
import { Sparkline } from './Sparkline';
import { tip } from './Tooltip';
import {
  EmptyState,
  SkeletonCardGrid,
  SkeletonRows,
  SkeletonSparkCards,
  TopProgressBar,
} from './UiPrimitives';

interface RightPanelProps {
  activeTab: RightTab;
  onChangeTab: (t: RightTab) => void;
  activeCode: string;
  activeName: string;
  /** Strictly the active cursor date (<= replay/blind cursor) */
  cursorDate: string;
  /** Active cursor HH:MM when in intraday replay or minute blind */
  cursorTime?: string;
  asOf?: string;
  /** Date used for Sentiment tab (prev trading day in intraday replay / minute blind test!) */
  sentimentDate: string;
  isIntradaySentimentPrev: boolean;
  /** True when in replay or blind intraday and cursorTime < 15:00 (post-close attribution & EOD dayInfo hidden) */
  isCursorUnclosed: boolean;
  /** Intraday forming bar aggregated strictly from 1m bars <= cursorTime (when isCursorUnclosed) */
  formingBar?: Bar | null;
  isBlindHidden: boolean;
  isReplayOrBlind: boolean;
  hideThemesInBlind?: boolean;
  /** Optional current stock's plates (passed from App or resolved via ladder) */
  activeStockPlates?: StockPlate[];
  activeStockReason?: string | null;
  watchlist: WatchlistItem[];
  onSelectSymbol: (code: string, name?: string) => void;
  onAddWatchlist: () => void;
  onToggleCurrentWatchlist: () => void;
  onRemoveWatchlist: (code: string) => void;
  onOpenMinuteReplayFromLadder: (code: string, name: string, date: string) => void;
}

export function RightPanel({
  activeTab,
  onChangeTab,
  activeCode,
  activeName,
  cursorDate,
  cursorTime,
  asOf,
  sentimentDate,
  isIntradaySentimentPrev,
  isCursorUnclosed,
  formingBar = null,
  isBlindHidden,
  isReplayOrBlind,
  hideThemesInBlind = false,
  activeStockPlates,
  activeStockReason,
  watchlist,
  onSelectSymbol,
  onAddWatchlist,
  onToggleCurrentWatchlist,
  onRemoveWatchlist,
  onOpenMinuteReplayFromLadder,
}: RightPanelProps) {
  const [dayInfo, setDayInfo] = useState<DayInfo | null>(null);
  const [prevDayInfo, setPrevDayInfo] = useState<DayInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);

  const [sentSeries, setSentSeries] = useState<SentimentDay[]>([]);
  const [sentLoading, setSentLoading] = useState(false);

  const [ladder, setLadder] = useState<LadderStock[]>([]);
  const [ladderLoading, setLadderLoading] = useState(false);
  const [ladderFilter, setLadderFilter] = useState<'all' | 'limitup' | 'broken'>('all');

  // News telegraph panel state
  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsQuery, setNewsQuery] = useState('');
  const [expandedNewsIds, setExpandedNewsIds] = useState<Record<string, boolean>>({});
  const [freshNewsIds, setFreshNewsIds] = useState<Set<string>>(new Set());
  const seenNewsIdsRef = useRef<Set<string>>(new Set());
  const newsContextKeyRef = useRef<string>('');

  const inWatchlist = watchlist.some((w) => w.code === activeCode);

  // Post-close attribution visibility rules (SPEC v0.4)
  // - Intraday before 15:00 in replay/blind: today hasn't closed yet -> use previous closed day & never leak today's reason
  // - Blind test before reveal: reasons hidden; only plates.name allowed (unless hideThemesInBlind)
  const effectiveLadderDate = isCursorUnclosed ? sentimentDate : cursorDate;
  const canRevealReasons = !isBlindHidden && !isCursorUnclosed;

  useEffect(() => {
    if (!activeCode || !cursorDate) return;
    let alive = true;
    setInfoLoading(true);
    setDayInfo(null);
    setPrevDayInfo(null);

    if (isCursorUnclosed) {
      // Intraday unclosed cursor: ONLY read pre-open constants (preClose/limitUp/limitDown/isSt)
      // from cursorDate and strip ALL end-of-day fields; load yesterday's closed fundamentals separately.
      const prevReq =
        sentimentDate && sentimentDate < cursorDate
          ? backend.getDayInfo(activeCode, sentimentDate).catch(() => null)
          : Promise.resolve(null);
      Promise.all([
        backend.getDayInfo(activeCode, cursorDate).catch(() => null),
        prevReq,
      ])
        .then(([todayRaw, prevRes]) => {
          if (!alive) return;
          if (todayRaw) {
            setDayInfo({
              date: todayRaw.date,
              preClose: todayRaw.preClose,
              limitUp: todayRaw.limitUp,
              limitDown: todayRaw.limitDown,
              isSt: todayRaw.isSt,
              isLimitUp: false,
              touchedUp: false,
              broken: false,
              board: 0,
              pctChg: 0,
              turnover: 0,
              turnoverFree: 0,
              volumeRatio: 0,
              pe: null,
              peTtm: null,
              pb: null,
              totalMv: 0,
              circMv: 0,
            });
          } else {
            setDayInfo(null);
          }
          setPrevDayInfo(prevRes);
        })
        .finally(() => {
          if (alive) setInfoLoading(false);
        });
    } else {
      backend
        .getDayInfo(activeCode, cursorDate)
        .then((res) => {
          if (alive) setDayInfo(res);
        })
        .catch(() => {
          if (alive) setDayInfo(null);
        })
        .finally(() => {
          if (alive) setInfoLoading(false);
        });
    }
    return () => {
      alive = false;
    };
  }, [activeCode, cursorDate, sentimentDate, isCursorUnclosed]);

  useEffect(() => {
    if (!sentimentDate) return;
    let alive = true;
    setSentLoading(true);
    setSentSeries((prev) => (isBlindHidden ? [] : prev.filter((d) => d.date <= sentimentDate)));
    const start = shiftCalendarDays(sentimentDate, -50);
    backend
      .getSentiment(start, sentimentDate)
      .then((res) => {
        if (alive) setSentSeries(res.filter((d) => d.date <= sentimentDate));
      })
      .catch(() => {
        if (alive) setSentSeries([]);
      })
      .finally(() => {
        if (alive) setSentLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [sentimentDate, isBlindHidden]);

  useEffect(() => {
    if (!effectiveLadderDate || isBlindHidden) {
      setLadder([]);
      return;
    }
    let alive = true;
    setLadderLoading(true);
    setLadder([]);
    backend
      .getLadder(effectiveLadderDate, canRevealReasons, asOf)
      .then((res) => {
        if (alive) setLadder(res);
      })
      .catch(() => {
        if (alive) setLadder([]);
      })
      .finally(() => {
        if (alive) setLadderLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [effectiveLadderDate, isBlindHidden, canRevealReasons, asOf]);

  // Compute strict news query window [start, end]
  const newsWindow = useMemo(() => {
    if (!cursorDate) return null;
    if (isReplayOrBlind) {
      if (cursorTime) {
        const hhmm = cursorTime.length === 5 ? `${cursorTime}:00` : cursorTime;
        return {
          start: `${shiftCalendarDays(cursorDate, -1)} ${hhmm}`,
          end: `${cursorDate} ${hhmm}`,
        };
      }
      return {
        start: `${shiftCalendarDays(cursorDate, -1)} 15:00:00`,
        end: `${cursorDate} 15:00:00`,
      };
    }
    return {
      start: `${shiftCalendarDays(cursorDate, -1)} 15:00:00`,
      end: `${cursorDate} 15:30:00`,
    };
  }, [cursorDate, cursorTime, isReplayOrBlind]);

  // Fetch news telegraphs whenever active tab is 'news' and cursor/query changes
  useEffect(() => {
    if (activeTab !== 'news' || !newsWindow) return;
    let alive = true;
    const ctxKey = `${isReplayOrBlind ? 'replay' : 'normal'}:${isBlindHidden ? 'blind' : activeCode}:${newsQuery.trim()}`;
    const isSameReplayStream =
      isReplayOrBlind && newsContextKeyRef.current === ctxKey && seenNewsIdsRef.current.size > 0;
    if (newsContextKeyRef.current !== ctxKey) {
      seenNewsIdsRef.current = new Set();
      newsContextKeyRef.current = ctxKey;
    }

    setNewsLoading(true);
    if (!isSameReplayStream) {
      setNewsItems([]);
    }
    backend
      .getNews({
        start: newsWindow.start,
        end: newsWindow.end,
        limit: 80,
        query: newsQuery.trim() || undefined,
      })
      .then((res) => {
        if (!alive) return;
        // Strict client-side guard: never show items after cursor moment
        const strict = res.filter((it) => it.time <= newsWindow.end);
        const newlyAdded = new Set<string>();
        if (isSameReplayStream) {
          for (const it of strict) {
            const key = String(it.id);
            if (!seenNewsIdsRef.current.has(key)) {
              newlyAdded.add(key);
            }
          }
        }
        for (const it of strict) {
          seenNewsIdsRef.current.add(String(it.id));
        }
        setFreshNewsIds(newlyAdded);
        setNewsItems(strict);
      })
      .catch(() => {
        if (alive) setNewsItems([]);
      })
      .finally(() => {
        if (alive) setNewsLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [activeTab, newsWindow, newsQuery, isReplayOrBlind, isBlindHidden, activeCode]);

  const recent20 = sentSeries.slice(-20);
  const curSent = recent20.length > 0 ? recent20[recent20.length - 1] : null;
  const prevSent = recent20.length > 1 ? recent20[recent20.length - 2] : null;
  const boardChips = curSent ? parseBoardLadder(curSent.boardLadder) : [];

  const filteredLadder = ladder.filter((item) => {
    if (ladderFilter === 'limitup') return item.isLimitUp;
    if (ladderFilter === 'broken') return item.broken;
    return true;
  });

  // Resolve current stock's plates either from prop or from ladder match
  const currentLadderEntry = useMemo(
    () => ladder.find((l) => l.code === activeCode) ?? null,
    [ladder, activeCode]
  );
  const infoPlates = activeStockPlates ?? currentLadderEntry?.plates ?? [];
  const infoReason = canRevealReasons
    ? activeStockReason ?? currentLadderEntry?.reason ?? null
    : null;

  const isTabBusy =
    (activeTab === 'info' && infoLoading) ||
    (activeTab === 'sentiment' && sentLoading) ||
    (activeTab === 'ladder' && ladderLoading) ||
    (activeTab === 'news' && newsLoading);

  const formatNewsTimeLabel = (timeStr: string): string => {
    const itemDate = timeStr.slice(0, 10);
    const hhmm = timeStr.slice(11, 16);
    if (isBlindHidden) {
      if (itemDate === cursorDate) return `当日 ${hhmm}`;
      return `前日 ${hhmm}`;
    }
    if (itemDate === cursorDate) return hhmm;
    return `${timeStr.slice(5, 10)} ${hhmm}`;
  };

  return (
    <aside class="right-panel" aria-label="右侧信息面板" data-tour="right-panel">
      <div class="panel-tabs" role="tablist">
        {(
          [
            ['watchlist', '自选'],
            ['info', '详情'],
            ['sentiment', '情绪'],
            ['ladder', '梯队'],
            ['news', '快讯'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={activeTab === k}
            data-testid={`right-tab-${k}`}
            class={`panel-tab ${activeTab === k ? 'active' : ''}`}
            onClick={() => onChangeTab(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div class="right-panel-body">
        <TopProgressBar active={isTabBusy} />

        {/* ========== TAB 1: WATCHLIST ========== */}
        {activeTab === 'watchlist' && (
          <>
            <div class="panel-section-head">
              <span class="panel-section-title">
                自选列表 <span class="text-muted num">({watchlist.length})</span>
              </span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {!isBlindHidden && (
                  <button
                    type="button"
                    class={`btn btn-sm ${inWatchlist ? 'btn-active' : ''}`}
                    onClick={onToggleCurrentWatchlist}
                    {...tip(inWatchlist ? '从自选移出当前标的' : '将当前标的加入自选')}
                  >
                    <Star
                      size={12}
                      strokeWidth={1.8}
                      fill={inWatchlist ? 'currentColor' : 'none'}
                    />
                    <span>{inWatchlist ? '已自选' : '加自选'}</span>
                  </button>
                )}
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  onClick={onAddWatchlist}
                  disabled={isBlindHidden}
                >
                  <Plus size={12} strokeWidth={2} />
                  <span>添加</span>
                </button>
              </div>
            </div>

            {isBlindHidden && (
              <div class="info-callout">
                <Lock size={13} strokeWidth={1.8} />
                <span>盲测进行中，自选股切换已锁定</span>
              </div>
            )}

            {watchlist.length === 0 ? (
              <EmptyState
                icon={<Bookmark size={18} strokeWidth={1.6} />}
                title="暂无自选标的"
                description="添加常关注的个股，随时一键切换主图复盘"
                actionLabel="添加自选股"
                onAction={onAddWatchlist}
              />
            ) : (
              <div>
                <div class="wl-col-head">
                  <span>股票</span>
                  <span class="td-right">最新价</span>
                  <span class="td-right">涨跌幅</span>
                  <span />
                </div>
                <div class="wl-list">
                  {watchlist.map((w) => (
                    <div
                      key={w.code}
                      class={`wl-row ${w.code === activeCode && !isBlindHidden ? 'active' : ''}`}
                      onClick={() => {
                        if (!isBlindHidden) onSelectSymbol(w.code, w.name);
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div class="wl-name">{w.name}</div>
                        <div class="wl-code mono">{w.code}</div>
                      </div>
                      <div class="num td-right" style={{ fontWeight: 600, color: 'var(--text-bright)' }}>
                        {isBlindHidden ? '--' : formatPrice(w.lastClose)}
                      </div>
                      <div
                        class={`num td-right ${pctColorClass(w.pctChg)}`}
                        style={{ fontWeight: 600 }}
                      >
                        {isBlindHidden ? '--' : formatPct(w.pctChg)}
                      </div>
                      <button
                        type="button"
                        class="wl-del"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveWatchlist(w.code);
                        }}
                        {...tip('移出自选')}
                      >
                        <X size={13} strokeWidth={1.8} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* ========== TAB 2: DAY INFO ========== */}
        {activeTab === 'info' && (
          <>
            <div class="panel-section-head">
              <div>
                <div class="panel-section-title">
                  {isBlindHidden ? '盲测标的 ******' : activeName}{' '}
                  {!isBlindHidden && (
                    <span class="text-muted mono" style={{ fontSize: '11px', fontWeight: 500 }}>
                      {activeCode}
                    </span>
                  )}
                </div>
                <div class="panel-section-sub num">
                  {isCursorUnclosed
                    ? isBlindHidden
                      ? `盘中截至 ${cursorTime ?? '光标'}（日期已隐藏）`
                      : `${cursorDate || '--'} ${cursorTime ?? ''}（盘中未收盘）`
                    : isBlindHidden
                    ? '光标日详情（日期已隐藏）'
                    : `光标日 ${cursorDate || '--'}`}
                </div>
              </div>
              {dayInfo && (
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {dayInfo.isSt && <span class="badge badge-warn">ST</span>}
                  {isCursorUnclosed ? (
                    <span class="badge badge-warn num" data-testid="info-intraday-badge">
                      盘中截至 {cursorTime ?? '光标'}
                    </span>
                  ) : (
                    <>
                      {dayInfo.isLimitUp && (
                        <span class="badge badge-up">
                          {dayInfo.board >= 2 ? `${dayInfo.board}连板` : '涨停'}
                        </span>
                      )}
                      {dayInfo.broken && <span class="badge badge-warn">炸板</span>}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Theme / Plates card (honors hideThemesInBlind & post-close reason visibility) */}
            {isBlindHidden && hideThemesInBlind ? (
              <div class="info-callout" data-testid="blind-themes-hidden-note">
                <EyeOff size={13} strokeWidth={1.8} />
                <span>已开启「隐藏题材（进阶）」，题材标签将在揭晓后显示</span>
              </div>
            ) : (
              infoPlates.length > 0 && (
                <div class="kv-card" data-testid="info-themes-card">
                  <div
                    class="kv-label"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Tag size={11} strokeWidth={1.8} />
                      {isCursorUnclosed ? '昨日所属题材' : '所属题材'}
                    </span>
                    {!canRevealReasons && (
                      <span class="text-muted" style={{ fontSize: '10px' }}>
                        {isCursorUnclosed
                          ? '盘中不含当日归因'
                          : isBlindHidden
                          ? '揭晓后看归因'
                          : '收盘后看归因'}
                      </span>
                    )}
                  </div>
                  <div class="theme-pills-wrap" style={{ marginTop: '5px' }}>
                    {infoPlates.map((pl) => {
                      const tipTxt = canRevealReasons
                        ? pl.reason || infoReason || ''
                        : isCursorUnclosed
                        ? '盘中仅参考昨日题材名，不含当日归因'
                        : isBlindHidden
                        ? '盲测揭晓后显示题材归因'
                        : '光标日收盘后显示题材归因';
                      return (
                        <span
                          key={pl.name}
                          class="theme-pill"
                          {...(tipTxt ? tip(tipTxt, undefined, 'top') : {})}
                        >
                          {pl.name}
                        </span>
                      );
                    })}
                  </div>
                  {canRevealReasons && infoReason && (
                    <div
                      class="text-secondary"
                      style={{ fontSize: '11px', marginTop: '6px', lineHeight: 1.45 }}
                    >
                      {infoReason}
                    </div>
                  )}
                </div>
              )
            )}

            {infoLoading && !dayInfo ? (
              <SkeletonCardGrid count={10} />
            ) : !dayInfo ? (
              <EmptyState
                icon={<FileBarChart2 size={18} strokeWidth={1.6} />}
                title="暂无当日详情"
                description="所选光标日未查询到该标的的日频指标数据"
              />
            ) : isCursorUnclosed ? (
              (() => {
                const intradayPct =
                  formingBar && dayInfo.preClose > 0
                    ? ((formingBar.close - dayInfo.preClose) / dayInfo.preClose) * 100
                    : null;
                const intradayTouchedUp = Boolean(
                  formingBar && dayInfo.limitUp > 0 && formingBar.high >= dayInfo.limitUp - 0.005
                );
                return (
                  <div class="kv-grid" data-testid="info-intraday-grid">
                    <div class="kv-card">
                      <div class="kv-label">当前涨跌幅（截至光标）</div>
                      <div class={`kv-value ${pctColorClass(intradayPct)}`}>
                        {formatPct(intradayPct)}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">昨收价</div>
                      <div class="kv-value">{formatPrice(dayInfo.preClose)}</div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">涨停价</div>
                      <div class="kv-value text-up">{formatPrice(dayInfo.limitUp)}</div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">跌停价</div>
                      <div class="kv-value text-down">{formatPrice(dayInfo.limitDown)}</div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">盘中现价 / 开盘</div>
                      <div class="kv-value" style={{ fontSize: '12px' }}>
                        {formingBar
                          ? `${formatPrice(formingBar.close)} / ${formatPrice(formingBar.open)}`
                          : '--'}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">盘中高 / 低</div>
                      <div class="kv-value" style={{ fontSize: '12px' }}>
                        {formingBar
                          ? `${formatPrice(formingBar.high)} / ${formatPrice(formingBar.low)}`
                          : '--'}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">截至光标成交量</div>
                      <div class="kv-value" style={{ fontSize: '12px' }}>
                        {formingBar ? formatVolumeShares(formingBar.volume) : '--'}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">截至光标成交额</div>
                      <div class="kv-value" style={{ fontSize: '12px' }}>
                        {formingBar ? formatAmount(formingBar.amount) : '--'}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">昨日连板高度</div>
                      <div class="kv-value text-board">
                        {prevDayInfo ? (prevDayInfo.board > 0 ? `${prevDayInfo.board} 板` : '0') : '--'}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">盘中触板（未收盘）</div>
                      <div class="kv-value" style={{ fontSize: '12px' }}>
                        {formingBar ? (intradayTouchedUp ? '曾触涨停' : '未触板') : '未收盘'}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">流通市值（昨收）</div>
                      <div class="kv-value">{formatMv(prevDayInfo?.circMv)}</div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">总市值（昨收）</div>
                      <div class="kv-value">{formatMv(prevDayInfo?.totalMv)}</div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">PE / PE-TTM（昨收）</div>
                      <div class="kv-value" style={{ fontSize: '12px' }}>
                        {prevDayInfo?.pe !== null && prevDayInfo?.pe !== undefined
                          ? prevDayInfo.pe.toFixed(1)
                          : '--'}{' '}
                        /{' '}
                        {prevDayInfo?.peTtm !== null && prevDayInfo?.peTtm !== undefined
                          ? prevDayInfo.peTtm.toFixed(1)
                          : '--'}
                      </div>
                    </div>
                    <div class="kv-card">
                      <div class="kv-label">市净率 PB（昨收）</div>
                      <div class="kv-value">
                        {prevDayInfo?.pb !== null && prevDayInfo?.pb !== undefined
                          ? prevDayInfo.pb.toFixed(2)
                          : '--'}
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div class="kv-grid">
                <div class="kv-card">
                  <div class="kv-label">当日涨跌幅</div>
                  <div class={`kv-value ${pctColorClass(dayInfo.pctChg)}`}>
                    {formatPct(dayInfo.pctChg)}
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">昨收价</div>
                  <div class="kv-value">{formatPrice(dayInfo.preClose)}</div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">涨停价</div>
                  <div class="kv-value text-up">{formatPrice(dayInfo.limitUp)}</div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">跌停价</div>
                  <div class="kv-value text-down">{formatPrice(dayInfo.limitDown)}</div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">换手 / 自由换手</div>
                  <div class="kv-value" style={{ fontSize: '12px' }}>
                    {dayInfo.turnover.toFixed(2)}% / {dayInfo.turnoverFree.toFixed(2)}%
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">量比</div>
                  <div class="kv-value">{dayInfo.volumeRatio.toFixed(2)}</div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">连板高度</div>
                  <div class="kv-value text-board">
                    {dayInfo.board > 0 ? `${dayInfo.board} 板` : '0'}
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">触板 / 炸板</div>
                  <div class="kv-value" style={{ fontSize: '12px' }}>
                    {dayInfo.touchedUp ? '是' : '否'} / {dayInfo.broken ? '炸板' : '否'}
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">流通市值</div>
                  <div class="kv-value">{formatMv(dayInfo.circMv)}</div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">总市值</div>
                  <div class="kv-value">{formatMv(dayInfo.totalMv)}</div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">PE / PE-TTM</div>
                  <div class="kv-value" style={{ fontSize: '12px' }}>
                    {dayInfo.pe !== null ? dayInfo.pe.toFixed(1) : '--'} /{' '}
                    {dayInfo.peTtm !== null ? dayInfo.peTtm.toFixed(1) : '--'}
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">市净率 PB</div>
                  <div class="kv-value">
                    {dayInfo.pb !== null ? dayInfo.pb.toFixed(2) : '--'}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ========== TAB 3: SENTIMENT ========== */}
        {activeTab === 'sentiment' && (
          <>
            <div class="panel-section-head">
              <div>
                <div class="panel-section-title">
                  {isIntradaySentimentPrev ? '昨日市场情绪' : '光标日市场情绪'}
                </div>
                <div class="panel-section-sub num">
                  {isBlindHidden
                    ? '日期已隐藏 · 近 20 日趋势'
                    : `${sentimentDate || '--'} · 近 20 日趋势`}
                </div>
              </div>
              {isIntradaySentimentPrev && <span class="badge badge-warn">盘前仅昨日</span>}
            </div>

            {sentLoading && !curSent ? (
              <SkeletonSparkCards count={6} />
            ) : !curSent ? (
              <EmptyState
                icon={<Activity size={18} strokeWidth={1.6} />}
                title="暂无情绪数据"
                description="所选日期区间未找到全市场情绪统计"
              />
            ) : (
              <>
                <div class="breadth-box">
                  <div class="breadth-labels num">
                    <span class="text-up">涨 {curSent.nUp}</span>
                    <span class="text-muted">两市 {formatMarketAmountYi(curSent.totalAmount)}</span>
                    <span class="text-down">跌 {curSent.nDown}</span>
                  </div>
                  <div class="breadth-track">
                    <div
                      class="breadth-up"
                      style={{
                        width: `${(
                          (curSent.nUp / Math.max(1, curSent.nUp + curSent.nDown)) *
                          100
                        ).toFixed(1)}%`,
                      }}
                    />
                    <div
                      class="breadth-down"
                      style={{
                        width: `${(
                          (curSent.nDown / Math.max(1, curSent.nUp + curSent.nDown)) *
                          100
                        ).toFixed(1)}%`,
                      }}
                    />
                  </div>
                </div>

                <div class="sent-card">
                  <div>
                    <div class="sent-card-label">涨停家数</div>
                    <div class="sent-card-val text-up">
                      {curSent.nLimitUp}
                      {prevSent && (
                        <span
                          class={`sent-delta ${
                            curSent.nLimitUp - prevSent.nLimitUp >= 0 ? 'text-up' : 'text-down'
                          }`}
                        >
                          {curSent.nLimitUp - prevSent.nLimitUp >= 0 ? '+' : ''}
                          {curSent.nLimitUp - prevSent.nLimitUp}
                        </span>
                      )}
                    </div>
                  </div>
                  <Sparkline values={recent20.map((d) => d.nLimitUp)} color="var(--up)" />
                </div>

                <div class="sent-card">
                  <div>
                    <div class="sent-card-label">跌停家数</div>
                    <div class="sent-card-val text-down">
                      {curSent.nLimitDown}
                      {prevSent && (
                        <span
                          class={`sent-delta ${
                            curSent.nLimitDown - prevSent.nLimitDown <= 0 ? 'text-up' : 'text-down'
                          }`}
                        >
                          {curSent.nLimitDown - prevSent.nLimitDown >= 0 ? '+' : ''}
                          {curSent.nLimitDown - prevSent.nLimitDown}
                        </span>
                      )}
                    </div>
                  </div>
                  <Sparkline values={recent20.map((d) => d.nLimitDown)} color="var(--down)" />
                </div>

                <div class="sent-card">
                  <div>
                    <div class="sent-card-label">炸板率 ({curSent.nBroken} 家)</div>
                    <div
                      class={`sent-card-val ${
                        normalizeRateRatio(curSent.brokenRate) >= 0.35 ? 'text-warn' : ''
                      }`}
                    >
                      {formatRatePct(curSent.brokenRate)}
                    </div>
                  </div>
                  <Sparkline
                    values={recent20.map((d) => normalizeRateRatio(d.brokenRate) * 100)}
                    color="var(--warn)"
                  />
                </div>

                <div class="sent-card">
                  <div>
                    <div class="sent-card-label">最高连板高度</div>
                    <div class="sent-card-val text-board">{curSent.maxBoard} 板</div>
                  </div>
                  <Sparkline values={recent20.map((d) => d.maxBoard)} color="var(--series-board)" />
                </div>

                <div class="sent-card">
                  <div>
                    <div class="sent-card-label">昨日涨停今溢价</div>
                    <div class={`sent-card-val ${pctColorClass(curSent.ydayLimitupRet)}`}>
                      {formatPct(curSent.ydayLimitupRet)}
                    </div>
                  </div>
                  <Sparkline
                    values={recent20.map((d) => d.ydayLimitupRet)}
                    color={curSent.ydayLimitupRet >= 0 ? 'var(--up)' : 'var(--down)'}
                    zeroLine
                  />
                </div>

                <div class="sent-card">
                  <div>
                    <div class="sent-card-label">昨日连板今溢价</div>
                    <div class={`sent-card-val ${pctColorClass(curSent.ydayBoardRet)}`}>
                      {formatPct(curSent.ydayBoardRet)}
                    </div>
                  </div>
                  <Sparkline
                    values={recent20.map((d) => d.ydayBoardRet)}
                    color={curSent.ydayBoardRet >= 0 ? 'var(--up-text)' : 'var(--down-text)'}
                    zeroLine
                  />
                </div>

                {boardChips.length > 0 && (
                  <div class="breadth-box">
                    <div class="kv-label" style={{ marginBottom: '6px' }}>
                      连板梯队分布
                    </div>
                    <div class="chips-wrap num">
                      {boardChips.map(([b, cnt]) => (
                        <span key={b} class={`ladder-chip ${b >= 3 ? 'hot' : ''}`}>
                          {b === 1 ? '首板' : `${b}板`} <b>{cnt}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ========== TAB 4: LADDER (with Themes Tags & Hover Reason) ========== */}
        {activeTab === 'ladder' && (
          <>
            <div class="panel-section-head">
              <div>
                <div class="panel-section-title">连板 / 涨停梯队</div>
                <div class="panel-section-sub num">
                  {isBlindHidden
                    ? '盲测中已隐藏'
                    : isCursorUnclosed
                    ? `盘中参考昨日 ${effectiveLadderDate || '--'}（未收盘不显归因）`
                    : `${effectiveLadderDate || '--'} · 悬停题材看原因`}
                </div>
              </div>
              {!isBlindHidden && (
                <div style={{ display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
                  {isCursorUnclosed && <span class="badge badge-warn">盘中仅昨日</span>}
                  <span class="badge badge-muted num">{ladder.length} 只</span>
                </div>
              )}
            </div>

            {isBlindHidden ? (
              <EmptyState
                icon={<EyeOff size={18} strokeWidth={1.6} />}
                title="梯队信息已隐藏"
                description="盲测期间屏蔽当日个股梯队以防泄露标的，揭晓答案后即可查看"
              />
            ) : (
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

                {ladderLoading && ladder.length === 0 ? (
                  <SkeletonRows rows={7} />
                ) : filteredLadder.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Flame size={18} strokeWidth={1.6} />}
                    title="无符合条件的个股"
                    description="当前筛选维度下没有涨停或炸板记录"
                    actionLabel={ladderFilter !== 'all' ? '查看全部梯队' : undefined}
                    onAction={ladderFilter !== 'all' ? () => setLadderFilter('all') : undefined}
                  />
                ) : (
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>股票 / 题材</th>
                        <th>板</th>
                        <th class="td-right">涨幅</th>
                        <th class="td-right">成交/换手</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLadder.map((s) => (
                        <tr
                          key={s.code}
                          class="clickable"
                          onClick={() => {
                            if (!isReplayOrBlind) {
                              onSelectSymbol(s.code, s.name);
                            }
                          }}
                        >
                          <td style={{ whiteSpace: 'normal' }}>
                            <div
                              style={{ fontWeight: 600, color: 'var(--text-bright)' }}
                              {...(canRevealReasons && s.reason
                                ? tip(`涨停原因：${s.reason}`, undefined, 'top')
                                : {})}
                            >
                              {s.name}
                            </div>
                            <div class="text-muted mono" style={{ fontSize: '10px' }}>
                              {s.code.slice(0, 6)} · {formatMv(s.circMv)}
                            </div>
                            {s.plates && s.plates.length > 0 && (
                              <div class="theme-pills-wrap" style={{ marginTop: '3px' }}>
                                {s.plates.slice(0, 2).map((pl) => {
                                  const reasonTip = canRevealReasons
                                    ? pl.reason || s.reason || ''
                                    : '';
                                  return (
                                    <span
                                      key={pl.name}
                                      class="theme-pill theme-pill-xs"
                                      onClick={(e) => e.stopPropagation()}
                                      {...(reasonTip ? tip(`${pl.name}：${reasonTip}`, undefined, 'top') : {})}
                                    >
                                      {pl.name}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                          <td>
                            {s.broken ? (
                              <span class="badge badge-warn">炸板</span>
                            ) : s.board >= 2 ? (
                              <span class="badge badge-up">{s.board}板</span>
                            ) : (
                              <span class="badge badge-up">首板</span>
                            )}
                          </td>
                          <td class={`td-right ${pctColorClass(s.pctChg)}`} style={{ fontWeight: 600 }}>
                            {formatPct(s.pctChg)}
                          </td>
                          <td class="td-right">
                            <div>{formatAmount(s.amount)}</div>
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'flex-end',
                                gap: '5px',
                              }}
                            >
                              <span class="text-muted" style={{ fontSize: '10px' }}>
                                换{s.turnover === null ? '—' : `${s.turnover.toFixed(1)}%`}
                              </span>
                              {!isReplayOrBlind && (
                                <button
                                  type="button"
                                  class="text-accent"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '2px',
                                    fontSize: '10px',
                                    fontWeight: 600,
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenMinuteReplayFromLadder(s.code, s.name, effectiveLadderDate);
                                  }}
                                  {...tip('开启该股当日分时回放')}
                                >
                                  <Play size={9} strokeWidth={2.2} fill="currentColor" />
                                  分时
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </>
        )}

        {/* ========== TAB 5: LIVE NEWS TELEGRAPH ========== */}
        {activeTab === 'news' && (
          <>
            <div class="panel-section-head">
              <div>
                <div class="panel-section-title">财联社快讯</div>
                <div class="panel-section-sub num" data-testid="news-panel-window">
                  {isReplayOrBlind
                    ? isBlindHidden
                      ? `光标前 24h${cursorTime ? ` (截至 ${cursorTime})` : ''}`
                      : `截至 ${cursorDate}${cursorTime ? ` ${cursorTime}` : ' 15:00'}（前24h）`
                    : `${cursorDate || '--'} 交易日窗口`}
                </div>
              </div>
              <span class="badge badge-muted num">{newsItems.length} 条</span>
            </div>

            <div class="input-icon-wrap" style={{ width: '100%' }}>
              <Search size={12} strokeWidth={1.8} class="input-ic" />
              <input
                type="text"
                class="input input-sm"
                style={{ width: '100%', paddingRight: newsQuery ? '24px' : undefined }}
                placeholder="筛选标题或正文关键词..."
                value={newsQuery}
                onInput={(e) => setNewsQuery((e.target as HTMLInputElement).value)}
              />
              {newsQuery && (
                <button
                  type="button"
                  class="news-search-clear"
                  onClick={() => setNewsQuery('')}
                  aria-label="清空搜索"
                >
                  <X size={11} strokeWidth={2} />
                </button>
              )}
            </div>

            {newsLoading && newsItems.length === 0 ? (
              <SkeletonRows rows={6} />
            ) : newsItems.length === 0 ? (
              <EmptyState
                compact
                icon={<Newspaper size={18} strokeWidth={1.6} />}
                title={newsQuery.trim() ? '无匹配快讯' : '该日期未导入新闻'}
                description={
                  newsQuery.trim()
                    ? '当前关键词未命中电报内容，可清空后查看全部'
                    : '该交易日窗口内暂无财联社电报数据（可选 extras/cls_telegraph.parquet）'
                }
                actionLabel={newsQuery.trim() ? '清空关键词' : undefined}
                onAction={newsQuery.trim() ? () => setNewsQuery('') : undefined}
              />
            ) : (
              <div class="news-feed-list" data-testid="news-feed-list">
                {newsItems.map((it) => {
                  const idKey = String(it.id);
                  const expanded = Boolean(expandedNewsIds[idKey]);
                  const isFresh = freshNewsIds.has(idKey);
                  return (
                    <div
                      key={idKey}
                      class={`news-feed-card ${isFresh ? 'news-item-enter' : ''} ${
                        expanded ? 'expanded' : ''
                      }`}
                      onClick={() =>
                        setExpandedNewsIds((prev) => ({ ...prev, [idKey]: !prev[idKey] }))
                      }
                    >
                      <div class="news-feed-meta">
                        <span class="mono text-muted" style={{ fontSize: '10.5px' }}>
                          {formatNewsTimeLabel(it.time)}
                        </span>
                        {it.level === 'A' && <span class="badge badge-up">加红</span>}
                        {it.level === 'B' && <span class="badge badge-warn">重点</span>}
                        <span class="news-expand-ic text-muted">
                          {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </span>
                      </div>
                      <div class="news-feed-title">{it.title}</div>
                      {expanded && it.content && (
                        <div class="news-feed-content">{it.content}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
