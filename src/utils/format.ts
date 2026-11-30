import type {
  AdjustMode,
  BarPeriod,
  BoardType,
  ChartPeriod,
  DailyQuizPool,
  JournalAction,
  JournalMode,
  MinuteQuizPool,
  QuizPool,
  SentimentPhase,
  StatVerdict,
  StockRole,
} from '../api/types';

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Convert YYYY-MM-DD and optional HH:MM (Asia/Shanghai) into UTC ms timestamp */
export function shanghaiToMs(dateStr: string, timeStr = '15:00'): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0) - SHANGHAI_OFFSET_MS;
}

/** Convert UTC ms timestamp to Asia/Shanghai YYYY-MM-DD */
export function msToShanghaiDate(ms: number): string {
  const d = new Date(ms + SHANGHAI_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Convert UTC ms timestamp to Asia/Shanghai HH:MM */
export function msToShanghaiTime(ms: number): string {
  const d = new Date(ms + SHANGHAI_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Convert UTC ms timestamp to Asia/Shanghai YYYY-MM-DD HH:MM */
export function msToShanghaiDateTime(ms: number): string {
  return `${msToShanghaiDate(ms)} ${msToShanghaiTime(ms)}`;
}

/** Parse 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM' (Asia/Shanghai) to ms */
export function parseEndParamToMs(end: string): number {
  const trimmed = end.trim();
  if (trimmed.includes(' ')) {
    const [d, t] = trimmed.split(/\s+/);
    return shanghaiToMs(d, t);
  }
  return shanghaiToMs(trimmed, '23:59');
}

/** Shift ISO calendar date YYYY-MM-DD by deltaDays */
export function shiftCalendarDays(isoDate: string, deltaDays: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/** Build `end` string strictly before the earliest bar timestamp for pagination */
export function computePrevEndParam(earliestMs: number, period: BarPeriod): string {
  if (period === '1d' || period === '1w' || period === '1M') {
    return shiftCalendarDays(msToShanghaiDate(earliestMs), -1);
  }
  return msToShanghaiDateTime(earliestMs - 60_000);
}

export function isIntradayPeriod(period: ChartPeriod): boolean {
  return (
    period === 'time' ||
    period === '1m' ||
    period === '5m' ||
    period === '15m' ||
    period === '30m' ||
    period === '60m'
  );
}

export function chartPeriodToBackend(period: ChartPeriod): BarPeriod {
  return period === 'time' ? '1m' : period;
}

export function formatPrice(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  return val.toFixed(digits);
}

export function formatPct(val: number | null | undefined, showPlus = true): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  const sign = showPlus && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

export function normalizeRateRatio(val: number | null | undefined): number {
  if (val === null || val === undefined || Number.isNaN(val)) return 0;
  return val > 1 ? val / 100 : val;
}

export function formatRatePct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  return `${(normalizeRateRatio(val) * 100).toFixed(1)}%`;
}

/** Format amount in 元 (handles 亿元/万亿/万) */
export function formatAmount(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  const abs = Math.abs(val);
  if (abs >= 1e12) return `${(val / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${(val / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(val / 1e4).toFixed(1)}万`;
  return `${val.toFixed(0)}元`;
}

/** Format market total amount in 亿 (input is 元 per SPEC, defensive fallback if already 亿) */
export function formatMarketAmountYi(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  const yi = Math.abs(val) >= 1e6 ? val / 1e8 : val;
  if (yi >= 10000) return `${(yi / 10000).toFixed(2)}万亿`;
  return `${Math.round(yi)}亿`;
}

/** Format market cap in 元 to 亿 */
export function formatMv(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  if (Math.abs(val) >= 1e6) return `${(val / 1e8).toFixed(1)}亿`;
  return `${val.toFixed(1)}亿`;
}

/** Format volume in 股 -> 手 / 万手 / 亿股 */
export function formatVolumeShares(shares: number | null | undefined): string {
  if (shares === null || shares === undefined || Number.isNaN(shares)) return '--';
  const hands = shares / 100;
  if (hands >= 1e8) return `${(hands / 1e8).toFixed(2)}亿手`;
  if (hands >= 1e4) return `${(hands / 1e4).toFixed(1)}万手`;
  return `${Math.round(hands)}手`;
}

export function pctColorClass(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val) || Math.abs(val) < 1e-6) {
    return 'text-flat';
  }
  return val > 0 ? 'text-up' : 'text-down';
}

export function parseBoardLadder(
  raw: Record<string, number> | string | null | undefined
): Array<[number, number]> {
  if (!raw) return [];
  let obj: Record<string, number>;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw) as Record<string, number>;
    } catch {
      return [];
    }
  } else {
    obj = raw;
  }
  return Object.entries(obj)
    .map(([k, v]) => [Number(k), Number(v)] as [number, number])
    .filter(([k, v]) => !Number.isNaN(k) && v > 0)
    .sort((a, b) => b[0] - a[0]);
}

