import { useState } from 'preact/hooks';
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
  MODE_LABELS,
  actionBadgeClass,
  formatPct,
  formatRatePct,
  formatSentimentTierLabel,
  pctColorClass,
} from '../utils/format';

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
        <div class="text-muted" style={{ fontSize: '11.5px' }}>
          暂无统计数据
        </div>
      ) : (
        rows.map(([key, b]) => {
          const pct = b.accuracy * 100;
          const fillCls = pct >= 58 ? 'good' : pct >= 45 ? 'mid' : 'low';
          return (
            <div key={key} class="bar-row">
              <div class="bar-head">
                <span>{labelFn(key)}</span>
                <span class="num">
                  <b class={pct >= 50 ? 'text-up' : 'text-down'}>{pct.toFixed(1)}%</b>{' '}
                  <span class="text-muted">
                    ({b.correct}/{b.evaluated || b.count})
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
  onCollapse,
  onStartResize,
}: BottomPanelProps) {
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

  return (
    <>
      <div class="bottom-resizer" onMouseDown={onStartResize} title="拖拽调整底部面板高度" />
      <section class="bottom-panel" style={{ height: `${height}px` }}>
        <div class="bottom-header">
          <button
            type="button"
            class={`tb-btn ${activeTab === 'journal' ? 'active' : ''}`}
            style={{ height: '24px' }}
            onClick={() => onChangeTab('journal')}
          >
            判断日志 ({entries.length})
          </button>
          <button
            type="button"
            class={`tb-btn ${activeTab === 'stats' ? 'active' : ''}`}
            style={{ height: '24px' }}
            onClick={() => onChangeTab('stats')}
          >
            胜率统计
            {stats && stats.total.evaluated > 0 && (
              <span class={totalAcc >= 50 ? 'text-up' : 'text-down'}>
                {totalAcc.toFixed(1)}%
              </span>
            )}
          </button>

          {activeTab === 'journal' && (
            <>
              <div class="tb-divider" />
              <select
                class="tb-select"
                style={{ height: '22px', fontSize: '11px' }}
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
                style={{ height: '22px', fontSize: '11px' }}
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
                class="input input-sm"
                style={{ height: '22px', width: '150px' }}
                placeholder="搜代码/备注..."
                value={keyword}
                onInput={(e) => setKeyword((e.target as HTMLInputElement).value)}
              />
            </>
          )}

          <div class="tb-spacer" />

          <button
            type="button"
            class="btn btn-sm"
            style={{ height: '22px' }}
            disabled={loading}
            onClick={onRefresh}
          >
            {loading ? '刷新中' : '刷新'}
          </button>
          <button
            type="button"
            class="btn btn-sm"
            style={{ height: '22px' }}
            onClick={onCollapse}
            title="收起底部面板"
          >
            ✕
          </button>
        </div>

        <div class="bottom-body">
          {activeTab === 'journal' ? (
            filtered.length === 0 ? (
              <div class="empty-state">
                暂无判断日志 —— 在「回放」模拟买卖或「盲测训练」中提交判断后会自动记录于此
              </div>
            ) : (
              <table class="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>模式</th>
                    <th>标的</th>
                    <th>日期/时刻</th>
                    <th>操作</th>
                    <th>信心</th>
                    <th>情绪快照</th>
                    <th>结果 (次日)</th>
                    <th>备注</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e) => {
                    const ret =
                      e.mode === 'minute'
                        ? e.outcome?.nextOpenRet ?? e.outcome?.nextCloseRet
                        : e.outcome?.nextCloseRet;
                    return (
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
                              onJumpSymbol(e.code, e.name);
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
                        <td>
                          {e.outcome?.available ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <b class={pctColorClass(ret)}>{formatPct(ret)}</b>
                              {e.outcome.correct === true && <span class="badge badge-up">✓ 对</span>}
                              {e.outcome.correct === false && <span class="badge badge-down">✗ 错</span>}
                            </span>
                          ) : (
                            <span class="text-muted">待评估</span>
                          )}
                        </td>
                        <td class="td-note text-muted">{e.note || '--'}</td>
                        <td>
                          <button
                            type="button"
                            class="text-muted"
                            style={{ fontSize: '11px' }}
                            title="删除该条日志"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onDeleteEntry(e.id);
                            }}
                          >
                            删除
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
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '12px' }}>
                <span>
                  总记录：<b>{stats?.total.count ?? 0}</b>
                </span>
                <span>
                  已评估：<b>{stats?.total.evaluated ?? 0}</b>
                </span>
                <span>
                  正确数：<b class="text-up">{stats?.total.correct ?? 0}</b>
                </span>
                <span>
                  综合胜率：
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
