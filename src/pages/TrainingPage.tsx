import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { Marked } from 'marked';
import {
  AlertTriangle,
  Award,
  BookMarked,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Compass,
  Crown,
  Dice5,
  Eye,
  Flame,
  GraduationCap,
  Newspaper,
  PenLine,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-preact';
import trainingMarkdownRaw from '../../docs/guide/training.md?raw';
import { backend } from '../api/backend';
import type {
  JournalEntry,
  JournalStats,
  MetaInfo,
  PhaseCheckin,
  QuizMode,
  QuizPool,
  SentimentDay,
  SentimentPhase,
  StockRole,
  ThemeMode,
  TrainingData,
  UpColorMode,
} from '../api/types';
import { NewsQuizPanel } from '../components/NewsQuizPanel';
import {
  ConfidenceCompareChart,
  MonthlyAccuracyChart,
  PhaseHeatmap,
  PracticeMiniChart,
  PracticeRevealChart,
} from '../components/TrainingCharts';
import { TopProgressBar } from '../components/UiPrimitives';
import {
  ACTION_LABELS,
  PHASE_LABELS,
  PHASE_ORDER,
  POOL_LABELS,
  ROLE_LABELS,
  actionBadgeClass,
  formatAmount,
  formatPct,
  formatRatePct,
  normalizeRateRatio,
  pctColorClass,
  phaseBadgeClass,
  roleBadgeClass,
  shiftCalendarDays,
} from '../utils/format';

// ==================== Parse docs/guide/training.md VERBATIM ====================

interface ParsedTrainingDoc {
  title: string;
  introHtml: string;
  stages: Record<1 | 2 | 3 | 4, { heading: string; html: string }>;
  monthlyReview: { heading: string; html: string };
  donts: { heading: string; html: string };
}

function renderMdSnippet(mdText: string): string {
  const md = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      table(token) {
        let headerHtml = '';
        for (const cell of token.header) {
          headerHtml += `<th>${this.parser.parseInline(cell.tokens)}</th>`;
        }
        let bodyHtml = '';
        for (const row of token.rows) {
          let rowHtml = '';
          for (const cell of row) {
            rowHtml += `<td>${this.parser.parseInline(cell.tokens)}</td>`;
          }
          bodyHtml += `<tr>${rowHtml}</tr>`;
        }
        return `<div class="guide-table-wrap training-table-wrap"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>\n`;
      },
    },
  });
  return md.parse(mdText) as string;
}

function parseTrainingDoc(raw: string): ParsedTrainingDoc {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let title = '训练计划';
  const introLines: string[] = [];
  const sections: Array<{ heading: string; lines: string[] }> = [];
  let current: { heading: string; lines: string[] } | null = null;

  for (const line of lines) {
    if (line.startsWith('# ') && !current && introLines.length === 0) {
      title = line.slice(2).trim();
      continue;
    }
    if (line.startsWith('## ')) {
      current = { heading: line.slice(3).trim(), lines: [] };
      sections.push(current);
      continue;
    }
    if (current) {
      current.lines.push(line);
    } else {
      introLines.push(line);
    }
  }

  const pickSection = (prefix: string, fallbackHeading: string) => {
    const found = sections.find((s) => s.heading.startsWith(prefix));
    if (!found) return { heading: fallbackHeading, html: '' };
    return {
      heading: found.heading,
      html: renderMdSnippet(found.lines.join('\n').trim()),
    };
  };

  return {
    title,
    introHtml: renderMdSnippet(introLines.join('\n').trim()),
    stages: {
      1: pickSection('阶段 1', '阶段 1 · 看懂情绪'),
      2: pickSection('阶段 2', '阶段 2 · 认出龙头'),
      3: pickSection('阶段 3', '阶段 3 · 日线盲测'),
      4: pickSection('阶段 4', '阶段 4 · 分时盲测 → 模拟盘'),
    },
    monthlyReview: pickSection('每月复盘', '每月复盘'),
    donts: pickSection('不要做的事', '不要做的事'),
  };
}

// ==================== Helper types & computations ====================

interface RecommendedLeader {
  code: string;
  name: string;
  board: number;
  peakDate: string;
  dayBeforeFirstBoard: string;
  amount: number | null;
  turnover: number | null;
  pctChg: number | null;
}

interface PracticeState {
  targetIdx: number;
  targetDate: string;
  pickedPhase: SentimentPhase | null;
  thought: string;
  revealed: boolean;
}

export type TrainingStageKey = 1 | 2 | 'news' | 3 | 4;

interface TrainingPageProps {
  meta: MetaInfo | null;
  asOf?: string;
  theme: ThemeMode;
  upColor: UpColorMode;
  cursorDate: string;
  isReplayActive: boolean;
  journalEntries: JournalEntry[];
  coachReady: boolean;
  dueMistakeCount?: number;
  focusStage?: TrainingStageKey | null;
  onFocusStageHandled?: () => void;
  onStartTrainingBlind: (opts: {
    mode: QuizMode;
    pool: QuizPool;
    maxSteps: number;
    tags: string[];
  }) => void;
  onStartLeaderReplay: (code: string, name: string, startDate: string) => void;
  onOpenSentimentDate: (date?: string) => void;
  onOpenManualJournalWithRole: (role?: StockRole) => void;
  onSelectJournalEntry: (entry: JournalEntry) => void;
  onOpenSettings: () => void;
  onOpenMistakeBook: () => void;
  onJournalUpdated: () => void;
  onToast: (text: string, type?: 'info' | 'success' | 'error' | 'warn') => void;
}

function computeStreak(checkins: PhaseCheckin[], tradingDays: string[]): number {
  if (checkins.length === 0) return 0;
  const set = new Set(checkins.map((c) => c.date));
  const sortedDates = [...set].sort();
  const latestChecked = sortedDates[sortedDates.length - 1];
  if (tradingDays.length === 0) return sortedDates.length;

  let idx = tradingDays.indexOf(latestChecked);
  if (idx < 0) {
    // Fallback: count consecutive entries by date gap <= 4 calendar days (handles weekends)
    let streak = 1;
    for (let i = sortedDates.length - 2; i >= 0; i--) {
      const a = Date.parse(`${sortedDates[i]}T00:00:00Z`);
      const b = Date.parse(`${sortedDates[i + 1]}T00:00:00Z`);
      if ((b - a) / 86_400_000 <= 4) streak++;
      else break;
    }
    return streak;
  }

  let streak = 0;
  while (idx >= 0 && set.has(tradingDays[idx])) {
    streak++;
    idx--;
  }
  return streak;
}

function computeLeaderMarkingDays(entries: JournalEntry[]): { totalDays: number; maxConsecutive: number } {
  const leaderDates = Array.from(
    new Set(
      entries
        .filter((e) => e.mode === 'free' && e.role === 'leader')
        .map((e) => e.stepDate || e.date || e.createdAt.slice(0, 10))
        .filter(Boolean)
    )
  ).sort();
  if (leaderDates.length === 0) return { totalDays: 0, maxConsecutive: 0 };

  let maxRun = 1;
  let curRun = 1;
  for (let i = 1; i < leaderDates.length; i++) {
    const prev = Date.parse(`${leaderDates[i - 1]}T00:00:00Z`);
    const cur = Date.parse(`${leaderDates[i]}T00:00:00Z`);
    // Allow weekends (<= 4 calendar days between consecutive trading days)
    if ((cur - prev) / 86_400_000 <= 4) {
      curRun++;
      if (curRun > maxRun) maxRun = curRun;
    } else {
      curRun = 1;
    }
  }
  return { totalDays: leaderDates.length, maxConsecutive: maxRun };
}