export const PERIOD_ITEMS: Array<{ key: ChartPeriod; label: string; short: string }> = [
  { key: 'time', label: '分时', short: '分时' },
  { key: '1m', label: '1分', short: '1m' },
  { key: '5m', label: '5分', short: '5m' },
  { key: '15m', label: '15分', short: '15m' },
  { key: '30m', label: '30分', short: '30m' },
  { key: '60m', label: '60分', short: '60m' },
  { key: '1d', label: '日线', short: '日' },
  { key: '1w', label: '周线', short: '周' },
  { key: '1M', label: '月线', short: '月' },
];

export const ADJUST_LABELS: Record<AdjustMode, string> = {
  qfq: '前复权',
  hfq: '后复权',
  none: '不复权',
};

export const BOARD_LABELS: Record<BoardType, string> = {
  main: '主板',
  chinext: '创业板',
  star: '科创板',
  bse: '北交所',
};

export const DAILY_POOLS: DailyQuizPool[] = [
  'all',
  'limitup',
  'broken',
  'first_board',
  'board2plus',
];

export const MINUTE_POOLS: MinuteQuizPool[] = [
  'all',
  'surge5',
  'relay',
  'relay_surge',
];

export const LEGACY_MINUTE_POOLS = new Set<string>([
  'limitup',
  'broken',
  'first_board',
  'board2plus',
]);

export const POOL_LABELS: Record<QuizPool, string> = {
  all: '全部股票',
  limitup: '当日涨停',
  broken: '当日炸板',
  first_board: '首板启动',
  board2plus: '连板 ≥ 2',
  surge5: '冲高题（到 +5% 时出题）',
  relay: '接力题（昨日涨停）',
  relay_surge: '接力冲高',
};

export const POOL_SHORT_LABELS: Record<QuizPool, string> = {
  all: '全部股票',
  limitup: '当日涨停',
  broken: '当日炸板',
  first_board: '首板启动',
  board2plus: '连板 ≥ 2',
  surge5: '冲高题 (+5%)',
  relay: '接力题 (昨涨停)',
  relay_surge: '接力冲高',
};

export function isLegacyMinutePool(pool?: string | null, mode?: JournalMode | string): boolean {
  if (!pool) return false;
  return mode === 'minute' && LEGACY_MINUTE_POOLS.has(pool);
}

export function isLegacyPoolKey(key: string): boolean {
  if (!key) return false;
  return (
    key === 'legacy' ||
    key.startsWith('legacy_') ||
    key.startsWith('legacy:') ||
    key.endsWith('_legacy') ||
    key.includes('旧题池')
  );
}

export function formatPoolLabel(key: string, opts?: { short?: boolean; mode?: JournalMode | string }): string {
  const dict = opts?.short ? POOL_SHORT_LABELS : POOL_LABELS;
  if (key in dict) {
    const base = dict[key as QuizPool];
    return isLegacyMinutePool(key, opts?.mode) ? `${base} · 旧题池（含结果信息）` : base;
  }
  const legacySuffixMatch = key.match(/^([a-z0-9_]+)\s*·\s*旧题池（含结果信息）$/i);
  if (legacySuffixMatch) {
    const raw = legacySuffixMatch[1];
    const base = raw in dict ? dict[raw as QuizPool] : raw;
    return `${base} · 旧题池（含结果信息）`;
  }
  if (key.startsWith('legacy_') || key.startsWith('legacy:')) {
    const raw = key.slice(7);
    const base = raw in dict ? dict[raw as QuizPool] : raw;
    return `${base} · 旧题池（含结果信息）`;
  }
  if (key.endsWith('_legacy')) {
    const raw = key.slice(0, -7);
    const base = raw in dict ? dict[raw as QuizPool] : raw;
    return `${base} · 旧题池（含结果信息）`;
  }
  if (key === 'legacy' || key.includes('旧题池')) {
    return key.includes('旧题池') ? key : '旧题池（含结果信息）';
  }
  return key;
}

export const DEFAULT_THRESHOLD_PCT = 0.5;

export function formatThresholdRule(thresholdPct?: number | null): string {
  const th = typeof thresholdPct === 'number' && !Number.isNaN(thresholdPct)
    ? thresholdPct
    : DEFAULT_THRESHOLD_PCT;
  return `看多需评分区间涨超 ${th}% 才算对`;
}

export function formatScoringDiffNote(params?: {
  correct?: boolean | null;
  legacyCorrect?: boolean | null;
  thresholdPct?: number | null;
} | null): string | null {
  if (!params) return null;
  const { correct, legacyCorrect, thresholdPct } = params;
  if (typeof correct !== 'boolean' || typeof legacyCorrect !== 'boolean') return null;
  if (correct === legacyCorrect) return null;
  const th =
    typeof thresholdPct === 'number' && !Number.isNaN(thresholdPct)
      ? thresholdPct
      : DEFAULT_THRESHOLD_PCT;
  return `旧口径：${legacyCorrect ? '对' : '错'} → 新口径（${th}% 门槛）：${correct ? '对' : '错'}`;
}

