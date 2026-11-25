import { useState } from 'preact/hooks';
import {
  Activity,
  BarChart3,
  CandlestickChart,
  Check,
  ClipboardList,
  RefreshCw,
  Search,
  Target,
  Trash2,
  X,
} from 'lucide-preact';
import type {
  JournalAction,
  JournalEntry,
  JournalMode,
  JournalStats,
  QuizPool,
  SentimentPhase,
  StatBucket,
  StockRole,
} from '../api/types';
import { EmptyState, SkeletonRows, TopProgressBar } from '../components/UiPrimitives';
import { tip } from '../components/Tooltip';
import {
  ACTION_LABELS,
  MODE_LABELS,
  PHASE_LABELS,
  POOL_LABELS,
  ROLE_LABELS,
  actionBadgeClass,
  formatPct,
  formatRatePct,
  formatSentimentTierLabel,
  pctColorClass,
  phaseBadgeClass,
  roleBadgeClass,
} from '../utils/format';

interface StatsPageProps {
  entries: JournalEntry[];
  stats: JournalStats | null;
  loading: boolean;
  onRefresh: () => void;
  onSelectEntry: (e: JournalEntry) => void;
  onDeleteEntry: (id: number) => void;
  onOpenStockChart: (code: string, name?: string) => void;
  onStartBlindTest: () => void;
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
        <div class="text-muted" style={{ padding: '12px 0', fontSize: '11.5px' }}>
          暂无统计样本
        </div>
      ) : (
        items.map(([k, b]) => {
          const pct = (b.accuracy ?? 0) * 100;
          const cls = pct >= 58 ? 'good' : pct >= 45 ? 'mid' : 'low';
          return (
            <div key={k} class="bar-row">
              <div class="bar-head">
                <span class="text-secondary">{labelFn(k)}</span>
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
  onStartBlindTest,
}: StatsPageProps) {
  const [modeFilter, setModeFilter] = useState<'all' | JournalMode>('all');
  const [actionFilter, setActionFilter] = useState<'all' | JournalAction>('all');
  const [keyword, setKeyword] = useState('');

  const hasFilter = modeFilter !== 'all' || actionFilter !== 'all' || keyword.trim().length > 0;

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

  const totalAcc = stats ? (stats.total.accuracy ?? 0) * 100 : 0;
  const dailyB = stats?.byMode?.daily;
  const minuteB = stats?.byMode?.minute;
  const freeB = stats?.byMode?.free;

  return (
    <div class="full-page">
      <TopProgressBar active={loading} />

      <div class="page-toolbar">
        <span class="page-title">
          <BarChart3 size={15} strokeWidth={1.8} class="text-accent" />
          判断日志与胜率统计
        </span>
        <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '8px' }}>
          <button type="button" class="btn btn-sm" disabled={loading} onClick={onRefresh}>
            <RefreshCw size={12} strokeWidth={1.8} class={loading ? 'kd-spin' : ''} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      <div class="stats-scroll">
        {/* Top KPI cards */}
        <div class="kpi-row">
          <div class="kpi-box">
            <div class="lbl">
              <span>总判断 / 买卖记录</span>
              <ClipboardList size={14} strokeWidth={1.7} />
            </div>
            <div class="val">{stats?.total.count ?? 0}</div>
            <div class="sub num">
              已评估 {stats?.total.evaluated ?? 0} 笔 · 正确 {stats?.total.correct ?? 0} 笔
            </div>
          </div>

          <div class="kpi-box">
            <div class="lbl">
              <span>全模式综合胜率</span>
              <Target size={14} strokeWidth={1.7} />
            </div>
            <div class={`val ${totalAcc >= 50 ? 'text-up' : 'text-down'}`}>
              {stats && stats.total.evaluated > 0 ? `${totalAcc.toFixed(1)}%` : '--'}
            </div>
            <div class="sub">含日线盲测、分时盲测、自由回放</div>
          </div>

          <div class="kpi-box">
            <div class="lbl">
              <span>日线盲测胜率</span>
              <CandlestickChart size={14} strokeWidth={1.7} />
            </div>
            <div class={`val ${(dailyB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}`}>
              {dailyB && dailyB.evaluated > 0 ? `${((dailyB.accuracy ?? 0) * 100).toFixed(1)}%` : '--'}
            </div>
            <div class="sub num">
              {dailyB ? `${dailyB.correct} / ${dailyB.evaluated}（共 ${dailyB.count} 笔）` : '暂无记录'}
            </div>
          </div>

          <div class="kpi-box">
            <div class="lbl">
              <span>分时盲测 / 自由回放</span>
              <Activity size={14} strokeWidth={1.7} />
            </div>
            <div class="val" style={{ fontSize: '19px' }}>
              <span class={(minuteB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}>
                {minuteB && minuteB.evaluated > 0 ? `${((minuteB.accuracy ?? 0) * 100).toFixed(1)}%` : '--'}
              </span>
              <span class="text-muted"> / </span>
              <span class={(freeB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}>
                {freeB && freeB.evaluated > 0 ? `${((freeB.accuracy ?? 0) * 100).toFixed(1)}%` : '--'}
              </span>
            </div>
            <div class="sub num">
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
          <BreakdownCard
            title="按信心度胜率"
            buckets={stats?.byConfidence}
            labelFn={(k) => `信心 ${k} 分`}
          />
          <BreakdownCard
            title="按主观情绪阶段胜率"
            buckets={stats?.byPhase}
            labelFn={(k) => PHASE_LABELS[k as SentimentPhase] ?? k}
          />
          <BreakdownCard
            title="按个股地位胜率"
            buckets={stats?.byRole}
            labelFn={(k) => ROLE_LABELS[k as StockRole] ?? k}
          />
          {stats?.byPool && Object.keys(stats.byPool).length > 0 && (
            <BreakdownCard
              title="按出题标的池胜率"
              buckets={stats?.byPool}
              labelFn={(k) => POOL_LABELS[k as QuizPool] ?? k}
            />
          )}
        </div>

        {/* Full Journal Table */}
        <div class="stat-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h4 style={{ margin: 0 }}>
                历史判断日志 <span class="text-muted num" style={{ fontWeight: 500 }}>({filtered.length})</span>
              </h4>
              <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                点击任意记录查看次日开/收执行结果与情绪快照
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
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

              <div class="input-icon-wrap">
                <Search size={13} strokeWidth={1.8} class="input-ic" />
                <input
                  type="text"
                  class="input"
                  style={{ width: '190px' }}
                  placeholder="搜索代码 / 名称 / 备注..."
                  value={keyword}
                  onInput={(e) => setKeyword((e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            {loading && entries.length === 0 ? (
              <SkeletonRows rows={6} />
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={<ClipboardList size={20} strokeWidth={1.6} />}
                title={hasFilter ? '没有匹配的日志记录' : '尚未积累判断日志'}
                description={
                  hasFilter
                    ? '当前筛选条件未命中记录，可重置筛选查看全部日志'
                    : '通过盲测训练或回放模拟下单，系统会自动沉淀每一笔判断并追踪胜率'
                }
                actionLabel={hasFilter ? '清空筛选' : '开启盲测训练'}
                onAction={
                  hasFilter
                    ? () => {
                        setModeFilter('all');
                        setActionFilter('all');
                        setKeyword('');
                      }
                    : onStartBlindTest
                }
              />
            ) : (
              <table class="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>模式</th>
                    <th>股票</th>
                    <th>日期 / 时刻</th>
                    <th>操作</th>
                    <th>标签</th>
                    <th>信心</th>
                    <th>情绪快照</th>
                    <th class="td-right">次日开盘</th>
                    <th class="td-right">次日收盘</th>
                    <th>结果</th>
                    <th>备注</th>
                    <th class="td-right" />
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
                              ? 'badge-board'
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
                      <td class="mono" style={{ fontSize: '11px' }}>
                        {e.stepDate} {e.stepTime ?? ''}
                      </td>
                      <td>
                        <span class={`badge ${actionBadgeClass(e.action)}`}>
                          {ACTION_LABELS[e.action]}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'inline-flex', gap: '4px', flexWrap: 'wrap' }}>
                          {e.sentimentPhase && (
                            <span class={`badge ${phaseBadgeClass(e.sentimentPhase)}`}>
                              {PHASE_LABELS[e.sentimentPhase]}
                            </span>
                          )}
                          {e.role && (
                            <span class={`badge ${roleBadgeClass(e.role)}`}>
                              {ROLE_LABELS[e.role]}
                            </span>
                          )}
                          {!e.sentimentPhase && !e.role && <span class="text-muted">--</span>}
                        </div>
                      </td>
                      <td class="num">{e.confidence}/5</td>
                      <td class="text-muted" style={{ fontSize: '11px' }}>
                        {e.sentimentSnapshot ? (
                          <>
                            涨停 <b class="text-up">{e.sentimentSnapshot.nLimitUp}</b> · 炸板{' '}
                            {formatRatePct(e.sentimentSnapshot.brokenRate)} ·{' '}
                            {e.sentimentSnapshot.maxBoard}板
                          </>
                        ) : (
                          '--'
                        )}
                      </td>
                      <td class={`td-right ${pctColorClass(e.outcome?.nextOpenRet)}`}>
                        {formatPct(e.outcome?.nextOpenRet)}
                      </td>
                      <td class={`td-right ${pctColorClass(e.outcome?.nextCloseRet)}`}>
                        {formatPct(e.outcome?.nextCloseRet)}
                      </td>
                      <td>
                        {e.outcome?.correct === true ? (
                          <span class="badge badge-up">
                            <Check size={10} strokeWidth={2.4} />
                            正确
                          </span>
                        ) : e.outcome?.correct === false ? (
                          <span class="badge badge-down">
                            <X size={10} strokeWidth={2.4} />
                            错误
                          </span>
                        ) : (
                          <span class="text-muted">--</span>
                        )}
                      </td>
                      <td class="td-note text-muted">{e.note || '--'}</td>
                      <td class="td-right">
                        <button
                          type="button"
                          class="btn btn-sm btn-ghost btn-icon-sm"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onDeleteEntry(e.id);
                          }}
                          {...tip('删除该条记录')}
                        >
                          <Trash2 size={12} strokeWidth={1.7} />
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