export function TrainingPage({
  meta,
  asOf,
  theme,
  upColor,
  cursorDate,
  isReplayActive,
  journalEntries,
  coachReady,
  dueMistakeCount = 0,
  focusStage,
  onFocusStageHandled,
  onStartTrainingBlind,
  onStartLeaderReplay,
  onOpenSentimentDate,
  onOpenManualJournalWithRole,
  onSelectJournalEntry,
  onOpenSettings,
  onOpenMistakeBook,
  onJournalUpdated,
  onToast,
}: TrainingPageProps) {
  const doc = useMemo(() => parseTrainingDoc(trainingMarkdownRaw), []);

  const [loading, setLoading] = useState(true);
  const [activeStage, setActiveStage] = useState<TrainingStageKey>(focusStage ?? 1);
  const [trainingData, setTrainingData] = useState<TrainingData>({});

  useEffect(() => {
    if (focusStage) {
      setActiveStage(focusStage);
      onFocusStageHandled?.();
    }
  }, [focusStage, onFocusStageHandled]);

  // Sentiment & checkins (Stage 1 & Stage 2 leader discovery)
  const [sentimentSeries, setSentimentSeries] = useState<SentimentDay[]>([]);
  const [checkins, setCheckins] = useState<PhaseCheckin[]>([]);
  const [useCursorDate, setUseCursorDate] = useState(false);
  const [checkinPhase, setCheckinPhase] = useState<SentimentPhase>('repair');
  const [checkinNote, setCheckinNote] = useState('');
  const [checkinSaving, setCheckinSaving] = useState(false);
  const [selectedHeatmapCheckin, setSelectedHeatmapCheckin] = useState<PhaseCheckin | null>(null);

  // Stage 1 Historical Practice
  const [practice, setPractice] = useState<PracticeState | null>(null);

  // Stage 2 Recommended Leaders
  const [leaders, setLeaders] = useState<RecommendedLeader[]>([]);
  const [leadersLoading, setLeadersLoading] = useState(false);

  // Stage 3, Stage 4 & Overall Stats
  const [allStats, setAllStats] = useState<JournalStats | null>(null);
  const [stage3Stats, setStage3Stats] = useState<JournalStats | null>(null);
  const [stage4Stats, setStage4Stats] = useState<JournalStats | null>(null);

  const saveTraining = useCallback(
    async (next: TrainingData) => {
      setTrainingData(next);
      try {
        await backend.trainingSet(next);
      } catch (err) {
        onToast(err instanceof Error ? err.message : '保存训练进度失败', 'error');
      }
    },
    [onToast]
  );

  const refreshStatsAndCheckins = useCallback(async () => {
    const [chk, stAll, st3, st4] = await Promise.all([
      backend.phaseCheckins().catch(() => [] as PhaseCheckin[]),
      backend.journalStats().catch(() => null),
      backend.journalStats({ mode: 'daily', pool: 'limitup' }).catch(() => null),
      backend.journalStats({ mode: 'minute' }).catch(() => null),
    ]);
    setCheckins(chk);
    setAllStats(stAll);
    setStage3Stats(st3);
    setStage4Stats(st4);
  }, []);

  // Pick a random historical day with >= 20 trading days before AND after
  const pickRandomPractice = useCallback((series: SentimentDay[], excludeIdx?: number) => {
    if (series.length < 45) return;
    const minIdx = 22;
    const maxIdx = series.length - 23;
    if (maxIdx <= minIdx) return;
    let idx = minIdx + Math.floor(Math.random() * (maxIdx - minIdx + 1));
    if (excludeIdx !== undefined && idx === excludeIdx && maxIdx > minIdx) {
      idx = idx + 1 <= maxIdx ? idx + 1 : minIdx;
    }
    setPractice({
      targetIdx: idx,
      targetDate: series[idx].date,
      pickedPhase: null,
      thought: '',
      revealed: false,
    });
  }, []);

  // Load initial data
  useEffect(() => {
    if (!meta) return;
    let alive = true;
    setLoading(true);

    const endDate = meta.dailyRange[1];
    // Load up to ~3 years of sentiment for fast Stage 1 check-in + historical practice + Stage 2 peak scanning
    const approx3YStart = shiftCalendarDays(endDate, -1100);
    const startDate = approx3YStart > meta.dailyRange[0] ? approx3YStart : meta.dailyRange[0];

    Promise.all([
      backend.trainingGet().catch(() => ({} as TrainingData)),
      backend.getSentiment(startDate, endDate).catch(() => [] as SentimentDay[]),
      backend.phaseCheckins().catch(() => [] as PhaseCheckin[]),
      backend.journalStats().catch(() => null),
      backend.journalStats({ mode: 'daily', pool: 'limitup' }).catch(() => null),
      backend.journalStats({ mode: 'minute' }).catch(() => null),
    ])
      .then(([td, sent, chk, stAll, st3, st4]) => {
        if (!alive) return;
        setTrainingData(td);
        if (!focusStage && td.activeStage && [1, 2, 3, 4].includes(td.activeStage)) {
          setActiveStage(td.activeStage);
        }
        setSentimentSeries(sent);
        setCheckins(chk);
        setAllStats(stAll);
        setStage3Stats(st3);
        setStage4Stats(st4);
        if (sent.length >= 45) {
          pickRandomPractice(sent);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [meta, pickRandomPractice]);

  // Re-fetch stats whenever journalEntries updates (e.g. after returning from blind test / manual journal)
  useEffect(() => {
    if (!meta) return;
    void refreshStatsAndCheckins();
  }, [journalEntries.length, meta, refreshStatsAndCheckins]);

  // Discover recommended historical leaders from getLadder on high maxBoard days
  useEffect(() => {
    if (sentimentSeries.length === 0) return;
    let alive = true;
    setLeadersLoading(true);

    const tradingDays = sentimentSeries.map((d) => d.date);
    // Pick up to 10 spaced-out peak maxBoard days (>= 10 bars apart)
    const ranked = sentimentSeries
      .map((d, idx) => ({ d, idx }))
      .filter((x) => x.idx >= 10)
      .sort((a, b) => b.d.maxBoard - a.d.maxBoard || b.d.nLimitUp - a.d.nLimitUp);

    const pickedPeakDates: Array<{ date: string; idx: number }> = [];
    for (const item of ranked) {
      if (pickedPeakDates.length >= 10) break;
      if (pickedPeakDates.every((p) => Math.abs(p.idx - item.idx) >= 10)) {
        pickedPeakDates.push({ date: item.d.date, idx: item.idx });
      }
    }

    Promise.all(
      pickedPeakDates.map(async (p) => {
        try {
          const list = await backend.getLadder(p.date, false, asOf);
          return { peakDate: p.date, peakIdx: p.idx, list };
        } catch {
          return { peakDate: p.date, peakIdx: p.idx, list: [] as Awaited<ReturnType<typeof backend.getLadder>> };
        }
      })
    )
      .then((results) => {
        if (!alive) return;
        const bestByCode = new Map<string, RecommendedLeader>();
        for (const r of results) {
          const top = r.list
            .filter((s) => s.isLimitUp && s.board >= 2)
            .sort((a, b) => b.board - a.board || (b.amount ?? 0) - (a.amount ?? 0))
            .slice(0, 3);
          for (const s of top) {
            const firstBeforeIdx = Math.max(0, r.peakIdx - s.board);
            const dayBeforeFirstBoard = tradingDays[firstBeforeIdx] ?? shiftCalendarDays(r.peakDate, -(s.board + 2));
            const existing = bestByCode.get(s.code);
            if (!existing || s.board > existing.board) {
              bestByCode.set(s.code, {
                code: s.code,
                name: s.name,
                board: s.board,
                peakDate: r.peakDate,
                dayBeforeFirstBoard,
                amount: s.amount,
                turnover: s.turnover,
                pctChg: s.pctChg,
              });
            }
          }
        }
        const sorted = Array.from(bestByCode.values())
          .sort((a, b) => b.board - a.board || b.peakDate.localeCompare(a.peakDate))
          .slice(0, 8);
        setLeaders(sorted);
      })
      .finally(() => {
        if (alive) setLeadersLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [sentimentSeries, asOf]);

  // ========== Stage 1 Computed Values ==========
  const latestSentiment = sentimentSeries.length > 0 ? sentimentSeries[sentimentSeries.length - 1] : null;
  const cursorSentiment = useMemo(
    () => (cursorDate ? sentimentSeries.find((d) => d.date === cursorDate) ?? null : null),
    [sentimentSeries, cursorDate]
  );
  const canSwitchCursorDate = Boolean(isReplayActive && cursorSentiment && latestSentiment && cursorSentiment.date !== latestSentiment.date);
  const activeCheckinDay = (useCursorDate && cursorSentiment ? cursorSentiment : latestSentiment);

  const existingTodayCheckin = useMemo(
    () => (activeCheckinDay ? checkins.find((c) => c.date === activeCheckinDay.date) ?? null : null),
    [checkins, activeCheckinDay]
  );

  // Sync check-in form when target day or checkins load
  useEffect(() => {
    if (existingTodayCheckin) {
      setCheckinPhase(existingTodayCheckin.phase);
      setCheckinNote(existingTodayCheckin.note);
    } else {
      setCheckinNote('');
    }
  }, [existingTodayCheckin?.date, existingTodayCheckin?.phase, existingTodayCheckin?.note]);

  const tradingDaysList = useMemo(() => sentimentSeries.map((d) => d.date), [sentimentSeries]);
  const checkinStreak = useMemo(
    () => computeStreak(checkins, tradingDaysList),
    [checkins, tradingDaysList]
  );
  const stage1Passed = checkins.length >= 10;

  const handleSubmitCheckin = async () => {
    if (!activeCheckinDay || checkinSaving) return;
    setCheckinSaving(true);
    try {
      await backend.phaseCheckin({
        date: activeCheckinDay.date,
        phase: checkinPhase,
        note: checkinNote.trim(),
      });
      const updated = await backend.phaseCheckins();
      setCheckins(updated);
      const saved = updated.find((c) => c.date === activeCheckinDay.date) ?? null;
      if (saved) setSelectedHeatmapCheckin(saved);
      onToast(`已完成 ${activeCheckinDay.date} 情绪打卡（${PHASE_LABELS[checkinPhase]}）`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交情绪打卡失败', 'error');
    } finally {
      setCheckinSaving(false);
    }
  };

  // ========== Stage 2 Computed Values ==========
  const stage2State = trainingData.stage2 ?? {};
  const leaderMarkingStats = useMemo(() => computeLeaderMarkingDays(journalEntries), [journalEntries]);
  const leaderMarkAutoDone = leaderMarkingStats.maxConsecutive >= 5;
  const stage2Tasks = [
    { key: 'replayLeader1' as const, label: '完整回放第 1 只历史龙头（从首板到断板）', checked: Boolean(stage2State.replayLeader1) },
    { key: 'replayLeader2' as const, label: '完整回放第 2 只历史龙头（从首板到断板）', checked: Boolean(stage2State.replayLeader2) },
    { key: 'replayLeader3' as const, label: '完整回放第 3 只历史龙头（从首板到断板）', checked: Boolean(stage2State.replayLeader3) },
    {
      key: 'markLeader5Days' as const,
      label: '连续 5 天在梯队里标出龙头（记一笔选“龙头”）',
      checked: Boolean(stage2State.markLeader5Days || leaderMarkAutoDone),
      hint: `日志已标龙头 ${leaderMarkingStats.totalDays} 天（最长连续 ${leaderMarkingStats.maxConsecutive} 天）`,
    },
  ];
  const stage2DoneCount = stage2Tasks.filter((t) => t.checked).length;
  const stage2Passed = stage2DoneCount === stage2Tasks.length;

  const toggleStage2Task = (key: 'replayLeader1' | 'replayLeader2' | 'replayLeader3' | 'markLeader5Days') => {
    const nextStage2 = {
      ...stage2State,
      [key]: !stage2State[key],
    };
    void saveTraining({ ...trainingData, stage2: nextStage2 });
  };

  const handleLaunchLeaderReplay = (leader: RecommendedLeader) => {
    const prevCodes = stage2State.replayedCodes ?? [];
    const tag = `${leader.code}@${leader.peakDate}`;
    const nextCodes = prevCodes.includes(tag) ? prevCodes : [...prevCodes, tag];
    const nextStage2 = { ...stage2State, replayedCodes: nextCodes };
    // Auto-tick the next unchecked leader replay slot to reduce friction
    if (!nextStage2.replayLeader1) nextStage2.replayLeader1 = true;
    else if (!nextStage2.replayLeader2 && nextCodes.length >= 2) nextStage2.replayLeader2 = true;
    else if (!nextStage2.replayLeader3 && nextCodes.length >= 3) nextStage2.replayLeader3 = true;
    void saveTraining({ ...trainingData, stage2: nextStage2 });
    onStartLeaderReplay(leader.code, leader.name, leader.dayBeforeFirstBoard);
  };

  // ========== Stage 3 Computed Values ==========
  const s3Total = stage3Stats?.total;
  const s3Count = s3Total?.count ?? 0;
  const s3Evaluated = s3Total?.evaluated ?? 0;
  const s3AccPct = s3Total && s3Total.evaluated > 0 ? (s3Total.accuracy ?? 0) * 100 : 0;

  const s3Conf = useMemo(() => {
    const byC = stage3Stats?.byConfidence ?? {};
    const agg = (keys: string[]) => {
      let ev = 0;
      let cor = 0;
      for (const k of keys) {
        if (byC[k]) {
          ev += byC[k].evaluated;
          cor += byC[k].correct;
        }
      }
      return { ev, cor, acc: ev > 0 ? cor / ev : null };
    };
    const high = agg(['4', '5']);
    const low = agg(['1', '2']);
    const ok = high.ev > 0 && low.ev > 0 && (high.acc ?? 0) > (low.acc ?? 0);
    return { high, low, ok };
  }, [stage3Stats]);

  const stage3CountOk = s3Count >= 100;
  const stage3AccOk = s3Evaluated > 0 && s3AccPct >= 55;
  const stage3Passed = stage3CountOk && stage3AccOk && s3Conf.ok;

  // ========== Stage 4 Computed Values + Advantage Scenario (byPhase × byPool) ==========
  const s4Total = stage4Stats?.total;
  const s4Count = s4Total?.count ?? 0;
  const s4AccPct = s4Total && s4Total.evaluated > 0 ? (s4Total.accuracy ?? 0) * 100 : 0;

  const advantageMatrix = useMemo(() => {
    const map = new Map<
      string,
      { phase: SentimentPhase; pool: QuizPool; count: number; evaluated: number; correct: number; accuracy: number }
    >();
    for (const e of journalEntries) {
      if (!e.sentimentPhase || !e.pool) continue;
      const key = `${e.sentimentPhase}__${e.pool}`;
      let cell = map.get(key);
      if (!cell) {
        cell = {
          phase: e.sentimentPhase,
          pool: e.pool,
          count: 0,
          evaluated: 0,
          correct: 0,
          accuracy: 0,
        };
        map.set(key, cell);
      }
      cell.count++;
      if (e.outcome?.available && e.outcome.correct !== null) {
        cell.evaluated++;
        if (e.outcome.correct) cell.correct++;
      }
      cell.accuracy = cell.evaluated > 0 ? cell.correct / cell.evaluated : 0;
    }

    const cells = Array.from(map.values());
    const qualified = cells
      .filter((c) => c.evaluated >= 20 || c.count >= 20)
      .sort((a, b) => b.accuracy - a.accuracy || b.evaluated - a.evaluated);
    const bestQualified = qualified[0] ?? null;

    const topCandidate = cells
      .filter((c) => c.evaluated > 0)
      .sort((a, b) => b.evaluated - a.evaluated || b.accuracy - a.accuracy)[0] ?? null;

    const poolsUsed = Array.from(new Set(cells.map((c) => c.pool)));
    return { map, cells, bestQualified, topCandidate, poolsUsed };
  }, [journalEntries]);

  const stage4Disc = trainingData.stage4 ?? {};
  const stage4DisciplineItems = [
    { key: 'positionLimit' as const, label: '单笔最多 2 成仓位（严格控仓）', checked: Boolean(stage4Disc.positionLimit) },
    { key: 'stopLossRule' as const, label: '买之前写好止损条件（例如次日低开 3% 直接走）', checked: Boolean(stage4Disc.stopLossRule) },
    { key: 'onlyAdvantageSetup' as const, label: '不做优势场景以外的票，每笔都“记一笔”', checked: Boolean(stage4Disc.onlyAdvantageSetup) },
    { key: 'simMonthDone' as const, label: '同花顺模拟盘按纪律执行满一个月', checked: Boolean(stage4Disc.simMonthDone) },
  ];
  const stage4DiscDone = stage4DisciplineItems.every((i) => i.checked);
  const stage4Passed = s4Count >= 50 && Boolean(advantageMatrix.bestQualified) && stage4DiscDone;

  const toggleStage4Disc = (key: 'positionLimit' | 'stopLossRule' | 'onlyAdvantageSetup' | 'simMonthDone') => {
    const nextStage4 = {
      ...stage4Disc,
      [key]: !stage4Disc[key],
    };
    void saveTraining({ ...trainingData, stage4: nextStage4 });
  };

  // ========== Monthly Review: Top Error Patterns (Recent 30 Wrong Judgments) ==========
  const recentErrors = useMemo(() => {
    const wrong = journalEntries.filter((e) => e.outcome?.correct === false).slice(0, 30);
    const byPhase: Record<string, number> = {};
    const byRole: Record<string, number> = {};
    for (const e of wrong) {
      const pKey = e.sentimentPhase ?? 'untagged';
      const rKey = e.role ?? 'untagged';
      byPhase[pKey] = (byPhase[pKey] ?? 0) + 1;
      byRole[rKey] = (byRole[rKey] ?? 0) + 1;
    }
    const phaseRows = Object.entries(byPhase).sort((a, b) => b[1] - a[1]);
    const roleRows = Object.entries(byRole).sort((a, b) => b[1] - a[1]);
    return { wrong, phaseRows, roleRows };
  }, [journalEntries]);

  // Overall progress count
  const stageSummary = [
    {
      num: 1 as const,
      shortTitle: '看懂情绪',
      progress: `${checkins.length}/10 天`,
      passed: stage1Passed,
    },
    {
      num: 2 as const,
      shortTitle: '认出龙头',
      progress: `${stage2DoneCount}/${stage2Tasks.length} 项`,
      passed: stage2Passed,
    },
    {
      num: 3 as const,
      shortTitle: '日线盲测',
      progress: `${s3Count}/100 笔`,
      passed: stage3Passed,
    },
    {
      num: 4 as const,
      shortTitle: '分时与模拟盘',
      progress: `${s4Count}/50 笔`,
      passed: stage4Passed,
    },
  ];
  const passedCount = stageSummary.filter((s) => s.passed).length;

  const handleSelectStage = (stage: TrainingStageKey) => {
    setActiveStage(stage);
    if (typeof stage === 'number') {
      void saveTraining({ ...trainingData, activeStage: stage });
    }
  };

  const newsQuizCount = useMemo(
    () => journalEntries.filter((e) => e.mode === 'news').length,
    [journalEntries]
  );

  // Stage 1 practice window data
  const practicePre20 = useMemo(() => {
    if (!practice || sentimentSeries.length === 0) return [];
    const s = Math.max(0, practice.targetIdx - 19);
    return sentimentSeries.slice(s, practice.targetIdx + 1);
  }, [practice, sentimentSeries]);

  const practiceRevealWindow = useMemo(() => {
    if (!practice || sentimentSeries.length === 0) return { data: [] as SentimentDay[], anchorIdx: 0 };
    const s = Math.max(0, practice.targetIdx - 20);
    const e = Math.min(sentimentSeries.length, practice.targetIdx + 21);
    return { data: sentimentSeries.slice(s, e), anchorIdx: practice.targetIdx - s };
  }, [practice, sentimentSeries]);

  const practiceTargetDay = practice ? sentimentSeries[practice.targetIdx] ?? null : null;

  return (
    <div class="full-page">
      <TopProgressBar active={loading || leadersLoading} />

      {/* Page Toolbar */}
      <div class="page-toolbar">
        <span class="page-title">
          <GraduationCap size={15} strokeWidth={1.8} class="text-accent" />
          {doc.title}
        </span>
        <span class="badge badge-accent num">
          总进度 {passedCount} / 4 阶段过关
        </span>
        <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            class="btn btn-sm"
            data-testid="training-open-mistakes-btn"
            onClick={onOpenMistakeBook}
          >
            <BookMarked size={12} strokeWidth={1.8} class="text-warn" />
            <span>错题本</span>
            {dueMistakeCount > 0 && (
              <span class="badge badge-up num">{dueMistakeCount}</span>
            )}
          </button>
          <button
            type="button"
            class="btn btn-sm"
            onClick={() => void refreshStatsAndCheckins()}
          >
            <RefreshCw size={12} strokeWidth={1.8} />
            刷新进度
          </button>
        </div>
      </div>

      <div class="training-scroll">
        <div class="training-container">
          {/* Top Overview + 4-Stage Stepper */}
          <section class="training-hero-card">
            <div class="training-hero-top">
              <div
                class="training-md training-intro-md"
                dangerouslySetInnerHTML={{ __html: doc.introHtml }}
              />
              <div class="training-overall-pill num">
                <span class="text-muted">总体进度</span>
                <div class="training-overall-bar">
                  <div
                    class="training-overall-fill"
                    style={{ width: `${(passedCount / 4) * 100}%` }}
                  />
                </div>
                <b class="text-bright">{passedCount}/4</b>
              </div>
            </div>

            <div class="stage-stepper stage-stepper-5" role="tablist" aria-label="训练阶段步进条">
              {[
                ...stageSummary.slice(0, 2).map((st) => ({
                  key: st.num as TrainingStageKey,
                  label: `阶段 ${st.num} · ${st.shortTitle}`,
                  sub: st.progress,
                  passed: st.passed,
                  isSpecial: false,
                  circle: st.passed ? <Check size={13} strokeWidth={2.5} /> : st.num,
                })),
                {
                  key: 'news' as TrainingStageKey,
                  label: '专项 · 新闻辨析',
                  sub: `已练 ${newsQuizCount} 题`,
                  passed: false,
                  isSpecial: true,
                  circle: <Newspaper size={12} strokeWidth={2.2} />,
                },
                ...stageSummary.slice(2).map((st) => ({
                  key: st.num as TrainingStageKey,
                  label: `阶段 ${st.num} · ${st.shortTitle}`,
                  sub: st.progress,
                  passed: st.passed,
                  isSpecial: false,
                  circle: st.passed ? <Check size={13} strokeWidth={2.5} /> : st.num,
                })),
              ].map((st, idx) => {
                const isActive = activeStage === st.key;
                return (
                  <button
                    key={String(st.key)}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-testid={`stage-step-${st.key}`}
                    class={`stage-step-btn ${isActive ? 'active' : ''} ${st.passed ? 'passed' : ''} ${
                      st.isSpecial ? 'special' : ''
                    }`}
                    onClick={() => handleSelectStage(st.key)}
                  >
                    <span class="stage-step-circle num">{st.circle}</span>
                    <div class="stage-step-meta">
                      <div class="stage-step-title">
                        <span>{st.label}</span>
                        {st.passed && <span class="badge badge-up">过关</span>}
                        {st.isSpecial && <span class="badge badge-accent">专项</span>}
                      </div>
                      <div class="stage-step-sub num">{st.sub}</div>
                    </div>
                    {idx < 4 && <span class="stage-step-connector" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* ==================== STAGE 1: 看懂情绪 ==================== */}
          {activeStage === 1 && (
            <section class="training-stage-panel" data-testid="stage-panel-1">
              <div class="stage-header-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Flame size={16} strokeWidth={1.9} class="text-up" />
                  <h2 class="stage-heading">{doc.stages[1].heading}</h2>
                  {stage1Passed ? (
                    <span class="badge badge-up">
                      <CheckCircle2 size={11} strokeWidth={2.2} />
                      已过关
                    </span>
                  ) : (
                    <span class="badge badge-muted num">打卡进度 {checkins.length} / 10 天</span>
                  )}
                </div>
                <button
                  type="button"
                  class="btn btn-sm"
                  onClick={() => onOpenSentimentDate()}
                >
                  <Compass size={12} strokeWidth={1.8} />
                  去情绪周期页看历史行情事件
                </button>
              </div>

              {/* Verbatim guide content from docs/guide/training.md */}
              <div class="training-guide-card">
                <div class="training-guide-badge">
                  <BookOpen size={12} strokeWidth={1.8} />
                  阶段说明（来自训练手册）
                </div>
                <div
                  class="training-md"
                  dangerouslySetInnerHTML={{ __html: doc.stages[1].html }}
                />
              </div>

              <div class="training-two-col">
                {/* Daily Sentiment Check-in Card */}
                <div class="stat-card training-card" data-testid="stage1-checkin-card">
                  <div class="training-card-head">
                    <div>
                      <h4>每日情绪打卡</h4>
                      <div class="text-muted" style={{ fontSize: '11px' }}>
                        看四个核心指标，给出今天的情绪阶段判断并写一句理由
                      </div>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      {canSwitchCursorDate && (
                        <div class="seg-group">
                          <button
                            type="button"
                            class={`seg-btn ${!useCursorDate ? 'active' : ''}`}
                            style={{ height: '20px', fontSize: '10.5px', padding: '0 6px' }}
                            onClick={() => setUseCursorDate(false)}
                          >
                            最新日
                          </button>
                          <button
                            type="button"
                            class={`seg-btn ${useCursorDate ? 'active' : ''}`}
                            style={{ height: '20px', fontSize: '10.5px', padding: '0 6px' }}
                            onClick={() => setUseCursorDate(true)}
                          >
                            光标日
                          </button>
                        </div>
                      )}
                      {activeCheckinDay && (
                        <span class="badge badge-accent mono">
                          <Calendar size={10} strokeWidth={1.9} />
                          {activeCheckinDay.date}
                        </span>
                      )}
                    </div>
                  </div>

                  {activeCheckinDay ? (
                    <>
                      <div class="stage1-metrics-grid">
                        <div class="kv-card">
                          <div class="kv-label">涨停 / 跌停</div>
                          <div class="kv-value">
                            <span class="text-up">{activeCheckinDay.nLimitUp}</span>
                            <span class="text-muted" style={{ fontSize: '11px', fontWeight: 500 }}>
                              {' '}/ {activeCheckinDay.nLimitDown}
                            </span>
                          </div>
                        </div>
                        <div class="kv-card">
                          <div class="kv-label">炸板率</div>
                          <div class="kv-value text-warn">
                            {formatRatePct(activeCheckinDay.brokenRate)}
                          </div>
                        </div>
                        <div class="kv-card">
                          <div class="kv-label">连板高度</div>
                          <div class="kv-value text-board">{activeCheckinDay.maxBoard} 板</div>
                        </div>
                        <div class="kv-card">
                          <div class="kv-label">昨日涨停溢价</div>
                          <div class={`kv-value ${pctColorClass(activeCheckinDay.ydayLimitupRet)}`}>
                            {formatPct(activeCheckinDay.ydayLimitupRet)}
                          </div>
                        </div>
                      </div>

                      <div class="phase-select-grid" role="radiogroup" aria-label="选择情绪阶段">
                        {PHASE_ORDER.map((p) => (
                          <button
                            key={p}
                            type="button"
                            data-testid={`checkin-phase-${p}`}
                            class={`phase-choice-btn phase-${p} ${checkinPhase === p ? 'active' : ''}`}
                            onClick={() => setCheckinPhase(p)}
                          >
                            <span class="phase-choice-dot" />
                            <span>{PHASE_LABELS[p]}</span>
                          </button>
                        ))}
                      </div>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <input
                          type="text"
                          class="input"
                          style={{ flex: 1 }}
                          data-testid="checkin-note-input"
                          placeholder="一句理由：例如 涨停数回升、昨日涨停溢价转正、出现3板..."
                          value={checkinNote}
                          onInput={(e) => setCheckinNote((e.target as HTMLInputElement).value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSubmitCheckin();
                            }
                          }}
                        />
                        <button
                          type="button"
                          class="btn btn-primary"
                          data-testid="checkin-submit-btn"
                          disabled={checkinSaving}
                          onClick={() => void handleSubmitCheckin()}
                        >
                          <Check size={13} strokeWidth={2.2} />
                          {existingTodayCheckin ? '更新打卡' : '今日打卡'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div class="text-muted" style={{ padding: '16px 0' }}>
                      暂无情绪指标数据
                    </div>
                  )}

                  {/* Streak & Heatmap */}
                  <div class="checkin-progress-strip">
                    <div class="checkin-stat-pill">
                      <span class="text-muted">连续打卡</span>
                      <b class="num text-accent">{checkinStreak} 天</b>
                    </div>
                    <div class="checkin-stat-pill">
                      <span class="text-muted">累计打卡</span>
                      <b class={`num ${stage1Passed ? 'text-up' : 'text-bright'}`}>
                        {checkins.length} / 10 天
                      </b>
                    </div>
                    <div style={{ flex: 1, minWidth: '100px' }}>
                      <div class="bar-track">
                        <div
                          class={`bar-fill ${stage1Passed ? 'good' : 'mid'}`}
                          style={{ width: `${Math.min(100, (checkins.length / 10) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <PhaseHeatmap
                    checkins={checkins}
                    anchorDate={latestSentiment?.date ?? ''}
                    selectedDate={selectedHeatmapCheckin?.date ?? existingTodayCheckin?.date ?? null}
                    onSelectCheckin={setSelectedHeatmapCheckin}
                  />

                  {(selectedHeatmapCheckin ?? existingTodayCheckin) && (
                    <div class="checkin-detail-banner">
                      {(() => {
                        const c = selectedHeatmapCheckin ?? existingTodayCheckin!;
                        return (
                          <>
                            <span class="mono text-muted" style={{ fontSize: '11px' }}>
                              {c.date}
                            </span>
                            <span class={`badge ${phaseBadgeClass(c.phase)}`}>
                              {PHASE_LABELS[c.phase]}
                            </span>
                            <span class="text-primary" style={{ fontSize: '11.5px', flex: 1 }}>
                              {c.note || '（未填理由）'}
                            </span>
                          </>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Historical Practice Card */}
                <div class="stat-card training-card" data-testid="stage1-practice-card">
                  <div class="training-card-head">
                    <div>
                      <h4>历史盲测练习（自查不判对错）</h4>
                      <div class="text-muted" style={{ fontSize: '11px' }}>
                        隐藏真实日期，仅看近 20 日四项指标走势判断阶段，随后展示前后 20 天演变
                      </div>
                    </div>
                    <button
                      type="button"
                      class="btn btn-sm"
                      data-testid="practice-random-btn"
                      onClick={() => pickRandomPractice(sentimentSeries, practice?.targetIdx)}
                    >
                      <Dice5 size={13} strokeWidth={1.8} />
                      随机抽一天
                    </button>
                  </div>

                  {practice && practiceTargetDay ? (
                    <>
                      <div class="practice-date-bar">
                        <span class="badge badge-muted mono">
                          日期：{practice.revealed ? practice.targetDate : '????-??-??（已隐藏）'}
                        </span>
                        {practice.revealed && practice.pickedPhase && (
                          <span class={`badge ${phaseBadgeClass(practice.pickedPhase)}`}>
                            你的判断：{PHASE_LABELS[practice.pickedPhase]}
                          </span>
                        )}
                        {practice.revealed && (
                          <button
                            type="button"
                            class="btn btn-sm btn-active"
                            style={{ marginLeft: 'auto' }}
                            onClick={() => onOpenSentimentDate(practice.targetDate)}
                          >
                            <Compass size={11} strokeWidth={1.9} />
                            在情绪周期页打开这天
                          </button>
                        )}
                      </div>

                      <div class="practice-mini-grid">
                        <PracticeMiniChart
                          title="涨停家数（近20日）"
                          valueText={`${practiceTargetDay.nLimitUp} 家`}
                          valueClass="text-up"
                          values={practicePre20.map((d) => d.nLimitUp)}
                          color="var(--up)"
                        />
                        <PracticeMiniChart
                          title="炸板率（近20日）"
                          valueText={formatRatePct(practiceTargetDay.brokenRate)}
                          valueClass="text-warn"
                          values={practicePre20.map((d) => normalizeRateRatio(d.brokenRate) * 100)}
                          color="var(--warn)"
                          formatVal={(v) => `${v.toFixed(0)}%`}
                        />
                        <PracticeMiniChart
                          title="连板高度（近20日）"
                          valueText={`${practiceTargetDay.maxBoard} 板`}
                          valueClass="text-board"
                          values={practicePre20.map((d) => d.maxBoard)}
                          color="var(--series-board)"
                          formatVal={(v) => `${v.toFixed(0)}板`}
                        />
                        <PracticeMiniChart
                          title="昨日涨停溢价（近20日）"
                          valueText={formatPct(practiceTargetDay.ydayLimitupRet)}
                          valueClass={pctColorClass(practiceTargetDay.ydayLimitupRet)}
                          values={practicePre20.map((d) => d.ydayLimitupRet ?? 0)}
                          color="var(--accent)"
                          zeroLine
                          formatVal={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`}
                        />
                      </div>

                      {!practice.revealed ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div class="kv-label" style={{ marginBottom: 0 }}>
                            你认为这一天处在哪个情绪阶段？
                          </div>
                          <div class="phase-select-grid">
                            {PHASE_ORDER.map((p) => (
                              <button
                                key={p}
                                type="button"
                                data-testid={`practice-phase-${p}`}
                                class={`phase-choice-btn phase-${p} ${practice.pickedPhase === p ? 'active' : ''}`}
                                onClick={() => setPractice((cur) => (cur ? { ...cur, pickedPhase: p } : null))}
                              >
                                <span class="phase-choice-dot" />
                                <span>{PHASE_LABELS[p]}</span>
                              </button>
                            ))}
                          </div>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <input
                              type="text"
                              class="input"
                              style={{ flex: 1 }}
                              placeholder="可选：写下你依据哪两个数做出判断..."
                              value={practice.thought}
                              onInput={(e) =>
                                setPractice((cur) =>
                                  cur ? { ...cur, thought: (e.target as HTMLInputElement).value } : null
                                )
                              }
                            />
                            <button
                              type="button"
                              class="btn btn-primary"
                              data-testid="practice-reveal-btn"
                              disabled={!practice.pickedPhase}
                              onClick={() =>
                                setPractice((cur) => (cur ? { ...cur, revealed: true } : null))
                              }
                            >
                              <Eye size={13} strokeWidth={1.8} />
                              查看前后 20 天走势
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="practice-reveal-panel">
                          <PracticeRevealChart
                            windowData={practiceRevealWindow.data}
                            anchorIndex={practiceRevealWindow.anchorIdx}
                            theme={theme}
                          />
                          {practice.thought && (
                            <div class="text-secondary" style={{ fontSize: '11.5px' }}>
                              你的依据：{practice.thought}
                            </div>
                          )}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span class="text-muted" style={{ fontSize: '11px' }}>
                              自查参考：观察 T0 之后 5–20 天涨停家数是继续放大、维持高位还是快速退潮
                            </span>
                            <button
                              type="button"
                              class="btn btn-sm btn-primary"
                              onClick={() => pickRandomPractice(sentimentSeries, practice.targetIdx)}
                            >
                              <Dice5 size={12} strokeWidth={1.8} />
                              下一题
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div class="text-muted" style={{ padding: '20px 0', textAlign: 'center' }}>
                      需要至少 45 个交易日的历史情绪数据才能开启历史练习
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ==================== STAGE 2: 认出龙头 ==================== */}
          {activeStage === 2 && (
            <section class="training-stage-panel" data-testid="stage-panel-2">
              <div class="stage-header-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Crown size={16} strokeWidth={1.9} class="text-warn" />
                  <h2 class="stage-heading">{doc.stages[2].heading}</h2>
                  {stage2Passed ? (
                    <span class="badge badge-up">
                      <CheckCircle2 size={11} strokeWidth={2.2} />
                      已过关
                    </span>
                  ) : (
                    <span class="badge badge-muted num">
                      清单 {stage2DoneCount} / {stage2Tasks.length}
                    </span>
                  )}
                </div>
                <div style={{ display: 'inline-flex', gap: '6px' }}>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => onOpenSentimentDate()}
                  >
                    <Compass size={12} strokeWidth={1.8} />
                    查看连板梯队
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    onClick={() => onOpenManualJournalWithRole('leader')}
                  >
                    <PenLine size={12} strokeWidth={1.8} />
                    记一笔（标为龙头）
                  </button>
                </div>
              </div>

              <div class="training-guide-card">
                <div class="training-guide-badge">
                  <BookOpen size={12} strokeWidth={1.8} />
                  阶段说明（来自训练手册）
                </div>
                <div
                  class="training-md"
                  dangerouslySetInnerHTML={{ __html: doc.stages[2].html }}
                />
              </div>

              <div class="training-two-col">
                {/* Checklist */}
                <div class="stat-card training-card" data-testid="stage2-checklist-card">
                  <div class="training-card-head">
                    <div>
                      <h4>阶段 2 任务清单</h4>
                      <div class="text-muted" style={{ fontSize: '11px' }}>
                        勾选状态自动保存至本地训练进度，全部完成后自动过关
                      </div>
                    </div>
                    <span class={`badge num ${stage2Passed ? 'badge-up' : 'badge-accent'}`}>
                      {stage2DoneCount} / {stage2Tasks.length}
                    </span>
                  </div>

                  <div class="bar-track" style={{ marginBottom: '4px' }}>
                    <div
                      class={`bar-fill ${stage2Passed ? 'good' : 'mid'}`}
                      style={{ width: `${(stage2DoneCount / stage2Tasks.length) * 100}%` }}
                    />
                  </div>

                  <div class="checklist-stack">
                    {stage2Tasks.map((item) => (
                      <label key={item.key} class={`checklist-row ${item.checked ? 'checked' : ''}`}>
                        <input
                          type="checkbox"
                          checked={item.checked}
                          data-testid={`stage2-check-${item.key}`}
                          onChange={() => toggleStage2Task(item.key)}
                        />
                        <div class="checklist-text">
                          <span>{item.label}</span>
                          {item.hint && (
                            <div class="text-muted num" style={{ fontSize: '11px', marginTop: '2px' }}>
                              {item.hint}
                            </div>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Recommended Historical Leaders */}
                <div class="stat-card training-card" data-testid="stage2-leaders-card">
                  <div class="training-card-head">
                    <div>
                      <h4>推荐历史龙头（按历史最高连板筛选）</h4>
                      <div class="text-muted" style={{ fontSize: '11px' }}>
                        点击一键从「首板前一天」开启日线回放，完整走一遍首板到断板
                      </div>
                    </div>
                  </div>

                  {leadersLoading && leaders.length === 0 ? (
                    <div class="text-muted" style={{ padding: '20px 0', textAlign: 'center' }}>
                      正在从历史梯队中检索高连板龙头...
                    </div>
                  ) : leaders.length === 0 ? (
                    <div class="text-muted" style={{ padding: '20px 0', textAlign: 'center' }}>
                      未检索到连板龙头样本
                    </div>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>龙头标的</th>
                            <th>最高连板</th>
                            <th>首板前一日</th>
                            <th class="td-right">高点成交 / 换手</th>
                            <th class="td-right">操作</th>
                          </tr>
                        </thead>
                        <tbody>
                          {leaders.map((ld) => {
                            const tag = `${ld.code}@${ld.peakDate}`;
                            const replayed = Boolean(stage2State.replayedCodes?.includes(tag));
                            return (
                              <tr key={tag}>
                                <td>
                                  <div style={{ fontWeight: 600, color: 'var(--text-bright)' }}>
                                    {ld.name}{' '}
                                    {replayed && <span class="badge badge-down">已回放</span>}
                                  </div>
                                  <div class="mono text-muted" style={{ fontSize: '10.5px' }}>
                                    {ld.code} · 高点 {ld.peakDate}
                                  </div>
                                </td>
                                <td>
                                  <span class="badge badge-up">{ld.board}连板</span>
                                </td>
                                <td class="mono" style={{ fontSize: '11.5px' }}>
                                  {ld.dayBeforeFirstBoard}
                                </td>
                                <td class="td-right num">
                                  <div>{formatAmount(ld.amount)}</div>
                                  <div class="text-muted" style={{ fontSize: '10px' }}>
                                    换 {ld.turnover === null ? '—' : `${ld.turnover.toFixed(1)}%`}
                                  </div>
                                </td>
                                <td class="td-right">
                                  <button
                                    type="button"
                                    class="btn btn-sm btn-primary"
                                    data-testid={`replay-leader-${ld.code}`}
                                    onClick={() => handleLaunchLeaderReplay(ld)}
                                  >
                                    <Play size={10} strokeWidth={2.2} fill="currentColor" />
                                    从首板前一日回放
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Bridge card after Stage 2 leading to Special Module: News Discrimination */}
              <div class="info-callout" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <Newspaper size={14} strokeWidth={1.8} />
                  <span>
                    <strong>专项训练推荐：</strong>认清龙头后，练习从同期 10 条真实快讯中筛选出真正驱动涨跌的催化消息。
                  </span>
                </div>
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  onClick={() => handleSelectStage('news')}
                >
                  <Newspaper size={12} strokeWidth={1.8} />
                  进入新闻辨析训练
                </button>
              </div>
            </section>
          )}

          {/* ==================== SPECIAL MODULE: 新闻辨析训练 ==================== */}
          {activeStage === 'news' && (
            <NewsQuizPanel
              meta={meta}
              theme={theme}
              upColor={upColor}
              coachReady={coachReady}
              journalEntries={journalEntries}
              onOpenSettings={onOpenSettings}
              onJournalUpdated={onJournalUpdated}
              onToast={onToast}
            />
          )}

          {/* ==================== STAGE 3: 日线盲测 ==================== */}
          {activeStage === 3 && (
            <section class="training-stage-panel" data-testid="stage-panel-3">
              <div class="stage-header-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Target size={16} strokeWidth={1.9} class="text-accent" />
                  <h2 class="stage-heading">{doc.stages[3].heading}</h2>
                  {stage3Passed ? (
                    <span class="badge badge-up">
                      <CheckCircle2 size={11} strokeWidth={2.2} />
                      已过关
                    </span>
                  ) : (
                    <span class="badge badge-muted">三项全达标即过关</span>
                  )}
                </div>

                <button
                  type="button"
                  class="btn btn-primary"
                  data-testid="start-stage3-btn"
                  onClick={() =>
                    onStartTrainingBlind({
                      mode: 'daily',
                      pool: 'limitup',
                      maxSteps: 20,
                      tags: ['stage3'],
                    })
                  }
                >
                  <Play size={12} strokeWidth={2.2} fill="currentColor" />
                  开始阶段 3 训练（涨停池 · 20步）
                </button>
              </div>

              <div class="training-guide-card">
                <div class="training-guide-badge">
                  <BookOpen size={12} strokeWidth={1.8} />
                  阶段说明（来自训练手册）
                </div>
                <div
                  class="training-md"
                  dangerouslySetInnerHTML={{ __html: doc.stages[3].html }}
                />
              </div>

              {/* Stage 3 KPIs + Confidence comparison */}
              <div class="kpi-row">
                <div class="kpi-box">
                  <div class="lbl">
                    <span>涨停池日线判断数</span>
                    <span class={`badge ${stage3CountOk ? 'badge-up' : 'badge-muted'}`}>
                      {stage3CountOk ? '已达标' : '目标 ≥ 100'}
                    </span>
                  </div>
                  <div class="val">{s3Count}</div>
                  <div class="bar-track" style={{ margin: '6px 0' }}>
                    <div
                      class={`bar-fill ${stage3CountOk ? 'good' : 'mid'}`}
                      style={{ width: `${Math.min(100, (s3Count / 100) * 100)}%` }}
                    />
                  </div>
                  <div class="sub num">已评估 {s3Evaluated} 笔 · 正确 {s3Total?.correct ?? 0} 笔</div>
                </div>

                <div class="kpi-box">
                  <div class="lbl">
                    <span>涨停池日线正确率</span>
                    <span class={`badge ${stage3AccOk ? 'badge-up' : 'badge-muted'}`}>
                      {stage3AccOk ? '已达标' : '目标 ≥ 55%'}
                    </span>
                  </div>
                  <div class={`val ${stage3AccOk ? 'text-up' : 'text-primary'}`}>
                    {s3Evaluated > 0 ? `${s3AccPct.toFixed(1)}%` : '--'}
                  </div>
                  <div class="bar-track" style={{ margin: '6px 0' }}>
                    <div
                      class={`bar-fill ${stage3AccOk ? 'good' : s3AccPct >= 45 ? 'mid' : 'low'}`}
                      style={{ width: `${Math.min(100, s3AccPct)}%` }}
                    />
                  </div>
                  <div class="sub">统计口径：mode=daily, pool=limitup</div>
                </div>

                <div class="kpi-box">
                  <div class="lbl">
                    <span>信心校准（4–5分 vs 1–2分）</span>
                    <span class={`badge ${s3Conf.ok ? 'badge-up' : 'badge-warn'}`}>
                      {s3Conf.ok ? '已达标' : '高信心需更准'}
                    </span>
                  </div>
                  <div class="val" style={{ fontSize: '19px' }}>
                    <span class="text-up">
                      {s3Conf.high.ev > 0 ? `${((s3Conf.high.acc ?? 0) * 100).toFixed(1)}%` : '--'}
                    </span>
                    <span class="text-muted"> vs </span>
                    <span class="text-secondary">
                      {s3Conf.low.ev > 0 ? `${((s3Conf.low.acc ?? 0) * 100).toFixed(1)}%` : '--'}
                    </span>
                  </div>
                  <div class="sub num">
                    高信心 {s3Conf.high.cor}/{s3Conf.high.ev} · 低信心 {s3Conf.low.cor}/{s3Conf.low.ev}
                  </div>
                </div>
              </div>

              <div class="stat-card">
                <ConfidenceCompareChart byConfidence={stage3Stats?.byConfidence} />
              </div>
            </section>
          )}

          {/* ==================== STAGE 4: 分时盲测 + 模拟盘 ==================== */}
          {activeStage === 4 && (
            <section class="training-stage-panel" data-testid="stage-panel-4">
              <div class="stage-header-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <TrendingUp size={16} strokeWidth={1.9} class="text-board" />
                  <h2 class="stage-heading">{doc.stages[4].heading}</h2>
                  {stage4Passed ? (
                    <span class="badge badge-up">
                      <CheckCircle2 size={11} strokeWidth={2.2} />
                      已过关
                    </span>
                  ) : (
                    <span class="badge badge-muted num">分时判断 {s4Count} / 50</span>
                  )}
                </div>

                <div style={{ display: 'inline-flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    class="btn btn-primary"
                    data-testid="start-stage4-broken-btn"
                    onClick={() =>
                      onStartTrainingBlind({
                        mode: 'minute',
                        pool: 'broken',
                        maxSteps: 240,
                        tags: ['stage4'],
                      })
                    }
                  >
                    <Play size={12} strokeWidth={2.2} fill="currentColor" />
                    炸板分时训练
                  </button>
                  <button
                    type="button"
                    class="btn btn-active"
                    data-testid="start-stage4-firstboard-btn"
                    onClick={() =>
                      onStartTrainingBlind({
                        mode: 'minute',
                        pool: 'first_board',
                        maxSteps: 240,
                        tags: ['stage4'],
                      })
                    }
                  >
                    <Play size={12} strokeWidth={2.2} fill="currentColor" />
                    首板分时训练
                  </button>
                </div>
              </div>

              <div class="training-guide-card">
                <div class="training-guide-badge">
                  <BookOpen size={12} strokeWidth={1.8} />
                  阶段说明（来自训练手册）
                </div>
                <div
                  class="training-md"
                  dangerouslySetInnerHTML={{ __html: doc.stages[4].html }}
                />
              </div>

              {/* Stage 4 KPIs */}
              <div class="kpi-row">
                <div class="kpi-box">
                  <div class="lbl">
                    <span>分时盲测判断数</span>
                    <span class={`badge ${s4Count >= 50 ? 'badge-up' : 'badge-muted'}`}>
                      {s4Count >= 50 ? '已达标' : '目标 ≥ 50'}
                    </span>
                  </div>
                  <div class="val">{s4Count}</div>
                  <div class="bar-track" style={{ margin: '6px 0' }}>
                    <div
                      class={`bar-fill ${s4Count >= 50 ? 'good' : 'mid'}`}
                      style={{ width: `${Math.min(100, (s4Count / 50) * 100)}%` }}
                    />
                  </div>
                  <div class="sub num">
                    已评估 {s4Total?.evaluated ?? 0} 笔 · 正确 {s4Total?.correct ?? 0} 笔
                  </div>
                </div>

                <div class="kpi-box">
                  <div class="lbl">
                    <span>分时盲测正确率</span>
                    <Award size={14} strokeWidth={1.7} />
                  </div>
                  <div class={`val ${s4AccPct >= 55 ? 'text-up' : 'text-primary'}`}>
                    {s4Total && s4Total.evaluated > 0 ? `${s4AccPct.toFixed(1)}%` : '--'}
                  </div>
                  <div class="sub num">
                    炸板池 {stage4Stats?.byPool?.broken?.count ?? 0} 笔 · 首板池{' '}
                    {stage4Stats?.byPool?.first_board?.count ?? 0} 笔
                  </div>
                </div>
              </div>

              <div class="training-two-col">
                {/* Advantage Scenario Card (byPhase × byPool) */}
                <div class="stat-card training-card" data-testid="advantage-scenario-card">
                  <div class="training-card-head">
                    <div>
                      <h4>
                        <Sparkles size={13} strokeWidth={1.9} class="text-warn" style={{ verticalAlign: '-2px', marginRight: '5px' }} />
                        你的优势场景（情绪阶段 × 出题池）
                      </h4>
                      <div class="text-muted" style={{ fontSize: '11px' }}>
                        从 byPhase × byPool 找出正确率最高且样本 ≥ 20 的组合
                      </div>
                    </div>
                  </div>

                  {advantageMatrix.bestQualified ? (
                    <div class="advantage-callout">
                      <div class="advantage-callout-top">
                        <span class={`badge ${phaseBadgeClass(advantageMatrix.bestQualified.phase)}`}>
                          {PHASE_LABELS[advantageMatrix.bestQualified.phase]}
                        </span>
                        <span class="text-muted">×</span>
                        <span class="badge badge-accent">
                          {POOL_LABELS[advantageMatrix.bestQualified.pool]}
                        </span>
                        <span class="advantage-acc num text-up">
                          {(advantageMatrix.bestQualified.accuracy * 100).toFixed(1)}%
                        </span>
                        <span class="text-muted num" style={{ fontSize: '11px' }}>
                          ({advantageMatrix.bestQualified.correct}/{advantageMatrix.bestQualified.evaluated}，共{' '}
                          {advantageMatrix.bestQualified.count} 笔)
                        </span>
                      </div>
                      <div class="advantage-callout-tip">
                        <strong>到模拟盘只做这一类</strong> —— 这是你目前样本充足（≥20）且胜率最高的场景组合，请严格围绕它执行模拟盘。
                      </div>
                    </div>
                  ) : (
                    <div class="info-callout">
                      <Sparkles size={14} strokeWidth={1.8} />
                      <span>
                        {advantageMatrix.topCandidate
                          ? `当前最高频组合为「${PHASE_LABELS[advantageMatrix.topCandidate.phase]} × ${
                              POOL_LABELS[advantageMatrix.topCandidate.pool]
                            }」（${advantageMatrix.topCandidate.count}/20 笔，正确率 ${(
                              advantageMatrix.topCandidate.accuracy * 100
                            ).toFixed(1)}%），继续在盲测中打上情绪标签以解锁 ≥20 样本的优势场景。`
                          : '暂无同时标注了情绪阶段与出题池的样本，在阶段 3/4 盲测中顺手点选“情绪阶段”即可自动发现优势场景。'}
                      </span>
                    </div>
                  )}

                  {advantageMatrix.poolsUsed.length > 0 && (
                    <div style={{ overflowX: 'auto' }}>
                      <table class="data-table matrix-table">
                        <thead>
                          <tr>
                            <th>情绪 \ 池</th>
                            {advantageMatrix.poolsUsed.map((pool) => (
                              <th key={pool} class="td-right">
                                {POOL_LABELS[pool]}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {PHASE_ORDER.map((ph) => (
                            <tr key={ph}>
                              <td>
                                <span class={`badge ${phaseBadgeClass(ph)}`}>{PHASE_LABELS[ph]}</span>
                              </td>
                              {advantageMatrix.poolsUsed.map((pool) => {
                                const cell = advantageMatrix.map.get(`${ph}__${pool}`);
                                const isBest =
                                  advantageMatrix.bestQualified?.phase === ph &&
                                  advantageMatrix.bestQualified?.pool === pool;
                                if (!cell || cell.count === 0) {
                                  return (
                                    <td key={pool} class="td-right text-muted">
                                      --
                                    </td>
                                  );
                                }
                                const pct = cell.accuracy * 100;
                                return (
                                  <td
                                    key={pool}
                                    class={`td-right num ${isBest ? 'matrix-best-cell' : ''}`}
                                  >
                                    <b class={pct >= 55 ? 'text-up' : 'text-secondary'}>
                                      {cell.evaluated > 0 ? `${pct.toFixed(0)}%` : '--'}
                                    </b>
                                    <div class="text-muted" style={{ fontSize: '10px' }}>
                                      {cell.correct}/{cell.evaluated} ({cell.count})
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Sim Trading Discipline Checklist */}
                <div class="stat-card training-card" data-testid="stage4-discipline-card">
                  <div class="training-card-head">
                    <div>
                      <h4>
                        <ShieldCheck size={14} strokeWidth={1.9} class="text-down" style={{ verticalAlign: '-2px', marginRight: '5px' }} />
                        模拟盘纪律清单
                      </h4>
                      <div class="text-muted" style={{ fontSize: '11px' }}>
                        每笔模拟盘交易都在 KDojo 里“记一笔”，按纪律执行满一个月
                      </div>
                    </div>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => onOpenManualJournalWithRole(undefined)}
                    >
                      <PenLine size={12} strokeWidth={1.8} />
                      记一笔
                    </button>
                  </div>

                  <div class="checklist-stack">
                    {stage4DisciplineItems.map((item) => (
                      <label key={item.key} class={`checklist-row ${item.checked ? 'checked' : ''}`}>
                        <input
                          type="checkbox"
                          checked={item.checked}
                          data-testid={`stage4-check-${item.key}`}
                          onChange={() => toggleStage4Disc(item.key)}
                        />
                        <span class="checklist-text">{item.label}</span>
                      </label>
                    ))}
                  </div>

                  <div class="discipline-date-row">
                    <span class="text-muted" style={{ fontSize: '11.5px' }}>
                      模拟盘开始日期：
                    </span>
                    <input
                      type="date"
                      class="input input-sm mono"
                      value={stage4Disc.simStartDate ?? ''}
                      onInput={(e) =>
                        void saveTraining({
                          ...trainingData,
                          stage4: {
                            ...stage4Disc,
                            simStartDate: (e.target as HTMLInputElement).value,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ==================== MONTHLY REVIEW + DON'TS ==================== */}
          <div class="training-bottom-grid">
            {/* Monthly Review Card */}
            <section class="stat-card training-card" data-testid="monthly-review-card">
              <div class="training-card-head">
                <div>
                  <h4>{doc.monthlyReview.heading}</h4>
                </div>
                <span class="badge badge-muted num">
                  总日志 {allStats?.total.count ?? 0} 笔
                </span>
              </div>

              <div
                class="training-md training-md-compact"
                dangerouslySetInnerHTML={{ __html: doc.monthlyReview.html }}
              />

              <MonthlyAccuracyChart byMonth={allStats?.byMonth} theme={theme} />

              <div class="ym-divider" style={{ margin: '4px 0' }} />

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 650, color: 'var(--text-bright)' }}>
                    最常见的错误（最近 {recentErrors.wrong.length} 条错单分布）
                  </span>
                  {recentErrors.wrong.length > 0 && (
                    <span class="text-muted" style={{ fontSize: '11px' }}>
                      统计上限：最近 30 条错误判断
                    </span>
                  )}
                </div>

                {recentErrors.wrong.length === 0 ? (
                  <div class="text-muted" style={{ fontSize: '11.5px', padding: '10px 0' }}>
                    暂无错误判断样本
                  </div>
                ) : (
                  <>
                    <div class="error-dist-grid">
                      <div class="error-dist-box">
                        <div class="kv-label" style={{ marginBottom: '6px' }}>
                          按情绪阶段分布
                        </div>
                        {recentErrors.phaseRows.map(([k, cnt]) => {
                          const pct = (cnt / recentErrors.wrong.length) * 100;
                          const lbl =
                            k === 'untagged' ? '未标注' : PHASE_LABELS[k as SentimentPhase] ?? k;
                          return (
                            <div key={k} class="bar-row">
                              <div class="bar-head">
                                <span class="text-secondary">{lbl}</span>
                                <span class="num">
                                  <b>{cnt}</b> <span class="text-muted">({pct.toFixed(0)}%)</span>
                                </span>
                              </div>
                              <div class="bar-track">
                                <div class="bar-fill low" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div class="error-dist-box">
                        <div class="kv-label" style={{ marginBottom: '6px' }}>
                          按个股地位分布
                        </div>
                        {recentErrors.roleRows.map(([k, cnt]) => {
                          const pct = (cnt / recentErrors.wrong.length) * 100;
                          const lbl =
                            k === 'untagged' ? '未标注' : ROLE_LABELS[k as StockRole] ?? k;
                          return (
                            <div key={k} class="bar-row">
                              <div class="bar-head">
                                <span class="text-secondary">{lbl}</span>
                                <span class="num">
                                  <b>{cnt}</b> <span class="text-muted">({pct.toFixed(0)}%)</span>
                                </span>
                              </div>
                              <div class="bar-track">
                                <div class="bar-fill mid" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Quick review list of latest 4 mistakes */}
                    <div class="recent-mistake-list">
                      <div class="kv-label" style={{ marginBottom: '4px' }}>
                        点击翻看最近错单备注：
                      </div>
                      {recentErrors.wrong.slice(0, 4).map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          class="mistake-row-btn"
                          onClick={() => onSelectJournalEntry(e)}
                        >
                          <span class="mono text-muted" style={{ fontSize: '10.5px' }}>
                            {e.stepDate}
                          </span>
                          <b class="text-bright">{e.name ?? e.code}</b>
                          <span class={`badge ${actionBadgeClass(e.action)}`}>
                            {ACTION_LABELS[e.action]}
                          </span>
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
                          <span class="mistake-note text-muted">
                            {e.note ? e.note.replace(/\n+/g, ' · ') : '（无备注）'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Don'ts Card (verbatim from docs/guide/training.md) */}
            <aside class="stat-card training-donts-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '8px' }}>
                <AlertTriangle size={15} strokeWidth={1.9} class="text-warn" />
                <h4 style={{ margin: 0 }}>{doc.donts.heading}</h4>
              </div>
              <div
                class="training-md training-md-compact"
                dangerouslySetInnerHTML={{ __html: doc.donts.html }}
              />
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
