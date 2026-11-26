import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { mockApi } from './mock';
import type {
  AdjustMode,
  BarPeriod,
  BarsResponse,
  CoachHistoryItem,
  CoachReviewResult,
  DayInfo,
  JournalEntry,
  JournalEntryInput,
  JournalOutcome,
  JournalStats,
  JournalStatsParams,
  LadderStock,
  MetaInfo,
  MistakeEntry,
  MistakeReview,
  NewsItem,
  NewsQuiz,
  NewsQuizAnswerInput,
  NewsQuizAnswerResult,
  NewsQuizKind,
  NewsStats,
  OverviewBucket,
  PhaseCheckin,
  PoolBaseline,
  QuizInfo,
  QuizMode,
  QuizPool,
  SavedDrawing,
  SentimentDay,
  SentimentOverviewBucket,
  SentimentPhase,
  SentimentQuizAdded,
  SentimentQuizInput,
  SentimentQuizQuestion,
  SentimentQuizRecord,
  SentimentQuizStats,
  Settings,
  SettingsPatch,
  SymbolItem,
  ThemeItem,
  TrainingData,
  WatchlistItem,
} from './types';

function compactArgs(obj?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== '') {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function isTauriEnv(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    const msg = typeof err === 'string' ? err : err instanceof Error ? err.message : String(err);
    throw new Error(msg);
  }
}

