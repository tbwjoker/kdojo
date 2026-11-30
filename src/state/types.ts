import type { CandleType } from 'klinecharts';
import type {
  AdjustMode,
  Bar,
  ChartPeriod,
  JournalAction,
  JournalOutcome,
  MistakeReview,
  QuizMode,
  QuizPool,
  SentimentPhase,
  StockRole,
} from '../api/types';

export type AppView = 'chart' | 'sentiment' | 'training' | 'stats' | 'guide';
export type LayoutMode = '1' | '2' | '4';
export type RightTab = 'watchlist' | 'info' | 'sentiment' | 'ladder' | 'news';
export type BottomTab = 'journal' | 'stats';

export type DrawingToolId =
  | 'cursor'
  | 'straightLine'
  | 'rayLine'
  | 'segment'
  | 'horizontalStraightLine'
  | 'horizontalRayLine'
  | 'priceLine'
  | 'priceChannelLine'
  | 'fibonacciLine'
  | 'priceRangeRect'
  | 'textAnnotation';

export interface ActiveIndicator {
  name: string;
  isMain: boolean;
  calcParams: number[];
  paneId?: string;
}

export interface ChartPaneConfig {
  id: string;
  code: string;
  name: string;
  period: ChartPeriod;
  adjust: AdjustMode;
  candleType: CandleType;
  showLimitUpMark: boolean;
  mainIndicators: ActiveIndicator[];
  subIndicators: ActiveIndicator[];
}

export interface SimTradeMark {
  id: string;
  action: 'buy' | 'sell';
  timestamp: number;
  date: string;
  time?: string;
  price: number;
  shares: number;
}

export interface PendingSimOrder {
  action: 'buy' | 'sell';
  shares: number;
  placedDate: string;
  placedTime?: string;
  note: string;
  confidence: number;
}

export interface PositionLot {
  shares: number;
  buyDate: string; // For A-share T+1 rule: sellable only when cursorDate > buyDate
  costPrice: number;
}

export interface SimAccountState {
  initialCash: number;
  cash: number;
  lots: PositionLot[];
  realizedPnl: number;
  pendingOrder: PendingSimOrder | null;
  trades: SimTradeMark[];
  lotSize: number; // default 100 股 (1手)
}

export interface ReplaySession {
  phase: 'picking' | 'active';
  code: string;
  name: string;
  period: ChartPeriod;
  /** End string passed to get_bars: YYYY-MM-DD or YYYY-MM-DD HH:MM */
  cursorEnd: string;
  cursorDate: string;
  cursorTime?: string;
  cursorMs: number;
  lastClose: number;
  playing: boolean;
  speed: 0.5 | 1 | 2 | 5 | 10;
  /** Preloaded timestamps or trading days strictly handled by engine (never passed to chart!) */
  timeline: Array<{ ms: number; end: string; date: string; time?: string; open: number; close: number }>;
  timelineIdx: number;
  account: SimAccountState;
}

export interface BlindStepRecord extends Pick<JournalOutcome, 'entryRule' | 'fillable' | 'exitDate'> {
  step: number;
  date: string;
  time?: string;
  action: JournalAction | 'skip';
  confidence: number;
  note: string;
  sentimentPhase?: SentimentPhase;
  role?: StockRole;
  nextOpenRet: number | null;
  nextCloseRet: number | null;
  signedRet?: number | null;
  thresholdPct?: number | null;
  legacyCorrect?: boolean | null;
  scoring?: string | null;
  correct: boolean | null;
  journalId?: number;
}

export interface BlindSession {
  quizId: string;
  mode: QuizMode;
  pool: QuizPool;
  startTime?: string;
  tags?: string[];
  code: string;
  name: string;
  anchorDate: string;
  period: ChartPeriod;
  cursorDate: string;
  cursorTime?: string;
  cursorEnd: string;
  cursorMs: number;
  lastClose: number;
  /** Intraday forming daily bar aggregated strictly from 1m bars <= cursorTime (minute mode only) */
  formingBar?: Bar | null;
  stepIdx: number;
  maxSteps: number;
  playing: boolean;
  speed: 0.5 | 1 | 2 | 5 | 10;
  revealed: boolean;
  /** Timeline strictly kept inside replay engine, never rendered ahead of stepIdx */
  timeline: Array<{ ms: number; end: string; date: string; time?: string; open: number; close: number }>;
  records: BlindStepRecord[];
  account: SimAccountState;
  showDailyContext?: boolean; // For minute blind test: optional daily context with today's forming bar
  hideThemes?: boolean; // Advanced mode: hide plates.name during blind test
  mistakeReview?: {
    entryId: number;
    stage: number;
    originalAction: JournalAction;
    originalNote: string;
    originalStepDate: string;
    done?: boolean;
    result?: {
      correct: boolean;
      review: MistakeReview;
    };
  };
}

export interface ToastMessage {
  id: number;
  type: 'info' | 'success' | 'error' | 'warn';
  text: string;
}
