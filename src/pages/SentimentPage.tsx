import { useCallback, useEffect, useState } from 'preact/hooks';
import { backend } from '../api/backend';
import type { LadderStock, MetaInfo, SentimentDay, ThemeMode } from '../api/types';
import { SentimentCurveChart } from '../components/SentimentCurveChart';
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
      <div class="page-toolbar">
        <strong style={{ color: 'var(--text-bright)', fontSize: '13px', marginRight: '6px' }}>
          A 股市场情绪周期
        </strong>

        <div style={{ display: 'inline-flex', gap: '4px' }}>
          {(
            [
              ['20', '近20日'],
              ['60', '近60日'],
              ['120', '近120日'],
              ['250', '近1年'],
              ['all', '全部历史'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              class={`btn btn-sm ${preset === k ? 'btn-active' : ''}`}
              onClick={() => applyPreset(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div class="tb-divider" />

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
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
            查询
          </button>
        </div>

        <span class="text-muted" style={{ fontSize: '11.5px', marginLeft: 'auto' }}>
          滚轮缩放 · 拖拽平移 · 点击任意日查看涨停梯队并一键开分时回放
        </span>
      </div>

      {error && (
        <div style={{ padding: '8px 12px', background: 'var(--up-soft)', color: 'var(--up-bright)' }}>
          {error}
        </div>
      )}

      <div class="sentiment-grid">
        {/* Left: 3 synchronized multi-year curves */}
        <div class="sentiment-left">
          {series.length > 0 ? (
            <>
              <SentimentCurveChart
                title="涨停家数 vs 跌停家数"
                subtitle="红柱：涨停家数 · 绿线：跌停家数"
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
                subtitle="橙线(右轴)：炸板率% · 紫柱(左轴)：最高连板数"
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
                subtitle="红绿柱：昨日涨停今日均涨幅% · 蓝线：昨日连板今日均涨幅%"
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
          ) : (
            <div class="empty-state" style={{ padding: '80px 0' }}>
              {loading ? '正在加载多年情绪周期曲线...' : '所选区间暂无情绪数据'}
            </div>
          )}
        </div>

        {/* Right: Selected Day Summary + Ladder + 1-click Minute Replay */}
        <aside class="sentiment-right">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: '13.5px', color: 'var(--text-bright)' }}>
                当日连板梯队
              </div>
              <div class="text-muted" style={{ fontSize: '11px' }}>
                点击「分时回放」直接切入该股当日盘口
              </div>
            </div>
            <select
              class="tb-select"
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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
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
                  <div class="kv-value" style={{ fontSize: '12.5px' }}>
                    <span class="text-purple">{selectedDay.maxBoard}板</span>{' '}
                    <span class="text-muted" style={{ fontSize: '10.5px' }}>
                      {formatMarketAmountYi(selectedDay.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {boardChips.length > 0 && (
                <div class="chips-wrap">
                  {boardChips.map(([b, cnt]) => (
                    <span key={b} class={`ladder-chip ${b >= 3 ? 'hot' : ''}`}>
                      {b === 1 ? '首板' : `${b}板`} <b>{cnt}</b>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}

          <div style={{ display: 'flex', gap: '4px' }}>
            {(
              [
                ['all', `全部 (${ladder.length})`],
                ['limitup', `涨停 (${ladder.filter((x) => x.isLimitUp).length})`],
                ['broken', `炸板 (${ladder.filter((x) => x.broken).length})`],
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

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {ladderLoading ? (
              <div class="empty-state">加载梯队...</div>
            ) : filteredLadder.length === 0 ? (
              <div class="empty-state">当日无符合筛选条件的个股</div>
            ) : (
              <table class="data-table">
                <thead>
                  <tr>
                    <th>股票</th>
                    <th>梯队</th>
                    <th>涨幅</th>
                    <th>成交/换手</th>
                    <th>操作</th>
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
                      <td class={pctColorClass(s.pctChg)} style={{ fontWeight: 600 }}>
                        {formatPct(s.pctChg)}
                      </td>
                      <td>
                        <div>{formatAmount(s.amount)}</div>
                        <div class="text-muted" style={{ fontSize: '10px' }}>
                          换 {s.turnover.toFixed(1)}%
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          class="btn btn-sm btn-primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenMinuteReplay(s.code, s.name, selectedDate);
                          }}
                        >
                          分时回放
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
