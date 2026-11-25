import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Dice5,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Newspaper,
  Send,
  Tag,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type {
  Bar,
  JournalEntry,
  MetaInfo,
  NewsQuiz,
  NewsQuizAnswerResult,
  NewsQuizKind,
  NewsQuizRecentPoint,
  NewsStats,
  ThemeMode,
  UpColorMode,
} from '../api/types';
import { formatPct, shiftCalendarDays } from '../utils/format';
import { CoachReviewSection } from './CoachReviewBox';
import { NewsDailyMiniChart, NewsMinuteRevealChart, NewsTrendChart } from './NewsQuizCharts';
import { EmptyState, ToggleSwitch, TopProgressBar } from './UiPrimitives';

interface NewsQuizPanelProps {
  meta: MetaInfo | null;
  theme: ThemeMode;
  upColor: UpColorMode;
  coachReady: boolean;
  journalEntries: JournalEntry[];
  onOpenSettings: () => void;
  onJournalUpdated: () => void;
  onToast: (text: string, type?: 'info' | 'success' | 'error' | 'warn') => void;
}

export function NewsQuizPanel({
  meta,
  theme,
  upColor,
  coachReady,
  journalEntries,
  onOpenSettings,
  onJournalUpdated,
  onToast,
}: NewsQuizPanelProps) {
  const [kind, setKind] = useState<NewsQuizKind>('any');
  const [hideStockName, setHideStockName] = useState(false);

  const [quiz, setQuiz] = useState<NewsQuiz | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);

  const [dailyBars, setDailyBars] = useState<Bar[]>([]);
  const [barsLoading, setBarsLoading] = useState(false);

  const [picks, setPicks] = useState<string[]>([]);
  const [direction, setDirection] = useState<'up' | 'down' | null>(null);
  const [strength, setStrength] = useState<1 | 2 | 3>(2);
  const [note, setNote] = useState('');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  const [answer, setAnswer] = useState<NewsQuizAnswerResult | null>(null);
  const [resolvedJournalId, setResolvedJournalId] = useState<number | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const [stats, setStats] = useState<NewsStats | null>(null);

  const refreshNewsStats = useCallback(async () => {
    try {
      const s = await backend.newsStats();
      setStats(s);
    } catch {
      // ignore if extras absent
    }
  }, []);

  const loadNewQuiz = useCallback(
    async (targetKind: NewsQuizKind) => {
      setQuizLoading(true);
      setQuizError(null);
      setAnswer(null);
      setResolvedJournalId(null);
      setPicks([]);
      setDirection(null);
      setStrength(2);
      setNote('');
      setExpandedCards({});
      setHighlightedId(null);
      setDailyBars([]);

      try {
        const q = await backend.newsQuizRandom(targetKind);
        setQuiz(q);

        // Fetch prev 60 trading days strictly ending BEFORE quiz.date (never leaks quiz.date!)
        setBarsLoading(true);
        const prevCalendar = shiftCalendarDays(q.date, -1);
        backend
          .getBars({
            code: q.code,
            period: '1d',
            end: prevCalendar,
            limit: 60,
            adjust: 'qfq',
          })
          .then((resp) => {
            setDailyBars(resp.bars);
          })
          .catch(() => {
            setDailyBars([]);
          })
          .finally(() => {
            setBarsLoading(false);
          });
      } catch (err) {
        setQuiz(null);
        setQuizError(err instanceof Error ? err.message : '加载新闻辨析题失败');
      } finally {
        setQuizLoading(false);
      }
    },
    []
  );

  // Initial load
  useEffect(() => {
    if (meta && meta.extras && meta.extras.news === null) {
      setQuizError('未导入新闻数据（extras/cls_telegraph.parquet 缺失）');
      return;
    }
    void refreshNewsStats();
    void loadNewQuiz('any');
  }, [meta, refreshNewsStats, loadNewQuiz]);

  const togglePick = (id: string) => {
    if (answer) return;
    setPicks((cur) => {
      const exists = cur.some((x) => String(x) === String(id));
      if (exists) return cur.filter((x) => String(x) !== String(id));
      if (cur.length >= 3) {
        onToast('每题最多勾选 3 条催化消息', 'warn');
        return cur;
      }
      return [...cur, id];
    });
  };

  const handleSubmit = async () => {
    if (!quiz || submitting || answer) return;
    if (picks.length === 0) {
      onToast('请至少勾选 1 条你认为影响该股的快讯', 'warn');
      return;
    }
    if (!direction) {
      onToast('请选择判断方向（利好 / 利空）', 'warn');
      return;
    }
    setSubmitting(true);
    try {
      const res = await backend.newsQuizAnswer({
        quizId: quiz.quizId,
        picks,
        direction,
        strength,
        note: note.trim(),
      });
      setAnswer(res);
      setResolvedJournalId(res.journalId);
      onJournalUpdated();
      void refreshNewsStats();
      onToast(
        res.pickedCorrect.length > 0 && res.directionCorrect
          ? '命中核心催化且方向正确！'
          : '已揭晓答案，结合当日分时图复盘消息影响',
        res.pickedCorrect.length > 0 && res.directionCorrect ? 'success' : 'info'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交答案失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectMarker = (id: string) => {
    const key = String(id);
    setHighlightedId(key);
    setExpandedCards((prev) => ({ ...prev, [key]: true }));
    const el = cardRefs.current.get(key);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  // Build recent 20 points from news_stats.recent OR fallback to journalEntries(mode='news')
  const recent20 = useMemo<NewsQuizRecentPoint[]>(() => {
    if (stats?.recent && stats.recent.length > 0) return stats.recent.slice(-20);
    return journalEntries
      .filter((e) => e.mode === 'news')
      .slice(0, 20)
      .reverse()
      .map((e) => {
        const pks = e.picks ?? [];
        const cIds = new Set((e.correctIds ?? []).map(String));
        const hits = pks.filter((id) => cIds.has(String(id))).length;
        return {
          id: e.id,
          quizId: e.quizId ?? undefined,
          date: e.stepDate || e.date,
          code: e.code,
          name: e.name,
          hit: hits > 0,
          precision: pks.length > 0 ? hits / pks.length : 0,
          directionCorrect: Boolean(e.directionCorrect ?? e.outcome?.correct),
          createdAt: e.createdAt,
        };
      });
  }, [stats, journalEntries]);

  const correctSet = useMemo(
    () => new Set((answer?.correctIds ?? []).map(String)),
    [answer]
  );
  const pickedSet = useMemo(() => new Set(picks.map(String)), [picks]);

  const newsMissing = Boolean(meta?.extras && meta.extras.news === null);

  return (
    <section class="training-stage-panel" data-testid="news-quiz-panel">
      <TopProgressBar active={quizLoading || barsLoading || submitting} />

      {/* Header Controls */}
      <div class="stage-header-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Newspaper size={16} strokeWidth={1.9} class="text-accent" />
          <h2 class="stage-heading">专项训练 · 新闻辨析训练</h2>
          <span class="badge badge-accent">10 条同期快讯辨真伪催化</span>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div class="seg-group" role="group" aria-label="题型筛选">
            {(
              [
                ['any', '全部异动'],
                ['surge', '大涨/涨停'],
                ['plunge', '大跌'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                class={`seg-btn ${kind === k ? 'active' : ''}`}
                onClick={() => {
                  setKind(k);
                  if (!newsMissing) void loadNewQuiz(k);
                }}
              >
                {lbl}
              </button>
            ))}
          </div>

          <label class="nq-toggle-label">
            {hideStockName ? <EyeOff size={12} /> : <Eye size={12} />}
            <span>隐藏股票名称</span>
            <ToggleSwitch
              checked={hideStockName}
              onChange={setHideStockName}
              ariaLabel="隐藏股票名称"
            />
          </label>

          <button
            type="button"
            class="btn btn-sm btn-primary"
            data-testid="news-quiz-next-btn"
            disabled={quizLoading || newsMissing}
            onClick={() => void loadNewQuiz(kind)}
          >
            <Dice5 size={13} strokeWidth={1.8} />
            <span>{answer ? '下一题' : '换一题'}</span>
          </button>
        </div>
      </div>

      {/* Mandatory Rule Disclaimer (SPEC line 50) */}
      <div class="info-callout">
        <Info size={14} strokeWidth={1.8} style={{ flexShrink: 0 }} />
        <span>
          <strong>题目说明：</strong>10 条电报均来自同期真实财联社快讯，干扰项也是当天真实市场新闻；「相关催化」是基于是否提及该股或所属题材的近似规则判定，仅供训练信息筛选能力，不是唯一标准答案。
        </span>
      </div>

      {/* Main Quiz Body */}
      {newsMissing || quizError ? (
        <div class="stat-card">
          <EmptyState
            icon={<Newspaper size={20} strokeWidth={1.6} />}
            title={newsMissing ? '未导入新闻数据' : '出题失败'}
            description={
              quizError ||
              '本地数据目录缺失 extras/cls_telegraph.parquet，导入财联社电报数据后即可开始新闻辨析训练'
            }
            actionLabel={!newsMissing ? '重试出题' : undefined}
            onAction={!newsMissing ? () => void loadNewQuiz(kind) : undefined}
          />
        </div>
      ) : quizLoading && !quiz ? (
        <div class="stat-card" style={{ padding: '36px', textAlign: 'center' }}>
          <Loader2 size={20} strokeWidth={2} class="kd-spin text-accent" />
          <div class="text-muted" style={{ marginTop: '8px' }}>
            正在抽取大幅波动个股与同期 10 条财联社电报...
          </div>
        </div>
      ) : (
        quiz && (
          <>
            {/* Target Stock Banner */}
            <div class="stat-card nq-stock-banner">
              <div class="nq-stock-identity">
                <span class="badge badge-accent mono" data-testid="news-quiz-date">
                  日期 {quiz.date}
                </span>
                <span class="nq-stock-name" data-testid="news-quiz-stock">
                  {hideStockName && !answer ? '******（股票名称已隐藏）' : quiz.name}
                </span>
                {(!hideStockName || answer) && (
                  <span class="mono text-muted" style={{ fontSize: '12px' }}>
                    {quiz.code}
                  </span>
                )}
                {answer && (
                  <>
                    <span
                      class={`badge num ${answer.actualPct >= 0 ? 'badge-up' : 'badge-down'}`}
                      style={{ fontSize: '12px', padding: '2px 8px' }}
                      data-testid="news-reveal-pct"
                    >
                      当日实际 {formatPct(answer.actualPct)}
                    </span>
                    <span class={`badge ${answer.directionCorrect ? 'badge-up' : 'badge-down'}`}>
                      {answer.directionCorrect ? '方向正确' : '方向错误'}
                    </span>
                    <span class="badge badge-muted num">
                      命中 {answer.pickedCorrect.length}/{answer.correctIds.length} 条催化
                      {answer.falsePicks.length > 0 ? ` · 误选 ${answer.falsePicks.length} 条` : ''}
                    </span>
                  </>
                )}
              </div>

              {answer && (
                <div class="nq-reveal-meta">
                  {answer.plates && answer.plates.length > 0 && (
                    <div class="theme-pills-wrap" style={{ marginBottom: '6px' }}>
                      <span class="text-muted" style={{ fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Tag size={11} /> 所属题材：
                      </span>
                      {answer.plates.map((pl) => (
                        <span key={pl.name} class="theme-pill">
                          {pl.name}
                          {pl.reason ? ` · ${pl.reason}` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                  {answer.reason && (
                    <div class="nq-reveal-reason">
                      <strong>涨跌归因：</strong>
                      {answer.reason}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Chart: Prev-60d Daily K (pre-reveal) OR Daily + Intraday 1m with Markers (revealed) */}
            {!answer ? (
              dailyBars.length > 0 && (
                <NewsDailyMiniChart bars={dailyBars} theme={theme} upColor={upColor} />
              )
            ) : (
              <div class="nq-reveal-charts-stack">
                {answer.minute && answer.minute.bars.length > 0 && (
                  <NewsMinuteRevealChart
                    bars={answer.minute.bars}
                    markers={answer.minute.markers}
                    items={quiz.items}
                    correctIds={answer.correctIds}
                    pickedIds={picks}
                    activeMarkerId={highlightedId}
                    onSelectMarker={handleSelectMarker}
                    theme={theme}
                    upColor={upColor}
                  />
                )}

                {/* AI Coach Review on News Quiz Reveal */}
                <CoachReviewSection
                  entryIds={resolvedJournalId !== null ? [resolvedJournalId] : []}
                  coachReady={coachReady}
                  onOpenSettings={onOpenSettings}
                  label="AI 教练点评本题"
                />
              </div>
            )}

            {/* 10 Telegraph Cards Grid */}
            <div class="stat-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h4 style={{ margin: 0 }}>
                    {answer
                      ? '10 条同期快讯复盘（已标注催化 / 命中 / 漏选 / 误选）'
                      : `同期 10 条财联社电报（请勾选 1–3 条影响该股的催化消息）`}
                  </h4>
                  <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                    {answer
                      ? '点击带标记的卡片可同步高亮上方分时图对应时间点'
                      : `已勾选 ${picks.length} / 3 条 · 点击标题下方可展开正文`}
                  </div>
                </div>
                {!answer && (
                  <span class={`badge num ${picks.length > 0 ? 'badge-accent' : 'badge-muted'}`}>
                    已选 {picks.length} 条
                  </span>
                )}
              </div>

              <div class="nq-cards-grid" data-testid="news-quiz-cards">
                {quiz.items.map((it, idx) => {
                  const idStr = String(it.id);
                  const isPicked = pickedSet.has(idStr);
                  const isCorrect = correctSet.has(idStr);
                  const expanded = Boolean(expandedCards[idStr]);
                  const isHighlighted = highlightedId === idStr;

                  let statusClass = '';
                  let statusBadge: { text: string; cls: string } | null = null;
                  if (answer) {
                    if (isPicked && isCorrect) {
                      statusClass = 'status-hit';
                      statusBadge = { text: '✓ 命中催化', cls: 'badge-up' };
                    } else if (!isPicked && isCorrect) {
                      statusClass = 'status-miss';
                      statusBadge = { text: '! 漏选催化', cls: 'badge-warn' };
                    } else if (isPicked && !isCorrect) {
                      statusClass = 'status-false';
                      statusBadge = { text: '✕ 误选干扰', cls: 'badge-down' };
                    } else {
                      statusClass = 'status-distractor';
                      statusBadge = { text: '干扰项', cls: 'badge-muted' };
                    }
                  }

                  return (
                    <div
                      key={idStr}
                      ref={(el) => {
                        if (el) cardRefs.current.set(idStr, el);
                        else cardRefs.current.delete(idStr);
                      }}
                      data-testid={`news-card-${idx}`}
                      class={`nq-news-card ${isPicked && !answer ? 'selected' : ''} ${statusClass} ${
                        isHighlighted ? 'highlighted' : ''
                      }`}
                      onClick={() => {
                        if (!answer) {
                          togglePick(it.id);
                        } else if (isCorrect || isPicked) {
                          setHighlightedId(idStr);
                        }
                      }}
                    >
                      <div class="nq-card-top">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {!answer && (
                            <span class={`nq-checkbox ${isPicked ? 'checked' : ''}`}>
                              {isPicked && <Check size={11} strokeWidth={2.6} />}
                            </span>
                          )}
                          <span class="mono text-muted" style={{ fontSize: '10.5px' }}>
                            {it.time.slice(5, 16)}
                          </span>
                        </div>

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          {statusBadge && <span class={`badge ${statusBadge.cls}`}>{statusBadge.text}</span>}
                          <button
                            type="button"
                            class="btn btn-sm btn-ghost"
                            style={{ height: '20px', padding: '0 5px', fontSize: '10.5px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedCards((prev) => ({ ...prev, [idStr]: !prev[idStr] }));
                            }}
                          >
                            {expanded ? (
                              <>
                                收起 <ChevronUp size={11} />
                              </>
                            ) : (
                              <>
                                正文 <ChevronDown size={11} />
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <div class="nq-card-title">{it.title}</div>

                      {expanded ? (
                        <div class="nq-card-content">{it.content}</div>
                      ) : (
                        <div class="nq-card-preview">{it.content}</div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Submit Judgment Bar (only before reveal) */}
              {!answer && (
                <div class="nq-submit-bar" data-testid="news-quiz-submit-bar">
                  <div class="nq-submit-row">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span class="kv-label" style={{ marginBottom: 0 }}>判断方向</span>
                      <button
                        type="button"
                        data-testid="news-dir-up"
                        class={`btn btn-sm ${direction === 'up' ? 'btn-buy' : ''}`}
                        onClick={() => setDirection('up')}
                      >
                        <TrendingUp size={12} strokeWidth={2} />
                        利好 / 看涨
                      </button>
                      <button
                        type="button"
                        data-testid="news-dir-down"
                        class={`btn btn-sm ${direction === 'down' ? 'btn-sell' : ''}`}
                        onClick={() => setDirection('down')}
                      >
                        <TrendingDown size={12} strokeWidth={2} />
                        利空 / 看跌
                      </button>
                    </div>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span class="kv-label" style={{ marginBottom: 0 }}>催化强度</span>
                      <div class="seg-group">
                        {(
                          [
                            [1, '弱'],
                            [2, '中'],
                            [3, '强'],
                          ] as const
                        ).map(([lv, lbl]) => (
                          <button
                            key={lv}
                            type="button"
                            data-testid={`news-strength-${lv}`}
                            class={`seg-btn ${strength === lv ? 'active' : ''}`}
                            onClick={() => setStrength(lv)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div class="nq-submit-row">
                    <input
                      type="text"
                      class="input"
                      style={{ flex: 1 }}
                      data-testid="news-note-input"
                      placeholder="写一句判断理由：为什么你选的这条消息对该股构成直接催化？"
                      value={note}
                      onInput={(e) => setNote((e.target as HTMLInputElement).value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && picks.length > 0 && direction) {
                          e.preventDefault();
                          void handleSubmit();
                        }
                      }}
                    />
                    <button
                      type="button"
                      class="btn btn-primary"
                      data-testid="news-submit-btn"
                      disabled={submitting || picks.length === 0 || !direction}
                      onClick={() => void handleSubmit()}
                    >
                      {submitting ? (
                        <Loader2 size={13} strokeWidth={2} class="kd-spin" />
                      ) : (
                        <Send size={13} strokeWidth={1.8} />
                      )}
                      <span>提交并揭晓</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )
      )}

      {/* News Quiz Statistics & Last 20 Trend */}
      <div class="stat-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }} data-testid="news-stats-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 style={{ margin: 0 }}>新闻辨析统计</h4>
          <span class="badge badge-muted num">累计完成 {stats?.quizzes ?? recent20.length} 题</span>
        </div>

        <div class="kpi-row">
          <div class="kpi-box">
            <div class="lbl">催化命中率（至少命中 1 条）</div>
            <div class={`val ${(stats?.hitRate ?? 0) >= 0.6 ? 'text-up' : 'text-bright'}`}>
              {stats && stats.quizzes > 0 ? `${(stats.hitRate * 100).toFixed(1)}%` : '--'}
            </div>
            <div class="sub">衡量抓出主线真催化的能力</div>
          </div>
          <div class="kpi-box">
            <div class="lbl">选中精确率（真催化占比）</div>
            <div class={`val ${(stats?.precision ?? 0) >= 0.5 ? 'text-accent' : 'text-primary'}`}>
              {stats && stats.quizzes > 0 ? `${(stats.precision * 100).toFixed(1)}%` : '--'}
            </div>
            <div class="sub">衡量过滤噪音干扰项的克制程度</div>
          </div>
          <div class="kpi-box">
            <div class="lbl">方向判断正确率</div>
            <div class={`val ${(stats?.directionAccuracy ?? 0) >= 0.6 ? 'text-up' : 'text-down'}`}>
              {stats && stats.quizzes > 0 ? `${(stats.directionAccuracy * 100).toFixed(1)}%` : '--'}
            </div>
            <div class="sub">利好/利空与当日实际涨跌一致率</div>
          </div>
        </div>

        <NewsTrendChart recent={recent20} theme={theme} />
      </div>

      {quizError && !newsMissing && (
        <div class="coach-error-row">
          <AlertCircle size={13} />
          <span>{quizError}</span>
          <button type="button" class="btn btn-sm" onClick={() => setQuizError(null)}>
            <X size={12} />
          </button>
        </div>
      )}
    </section>
  );
}
