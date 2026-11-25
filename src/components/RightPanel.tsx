import { useEffect, useState } from 'preact/hooks';
import {
  Activity,
  Bookmark,
  EyeOff,
  FileBarChart2,
  Flame,
  Lock,
  Play,
  Plus,
  Star,
  X,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type {
  DayInfo,
  LadderStock,
  SentimentDay,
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
  /** Date used for Sentiment tab (prev trading day in intraday replay / minute blind test!) */
  sentimentDate: string;
  isIntradaySentimentPrev: boolean;
  isBlindHidden: boolean;
  isReplayOrBlind: boolean;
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
  sentimentDate,
  isIntradaySentimentPrev,
  isBlindHidden,
  isReplayOrBlind,
  watchlist,
  onSelectSymbol,
  onAddWatchlist,
  onToggleCurrentWatchlist,
  onRemoveWatchlist,
  onOpenMinuteReplayFromLadder,
}: RightPanelProps) {
  const [dayInfo, setDayInfo] = useState<DayInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);

  const [sentSeries, setSentSeries] = useState<SentimentDay[]>([]);
  const [sentLoading, setSentLoading] = useState(false);

  const [ladder, setLadder] = useState<LadderStock[]>([]);
  const [ladderLoading, setLadderLoading] = useState(false);
  const [ladderFilter, setLadderFilter] = useState<'all' | 'limitup' | 'broken'>('all');

  const inWatchlist = watchlist.some((w) => w.code === activeCode);

  useEffect(() => {
    if (!activeCode || !cursorDate) return;
    let alive = true;
    setInfoLoading(true);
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
    return () => {
      alive = false;
    };
  }, [activeCode, cursorDate]);

  useEffect(() => {
    if (!sentimentDate) return;
    let alive = true;
    setSentLoading(true);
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
  }, [sentimentDate]);

  useEffect(() => {
    if (!cursorDate || isBlindHidden) {
      setLadder([]);
      return;
    }
    let alive = true;
    setLadderLoading(true);
    backend
      .getLadder(cursorDate)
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
  }, [cursorDate, isBlindHidden]);

  const recent20 = sentSeries.slice(-20);
  const curSent = recent20.length > 0 ? recent20[recent20.length - 1] : null;
  const prevSent = recent20.length > 1 ? recent20[recent20.length - 2] : null;
  const boardChips = curSent ? parseBoardLadder(curSent.boardLadder) : [];

  const filteredLadder = ladder.filter((item) => {
    if (ladderFilter === 'limitup') return item.isLimitUp;
    if (ladderFilter === 'broken') return item.broken;
    return true;
  });

  const isTabBusy =
    (activeTab === 'info' && infoLoading) ||
    (activeTab === 'sentiment' && sentLoading) ||
    (activeTab === 'ladder' && ladderLoading);

  return (
    <aside class="right-panel" aria-label="右侧信息面板" data-tour="right-panel">
      <div class="panel-tabs" role="tablist">
        {(
          [
            ['watchlist', '自选'],
            ['info', '详情'],
            ['sentiment', '情绪'],
            ['ladder', '梯队'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={activeTab === k}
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
                        {formatPrice(w.lastClose)}
                      </div>
                      <div
                        class={`num td-right ${pctColorClass(w.pctChg)}`}
                        style={{ fontWeight: 600 }}
                      >
                        {formatPct(w.pctChg)}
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
                  {!isBlindHidden && <span class="text-muted mono" style={{ fontSize: '11px', fontWeight: 500 }}>{activeCode}</span>}
                </div>
                <div class="panel-section-sub num">
                  {isBlindHidden ? '光标日详情（日期已隐藏）' : `光标日 ${cursorDate || '--'}`}
                </div>
              </div>
              {dayInfo && (
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {dayInfo.isSt && <span class="badge badge-warn">ST</span>}
                  {dayInfo.isLimitUp && (
                    <span class="badge badge-up">
                      {dayInfo.board >= 2 ? `${dayInfo.board}连板` : '涨停'}
                    </span>
                  )}
                  {dayInfo.broken && <span class="badge badge-warn">炸板</span>}
                </div>
              )}
            </div>

            {infoLoading && !dayInfo ? (
              <SkeletonCardGrid count={10} />
            ) : !dayInfo ? (
              <EmptyState
                icon={<FileBarChart2 size={18} strokeWidth={1.6} />}
                title="暂无当日详情"
                description="所选光标日未查询到该标的的日频指标数据"
              />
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

        {/* ========== TAB 4: LADDER ========== */}
        {activeTab === 'ladder' && (
          <>
            <div class="panel-section-head">
              <div>
                <div class="panel-section-title">连板 / 涨停梯队</div>
                <div class="panel-section-sub num">
                  {isBlindHidden ? '盲测中已隐藏' : `${cursorDate || '--'} · 点击个股切换主图`}
                </div>
              </div>
              {!isBlindHidden && <span class="badge badge-muted num">{ladder.length} 只</span>}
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
                        <th>股票</th>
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
                          <td>
                            <div style={{ fontWeight: 600, color: 'var(--text-bright)' }}>
                              {s.name}
                            </div>
                            <div class="text-muted mono" style={{ fontSize: '10px' }}>
                              {s.code.slice(0, 6)} · {formatMv(s.circMv)}
                            </div>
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
                                换{s.turnover.toFixed(1)}%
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
                                    onOpenMinuteReplayFromLadder(s.code, s.name, cursorDate);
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
      </div>
    </aside>
  );
}
