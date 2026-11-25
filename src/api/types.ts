export type ThemeMode = 'dark' | 'light';
export type UpColorMode = 'red' | 'green';
export type BoardType = 'main' | 'chinext' | 'star' | 'bse';
export type BarPeriod = '1m' | '5m' | '15m' | '30m' | '60m' | '1d' | '1w' | '1M';
/** Chart UI period includes 'time' (日内分时) backed by 1m bars */
export type ChartPeriod = 'time' | BarPeriod;
export type AdjustMode = 'qfq' | 'hfq' | 'none';
export type QuizMode = 'daily' | 'minute';
export type QuizPool = 'all' | 'limitup' | 'broken' | 'first_board' | 'board2plus';
export type JournalMode = 'daily' | 'minute' | 'free';
export type JournalAction = 'buy' | 'sell' | 'hold' | 'flat';

export interface Settings {
  dataDir: string | null;
  theme: ThemeMode;
  upColor: UpColorMode;
}

export interface SettingsPatch {
  dataDir?: string | null;
  theme?: ThemeMode;
  upColor?: UpColorMode;
}

export interface MetaInfo {
  dataDir: string;
  dailyRange: [string, string];
  minuteRange: [string, string] | null;
  symbolCount: number;
}

export interface SymbolItem {
  code: string;
  name: string;
  board: BoardType;
}

export interface Bar {
  t: number; // ms timestamp (Asia/Shanghai local time converted to UTC ms)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number; // 股 (手 * 100)
  amount: number; // 元
  turnover?: number; // %
  preClose?: number;
  limitUp?: number;
  limitDown?: number;
  isLimitUp?: boolean;
  board?: number;
}

export interface BarsResponse {
  code: string;
  name: string;
  period: BarPeriod;
  adjust: AdjustMode;
  bars: Bar[];
  hasMore: boolean;
}

export interface DayInfo {
  date: string;
  preClose: number;
  limitUp: number;
  limitDown: number;
  isLimitUp: boolean;
  touchedUp: boolean;
  broken: boolean;
  board: number;
  isSt: boolean;
  pctChg: number;
  turnover: number;
  turnoverFree: number;
  volumeRatio: number;
  pe: number | null;
  peTtm: number | null;
  pb: number | null;
  totalMv: number; // 元
  circMv: number; // 元
}

export interface SentimentDay {
  date: string;
  nStocks: number;
  nUp: number;
  nDown: number;
  nLimitUp: number;
  nLimitDown: number;
  nBroken: number;
  brokenRate: number; // 0..1
  maxBoard: number;
  boardLadder: Record<string, number>;
  ydayLimitupRet: number; // %
  ydayBoardRet: number; // %
  totalAmount: number; // 元
}

export interface LadderStock {
  code: string;
  name: string;
  board: number;
  isLimitUp: boolean;
  broken: boolean;
  pctChg: number;
  amount: number; // 元
  turnover: number; // %
  circMv: number; // 元
}

export interface QuizInfo {
  quizId: string;
  mode: QuizMode;
  code: string;
  date: string;
}

export interface JournalEntryInput {
  quizId?: string;
  mode: JournalMode;
  code: string;
  date: string;
  stepDate: string;
  stepTime?: string;
  action: JournalAction;
  confidence: number; // 1..5
  note: string;
}

export interface JournalOutcome {
  available: boolean;
  nextDate: string | null;
  entryPrice: number | null;
  executionTime: string | null;
  nextOpen: number | null;
  nextClose: number | null;
  nextOpenRet: number | null; // %
  nextCloseRet: number | null; // %
  correct: boolean | null;
}

export interface JournalEntry extends JournalEntryInput {
  id: number;
  createdAt: string;
  name?: string;
  sentimentSnapshot: SentimentDay | null;
  outcome: JournalOutcome | null;
}

export interface StatBucket {
  count: number;
  evaluated: number;
  correct: number;
  accuracy: number; // 0..1
}

export interface JournalStats {
  total: StatBucket;
  byMode: Record<string, StatBucket>;
  byAction: Record<string, StatBucket>;
  bySentiment: Record<string, StatBucket>;
}

export interface WatchlistItem {
  code: string;
  name: string;
  lastClose: number;
  pctChg: number;
  date: string;
}

export interface SavedDrawing {
  name: string;
  groupId?: string;
  paneId?: string;
  lock?: boolean;
  visible?: boolean;
  mode?: 'normal' | 'weak_magnet' | 'strong_magnet';
  points: Array<{ timestamp?: number; value?: number; dataIndex?: number }>;
  extendData?: unknown;
  styles?: Record<string, unknown> | null;
}
