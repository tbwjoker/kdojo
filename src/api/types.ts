export type ThemeMode = 'dark' | 'light';
export type UpColorMode = 'red' | 'green';
export type BoardType = 'main' | 'chinext' | 'star' | 'bse';
export type BarPeriod = '1m' | '5m' | '15m' | '30m' | '60m' | '1d' | '1w' | '1M';
/** Chart UI period includes 'time' (日内分时) backed by 1m bars */
export type ChartPeriod = 'time' | BarPeriod;
export type AdjustMode = 'qfq' | 'hfq' | 'none';
export type QuizMode = 'daily' | 'minute';
export type DailyQuizPool = 'all' | 'limitup' | 'broken' | 'first_board' | 'board2plus';
export type MinuteQuizPool = 'all' | 'surge5' | 'relay' | 'relay_surge';
export type QuizPool = DailyQuizPool | MinuteQuizPool;
export type StatVerdict = 'insufficient' | 'better' | 'worse' | 'unclear';
export type JournalMode = 'daily' | 'minute' | 'free' | 'news';
export type JournalAction = 'buy' | 'sell' | 'hold' | 'flat';
export type SentimentPhase = 'ice' | 'repair' | 'climax' | 'ebb';

export type SentimentForecast = 'up' | 'down';

export type SentimentQuizInput = {
  phase: SentimentPhase;
  forecast: SentimentForecast;
  note: string;
} & ({ date: string; quizId?: never } | { quizId: string; date?: never });

export interface SentimentQuizOutcome {
  horizon: 5;
  l0: number;
  l5: number;
  actual: SentimentForecast;
  correct: boolean;
  premium5: number | null;
  maxBoard5: number;
  limitDown5: number;
  rule: string;
}

export interface SentimentQuizRecord {
  id: number;
  date: string;
  phase: SentimentPhase;
  forecast: SentimentForecast;
  note: string;
  createdAt: string;
  outcome: SentimentQuizOutcome | null;
}

export interface SentimentQuizAdded extends SentimentQuizRecord {
  reveal?: { windowData: SentimentDay[]; anchorIndex: number };
}

export interface SentimentQuizQuestion {
  quizId: string;
  history: Pick<SentimentDay, 'nLimitUp' | 'brokenRate' | 'maxBoard' | 'ydayLimitupRet'>[];
}

export interface SentimentQuizMetrics {
  evaluated: number;
  correct: number;
  accuracy: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  baselineUp: number | null;
  baselineDown: number | null;
  baseline: number | null;
  edge: number | null;
  verdict: StatVerdict;
}

export interface SentimentQuizStats extends SentimentQuizMetrics {
  total: number;
  byPhase: {
    phase: SentimentPhase;
    count: number;
    evaluated: number;
    upRate: number | null;
    avgL5vsL0Pct: number | null;
    avgPremium5: number | null;
    forecastAccuracy: number | null;
  }[];
  byForecast: Record<SentimentForecast, SentimentQuizMetrics & { count: number }>;
}
export type StockRole = 'leader' | 'follower' | 'laggard' | 'unknown';
export type OverviewBucket = 'week' | 'month';
export type NewsQuizKind = 'surge' | 'plunge' | 'any';

export interface CoachSettings {
  enabled: boolean;
  baseUrl: string;
  model: string;
}

export interface Settings {
  dataDir: string | null;
  theme: ThemeMode;
  upColor: UpColorMode;
  coach: CoachSettings;
}

export interface SettingsPatch {
  dataDir?: string | null;
  theme?: ThemeMode;
  upColor?: 'red';
  coach?: Partial<CoachSettings>;
}

export interface MetaExtras {
  themes: { start: string; end: string } | null;
  news: { days: number; start: string; end: string } | null;
  error?: string;
}

