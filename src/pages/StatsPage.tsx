import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  Activity,
  BarChart3,
  BookMarked,
  Bot,
  CandlestickChart,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type {
  CoachHistoryItem,
  JournalAction,
  JournalEntry,
  JournalMode,
  JournalStats,
  MistakeEntry,
  QuizPool,
  SentimentPhase,
  StatBucket,
  StockRole,
  ThemeMode,
} from '../api/types';
import { CalibrationChart } from '../components/CalibrationChart';
import { CoachMarkdown } from '../components/CoachReviewBox';
import { MistakeBookPanel } from '../components/MistakeBookPanel';
import { tip } from '../components/Tooltip';
import { EmptyState, SkeletonRows, TopProgressBar } from '../components/UiPrimitives';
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

export type StatsSubTab = 'overview' | 'mistakes' | 'coach';

interface StatsPageProps {
  entries: JournalEntry[];
  stats: JournalStats | null;
  loading: boolean;
  theme: ThemeMode;
  coachReady: boolean;
  dueMistakeCount?: number;
  focusSubTab?: StatsSubTab | null;
  onFocusSubTabHandled?: () => void;
  mistakeRefreshNonce?: number;
  coachHistoryRefreshNonce?: number;
  onRefresh: () => void;
  onSelectEntry: (e: JournalEntry) => void;
  onDeleteEntry: (id: number) => void;
  onOpenStockChart: (code: string, name?: string) => void;
  onStartBlindTest: () => void;
  onStartMistakeReview: (entry: MistakeEntry) => void;
  onOpenSettings: () => void;
  onToast?: (text: string, type?: 'info' | 'success' | 'error' | 'warn') => void;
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
  theme,
  coachReady,
  dueMistakeCount = 0,
  focusSubTab,
  onFocusSubTabHandled,
  mistakeRefreshNonce = 0,
  coachHistoryRefreshNonce = 0,
  onRefresh,
  onSelectEntry,
  onDeleteEntry,
  onOpenStockChart,
  onStartBlindTest,
  onStartMistakeReview,
  onOpenSettings,
  onToast,
}: StatsPageProps) {
  const [subTab, setSubTab] = useState<StatsSubTab>(focusSubTab ?? 'overview');
  const [modeFilter, setModeFilter] = useState<'all' | JournalMode>('all');
  const [actionFilter, setActionFilter] = useState<'all' | JournalAction>('all');
  const [keyword, setKeyword] = useState('');

  // AI Coach history state
  const [coachHistory, setCoachHistory] = useState<CoachHistoryItem[]>([]);
  const [coachHistoryLoading, setCoachHistoryLoading] = useState(false);
  const [batchReviewing, setBatchReviewing] = useState(false);
  const [expandedCoachKey, setExpandedCoachKey] = useState<string | null>(null);

  useEffect(() => {
    if (focusSubTab) {
      setSubTab(focusSubTab);
      onFocusSubTabHandled?.();
    }
  }, [focusSubTab, onFocusSubTabHandled]);

  const loadCoachHistory = useCallback(async (expandNewest = false) => {
    setCoachHistoryLoading(true);
    try {
      const list = await backend.coachHistory();
      setCoachHistory(list);
      if (list.length > 0) {
        const firstKey = list[0].key;
        setExpandedCoachKey((prev) => (expandNewest ? firstKey : prev ?? firstKey));
      }
    } catch {
      setCoachHistory([]);
    } finally {
      setCoachHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'coach') {
      void loadCoachHistory();
    }
  }, [subTab, coachHistoryRefreshNonce, loadCoachHistory]);

  const handleBatchCoachReview = async () => {
    const recentIds = entries.slice(0, 5).map((e) => e.id);
    if (recentIds.length === 0 || batchReviewing) return;
    setBatchReviewing(true);
    try {
      await backend.coachReview(recentIds);
      await loadCoachHistory(true);
      onToast?.(`已生成最近 ${recentIds.length} 条判断的 AI 教练点评`, 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '请求 AI 教练点评失败', 'error');
    } finally {
      setBatchReviewing(false);
    }
  };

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
  const newsB = stats?.byMode?.news;
  const freeB = stats?.byMode?.free;

  return (
    <div class="full-page">
      <TopProgressBar active={loading || coachHistoryLoading || batchReviewing} />

      <div class="page-toolbar">
        <span class="page-title">
          <BarChart3 size={15} strokeWidth={1.8} class="text-accent" />
          统计、错题本与 AI 复盘
        </span>

        <div class="seg-group" role="tablist" aria-label="统计页子视图">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'overview'}
            data-testid="stats-tab-overview"
            class={`seg-btn ${subTab === 'overview' ? 'active' : ''}`}
            onClick={() => setSubTab('overview')}
          >
            <BarChart3 size={12} strokeWidth={1.8} />
            <span>总览与校准</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'mistakes'}
            data-testid="stats-tab-mistakes"
            class={`seg-btn ${subTab === 'mistakes' ? 'active' : ''}`}
            onClick={() => setSubTab('mistakes')}
          >
            <BookMarked size={12} strokeWidth={1.8} />
            <span>错题本</span>
            {dueMistakeCount > 0 && (
              <span class="badge badge-up num">{dueMistakeCount}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'coach'}
            data-testid="stats-tab-coach"
            class={`seg-btn ${subTab === 'coach' ? 'active' : ''}`}
            onClick={() => setSubTab('coach')}
          >
            <Bot size={12} strokeWidth={1.8} />
            <span>AI 点评历史</span>
          </button>
        </div>

        <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '8px' }}>
          <button
            type="button"
            class="btn btn-sm"
            disabled={loading || coachHistoryLoading}
            onClick={() => {
              onRefresh();
              if (subTab === 'coach') void loadCoachHistory();
            }}
          >
            <RefreshCw size={12} strokeWidth={1.8} class={loading || coachHistoryLoading ? 'kd-spin' : ''} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      <div class="stats-scroll">
        {/* ==================== SUB-TAB 1: OVERVIEW + CALIBRATION + JOURNAL ==================== */}
        {subTab === 'overview' && (
          <>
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
                <div class="sub">含日线、分时、新闻辨析与自由回放</div>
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
                  <span>分时盲测 / 新闻辨析</span>
                  <Activity size={14} strokeWidth={1.7} />
                </div>
                <div class="val" style={{ fontSize: '19px' }}>
                  <span class={(minuteB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}>
                    {minuteB && minuteB.evaluated > 0 ? `${((minuteB.accuracy ?? 0) * 100).toFixed(1)}%` : '--'}
                  </span>
                  <span class="text-muted"> / </span>
                  <span class={(newsB?.accuracy ?? 0) >= 0.5 ? 'text-up' : 'text-down'}>
                    {newsB && newsB.evaluated > 0 ? `${((newsB.accuracy ?? 0) * 100).toFixed(1)}%` : '--'}
                  </span>
                </div>
                <div class="sub num">
                  分时 {minuteB?.count ?? 0} · 新闻 {newsB?.count ?? 0} · 回放 {freeB?.count ?? 0}
                </div>
              </div>
            </div>

            {/* Calibration Curve (SPEC v0.4) */}
            <CalibrationChart
              calibration={stats?.calibration}
              byConfidence={stats?.byConfidence}
              theme={theme}
            />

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
                    点击任意记录查看次日开/收执行结果、情绪快照并发起 AI 教练点评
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
                    <option value="news">新闻辨析</option>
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
                        : '通过盲测训练、新闻辨析或回放模拟下单，系统会自动沉淀每一笔判断并追踪胜率'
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
          </>
        )}

        {/* ==================== SUB-TAB 2: MISTAKE BOOK ==================== */}
        {subTab === 'mistakes' && (
          <MistakeBookPanel
            refreshNonce={mistakeRefreshNonce}
            onStartMistakeReview={onStartMistakeReview}
            onSelectEntry={onSelectEntry}
          />
        )}

        {/* ==================== SUB-TAB 3: AI COACH HISTORY ==================== */}
        {subTab === 'coach' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }} data-testid="coach-history-panel">
            <div class="stat-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h4 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Bot size={15} strokeWidth={1.8} class="text-accent" />
                  AI 复盘教练点评历史
                  <span class="badge badge-muted num">{coachHistory.length} 份</span>
                </h4>
                <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                  所有点评均按记录 ID 集合缓存于本地库；也可在任意日志详情、盲测揭晓或新闻辨析揭晓中触发点评
                </div>
              </div>

              <div style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                {!coachReady ? (
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    data-testid="coach-history-settings-btn"
                    onClick={onOpenSettings}
                  >
                    <Settings size={12} strokeWidth={1.8} />
                    <span>去设置 AI 教练</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    data-testid="coach-batch-recent-btn"
                    disabled={batchReviewing || entries.length === 0}
                    onClick={() => void handleBatchCoachReview()}
                  >
                    {batchReviewing ? (
                      <Loader2 size={12} strokeWidth={2} class="kd-spin" />
                    ) : (
                      <Sparkles size={12} strokeWidth={1.8} />
                    )}
                    <span>{batchReviewing ? '正在点评...' : '点评最近 5 条判断'}</span>
                  </button>
                )}
              </div>
            </div>

            {coachHistoryLoading && coachHistory.length === 0 ? (
              <div class="stat-card">
                <SkeletonRows rows={4} />
              </div>
            ) : coachHistory.length === 0 ? (
              <div class="stat-card">
                <EmptyState
                  icon={<Bot size={20} strokeWidth={1.6} />}
                  title="暂无 AI 点评记录"
                  description="配置 AI 复盘教练后，可在盲测揭晓、新闻辨析揭晓或日志详情里生成针对推理过程的点评"
                  actionLabel={coachReady ? '点评最近 5 条判断' : '去设置 AI 教练'}
                  onAction={coachReady ? () => void handleBatchCoachReview() : onOpenSettings}
                />
              </div>
            ) : (
              <div class="coach-history-list">
                {coachHistory.map((item) => {
                  const key = item.key;
                  const isOpen = expandedCoachKey === key;
                  const relatedEntries = item.entryIds
                    .map((id) => entries.find((e) => e.id === id))
                    .filter((e): e is JournalEntry => Boolean(e));

                  return (
                    <div key={key} class={`stat-card coach-history-card ${isOpen ? 'open' : ''}`}>
                      <button
                        type="button"
                        class="coach-history-head"
                        onClick={() => setExpandedCoachKey(isOpen ? null : key)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span class="badge badge-accent num">
                            {item.entryIds.length} 条日志
                          </span>
                          {item.model && <span class="badge badge-muted mono">{item.model}</span>}
                          <span class="mono text-muted" style={{ fontSize: '11px' }}>
                            {item.createdAt ? item.createdAt.slice(0, 16).replace('T', ' ') : ''}
                          </span>
                        </div>
                        <span class="text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                          {isOpen ? '收起' : '展开'}
                          {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </span>
                      </button>

                      {relatedEntries.length > 0 && (
                        <div class="chips-wrap" style={{ marginTop: '6px' }}>
                          {relatedEntries.map((re) => (
                            <button
                              key={re.id}
                              type="button"
                              class="ladder-chip"
                              onClick={() => onSelectEntry(re)}
                            >
                              #{re.id} {re.name ?? re.code} · {ACTION_LABELS[re.action]}
                            </button>
                          ))}
                        </div>
                      )}

                      {isOpen && (
                        <div class="coach-markdown-surface" style={{ marginTop: '10px' }}>
                          <CoachMarkdown markdown={item.markdown} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
