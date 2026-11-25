import { useEffect, useState } from 'preact/hooks';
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

  // Load Day Info for cursorDate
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

  // Load Sentiment strictly <= sentimentDate (20 trading days ~= 45 calendar days)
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

  // Load Ladder strictly for cursorDate (blocked during hidden blind test so date/stock isn't leaked)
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

  return (
    <aside class="right-panel" aria-label="右侧信息面板">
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
            class={`panel-tab ${activeTab === k ? 'active' : ''}`}
            onClick={() => onChangeTab(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div class="right-panel-body">
        {/* ========== TAB 1: WATCHLIST ========== */}
        {activeTab === 'watchlist' && (
          <>
            <div class="wl-toolbar">
              <span class="text-muted" style={{ fontSize: '11px' }}>
                自选股 ({watchlist.length})
              </span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {!isBlindHidden && (
                  <button
                    type="button"
                    class={`btn btn-sm ${inWatchlist ? 'btn-active' : ''}`}
                    onClick={onToggleCurrentWatchlist}
                    title={inWatchlist ? '从自选移除当前标的' : '将当前标的加入自选'}
                  >
                    {inWatchlist ? '★ 已自选' : '☆ 加自选'}
                  </button>
                )}
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  onClick={onAddWatchlist}
                  disabled={isBlindHidden}
                >
                  + 添加
                </button>
              </div>
            </div>

            {isBlindHidden && (
              <div class="badge badge-purple" style={{ padding: '6px 8px', whiteSpace: 'normal' }}>
                盲测进行中，切换自选股已锁定
              </div>
            )}

            {watchlist.length === 0 ? (
              <div class="empty-state">暂无自选股，点击右上角「+ 添加」加入标的</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {watchlist.map((w) => (
                  <div
                    key={w.code}
                    class={`wl-row ${w.code === activeCode && !isBlindHidden ? 'active' : ''}`}
                    onClick={() => {
                      if (!isBlindHidden) onSelectSymbol(w.code, w.name);
                    }}
                  >
                    <div>
                      <div class="wl-name">{w.name}</div>
                      <div class="wl-code mono">{w.code}</div>
                    </div>
                    <div class="num" style={{ textAlign: 'right', fontWeight: 600 }}>
                      {formatPrice(w.lastClose)}
                    </div>
                    <div
                      class={`num ${pctColorClass(w.pctChg)}`}
                      style={{ textAlign: 'right', fontWeight: 600, minWidth: '54px' }}
                    >
                      {formatPct(w.pctChg)}
                    </div>
                    <button
                      type="button"
                      class="wl-del"
                      title="移出自选"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveWatchlist(w.code);
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ========== TAB 2: DAY INFO ========== */}
        {activeTab === 'info' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text-bright)', fontSize: '13px' }}>
                  {isBlindHidden ? '盲测标的 ******' : `${activeName} ${activeCode}`}
                </div>
                <div class="text-muted" style={{ fontSize: '11px' }}>
                  {isBlindHidden ? '光标日详情（日期隐藏）' : `光标日 ${cursorDate || '--'}`}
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
              <div class="empty-state">加载个股详情...</div>
            ) : !dayInfo ? (
              <div class="empty-state">暂无当日详情数据</div>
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
                  <div class="kv-label">换手率 / 自由换手</div>
                  <div class="kv-value" style={{ fontSize: '12.5px' }}>
                    {dayInfo.turnover.toFixed(2)}% / {dayInfo.turnoverFree.toFixed(2)}%
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">量比</div>
                  <div class="kv-value">{dayInfo.volumeRatio.toFixed(2)}</div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">连板高度</div>
                  <div class="kv-value text-purple">
                    {dayInfo.board > 0 ? `${dayInfo.board} 板` : '0'}
                  </div>
                </div>
                <div class="kv-card">
                  <div class="kv-label">触及涨停 / 炸板</div>
                  <div class="kv-value" style={{ fontSize: '12.5px' }}>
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
                  <div class="kv-value" style={{ fontSize: '12.5px' }}>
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text-bright)' }}>
                  {isIntradaySentimentPrev ? '昨日市场情绪（盘前已知）' : '光标日市场情绪'}
                </div>
                <div class="text-muted" style={{ fontSize: '11px' }}>
                  {isBlindHidden
                    ? '日期已隐藏 · 近 20 日趋势'
                    : `${sentimentDate || '--'} · 近 20 日趋势`}
                </div>
              </div>
              {isIntradaySentimentPrev && <span class="badge badge-warn">仅昨日</span>}
            </div>

            {sentLoading && !curSent ? (
              <div class="empty-state">加载市场情绪...</div>
            ) : !curSent ? (
              <div class="empty-state">暂无情绪数据</div>
            ) : (
              <>
                {/* Breadth bar */}
                <div class="breadth-box">
                  <div class="breadth-labels">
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

                {/* Metric sparkline cards */}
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
                  <Sparkline values={recent20.map((d) => d.nLimitUp)} color="#ef5350" />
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
                  <Sparkline values={recent20.map((d) => d.nLimitDown)} color="#26a69a" />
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
                    color="#f59e0b"
                  />
                </div>

                <div class="sent-card">
                  <div>
                    <div class="sent-card-label">最高连板高度</div>
                    <div class="sent-card-val text-purple">{curSent.maxBoard} 板</div>
                  </div>
                  <Sparkline values={recent20.map((d) => d.maxBoard)} color="#a855f7" />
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
                    color={curSent.ydayLimitupRet >= 0 ? '#ef5350' : '#26a69a'}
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
                    color={curSent.ydayBoardRet >= 0 ? '#fb7185' : '#2dd4bf'}
                    zeroLine
                  />
                </div>

                {boardChips.length > 0 && (
                  <div class="breadth-box">
                    <div class="kv-label" style={{ marginBottom: '6px' }}>
                      连板梯队分布
                    </div>
                    <div class="chips-wrap">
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text-bright)' }}>连板 / 涨停梯队</div>
                <div class="text-muted" style={{ fontSize: '11px' }}>
                  {isBlindHidden ? '盲测中已隐藏' : `${cursorDate || '--'} · 点击个股切换主图`}
                </div>
              </div>
              {!isBlindHidden && <span class="badge badge-muted">{ladder.length} 只</span>}
            </div>

            {isBlindHidden ? (
              <div class="empty-state">
                盲测训练期间已隐藏个股梯队以防泄露标的与日期，揭晓后即可查看。
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: '4px' }}>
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
                      class={`btn btn-sm ${ladderFilter === k ? 'btn-active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => setLadderFilter(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {ladderLoading ? (
                  <div class="empty-state">梯队加载中...</div>
                ) : filteredLadder.length === 0 ? (
                  <div class="empty-state">当日无符合条件的涨停/炸板个股</div>
                ) : (
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>股票</th>
                        <th>板</th>
                        <th>涨幅</th>
                        <th>成交/换手</th>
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
                          title={
                            isReplayOrBlind
                              ? '回放中可点击右侧按钮或退出回放后切换'
                              : `点击切换主图到 ${s.name}`
                          }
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
                          <td class={pctColorClass(s.pctChg)} style={{ fontWeight: 600 }}>
                            {formatPct(s.pctChg)}
                          </td>
                          <td>
                            <div>{formatAmount(s.amount)}</div>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '4px',
                              }}
                            >
                              <span class="text-muted" style={{ fontSize: '10px' }}>
                                换{s.turnover.toFixed(1)}%
                              </span>
                              {!isReplayOrBlind && (
                                <button
                                  type="button"
                                  class="text-accent"
                                  style={{ fontSize: '10px' }}
                                  title="用该股当天开启分时回放"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenMinuteReplayFromLadder(s.code, s.name, cursorDate);
                                  }}
                                >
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
