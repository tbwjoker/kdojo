import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { mockApi } from './mock';
import type {
  AdjustMode,
  BarPeriod,
  BarsResponse,
  DayInfo,
  JournalEntry,
  JournalEntryInput,
  JournalOutcome,
  JournalStats,
  LadderStock,
  MetaInfo,
  QuizInfo,
  QuizMode,
  QuizPool,
  SavedDrawing,
  SentimentDay,
  Settings,
  SettingsPatch,
  SymbolItem,
  WatchlistItem,
} from './types';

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
    if (!isTauriEnv()) return mockApi.setSettings(patch);
    return tauriInvoke<Settings>('set_settings', { patch });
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

  getLadder(date: string): Promise<LadderStock[]> {
    if (!isTauriEnv()) return mockApi.getLadder(date);
    return tauriInvoke<LadderStock[]>('get_ladder', { date });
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

  journalStats(): Promise<JournalStats> {
    if (!isTauriEnv()) return mockApi.journalStats();
    return tauriInvoke<JournalStats>('journal_stats');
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