export const VERDICT_LABELS: Record<StatVerdict, string> = {
  insufficient: '样本不足',
  better: '显著优于基准',
  worse: '不如基准',
  unclear: '尚不确定',
};

export const VERDICT_SHORT_LABELS: Record<StatVerdict, string> = {
  insufficient: '样本不足',
  better: '显著优于',
  worse: '不如基准',
  unclear: '尚不确定',
};

export function verdictBadgeClass(verdict?: StatVerdict | null): string {
  switch (verdict) {
    case 'better':
      return 'badge-up';
    case 'worse':
      return 'badge-down';
    case 'unclear':
      return 'badge-warn';
    case 'insufficient':
    default:
      return 'badge-muted';
  }
}

export function formatRatioPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  return `${(val * 100).toFixed(digits)}%`;
}

export function formatEdgeRatioPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  const pct = val * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(digits)}%`;
}

export function formatCiRange(
  ciLow: number | null | undefined,
  ciHigh: number | null | undefined,
  digits = 1
): string {
  if (
    ciLow === null ||
    ciLow === undefined ||
    ciHigh === null ||
    ciHigh === undefined ||
    Number.isNaN(ciLow) ||
    Number.isNaN(ciHigh)
  ) {
    return '--';
  }
  return `${(ciLow * 100).toFixed(digits)}%–${(ciHigh * 100).toFixed(digits)}%`;
}

export function formatCiHalfWidth(
  ciLow: number | null | undefined,
  ciHigh: number | null | undefined,
  digits = 1
): string {
  if (
    ciLow === null ||
    ciLow === undefined ||
    ciHigh === null ||
    ciHigh === undefined ||
    Number.isNaN(ciLow) ||
    Number.isNaN(ciHigh)
  ) {
    return '--';
  }
  return `±${(((ciHigh - ciLow) / 2) * 100).toFixed(digits)}%`;
}

export const MODE_LABELS: Record<JournalMode, string> = {
  daily: '日线盲测',
  minute: '分时盲测',
  free: '自由回放',
  news: '新闻辨析',
};

export const ACTION_LABELS: Record<JournalAction, string> = {
  buy: '买入',
  sell: '卖出',
  hold: '持有',
  flat: '观望',
};

export const PHASE_LABELS: Record<SentimentPhase, string> = {
  ice: '冰点',
  repair: '修复',
  climax: '高潮',
  ebb: '退潮',
};

export const PHASE_ORDER: SentimentPhase[] = ['ice', 'repair', 'climax', 'ebb'];

export const ROLE_LABELS: Record<StockRole, string> = {
  leader: '龙头',
  follower: '跟风',
  laggard: '补涨',
  unknown: '不确定',
};

export const ROLE_ORDER: StockRole[] = ['leader', 'follower', 'laggard', 'unknown'];

export function phaseBadgeClass(phase: SentimentPhase | string | undefined): string {
  switch (phase) {
    case 'ice':
      return 'badge-accent';
    case 'repair':
      return 'badge-down';
    case 'climax':
      return 'badge-up';
    case 'ebb':
      return 'badge-warn';
    default:
      return 'badge-muted';
  }
}

export function roleBadgeClass(role: StockRole | string | undefined): string {
  switch (role) {
    case 'leader':
      return 'badge-up';
    case 'follower':
      return 'badge-accent';
    case 'laggard':
      return 'badge-board';
    default:
      return 'badge-muted';
  }
}

export const SENTIMENT_TIER_LABELS: Record<string, string> = {
  ice: '冰点 (<25涨停)',
  weak: '偏弱 (25-50涨停)',
  normal: '温和 (50-85涨停)',
  hot: '高潮 (>85涨停)',
  low: '低迷 (<30涨停)',
  mid: '震荡 (30-70涨停)',
  high: '活跃 (>70涨停)',
};

export function formatSentimentTierLabel(key: string): string {
  return SENTIMENT_TIER_LABELS[key] ?? key;
}

export function actionBadgeClass(action: JournalAction): string {
  switch (action) {
    case 'buy':
      return 'badge-up';
    case 'sell':
      return 'badge-down';
    case 'hold':
      return 'badge-accent';
    case 'flat':
      return 'badge-muted';
  }
}

/** Generate standard A-share 241 minute timestamps (09:30..11:30, 13:01..15:00) */
export function getAShareMinuteTimes(): string[] {
  const times: string[] = [];
  for (let m = 9 * 60 + 30; m <= 11 * 60 + 30; m++) {
    times.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  for (let m = 13 * 60 + 1; m <= 15 * 60; m++) {
    times.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return times;
}
