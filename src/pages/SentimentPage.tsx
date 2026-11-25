import { useCallback, useEffect, useState } from 'preact/hooks';
import { Activity, AlertCircle, Flame, Play, Search } from 'lucide-preact';
import { backend } from '../api/backend';
import type { LadderStock, MetaInfo, SentimentDay, ThemeMode } from '../api/types';
import { SentimentCurveChart } from '../components/SentimentCurveChart';
import { EmptyState, SkeletonRows, TopProgressBar } from '../components/UiPrimitives';
import {
  formatAmount,
  formatMarketAmountYi,
  formatMv,
  formatPct,
  formatRatePct,
  parseBoardLadder,
  pctColorClass,
} from '../utils/format';

interface SentimentPageProps {
  meta: MetaInfo | null;
  theme: ThemeMode;
  onOpenMinuteReplay: (code: string, name: string, date: string) => void;
  onOpenStockChart: (code: string, name: string) => void;
}

type Preset = '20' | '60' | '120' | '250' | 'all';

export function SentimentPage({
  meta,
  theme,
  onOpenMinuteReplay,
  onOpenStockChart,
}: SentimentPageProps) {
  const [series, setSeries] = useState<SentimentDay[]>([]);
  const [preset, setPreset] = useState<Preset>('120');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [viewRange, setViewRange] = useState<{ start: number; end: number }>({ start: 0, end: 120 });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const [selectedDate, setSelectedDate] = useState('');
  const [ladder, setLadder] = useState<LadderStock[]>([]);
  const [ladderFilter, setLadderFilter] = useState<'all' | 'limitup' | 'broken'>('all');
  const [loading, setLoading] = useState(false);
  const [ladderLoading, setLadderLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLadder = useCallback(async (date: string) => {
    if (!date) return;
    setSelectedDate(date);
    setLadderLoading(true);
    try {
      const list = await backend.getLadder(date);
      setLadder(list);
    } catch {
      setLadder([]);
    } finally {
      setLadderLoading(false);
    }
  }, []);

  const loadSentiment = useCallback(
    async (s: string, e: string, p: Preset = preset) => {
      setLoading(true);
      setError(null);
      try {
        const list = await backend.getSentiment(s, e);
        setSeries(list);
        if (list.length > 0) {
          const span = p === 'all' ? list.length : Math.min(list.length, Number(p));
          setViewRange({ start: Math.max(0, list.length - span), end: list.length });
          const latest = list[list.length - 1].date;
          void loadLadder(latest);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载市场情绪周期失败');
      } finally {
        setLoading(false);
      }
    },
    [loadLadder, preset]
  );

  useEffect(() => {
    if (!meta) return;
    setStartDate(meta.dailyRange[0]);
    setEndDate(meta.dailyRange[1]);
    void loadSentiment(meta.dailyRange[0], meta.dailyRange[1], '120');
  }, [meta, loadSentiment]);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (series.length === 0) return;
    const span = p === 'all' ? series.length : Math.min(series.length, Number(p));
    setViewRange({ start: Math.max(0, series.length - span), end: series.length });
  };

  const selectedDay = series.find((d) => d.date === selectedDate) ?? null;
  const boardChips = selectedDay ? parseBoardLadder(selectedDay.boardLadder) : [];
  const filteredLadder = ladder.filter((item) => {
    if (ladderFilter === 'limitup') return item.isLimitUp;
    if (ladderFilter === 'broken') return item.broken;
    return true;
  });

  return (
    <div class="full-page">
      <TopProgressBar active={loading || ladderLoading} />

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
              class={`seg-btn num ${preset === k ? 'active' : ''}`}
              onClick={() => applyPreset(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div class="tb-divider" />

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <input
            type="date"
            class="input input-sm"
            value={startDate}
            onInput={(e) => setStartDate((e.target as HTMLInputElement).value)}
          />
          <span class="text-muted">至</span>
          <input
            type="date"
            class="input input-sm"
            value={endDate}
            onInput={(e) => setEndDate((e.target as HTMLInputElement).value)}
          />
          <button
            type="button"
            class="btn btn-sm btn-primary"
            disabled={loading}
            onClick={() => void loadSentiment(startDate, endDate, 'all')}
          >
            <Search size={12} strokeWidth={2} />
            查询
          </button>
        </div>

        <span class="text-muted" style={{ fontSize: '11.5px', marginLeft: 'auto' }}>
          滚轮缩放 · 拖拽平移 · 点击任意日期查看涨停梯队并一键开分时回放
        </span>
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
        {/* Left: 3 synchronized multi-year curves */}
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
                onChangeViewRange={setViewRange}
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
                onChangeViewRange={setViewRange}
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
                onChangeViewRange={setViewRange}
              />
            </>
          ) : loading ? (
            <>
              {[0, 1, 2].map((i) => (
                <div key={i} class="curve-card" style={{ padding: '14px' }}>
                  <div class="kd-skeleton" style={{ width: '180px', height: '14px', marginBottom: '12px' }} />
                  <div class="kd-skeleton" style={{ width: '100%', height: '176px' }} />
                </div>
              ))}
            </>
          ) : (
            <EmptyState
              icon={<Activity size={20} strokeWidth={1.6} />}
              title="所选区间暂无市场情绪数据"
              description="请调整查询起止日期，或恢复完整历史区间"
              actionLabel={meta ? '加载全部历史' : undefined}
              onAction={
                meta
                  ? () => {
                      setStartDate(meta.dailyRange[0]);
                      setEndDate(meta.dailyRange[1]);
                      void loadSentiment(meta.dailyRange[0], meta.dailyRange[1], '120');
                    }
                  : undefined
              }
            />
          )}
        </div>

        {/* Right: Selected Day Summary + Ladder + 1-click Minute Replay */}
        <aside class="sentiment-right">
          <div class="panel-section-head">
            <div>
              <div class="panel-section-title">当日连板梯队</div>
              <div class="panel-section-sub">点击个股看日 K，点击右侧按钮开当日分时回放</div>
            </div>
            <select
              class="tb-select tb-select-sm mono"
              value={selectedDate}
              onChange={(e) => void loadLadder((e.target as HTMLSelectElement).value)}
            >
              {[...series].reverse().slice(0, 180).map((d) => (
                <option key={d.date} value={d.date}>
                  {d.date} (涨停{d.nLimitUp})
                </option>
              ))}
            </select>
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

              {boardChips.length > 0 && (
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
                    <th>股票</th>
                    <th>梯队</th>
                    <th class="td-right">涨幅</th>
                    <th class="td-right">成交/换手</th>
                    <th class="td-right">回放</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLadder.map((s) => (
                    <tr key={s.code} class="clickable" onClick={() => onOpenStockChart(s.code, s.name)}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-bright)' }}>{s.name}</div>
                        <div class="text-muted mono" style={{ fontSize: '10px' }}>
                          {s.code} · {formatMv(s.circMv)}
                        </div>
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
                          换 {s.turnover.toFixed(1)}%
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
        </aside>
      </div>
    </div>
  );
}
