import { useState } from 'preact/hooks';
import type {
  JournalAction,
  JournalEntry,
  JournalMode,
  JournalStats,
  StatBucket,
} from '../api/types';
import {
  ACTION_LABELS,
  MODE_LABELS,
  actionBadgeClass,
  formatPct,
  formatRatePct,
  formatSentimentTierLabel,
  pctColorClass,
} from '../utils/format';

interface StatsPageProps {
  entries: JournalEntry[];
  stats: JournalStats | null;
  loading: boolean;
  onRefresh: () => void;
  onSelectEntry: (e: JournalEntry) => void;
  onDeleteEntry: (id: number) => void;
  onOpenStockChart: (code: string, name?: string) => void;
}

function BreakdownCard({
  title,
  buckets,
  labelFn,
}: {
  title: string;
  buckets: Record<string, StatBucket> | undefined;
  labelFn: (k: string) => string;
}) {
  const items = Object.entries(buckets ?? {});
  return (
    <div class="stat-card">
      <h4>{title}</h4>
      {items.length === 0 ? (
        <div class="empty-state" style={{ padding: '14px 0' }}>暂无统计数据</div>
      ) : (
        items.map(([k, b]) => {
          const pct = b.accuracy * 100;
          const cls = pct >= 58 ? 'good' : pct >= 45 ? 'mid' : 'low';
          return (
            <div key={k} class="bar-row">
              <div class="bar-head">
                <span>{labelFn(k)}</span>
                <span class="num">
                  <b class={pct >= 50 ? 'text-up' : 'text-down'}>{pct.toFixed(1)}%</b>{' '}
                  <span class="text-muted">
                    ({b.correct}/{b.evaluated}，共{b.count}笔)
                  </span>
                </span>
              </div>
              <div class="bar-track">
                <div class={`bar-fill ${cls}`} style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

export function StatsPage({
  entries,
  stats,
  loading,
  onRefresh,
  onSelectEntry,
  onDeleteEntry,
  onOpenStockChart,
}: StatsPageProps) {
  const [modeFilter, setModeFilter] = useState<'all' | JournalMode>('all');
  const [actionFilter, setActionFilter] = useState<'all' | JournalAction>('all');
  const [keyword, setKeyword] = useState('');

  const filtered = entries.filter((e) => {
    if (modeFilter !== 'all' && e.mode !== modeFilter) return false;
    if (actionFilter !== 'all' && e.action !== actionFilter) return false;
    if (keyword.trim()) {
      const kw = keyword.trim().toLowerCase();
      const hay = `${e.code} ${e.name ?? ''} ${e.note} ${e.stepDate}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const totalAcc = stats ? stats.total.accuracy * 100 : 0;
  const dailyB = stats?.byMode?.daily;
  const minuteB = stats?.byMode?.minute;
  const freeB = stats?.byMode?.free;

  return (
    <div class="full-page">
      <div class="page-toolbar">
        <strong style={{ color: 'var(--text-bright)', fontSize: '13px' }}>
          判断日志与胜率复盘统计
        </strong>
        <div style={{ marginLeft: 'auto' }}>
          <button type="button" class="btn btn-sm btn-primary" disabled={loading} onClick={onRefresh}>
            {loading ? '刷新中...' : '刷新统计'}
          </button>
        </div>
      </div>

      <div class="stats-scroll">
        {/* Top KPI cards */}
        <div class="kpi-row">
          <div class="kpi-box">
            <div class="lbl">总判断 / 买卖记录</div>
            <div class="val">{stats?.total.count ?? 0}</div>
            <div class="sub">
              已评估 {stats?.total.evaluated ?? 0} 笔 · 正确 {stats?.total.correct ?? 0} 笔
            </div>
          </div>

          <div class="kpi-box">
            <div class="lbl">全模式综合胜率</div>
            <div class={`val ${totalAcc >= 50 ? 'text-up' : 'text-down'}`}>
              {stats && stats.total.evaluated > 0 ? `${totalAcc.toFixed(1)}%` : '--'}
            </div>
            <div class="sub">含日线盲测、分时盲测、自由回放</div>
          </div>

          <div class="kpi-box">
            <div class="lbl">日线盲测胜率</div>
            <div class={`val ${(dailyB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}`}>
              {dailyB && dailyB.evaluated > 0 ? `${(dailyB.accuracy * 100).toFixed(1)}%` : '--'}
            </div>
            <div class="sub">
              {dailyB ? `${dailyB.correct} / ${dailyB.evaluated} (共 ${dailyB.count})` : '暂无记录'}
            </div>
          </div>

          <div class="kpi-box">
            <div class="lbl">分时盲测 / 自由回放</div>
            <div class="val" style={{ fontSize: '17px' }}>
              <span class={(minuteB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}>
                {minuteB && minuteB.evaluated > 0 ? `${(minuteB.accuracy * 100).toFixed(1)}%` : '--'}
              </span>
              <span class="text-muted"> / </span>
              <span class={(freeB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}>
                {freeB && freeB.evaluated > 0 ? `${(freeB.accuracy * 100).toFixed(1)}%` : '--'}
              </span>
            </div>
            <div class="sub">
              分时 {minuteB?.count ?? 0} 笔 · 自由回放 {freeB?.count ?? 0} 笔
            </div>
          </div>
        </div>

        {/* Breakdown bars */}
        <div class="stat-bars-grid">
          <BreakdownCard
            title="按模式胜率"
            buckets={stats?.byMode}
            labelFn={(k) => MODE_LABELS[k as JournalMode] ?? k}
          />
          <BreakdownCard
            title="按操作类型胜率"
            buckets={stats?.byAction}
            labelFn={(k) => ACTION_LABELS[k as JournalAction] ?? k}
          />
          <BreakdownCard
            title="按当时市场情绪分档胜率"
            buckets={stats?.bySentiment}
            labelFn={formatSentimentTierLabel}
          />
        </div>

        {/* Full Journal Table */}
        <div class="stat-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h4 style={{ margin: 0 }}>历史判断日志（{filtered.length} 条）</h4>
              <div class="text-muted" style={{ fontSize: '11px' }}>
                点击任意记录查看次日开/收执行结果与情绪快照
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <select
                class="tb-select"
                value={modeFilter}
                onChange={(e) =>
                  setModeFilter((e.target as HTMLSelectElement).value as 'all' | JournalMode)
                }
              >
                <option value="all">全部模式</option>
                <option value="daily">日线盲测</option>
                <option value="minute">分时盲测</option>
                <option value="free">自由回放</option>
              </select>

              <select
                class="tb-select"
                value={actionFilter}
                onChange={(e) =>
                  setActionFilter((e.target as HTMLSelectElement).value as 'all' | JournalAction)
                }
              >
                <option value="all">全部操作</option>
                {(Object.keys(ACTION_LABELS) as JournalAction[]).map((a) => (
                  <option key={a} value={a}>
                    {ACTION_LABELS[a]}
                  </option>
                ))}
              </select>

              <input
                type="text"
                class="input"
                placeholder="搜索代码 / 名称 / 备注..."
                value={keyword}
                onInput={(e) => setKeyword((e.target as HTMLInputElement).value)}
              />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            {filtered.length === 0 ? (
              <div class="empty-state">暂无符合筛选条件的记录</div>
            ) : (
              <table class="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>模式</th>
                    <th>股票</th>
                    <th>日期/时刻</th>
                    <th>操作</th>
                    <th>信心</th>
                    <th>情绪快照</th>
                    <th>次日开盘</th>
                    <th>次日收盘</th>
                    <th>结果</th>
                    <th>备注</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e) => (
                    <tr key={e.id} class="clickable" onClick={() => onSelectEntry(e)}>
                      <td class="text-muted">{e.id}</td>
                      <td>
                        <span
                          class={`badge ${
                            e.mode === 'daily'
                              ? 'badge-purple'
                              : e.mode === 'minute'
                              ? 'badge-warn'
                              : 'badge-accent'
                          }`}
                        >
                          {MODE_LABELS[e.mode]}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          class="text-accent"
                          style={{ fontWeight: 600 }}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onOpenStockChart(e.code, e.name);
                          }}
                        >
                          {e.name ?? e.code}
                        </button>{' '}
                        <span class="text-muted mono" style={{ fontSize: '10.5px' }}>
                          {e.code}
                        </span>
                      </td>
                      <td>
                        {e.stepDate} {e.stepTime ?? ''}
                      </td>
                      <td>
                        <span class={`badge ${actionBadgeClass(e.action)}`}>
                          {ACTION_LABELS[e.action]}
                        </span>
                      </td>
                      <td>{e.confidence}/5</td>
                      <td class="text-muted" style={{ fontSize: '11px' }}>
                        {e.sentimentSnapshot ? (
                          <>
                            涨停<b class="text-up">{e.sentimentSnapshot.nLimitUp}</b> · 炸板
                            {formatRatePct(e.sentimentSnapshot.brokenRate)} ·{' '}
                            {e.sentimentSnapshot.maxBoard}板
                          </>
                        ) : (
                          '--'
                        )}
                      </td>
                      <td class={pctColorClass(e.outcome?.nextOpenRet)}>
                        {formatPct(e.outcome?.nextOpenRet)}
                      </td>
                      <td class={pctColorClass(e.outcome?.nextCloseRet)}>
                        {formatPct(e.outcome?.nextCloseRet)}
                      </td>
                      <td>
                        {e.outcome?.correct === true ? (
                          <span class="badge badge-up">✓ 正确</span>
                        ) : e.outcome?.correct === false ? (
                          <span class="badge badge-down">✗ 错误</span>
                        ) : (
                          <span class="text-muted">--</span>
                        )}
                      </td>
                      <td class="td-note text-muted">{e.note || '--'}</td>
                      <td>
                        <button
                          type="button"
                          class="text-muted"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onDeleteEntry(e.id);
                          }}
                        >
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
