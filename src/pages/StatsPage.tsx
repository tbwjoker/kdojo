import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  AlertCircle,
  Award,
  BarChart3,
  BookMarked,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  HelpCircle,
  Info,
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
  SentimentPhase,
  SentimentQuizStats,
  StatBucket,
  StatVerdict,
  StockRole,
  ThemeMode,
} from '../api/types';
import { CalibrationChart, type CalibrationModeFilter } from '../components/CalibrationChart';
import { CoachMarkdown } from '../components/CoachReviewBox';
import { MistakeBookPanel } from '../components/MistakeBookPanel';
import { tip } from '../components/Tooltip';
import { EmptyState, SkeletonRows, TopProgressBar } from '../components/UiPrimitives';
import {
  ACTION_LABELS,
  DEFAULT_THRESHOLD_PCT,
  MODE_LABELS,
  PHASE_LABELS,
  ROLE_LABELS,
  VERDICT_LABELS,
  VERDICT_SHORT_LABELS,
  actionBadgeClass,
  formatCiHalfWidth,
  formatCiRange,
  formatEdgeRatioPct,
  formatPct,
  formatPoolLabel,
  formatRatePct,
  formatRatioPct,
  formatSentimentTierLabel,
  formatThresholdRule,
  isLegacyMinutePool,
  isLegacyPoolKey,
  pctColorClass,
  phaseBadgeClass,
  roleBadgeClass,
  verdictBadgeClass,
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

function resolveVerdict(bucket?: StatBucket | null): StatVerdict {
  if (!bucket || bucket.evaluated < 30) return 'insufficient';
  return bucket.verdict ?? 'unclear';
}

function buildVerdictSentence(bucket: StatBucket | null | undefined, scopeLabel: string): string {
  if (!bucket || bucket.evaluated === 0 || bucket.accuracy == null) {
    return `还没有「${scopeLabel}」的已评估判断——先去做几局日线或分时综合盲测，系统会自动与无脑策略对比。`;
  }
  const v = resolveVerdict(bucket);
  const acc = formatRatioPct(bucket.accuracy);
  const base = formatRatioPct(bucket.baseline);
  const edge = formatEdgeRatioPct(bucket.edge);
  const low = formatRatioPct(bucket.ciLow);
  const high = formatRatioPct(bucket.ciHigh);

  if (v === 'insufficient') {
    return `目前${scopeLabel}仅 ${bucket.evaluated} 笔已评估样本（不足 30 笔），当前正确率 ${acc}，波动范围还很大，先凑满 30 笔再下结论。`;
  }
  if (v === 'better') {
    return `你的${scopeLabel}正确率 ${acc} 显著跑赢无脑基准 ${base}（超出 ${edge}），95% 区间下限 ${low} 仍高于基准，说明判断具备真实正优势。`;
  }
  if (v === 'worse') {
    return `你的${scopeLabel}正确率 ${acc} 显著低于无脑基准 ${base}（落后 ${edge}），95% 区间上限 ${high} 仍低于基准，建议先去错题本排查追高与逆势错误。`;
  }
  return `你的${scopeLabel}正确率 ${acc} 与无脑基准 ${base}（差值 ${edge}）的 95% 区间 [${low}–${high}] 仍有重叠，还不能确定是否真正优于无脑策略，需要继续积累样本。`;
}

function VerdictIcon({ verdict, size = 14 }: { verdict: StatVerdict; size?: number }) {
  if (verdict === 'better') return <CheckCircle2 size={size} strokeWidth={2} />;
  if (verdict === 'worse') return <AlertCircle size={size} strokeWidth={2} />;
  if (verdict === 'unclear') return <HelpCircle size={size} strokeWidth={2} />;
  return <Clock size={size} strokeWidth={2} />;
}

function SentimentJudgments({ stats, error }: { stats: SentimentQuizStats | null; error: string }) {
  if (error) return <section class="stat-card"><h3>情绪判断</h3><div class="text-down" role="alert">{error}</div></section>;
  if (!stats) return <section class="stat-card"><h3>情绪判断</h3><div class="text-muted">正在读取情绪练习统计…</div></section>;
  const bucket: StatBucket = { ...stats, count: stats.total };
  const sentences: Record<StatVerdict, string> = {
    insufficient: `样本不足：目前已评估 ${stats.evaluated} 题，至少积累 30 题再判断是否优于同批基准。`,
    better: '95% 区间下限高于同批基准，当前 5 日预判正确率显著优于基准。',
    worse: '95% 区间上限低于同批基准，当前 5 日预判正确率显著低于基准，建议回看判断依据。',
    unclear: '95% 区间覆盖同批基准，目前尚不能确定预判是否优于基准。',
  };
  return (
    <section class={`true-skill-card tone-${stats.verdict}`} data-testid="sentiment-judgments">
      <div class="true-skill-header">
        <h3 class="true-skill-title">情绪判断</h3>
        <span class={`badge ${verdictBadgeClass(stats.verdict)}`}>{VERDICT_LABELS[stats.verdict]}</span>
      </div>
      <p class={stats.evaluated < 30 ? 'text-muted' : 'text-secondary'}>{sentences[stats.verdict]}</p>
      <div class="true-skill-metrics num">
        <div class="true-skill-metric">
          <div class="metric-lbl">5 日预判正确率 ± 区间</div>
          <div class={`metric-val ${stats.evaluated < 30 ? 'text-muted' : ''}`}>
            {formatRatioPct(stats.accuracy)} <small>± {formatCiHalfWidth(stats.ciLow, stats.ciHigh)}</small>
          </div>
          <div class="metric-sub text-muted">95% Wilson 区间 {formatCiRange(stats.ciLow, stats.ciHigh)} · 已评估 {stats.evaluated} / {stats.total} 题</div>
        </div>
        <div class="true-skill-metric">
          <div class="metric-lbl">同批基准</div>
          <div class="metric-val">{formatRatioPct(stats.baseline)}</div>
          <div class="metric-sub text-muted">全猜升温 {formatRatioPct(stats.baselineUp)} / 全猜降温 {formatRatioPct(stats.baselineDown)}，取较高值</div>
        </div>
        <div class="true-skill-metric">
          <div class="metric-lbl">超出基准 (Edge)</div>
          <div class={`metric-val ${stats.evaluated < 30 ? 'text-muted' : ''}`}>{formatEdgeRatioPct(stats.edge)}</div>
          <div class="metric-sub text-muted">预判正确率 − 同批基准</div>
        </div>
      </div>
      <ConfidenceIntervalGauge bucket={bucket} />
      <h4>按你选的阶段</h4>
      <div class="training-table-wrap">
        <table class="data-table">
          <thead><tr><th>阶段</th><th>次数</th><th>事后升温占比</th><th>L5 相对 L0 平均变化</th><th>预判正确率</th></tr></thead>
          <tbody>
            {stats.byPhase.map((group) => (
              <tr key={group.phase} class={group.evaluated < 30 ? 'text-muted' : ''}>
                <td>{PHASE_LABELS[group.phase]}</td>
                <td>{group.count}（已评估 {group.evaluated}）{group.evaluated < 30 ? ' · 样本不足' : ''}</td>
                <td>{formatRatioPct(group.upRate)}</td>
                <td>{formatPct(group.avgL5vsL0Pct)}</td>
                <td>{formatRatioPct(group.forecastAccuracy)}</td>
              </tr>
            ))}
            {!stats.byPhase.length && <tr><td colSpan={5}>暂无历史情绪练习，去训练页保存第一题判断。</td></tr>}
          </tbody>
        </table>
      </div>
      <p class="text-muted">阶段是你的主观标签，这张表看的是“你判成某阶段的那些天，之后实际怎么走”。</p>
      <div class="text-muted" style={{ fontSize: '11px' }}>未来 5 日涨停家数均值高于 T0 算升温，否则算降温。未评估记录不参与正确率和基准；T0 涨停为 0 时不计相对变化均值。同日多次练习分别计数，重复日期可能使样本相关。</div>
    </section>
  );
}

function ConfidenceIntervalGauge({ bucket }: { bucket: StatBucket }) {
  if (bucket.evaluated === 0 || bucket.accuracy == null) return null;
  const verdict = resolveVerdict(bucket);
  const accPct = Math.max(0, Math.min(100, bucket.accuracy * 100));
  const ciLowPct = Math.max(0, Math.min(100, (bucket.ciLow ?? bucket.accuracy) * 100));
  const ciHighPct = Math.max(0, Math.min(100, (bucket.ciHigh ?? bucket.accuracy) * 100));
  const basePct =
    bucket.baseline != null ? Math.max(0, Math.min(100, bucket.baseline * 100)) : null;

  return (
    <div class="skill-gauge-wrap">
      <div class="skill-gauge-track">
        <div class="skill-gauge-midtick" style={{ left: '50%' }} />
        <div
          class={`skill-gauge-ci tone-${verdict}`}
          style={{
            left: `${ciLowPct}%`,
            width: `${Math.max(1.5, ciHighPct - ciLowPct)}%`,
          }}
        />
        {basePct !== null && (
          <div
            class="skill-gauge-baseline"
            style={{ left: `${basePct}%` }}
            {...tip(`无脑基准 ${basePct.toFixed(1)}%`, undefined, 'top')}
          >
            <span class="skill-gauge-base-tag num">基准 {basePct.toFixed(1)}%</span>
          </div>
        )}
        <div
          class={`skill-gauge-dot tone-${verdict}`}
          style={{ left: `${accPct}%` }}
          {...tip(`正确率 ${accPct.toFixed(1)}%`, undefined, 'top')}
        />
      </div>
      <div class="skill-gauge-axis num text-muted">
        <span>0%</span>
        <span>
          95% 区间 {formatCiRange(bucket.ciLow, bucket.ciHigh)}（区间越窄越确定，完全在橙色基准线右侧即为显著优于基准）
        </span>
        <span>100%</span>
      </div>
    </div>
  );
}

function BreakdownTableCard({
  title,
  buckets,
  labelFn,
  isPoolTable = false,
  testId,
}: {
  title: string;
  buckets: Record<string, StatBucket> | undefined;
  labelFn: (k: string) => string;
  isPoolTable?: boolean;
  testId?: string;
}) {
  const items = Object.entries(buckets ?? {});
  return (
    <div class="stat-card stat-table-card" data-testid={testId}>
      <h4>{title}</h4>
      {items.length === 0 ? (
        <div class="text-muted" style={{ padding: '12px 0', fontSize: '11.5px' }}>
          暂无统计样本
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table class="data-table breakdown-table">
            <thead>
              <tr>
                <th>分组</th>
                <th class="td-right">样本</th>
                <th class="td-right">正确率</th>
                <th class="td-right">基准</th>
                <th class="td-right">95% 区间</th>
                <th class="td-right">结论</th>
              </tr>
            </thead>
            <tbody>
              {items.map(([k, b]) => {
                const isLowN = b.evaluated < 30;
                const hasTradingVerdict = b.verdict != null;
                const verdict: StatVerdict | null = isLowN
                  ? 'insufficient'
                  : b.verdict ?? (b.baseline != null ? 'unclear' : null);
                const legacy = isPoolTable && isLegacyPoolKey(k);
                const baseTip =
                  b.baselineBull != null && b.baselineBear != null
                    ? `全看多 ${formatRatioPct(b.baselineBull)} / 全看空 ${formatRatioPct(
                        b.baselineBear
                      )}`
                    : b.evaluated > 0 && b.baseline == null
                    ? '含新闻辨析样本，交易基准不适用'
                    : undefined;
                return (
                  <tr
                    key={k}
                    class={isLowN ? 'row-insufficient' : ''}
                    data-verdict={verdict ?? 'na'}
                  >
                    <td>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        <span class={isLowN ? 'text-muted' : 'text-primary'} style={{ fontWeight: 550 }}>
                          {labelFn(k)}
                        </span>
                        {legacy && (
                          <span
                            class="badge badge-warn"
                            {...tip('旧分时题池含当日结果信息，不计入真实水平评估', undefined, 'top')}
                          >
                            旧题池（含结果信息）
                          </span>
                        )}
                      </div>
                    </td>
                    <td class="td-right num">
                      <span>
                        {b.correct}/{b.evaluated}
                      </span>
                      {b.count !== b.evaluated && (
                        <span class="text-muted" style={{ fontSize: '10px', marginLeft: '3px' }}>
                          ({b.count})
                        </span>
                      )}
                    </td>
                    <td class="td-right num">
                      <b
                        class={
                          isLowN
                            ? 'text-muted'
                            : verdict === 'better'
                            ? 'text-up'
                            : verdict === 'worse'
                            ? 'text-down'
                            : 'text-bright'
                        }
                      >
                        {formatRatioPct(b.accuracy)}
                      </b>
                    </td>
                    <td
                      class="td-right num text-secondary"
                      {...(baseTip ? tip(baseTip, undefined, 'top') : {})}
                    >
                      {formatRatioPct(b.baseline)}
                    </td>
                    <td class="td-right num text-muted" style={{ fontSize: '11px' }}>
                      {formatCiRange(b.ciLow, b.ciHigh)}
                    </td>
                    <td class="td-right">
                      {verdict ? (
                        <span class={`badge ${verdictBadgeClass(verdict)}`}>
                          {VERDICT_SHORT_LABELS[verdict]}
                          {!isLowN && hasTradingVerdict && b.edge != null && (
                            <span class="num" style={{ opacity: 0.9 }}>
                              {formatEdgeRatioPct(b.edge)}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span class="badge badge-muted">含新闻/无基准</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
  const [calMode, setCalMode] = useState<CalibrationModeFilter>('daily');
  const [calStats, setCalStats] = useState<JournalStats | null>(null);
  const [calLoading, setCalLoading] = useState(false);
  const [modeFilter, setModeFilter] = useState<'all' | JournalMode>('all');
  const [actionFilter, setActionFilter] = useState<'all' | JournalAction>('all');
  const [keyword, setKeyword] = useState('');
  const [sentimentStats, setSentimentStats] = useState<SentimentQuizStats | null>(null);
  const [sentimentError, setSentimentError] = useState('');
  const [sentimentRefresh, setSentimentRefresh] = useState(0);

  useEffect(() => {
    let alive = true;
    backend.sentimentQuizStats().then((result) => {
      if (alive) { setSentimentStats(result); setSentimentError(''); }
    }).catch((error) => {
      if (alive) setSentimentError(error instanceof Error ? error.message : '情绪判断统计加载失败');
    });
    return () => { alive = false; };
  }, [stats, sentimentRefresh]);

  // Fetch mode-scoped stats for calibration curve (default 'daily' to avoid mixing with news)
  useEffect(() => {
    if (calMode === 'all') {
      setCalStats(null);
      setCalLoading(false);
      return;
    }
    let alive = true;
    setCalLoading(true);
    backend
      .journalStats({ mode: calMode })
      .then((res) => {
        if (alive) setCalStats(res);
      })
      .catch(() => {
        if (alive) setCalStats(null);
      })
      .finally(() => {
        if (alive) setCalLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [calMode, stats]);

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

  const comprehensive = stats?.assessment?.comprehensive ?? stats?.total ?? null;
  const special = stats?.assessment?.special ?? null;
  const compVerdict = resolveVerdict(comprehensive);
  const specVerdict = resolveVerdict(special);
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
            <span>真实水平与校准</span>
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
              setSentimentRefresh((current) => current + 1);
              if (subTab === 'coach') void loadCoachHistory();
            }}
          >
            <RefreshCw size={12} strokeWidth={1.8} class={loading || coachHistoryLoading ? 'kd-spin' : ''} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      <div class="stats-scroll">
        {/* ==================== SUB-TAB 1: REAL SKILL + CALIBRATION + BREAKDOWN TABLES + JOURNAL ==================== */}
        {subTab === 'overview' && (
          <>
            {/* HERO CARD: 真实水平 (Comprehensive Assessment) */}
            <section
              class={`true-skill-card tone-${compVerdict}`}
              data-testid="true-skill-card"
            >
              <div class="true-skill-header">
                <div class="true-skill-title-row">
                  <span class={`true-skill-icon tone-${compVerdict}`}>
                    <Award size={16} strokeWidth={2} />
                  </span>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h3 class="true-skill-title">真实水平</h3>
                      <span
                        class="badge badge-accent"
                        {...tip(
                          '仅统计日线与分时「全部股票」题池判断，不含题池筛选偏置与旧分时题池',
                          undefined,
                          'top'
                        )}
                      >
                        综合评估 · 全部股票题池
                      </span>
                      <span class="text-muted" style={{ fontSize: '11px' }}>
                        {formatThresholdRule(DEFAULT_THRESHOLD_PCT)}
                      </span>
                    </div>
                  </div>
                </div>

                <span
                  class={`verdict-pill tone-${compVerdict}`}
                  data-testid="true-skill-verdict"
                >
                  <VerdictIcon verdict={compVerdict} size={14} />
                  <span>{VERDICT_LABELS[compVerdict]}</span>
                </span>
              </div>

              {/* 1-sentence novice-friendly conclusion */}
              <div
                class={`true-skill-conclusion tone-${compVerdict}`}
                data-testid="true-skill-summary"
              >
                <Info size={14} strokeWidth={1.9} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{buildVerdictSentence(comprehensive, '综合评估')}</span>
              </div>

              {/* Core 4-metric strip: Accuracy ± CI, Baseline, Edge, Signed Return */}
              <div class="true-skill-metrics num">
                <div class="true-skill-metric primary">
                  <div class="metric-lbl">综合方向判断正确率 ± 区间</div>
                  <div class="metric-val-row">
                    <span
                      class={`metric-val ${
                        compVerdict === 'better'
                          ? 'text-up'
                          : compVerdict === 'worse'
                          ? 'text-down'
                          : 'text-bright'
                      }`}
                    >
                      {formatRatioPct(comprehensive?.accuracy)}
                    </span>
                    {comprehensive?.ciLow != null && comprehensive?.ciHigh != null && (
                      <span class="metric-ci-half text-secondary">
                        {formatCiHalfWidth(comprehensive.ciLow, comprehensive.ciHigh)}
                      </span>
                    )}
                  </div>
                  <div class="metric-sub text-muted">
                    95% 区间 {formatCiRange(comprehensive?.ciLow, comprehensive?.ciHigh)} · 正确{' '}
                    {comprehensive?.correct ?? 0} / 已评 {comprehensive?.evaluated ?? 0} 笔
                  </div>
                </div>

                <div class="true-skill-metric">
                  <div class="metric-lbl">无脑基准（盲猜上限）</div>
                  <div class="metric-val text-warn">
                    {formatRatioPct(comprehensive?.baseline)}
                  </div>
                  <div class="metric-sub text-muted">
                    全看多 {formatRatioPct(comprehensive?.baselineBull)} / 全看空{' '}
                    {formatRatioPct(comprehensive?.baselineBear)}
                  </div>
                </div>

                <div class="true-skill-metric">
                  <div class="metric-lbl">超出基准 (Edge)</div>
                  <div
                    class={`metric-val ${
                      comprehensive?.edge == null
                        ? 'text-muted'
                        : comprehensive.edge > 0
                        ? 'text-up'
                        : comprehensive.edge < 0
                        ? 'text-down'
                        : 'text-secondary'
                    }`}
                  >
                    {formatEdgeRatioPct(comprehensive?.edge)}
                  </div>
                  <div class="metric-sub text-muted">综合正确率 − 无脑基准</div>
                </div>

                <div class="true-skill-metric">
                  <div class="metric-lbl">平均判断收益（方向×评分区间涨跌幅）</div>
                  <div class={`metric-val ${pctColorClass(comprehensive?.avgSignedRet)}`}>
                    {formatPct(comprehensive?.avgSignedRet)}
                  </div>
                  <div class="metric-sub text-muted">
                    看多扣费均收 {formatPct(comprehensive?.avgBullRet)}（已扣 0.2%）
                  </div>
                </div>
              </div>

              {comprehensive && <ConfidenceIntervalGauge bucket={comprehensive} />}
            </section>

            <SentimentJudgments stats={sentimentStats} error={sentimentError} />

            {/* SECONDARY ROW: 专项训练 + 全量概览 */}
            <div class="assessment-secondary-grid">
              <div class="stat-card special-training-card" data-testid="special-training-card">
                <div class="special-card-head">
                  <div>
                    <h4 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Target size={14} strokeWidth={1.8} class="text-accent" />
                      专项训练（定向题池）
                    </h4>
                    <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                      涨停 / 炸板 / 首板 / 连板 / 冲高 / 接力等专项题池，不含旧分时题池
                    </div>
                  </div>
                  <span class={`badge ${verdictBadgeClass(specVerdict)}`}>
                    <VerdictIcon verdict={specVerdict} size={11} />
                    {VERDICT_LABELS[specVerdict]}
                  </span>
                </div>

                <div class="special-metrics-row num">
                  <div class="special-metric-cell">
                    <span class="kv-label">正确率 ± 区间</span>
                    <div class="special-metric-val">
                      <b
                        class={
                          specVerdict === 'better'
                            ? 'text-up'
                            : specVerdict === 'worse'
                            ? 'text-down'
                            : 'text-bright'
                        }
                      >
                        {formatRatioPct(special?.accuracy)}
                      </b>
                      {special?.ciLow != null && special?.ciHigh != null && (
                        <span class="text-muted" style={{ fontSize: '11px' }}>
                          {formatCiHalfWidth(special.ciLow, special.ciHigh)}
                        </span>
                      )}
                    </div>
                    <span class="text-muted" style={{ fontSize: '10.5px' }}>
                      区间 {formatCiRange(special?.ciLow, special?.ciHigh)}
                    </span>
                  </div>

                  <div class="special-metric-cell">
                    <span class="kv-label">无脑基准</span>
                    <div class="special-metric-val">
                      <b class="text-warn">{formatRatioPct(special?.baseline)}</b>
                    </div>
                    <span class="text-muted" style={{ fontSize: '10.5px' }}>
                      超出{' '}
                      <b class={pctColorClass(special?.edge)}>
                        {formatEdgeRatioPct(special?.edge)}
                      </b>
                    </span>
                  </div>

                  <div class="special-metric-cell">
                    <span class="kv-label">样本 / 平均判断收益</span>
                    <div class="special-metric-val">
                      <b class="text-bright">
                        {special?.correct ?? 0}/{special?.evaluated ?? 0}
                      </b>
                    </div>
                    <span
                      class="text-muted"
                      style={{ fontSize: '10px' }}
                      {...tip('平均判断收益（方向×评分区间涨跌幅）', undefined, 'top')}
                    >
                      平均判断收益{' '}
                      <b class={pctColorClass(special?.avgSignedRet)}>
                        {formatPct(special?.avgSignedRet)}
                      </b>
                    </span>
                  </div>
                </div>
              </div>

              <div class="stat-card special-training-card">
                <div class="special-card-head">
                  <div>
                    <h4 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <ClipboardList size={14} strokeWidth={1.8} class="text-secondary" />
                      全模式记录总览
                    </h4>
                    <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                      总计 {stats?.total.count ?? 0} 笔记录（已评 {stats?.total.evaluated ?? 0} 笔，正确{' '}
                      {stats?.total.correct ?? 0} 笔）
                      {' · '}未成交 {stats?.total.unfilled ?? 0} 笔（涨停买不到，不计分）
                      <div>交易判断按 v3 读取时重算：{stats?.byScoring?.v3?.count ?? 0} 笔；新闻沿用原评分。</div>
                    </div>
                  </div>
                  <span class="badge badge-muted num">
                    总正确率 {formatRatioPct(stats?.total.accuracy)}
                  </span>
                </div>

                <div class="mode-mini-grid num">
                  {[
                    { label: '日线盲测', b: dailyB },
                    { label: '分时盲测', b: minuteB },
                    { label: '新闻辨析', b: newsB },
                    { label: '自由回放', b: freeB },
                  ].map((m) => (
                    <div key={m.label} class="mode-mini-cell">
                      <span class="text-muted" style={{ fontSize: '10.5px' }}>
                        {m.label}
                      </span>
                      <b
                        class={
                          m.b && m.b.verdict === 'better'
                            ? 'text-up'
                            : m.b && m.b.verdict === 'worse'
                            ? 'text-down'
                            : 'text-bright'
                        }
                        style={{ fontSize: '14px' }}
                      >
                        {formatRatioPct(m.b?.accuracy)}
                      </b>
                      <span class="text-muted" style={{ fontSize: '10px' }}>
                        {m.b ? `${m.b.correct}/${m.b.evaluated} (${m.b.count})` : '0 笔'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Calibration Curve (v0.5: per-confidence baseline + ± CI, default 'daily' to avoid mixing with news) */}
            <CalibrationChart
              calibration={(calMode === 'all' ? stats : calStats)?.calibration}
              byConfidence={(calMode === 'all' ? stats : calStats)?.byConfidence}
              modeFilter={calMode}
              onChangeModeFilter={setCalMode}
              loading={calLoading}
              theme={theme}
            />

            {/* Breakdown Tables (v0.5: 基准 / 95% 区间 / 样本 < 30 灰显并标样本不足) */}
            <div class="stat-tables-grid" data-testid="breakdown-tables-grid">
              <BreakdownTableCard
                title="按模式分组"
                buckets={stats?.byMode}
                labelFn={(k) => MODE_LABELS[k as JournalMode] ?? k}
                testId="breakdown-by-mode"
              />
              {stats?.byPool && Object.keys(stats.byPool).length > 0 && (
                <BreakdownTableCard
                  title="按出题标的池分组"
                  buckets={stats?.byPool}
                  labelFn={(k) =>
                    isLegacyPoolKey(k)
                      ? formatPoolLabel(k, { short: true }).replace(/ · 旧题池（含结果信息）$/, '')
                      : formatPoolLabel(k, { short: true })
                  }
                  isPoolTable
                  testId="breakdown-by-pool"
                />
              )}
              <BreakdownTableCard
                title="按主观情绪阶段分组"
                buckets={stats?.byPhase}
                labelFn={(k) => PHASE_LABELS[k as SentimentPhase] ?? k}
                testId="breakdown-by-phase"
              />
              <BreakdownTableCard
                title="按信心度分组"
                buckets={stats?.byConfidence}
                labelFn={(k) => `信心 ${k} 分`}
                testId="breakdown-by-confidence"
              />
              <BreakdownTableCard
                title="按操作类型分组"
                buckets={stats?.byAction}
                labelFn={(k) => ACTION_LABELS[k as JournalAction] ?? k}
                testId="breakdown-by-action"
              />
              <BreakdownTableCard
                title="按当时市场情绪分档"
                buckets={stats?.bySentiment}
                labelFn={formatSentimentTierLabel}
                testId="breakdown-by-sentiment"
              />
              <BreakdownTableCard
                title="按个股地位分组"
                buckets={stats?.byRole}
                labelFn={(k) => ROLE_LABELS[k as StockRole] ?? k}
                testId="breakdown-by-role"
              />
            </div>

            {/* Full Journal Table */}
            <div class="stat-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h4 style={{ margin: 0 }}>
                    历史判断日志 <span class="text-muted num" style={{ fontWeight: 500 }}>({filtered.length})</span>
                  </h4>
                  <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                    点击任意记录查看次日开/收执行结果、情绪快照并发起 AI 教练点评 · 判定规则：{formatThresholdRule(DEFAULT_THRESHOLD_PCT)}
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
                        : '通过盲测训练、新闻辨析或回放模拟下单，系统会自动沉淀每一笔判断并追踪正确率'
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
                              {isLegacyMinutePool(e.pool, e.mode) && (
                                <span
                                  class="badge badge-warn"
                                  {...tip('旧分时题池含当日结果信息，不计入真实水平评估', undefined, 'top')}
                                >
                                  旧题池
                                </span>
                              )}
                              {!e.sentimentPhase && !e.role && !isLegacyMinutePool(e.pool, e.mode) && (
                                <span class="text-muted">--</span>
                              )}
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
                            {e.outcome?.fillable === false ? <span class="text-muted">未成交（纸面涨跌）</span> : e.outcome?.correct === true ? (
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