export const backend = {
  isMockMode(): boolean {
    return !isTauriEnv();
  },

  async pickDataDirectory(): Promise<string | null> {
    if (!isTauriEnv()) {
      return '/mock/kdojo-store';
    }
    const selected = await openDialog({
      directory: true,
      multiple: false,
      title: '选择本地行情数据目录 (store)',
    });
    if (typeof selected === 'string') return selected;
    return null;
  },

  getSettings(): Promise<Settings> {
    if (!isTauriEnv()) return mockApi.getSettings();
    return tauriInvoke<Settings>('get_settings');
  },

  setSettings(patch: SettingsPatch): Promise<Settings> {
    const safePatch: SettingsPatch = {};
    if (patch.dataDir !== undefined) safePatch.dataDir = patch.dataDir;
    if (patch.theme !== undefined) safePatch.theme = patch.theme;
    if (patch.upColor !== undefined) safePatch.upColor = patch.upColor;
    if (patch.coach !== undefined) {
      safePatch.coach = {};
      if (patch.coach.enabled !== undefined) safePatch.coach.enabled = patch.coach.enabled;
      if (patch.coach.baseUrl !== undefined) safePatch.coach.baseUrl = patch.coach.baseUrl;
      if (patch.coach.model !== undefined) safePatch.coach.model = patch.coach.model;
    }
    if (!isTauriEnv()) return mockApi.setSettings(safePatch);
    return tauriInvoke<Settings>('set_settings', { patch: safePatch });
  },

  getMeta(): Promise<MetaInfo> {
    if (!isTauriEnv()) return mockApi.getMeta();
    return tauriInvoke<MetaInfo>('get_meta');
  },

  searchSymbols(query: string, limit = 30): Promise<SymbolItem[]> {
    if (!isTauriEnv()) return mockApi.searchSymbols(query, limit);
    return tauriInvoke<SymbolItem[]>('search_symbols', { query, limit });
  },

  getBars(params: {
    code: string;
    period: BarPeriod;
    end?: string;
    limit?: number;
    adjust?: AdjustMode;
  }): Promise<BarsResponse> {
    if (!isTauriEnv()) return mockApi.getBars(params);
    return tauriInvoke<BarsResponse>('get_bars', params);
  },

  getDayInfo(code: string, date: string): Promise<DayInfo> {
    if (!isTauriEnv()) return mockApi.getDayInfo(code, date);
    return tauriInvoke<DayInfo>('get_day_info', { code, date });
  },

  getSentiment(start: string, end: string): Promise<SentimentDay[]> {
    if (!isTauriEnv()) return mockApi.getSentiment(start, end);
    return tauriInvoke<SentimentDay[]>('get_sentiment', { start, end });
  },

  sentimentQuizRandom(): Promise<SentimentQuizQuestion> {
    if (!isTauriEnv()) return mockApi.sentimentQuizRandom();
    return tauriInvoke<SentimentQuizQuestion>('sentiment_quiz_random');
  },

  sentimentQuizAdd(input: SentimentQuizInput): Promise<SentimentQuizAdded> {
    if (!isTauriEnv()) return mockApi.sentimentQuizAdd(input);
    return tauriInvoke<SentimentQuizAdded>('sentiment_quiz_add', input);
  },

  sentimentQuizList(limit?: number): Promise<SentimentQuizRecord[]> {
    if (!isTauriEnv()) return mockApi.sentimentQuizList(limit);
    return tauriInvoke<SentimentQuizRecord[]>('sentiment_quiz_list', compactArgs({ limit }));
  },

  sentimentQuizStats(): Promise<SentimentQuizStats> {
    if (!isTauriEnv()) return mockApi.sentimentQuizStats();
    return tauriInvoke<SentimentQuizStats>('sentiment_quiz_stats');
  },

  getSentimentOverview(bucket: OverviewBucket): Promise<SentimentOverviewBucket[]> {
    if (!isTauriEnv()) return mockApi.getSentimentOverview(bucket);
    return tauriInvoke<SentimentOverviewBucket[]>('get_sentiment_overview', { bucket });
  },

  getLadder(date: string, revealReasons?: boolean, asOf?: string): Promise<LadderStock[]> {
    if (!isTauriEnv()) return mockApi.getLadder(date, revealReasons, asOf);
    return tauriInvoke<LadderStock[]>('get_ladder', compactArgs({ date, revealReasons, asOf }));
  },

  getThemes(date: string, asOf?: string): Promise<ThemeItem[]> {
    if (!isTauriEnv()) return mockApi.getThemes(date, asOf);
    return tauriInvoke<ThemeItem[]>('get_themes', compactArgs({ date, asOf }));
  },

  getNews(params: {
    start: string;
    end: string;
    limit?: number;
    query?: string;
  }): Promise<NewsItem[]> {
    if (!isTauriEnv()) return mockApi.getNews(params);
    return tauriInvoke<NewsItem[]>(
      'get_news',
      compactArgs(params as Record<string, unknown>)
    );
  },

  newsQuizRandom(kind?: NewsQuizKind): Promise<NewsQuiz> {
    if (!isTauriEnv()) return mockApi.newsQuizRandom(kind);
    return tauriInvoke<NewsQuiz>(
      'news_quiz_random',
      compactArgs(kind ? { kind } : undefined)
    );
  },

  newsQuizAnswer(params: NewsQuizAnswerInput): Promise<NewsQuizAnswerResult> {
    if (!isTauriEnv()) return mockApi.newsQuizAnswer(params);
    return tauriInvoke<NewsQuizAnswerResult>('news_quiz_answer', {
      quizId: params.quizId,
      picks: params.picks,
      direction: params.direction,
      strength: params.strength,
      note: params.note,
    });
  },

  newsStats(): Promise<NewsStats> {
    if (!isTauriEnv()) return mockApi.newsStats();
    return tauriInvoke<NewsStats>('news_stats');
  },

  mistakesList(due?: boolean): Promise<MistakeEntry[]> {
    if (!isTauriEnv()) return mockApi.mistakesList(due);
    return tauriInvoke<MistakeEntry[]>(
      'mistakes_list',
      due === undefined ? undefined : { due }
    );
  },

  mistakeReview(id: number, correct: boolean): Promise<MistakeReview> {
    if (!isTauriEnv()) return mockApi.mistakeReview(id, correct);
    return tauriInvoke<MistakeReview>('mistake_review', { id, correct });
  },

  coachSetKey(key: string): Promise<{ ok: boolean; saved: boolean }> {
    if (!isTauriEnv()) return mockApi.coachSetKey(key);
    return tauriInvoke<{ ok: boolean; saved: boolean }>('coach_set_key', { key });
  },

  coachHasKey(): Promise<boolean> {
    if (!isTauriEnv()) return mockApi.coachHasKey();
    return tauriInvoke<boolean>('coach_has_key');
  },

  coachReview(entryIds: number[], refresh?: boolean): Promise<CoachReviewResult> {
    if (!isTauriEnv()) return mockApi.coachReview(entryIds, refresh);
    return tauriInvoke<CoachReviewResult>('coach_review', compactArgs({ entryIds, refresh }));
  },

  coachHistory(limit?: number): Promise<CoachHistoryItem[]> {
    if (!isTauriEnv()) return mockApi.coachHistory(limit);
    return tauriInvoke<CoachHistoryItem[]>('coach_history', compactArgs({ limit }));
  },

  getTradingDays(start: string, end: string): Promise<string[]> {
    if (!isTauriEnv()) return mockApi.getTradingDays(start, end);
    return tauriInvoke<string[]>('get_trading_days', { start, end });
  },

  randomQuiz(params: {
    mode: QuizMode;
    pool: QuizPool;
    start?: string;
    end?: string;
  }): Promise<QuizInfo> {
    if (!isTauriEnv()) return mockApi.randomQuiz(params);
    return tauriInvoke<QuizInfo>('random_quiz', params);
  },

  poolBaseline(mode: QuizMode, pool: QuizPool): Promise<PoolBaseline> {
    if (!isTauriEnv()) return mockApi.poolBaseline(mode, pool);
    return tauriInvoke<PoolBaseline>('pool_baseline', { mode, pool });
  },

  journalAdd(entry: JournalEntryInput): Promise<{ id: number }> {
    if (!isTauriEnv()) return mockApi.journalAdd(entry);
    return tauriInvoke<{ id: number }>('journal_add', { entry });
  },

  journalList(limit = 200): Promise<JournalEntry[]> {
    if (!isTauriEnv()) return mockApi.journalList(limit);
    return tauriInvoke<JournalEntry[]>('journal_list', { limit });
  },

  journalOutcome(id: number): Promise<JournalOutcome> {
    if (!isTauriEnv()) return mockApi.journalOutcome(id);
    return tauriInvoke<JournalOutcome>('journal_outcome', { id });
  },

  journalStats(params?: JournalStatsParams): Promise<JournalStats> {
    if (!isTauriEnv()) return mockApi.journalStats(params);
    return tauriInvoke<JournalStats>(
      'journal_stats',
      compactArgs(params as Record<string, unknown> | undefined)
    );
  },

  async trainingGet(): Promise<TrainingData> {
    if (!isTauriEnv()) return mockApi.trainingGet();
    const res = await tauriInvoke<unknown>('training_get');
    return res && typeof res === 'object' && !Array.isArray(res) ? (res as TrainingData) : {};
  },

  trainingSet(data: TrainingData): Promise<{ ok?: boolean }> {
    if (!isTauriEnv()) return mockApi.trainingSet(data);
    return tauriInvoke<{ ok?: boolean }>('training_set', { data });
  },

  phaseCheckin(params: {
    date: string;
    phase: SentimentPhase;
    note: string;
  }): Promise<{ ok: boolean }> {
    if (!isTauriEnv()) return mockApi.phaseCheckin(params);
    return tauriInvoke<{ ok: boolean }>('phase_checkin', params);
  },

  phaseCheckins(params?: { start?: string; end?: string }): Promise<PhaseCheckin[]> {
    if (!isTauriEnv()) return mockApi.phaseCheckins(params);
    return tauriInvoke<PhaseCheckin[]>(
      'phase_checkins',
      compactArgs(params as Record<string, unknown> | undefined)
    );
  },

  journalDelete(id: number): Promise<{ ok: boolean }> {
    if (!isTauriEnv()) return mockApi.journalDelete(id);
    return tauriInvoke<{ ok: boolean }>('journal_delete', { id });
  },

  watchlistGet(): Promise<WatchlistItem[]> {
    if (!isTauriEnv()) return mockApi.watchlistGet();
    return tauriInvoke<WatchlistItem[]>('watchlist_get');
  },

  watchlistSet(codes: string[]): Promise<WatchlistItem[]> {
    if (!isTauriEnv()) return mockApi.watchlistSet(codes);
    return tauriInvoke<WatchlistItem[]>('watchlist_set', { codes });
  },

  async drawingsGet(code: string): Promise<SavedDrawing[]> {
    if (!isTauriEnv()) return mockApi.drawingsGet(code);
    const data = await tauriInvoke<unknown>('drawings_get', { code });
    return Array.isArray(data) ? (data as SavedDrawing[]) : [];
  },

  async drawingsSave(code: string, data: SavedDrawing[]): Promise<void> {
    if (!isTauriEnv()) {
      await mockApi.drawingsSave(code, data);
      return;
    }
    await tauriInvoke<unknown>('drawings_save', { code, data });
  },
};