export interface MetaInfo {
  dataDir: string;
  dailyRange: [string, string];
  minuteRange: [string, string] | null;
  symbolCount: number;
  extras: MetaExtras;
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

export interface StockPlate {
  name: string;
  reason?: string;
}

export interface LadderStock {
  code: string;
  name: string;
  board: number;
  isLimitUp: boolean;
  broken: boolean;
  pctChg: number | null;
  amount: number | null;
  turnover: number | null;
  circMv: number | null;
  plates?: StockPlate[];
  reason?: string;
}

export interface ThemeLeader {
  code: string;
  name: string;
  board: number;
  firstLimitTime: string | null;
}

export interface ThemeItem {
  plate: string;
  count: number;
  maxBoard: number;
  leaders: ThemeLeader[];
  reason?: string;
}

export interface NewsQuizItem {
  id: string;
  time: string; // YYYY-MM-DD HH:MM:SS
  title: string;
  content: string;
}

export interface NewsItem extends NewsQuizItem {
  level: string;
}

export interface NewsQuiz {
  quizId: string;
  date: string;
  code: string;
  name: string;
  items: NewsQuizItem[];
}

export interface NewsQuizAnswerInput {
  quizId: string;
  picks: string[];
  direction: 'up' | 'down';
  strength: 1 | 2 | 3;
  note?: string;
}

export interface NewsMinuteMarker {
  id: string;
  time: string; // HH:MM or YYYY-MM-DD HH:MM:SS
  t: number;
}

export interface NewsQuizAnswerResult {
  correctIds: string[];
  pickedCorrect: string[];
  falsePicks: string[];
  directionCorrect: boolean;
  actualPct: number;
  reason?: string;
  plates?: StockPlate[];
  minute?: {
    bars: Bar[];
    markers: NewsMinuteMarker[];
  };
  journalId: number;
}

export interface NewsQuizRecentPoint {
  id: number;
  quizId?: string;
  date: string;
  code: string;
  name?: string;
  hit: boolean;
  precision: number;
  directionCorrect: boolean;
  createdAt: string;
}

export interface NewsStats {
  quizzes: number;
  hitRate: number;
  precision: number;
  directionAccuracy: number;
  recent: NewsQuizRecentPoint[];
}

export interface QuizInfo {
  quizId: string;
  mode: QuizMode;
  code: string;
  date: string;
  startTime?: string | null;
}

export interface PoolBaseline {
  samples: number;
  upRate: number | null;
  baseline: number | null;
}

export interface JournalEntryInput {
  quizId?: string | null;
  mode: JournalMode;
  code: string;
  date: string;
  stepDate: string;
  stepTime?: string | null;
  action: JournalAction;
  confidence: number; // 1..5
  note: string;
  pool?: QuizPool;
  tags?: string[];
  sentimentPhase?: SentimentPhase;
  role?: StockRole;
}

export interface JournalOutcome {
  available: boolean;
  fillable?: boolean | null;
  limitUnknown?: boolean;
  entryRule?: 'close' | 'deferred_open' | 'next_minute_open' | 'unfilled' | null;
  entryDate?: string | null;
  exitDate?: string | null;
  exitPrice?: number | null;
  nextDate: string | null;
  entryPrice: number | null;
  executionTime: string | null;
  nextOpen: number | null;
  nextClose: number | null;
  nextOpenRet: number | null; // %
  nextCloseRet: number | null; // %
  correct: boolean | null;
  legacyCorrect?: boolean | null;
  scoring?: string | null;
  thresholdPct?: number | null;
  signedRet?: number | null; // %
}

export interface JournalEntry extends JournalEntryInput {
  id: number;
  createdAt: string;
  name?: string;
  sentimentSnapshot: SentimentDay | null;
  outcome: JournalOutcome | null;
  picks?: string[];
  correctIds?: string[];
  actualPct?: number;
  directionCorrect?: boolean;
}

export interface StatBucket {
  count: number;
  unfilled?: number;
  evaluated: number;
  correct: number;
  accuracy: number | null; // 0..1 (null when evaluated === 0)
  ciLow?: number | null; // 0..1 (95% Wilson CI lower bound)
  ciHigh?: number | null; // 0..1 (95% Wilson CI upper bound)
  baselineBull?: number | null; // 0..1 (always-bullish accuracy)
  baselineBear?: number | null; // 0..1 (1 - baselineBull)
  baseline?: number | null; // 0..1 (max(baselineBull, baselineBear))
  edge?: number | null; // -1..1 (accuracy - baseline)
  verdict?: StatVerdict | null;
  avgSignedRet?: number | null; // %
  avgBullRet?: number | null; // % (net of 0.2% cost)
}

export interface CalibrationBucket extends StatBucket {
  confidence: number; // 1..5
}

export interface StatsAssessment {
  comprehensive: StatBucket;
  special: StatBucket;
}

export interface JournalStatsParams {
  mode?: JournalMode;
  pool?: QuizPool;
  since?: string;
}

export interface JournalStats {
  total: StatBucket;
  byScoring?: Record<string, StatBucket>;
  assessment?: StatsAssessment;
  byMode: Record<string, StatBucket>;
  byAction: Record<string, StatBucket>;
  bySentiment: Record<string, StatBucket>;
  byConfidence: Record<string, StatBucket>;
  calibration: CalibrationBucket[];
  byPool?: Record<string, StatBucket>;
  byPhase?: Record<string, StatBucket>;
  byRole?: Record<string, StatBucket>;
  byMonth?: Record<string, StatBucket>;
}

export interface MistakeReview {
  stage: number; // 0..4
  dueDate: string; // YYYY-MM-DD
  lastReviewedAt: string | null;
}

export interface MistakeEntry extends JournalEntry {
  review: MistakeReview;
}

export interface CoachReviewResult {
  markdown: string;
}

export interface CoachHistoryItem {
  key: string;
  entryIds: number[];
  markdown: string;
  createdAt: string;
  model: string;
}

export interface PhaseCheckin {
  date: string;
  phase: SentimentPhase;
  note: string;
  createdAt: string;
}

export interface SentimentOverviewBucket {
  start: string;
  end: string;
  nLimitUpAvg: number;
  nLimitDownAvg: number;
  brokenRateAvg: number | null;
  maxBoardMax: number;
  ydayLimitupRetAvg: number | null;
}

export interface Stage2Checklist {
  replayLeader1?: boolean;
  replayLeader2?: boolean;
  replayLeader3?: boolean;
  markLeader5Days?: boolean;
  replayedCodes?: string[];
}

export interface Stage4Discipline {
  positionLimit?: boolean;
  stopLossRule?: boolean;
  onlyAdvantageSetup?: boolean;
  simMonthDone?: boolean;
  simStartDate?: string;
}

export interface TrainingData {
  activeStage?: 1 | 2 | 3 | 4;
  stage2?: Stage2Checklist;
  stage4?: Stage4Discipline;
  [key: string]: unknown;
}

export interface MarketEvent {
  date: string;
  title: string;
  tag: 'crash' | 'rally' | 'rebound' | 'pivot';
  summary: string;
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
