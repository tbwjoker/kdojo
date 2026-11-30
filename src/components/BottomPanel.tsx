import { useState } from 'preact/hooks';
import {
  BarChart2,
  Check,
  ChevronDown,
  ClipboardList,
  PenLine,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-preact';
import type {
  JournalAction,
  JournalEntry,
  JournalMode,
  JournalStats,
  StatBucket,
} from '../api/types';
import type { BottomTab } from '../state/types';
import {
  ACTION_LABELS,
  DEFAULT_THRESHOLD_PCT,
  MODE_LABELS,
  VERDICT_LABELS,
  actionBadgeClass,
  formatCiRange,
  formatPct,
  formatRatePct,
  formatRatioPct,
  formatSentimentTierLabel,
  formatThresholdRule,
  pctColorClass,
  verdictBadgeClass,
} from '../utils/format';
import { tip } from './Tooltip';
import { EmptyState, SkeletonRows, TopProgressBar } from './UiPrimitives';

interface BottomPanelProps {
  height: number;
  activeTab: BottomTab;
  onChangeTab: (t: BottomTab) => void;
  entries: JournalEntry[];
  stats: JournalStats | null;
  loading: boolean;
  onRefresh: () => void;
  onSelectEntry: (e: JournalEntry) => void;
  onDeleteEntry: (id: number) => void;
  onJumpSymbol: (code: string, name?: string) => void;
  onStartBlindTest: () => void;
  canAddManualJournal: boolean;
  onOpenManualJournal: () => void;
  onCollapse: () => void;
  onStartResize: (e: MouseEvent) => void;
}

function StatGroupCard({
  title,
  map,
  labelFn,
}: {
  title: string;
  map: Record<string, StatBucket> | undefined;
  labelFn: (k: string) => string;
}) {
  const rows = Object.entries(map ?? {});
  return (
    <div class="stat-card">
      <h4>{title}</h4>
      {rows.length === 0 ? (
        <div class="text-muted" style={{ fontSize: '11.5px', padding: '6px 0' }}>
          暂无统计样本
        </div>
      ) : (
        rows.map(([key, b]) => {
          const pct = (b.accuracy ?? 0) * 100;
          const fillCls = pct >= 58 ? 'good' : pct >= 45 ? 'mid' : 'low';
          return (
            <div key={key} class="bar-row">
              <div class="bar-head">
                <span class="text-secondary">{labelFn(key)}</span>
                <span class="num">
                  <b class={pct >= 50 ? 'text-up' : 'text-down'}>{b.evaluated ? `${pct.toFixed(1)}%` : '--'}</b>{' '}
                  <span class="text-muted">
                    ({b.correct}/{b.evaluated})
                  </span>
                </span>
              </div>
              <div class="bar-track">
                <div class={`bar-fill ${fillCls}`} style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

export function BottomPanel({
  height,
  activeTab,
  onChangeTab,
  entries,
  stats,
  loading,
  onRefresh,
  onSelectEntry,
  onDeleteEntry,
  onJumpSymbol,
  onStartBlindTest,
  canAddManualJournal,
  onOpenManualJournal,
  onCollapse,
  onStartResize,
}: BottomPanelProps) {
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

  return (
    <>
      <div class="bottom-resizer" onMouseDown={onStartResize} {...tip('拖拽调整高度', undefined, 'top')} />
      <section class="bottom-panel" style={{ height: `${height}px` }}>
        <TopProgressBar active={loading} />

        <div class="bottom-header">
          <div class="seg-group" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'journal'}
              class={`seg-btn ${activeTab === 'journal' ? 'active' : ''}`}
              onClick={() => onChangeTab('journal')}
            >
              <ClipboardList size={12} strokeWidth={1.8} />
              <span>判断日志</span>
              <span class="text-muted num">{entries.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stats'}
              class={`seg-btn ${activeTab === 'stats' ? 'active' : ''}`}
              onClick={() => onChangeTab('stats')}
            >
              <BarChart2 size={12} strokeWidth={1.8} />
              <span>正确率统计</span>
              {stats && stats.total.evaluated > 0 && (
                <span class={`num ${totalAcc >= 50 ? 'text-up' : 'text-down'}`}>
                  {totalAcc.toFixed(1)}%
                </span>
              )}
            </button>
          </div>

          {activeTab === 'journal' && (
            <>
              <div class="tb-divider" />
              <select
                class="tb-select tb-select-sm"
                value={modeFilter}
                onChange={(e) =>
                  setModeFilter((e.target as HTMLSelectElement).value as 'all' | JournalMode)
                }
              >
                <option value="all">全部模式</option>
                <option value="daily">日线盲测</option>
                <option value="minute">分时盲测</option>
                <option value="news">新闻辨析</option>
                <option value="free">自由回放</option>
              </select>
              <select
                class="tb-select tb-select-sm"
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
                <Search size={12} strokeWidth={1.8} class="input-ic" />
                <input
                  type="text"
                  class="input input-sm"
                  style={{ width: '156px' }}
                  placeholder="搜代码 / 备注..."
                  value={keyword}
                  onInput={(e) => setKeyword((e.target as HTMLInputElement).value)}
                />
              </div>
              <span class="text-muted" style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>
                规则：{formatThresholdRule(DEFAULT_THRESHOLD_PCT)}
              </span>
            </>
          )}

          <div class="tb-spacer" />

          {activeTab === 'journal' && (
            <button
              type="button"
              class="btn btn-sm btn-primary"
              disabled={!canAddManualJournal}
              onClick={onOpenManualJournal}
              {...tip(
                canAddManualJournal
                  ? '基于当前主图股票与日期手动记录一笔复盘判断'
                  : '盲测隐藏标的期间请通过盲测控制条提交判断',
                undefined,
                'top'
              )}
            >
              <PenLine size={12} strokeWidth={1.9} />
              <span>记一笔</span>
            </button>
          )}

          <button
            type="button"
            class="btn btn-sm btn-ghost btn-icon-sm"
            disabled={loading}
            onClick={onRefresh}
            {...tip('刷新日志与统计', undefined, 'top')}
          >
            <RefreshCw size={13} strokeWidth={1.75} class={loading ? 'kd-spin' : ''} />
          </button>
          <button
            type="button"
            class="btn btn-sm btn-ghost btn-icon-sm"
            onClick={onCollapse}
            {...tip('收起底部面板', undefined, 'top')}
          >
            <ChevronDown size={14} strokeWidth={1.8} />
          </button>
        </div>

        <div class="bottom-body">
          {activeTab === 'journal' ? (
            loading && entries.length === 0 ? (
              <SkeletonRows rows={4} />
            ) : filtered.length === 0 ? (
              <EmptyState
                compact
                icon={<ClipboardList size={18} strokeWidth={1.6} />}
                title={hasFilter ? '没有匹配的日志记录' : '暂无判断日志'}
                description={
                  hasFilter
                    ? '当前筛选条件下暂无结果，可重置筛选查看全部记录'
                    : '在回放模拟买卖或盲测训练中提交判断后，系统会自动评估次日结果'
                }
                actionLabel={hasFilter ? '清空筛选' : '开始盲测训练'}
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
                    <th>标的</th>
                    <th>日期 / 时刻</th>
                    <th>操作</th>
                    <th>信心</th>
                    <th>情绪快照</th>
                    <th>判断结果</th>
                    <th>备注</th>
                    <th class="td-right" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e) => {
                    const ret =
                      e.outcome?.entryRule === 'deferred_open' ? e.outcome.signedRet : e.mode === 'minute'
                        ? e.outcome?.nextOpenRet ?? e.outcome?.nextCloseRet
                        : e.outcome?.nextCloseRet;
                    return (
                      <tr key={e.id} class="clickable" onClick={() => onSelectEntry(e)}>
                        <td class="text-muted">{e.id}</td>
                        <td>
                          <span
                            class={`badge ${
                              e.mode === 'daily'
                                ? 'badge-board'
                                : e.mode === 'minute'
                                ? 'badge-warn'
                                : e.mode === 'news'
                                ? 'badge-up'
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
                              onJumpSymbol(e.code, e.name);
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
                        <td>
                          {e.outcome?.fillable === false ? <span>未成交（涨停买不到）</span> : e.outcome?.available ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <b class={pctColorClass(ret)}>{formatPct(ret)}</b>
                              {e.outcome.correct === true && (
                                <span class="badge badge-up">
                                  <Check size={10} strokeWidth={2.4} />对
                                </span>
                              )}
                              {e.outcome.correct === false && (
                                <span class="badge badge-down">
                                  <X size={10} strokeWidth={2.4} />错
                                </span>
                              )}
                            </span>
                          ) : (
                            <span class="text-muted">待评估</span>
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
                            {...tip('删除该条记录', undefined, 'top')}
                          >
                            <Trash2 size={12} strokeWidth={1.7} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center', fontSize: '12px' }} class="num">
                {stats?.assessment?.comprehensive && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span class="text-secondary">真实水平</span>
                    <b class={stats.assessment.comprehensive.verdict === 'better' ? 'text-up' : 'text-bright'}>
                      {formatRatioPct(stats.assessment.comprehensive.accuracy)}
                    </b>
                    <span class="text-muted" style={{ fontSize: '11px' }}>
                      [{formatCiRange(stats.assessment.comprehensive.ciLow, stats.assessment.comprehensive.ciHigh)}] · 基{' '}
                      {formatRatioPct(stats.assessment.comprehensive.baseline)}
                    </span>
                    <span class={`badge ${verdictBadgeClass(stats.assessment.comprehensive.verdict)}`}>
                      {VERDICT_LABELS[stats.assessment.comprehensive.verdict ?? 'insufficient']}
                    </span>
                  </span>
                )}
                <span class="text-secondary">
                  总记录 <b class="text-bright">{stats?.total.count ?? 0}</b>
                </span>
                <span class="text-secondary">
                  已评估 <b class="text-bright">{stats?.total.evaluated ?? 0}</b>
                </span>
                <span>未成交 {stats?.total.unfilled ?? 0} 笔</span>
                <span class="text-secondary">
                  正确数 <b class="text-up">{stats?.total.correct ?? 0}</b>
                </span>
                <span class="text-secondary">
                  综合正确率{' '}
                  <b class={totalAcc >= 50 ? 'text-up' : 'text-down'}>
                    {stats && stats.total.evaluated > 0 ? `${totalAcc.toFixed(1)}%` : '--'}
                  </b>
                </span>
              </div>

              <div class="stat-bars-grid">
                <StatGroupCard
                  title="按模式分档"
                  map={stats?.byMode}
                  labelFn={(k) => MODE_LABELS[k as JournalMode] ?? k}
                />
                <StatGroupCard
                  title="按操作分档"
                  map={stats?.byAction}
                  labelFn={(k) => ACTION_LABELS[k as JournalAction] ?? k}
                />
                <StatGroupCard
                  title="按情绪分档"
                  map={stats?.bySentiment}
                  labelFn={formatSentimentTierLabel}
                />
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
