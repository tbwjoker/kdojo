import type {
  AdjustMode,
  Bar,
  BarPeriod,
  BarsResponse,
  BoardType,
  CalibrationBucket,
  CoachHistoryItem,
  CoachReviewResult,
  DayInfo,
  JournalAction,
  JournalEntry,
  JournalEntryInput,
  JournalMode,
  JournalOutcome,
  JournalStats,
  JournalStatsParams,
  LadderStock,
  MetaInfo,
  MistakeEntry,
  MistakeReview,
  NewsItem,
  NewsMinuteMarker,
  NewsQuiz,
  NewsQuizItem,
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
  SentimentQuizOutcome,
  SentimentQuizMetrics,
  SentimentQuizStats,
  Settings,
  SettingsPatch,
  StatBucket,
  StatVerdict,
  StatsAssessment,
  StockRole,
  SymbolItem,
  ThemeItem,
  TrainingData,
  WatchlistItem,
} from './types';
import {
  DEFAULT_THRESHOLD_PCT,
  LEGACY_MINUTE_POOLS,
  getAShareMinuteTimes,
  isLegacyMinutePool,
  msToShanghaiDate,
  msToShanghaiTime,
  parseEndParamToMs,
  shanghaiToMs,
  shiftCalendarDays,
} from '../utils/format';
import {
  buildMockCoachReview,
  generateTelegraphsForDay,
  getStockPlates,
  getStockReason,
  NEWS_QUIZ_SCENARIOS,
  seedDefaultCoachHistory,
  seedDefaultNewsRecent,
  type NewsQuizScenario,
} from './mockV04Data';

interface MockStockDef extends SymbolItem {
  pinyin: string;
  basePrice: number;
  volatility: number;
  circSharesYi: number; // 亿股
  totalSharesYi: number;
  peBase: number;
  pbBase: number;
  seed: number;
}

const MOCK_STOCKS: MockStockDef[] = [
  { code: '601127.SH', name: '赛力斯', pinyin: 'sls', board: 'main', basePrice: 84.5, volatility: 0.036, circSharesYi: 15.1, totalSharesYi: 15.1, peBase: 28.5, pbBase: 8.2, seed: 101 },
  { code: '300750.SZ', name: '宁德时代', pinyin: 'ndsd', board: 'chinext', basePrice: 188.0, volatility: 0.028, circSharesYi: 38.9, totalSharesYi: 44.0, peBase: 21.4, pbBase: 4.5, seed: 102 },
  { code: '600519.SH', name: '贵州茅台', pinyin: 'gzmt', board: 'main', basePrice: 1560.0, volatility: 0.017, circSharesYi: 12.56, totalSharesYi: 12.56, peBase: 23.2, pbBase: 8.6, seed: 103 },
  { code: '300059.SZ', name: '东方财富', pinyin: 'dfcf', board: 'chinext', basePrice: 16.8, volatility: 0.038, circSharesYi: 132.5, totalSharesYi: 157.8, peBase: 36.1, pbBase: 4.9, seed: 104 },
  { code: '688981.SH', name: '中芯国际', pinyin: 'zxgj', board: 'star', basePrice: 58.2, volatility: 0.041, circSharesYi: 19.8, totalSharesYi: 79.5, peBase: 92.4, pbBase: 4.1, seed: 105 },
  { code: '002594.SZ', name: '比亚迪', pinyin: 'byd', board: 'main', basePrice: 242.0, volatility: 0.024, circSharesYi: 18.1, totalSharesYi: 29.1, peBase: 22.8, pbBase: 5.1, seed: 106 },
  { code: '603019.SH', name: '中科曙光', pinyin: 'zksg', board: 'main', basePrice: 46.5, volatility: 0.037, circSharesYi: 14.6, totalSharesYi: 14.6, peBase: 39.2, pbBase: 4.7, seed: 107 },
  { code: '300308.SZ', name: '中际旭创', pinyin: 'zjxc', board: 'chinext', basePrice: 112.0, volatility: 0.043, circSharesYi: 10.9, totalSharesYi: 11.2, peBase: 31.8, pbBase: 8.1, seed: 108 },
  { code: '002230.SZ', name: '科大讯飞', pinyin: 'kdxf', board: 'main', basePrice: 44.2, volatility: 0.034, circSharesYi: 21.8, totalSharesYi: 23.1, peBase: 88.0, pbBase: 6.3, seed: 109 },
  { code: '000001.SZ', name: '平安银行', pinyin: 'payh', board: 'main', basePrice: 10.6, volatility: 0.016, circSharesYi: 194.0, totalSharesYi: 194.1, peBase: 4.8, pbBase: 0.52, seed: 110 },
  { code: '600030.SH', name: '中信证券', pinyin: 'zxzq', board: 'main', basePrice: 22.4, volatility: 0.029, circSharesYi: 121.0, totalSharesYi: 148.2, peBase: 17.5, pbBase: 1.48, seed: 111 },
  { code: '688041.SH', name: '海光信息', pinyin: 'hgxx', board: 'star', basePrice: 82.0, volatility: 0.042, circSharesYi: 14.4, totalSharesYi: 23.2, peBase: 108.0, pbBase: 11.2, seed: 112 },
  { code: '000977.SZ', name: '浪潮信息', pinyin: 'lcxx', board: 'main', basePrice: 36.8, volatility: 0.039, circSharesYi: 14.7, totalSharesYi: 14.7, peBase: 32.4, pbBase: 3.6, seed: 113 },
  { code: '600418.SH', name: '江淮汽车', pinyin: 'jhqc', board: 'main', basePrice: 19.6, volatility: 0.044, circSharesYi: 21.8, totalSharesYi: 21.8, peBase: 74.0, pbBase: 4.4, seed: 114 },
  { code: '300418.SZ', name: '昆仑万维', pinyin: 'klww', board: 'chinext', basePrice: 34.5, volatility: 0.046, circSharesYi: 12.1, totalSharesYi: 12.3, peBase: 55.2, pbBase: 3.1, seed: 115 },
  { code: '002475.SZ', name: '立讯精密', pinyin: 'lxjm', board: 'main', basePrice: 33.4, volatility: 0.030, circSharesYi: 71.7, totalSharesYi: 72.1, peBase: 22.1, pbBase: 4.2, seed: 116 },
  { code: '000063.SZ', name: '中兴通讯', pinyin: 'zxtx', board: 'main', basePrice: 28.9, volatility: 0.031, circSharesYi: 40.2, totalSharesYi: 47.8, peBase: 16.4, pbBase: 2.3, seed: 117 },
  { code: '835185.BJ', name: '贝特瑞', pinyin: 'btr', board: 'bse', basePrice: 24.8, volatility: 0.045, circSharesYi: 11.1, totalSharesYi: 11.2, peBase: 18.6, pbBase: 2.4, seed: 118 },
  { code: '000858.SZ', name: '五粮液', pinyin: 'wly', board: 'main', basePrice: 142.0, volatility: 0.021, circSharesYi: 38.8, totalSharesYi: 38.8, peBase: 17.8, pbBase: 4.2, seed: 119 },
  { code: '601318.SH', name: '中国平安', pinyin: 'zgpa', board: 'main', basePrice: 46.2, volatility: 0.022, circSharesYi: 107.6, totalSharesYi: 182.1, peBase: 9.4, pbBase: 1.05, seed: 120 },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function limitPctForBoard(board: BoardType): number {
  if (board === 'chinext' || board === 'star') return 0.2;
  if (board === 'bse') return 0.3;
  return 0.1;
}

function generateTradingDaysRange(startIso: string, endIso: string): string[] {
  const days: string[] = [];
  const d = new Date(`${startIso}T00:00:00Z`);
  while (true) {
    const iso = d.toISOString().slice(0, 10);
    if (iso > endIso) break;
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      // Skip a few golden-week dates for realism
      const mmdd = iso.slice(5, 10);
      if (
        mmdd !== '01-01' &&
        mmdd !== '05-01' &&
        mmdd !== '05-02' &&
        mmdd !== '05-03' &&
        mmdd !== '10-01' &&
        mmdd !== '10-02' &&
        mmdd !== '10-03' &&
        mmdd !== '10-04' &&
        mmdd !== '10-07'
      ) {
        days.push(iso);
      }
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

const HISTORIC_REGIME_PULSES: Array<{
  date: string;
  waveBoost: number;
  limitUpDelta: number;
  limitDownDelta: number;
  brokenBoost: number;
  ydayRetDelta: number;
  maxBoardMin?: number;
}> = [
  { date: '2015-06-15', waveBoost: -1.1, limitUpDelta: -30, limitDownDelta: 120, brokenBoost: 0.25, ydayRetDelta: -4.2 },
  { date: '2016-01-04', waveBoost: -1.35, limitUpDelta: -42, limitDownDelta: 160, brokenBoost: 0.28, ydayRetDelta: -5.4 },
  { date: '2019-02-25', waveBoost: 1.25, limitUpDelta: 110, limitDownDelta: -25, brokenBoost: -0.14, ydayRetDelta: 4.5, maxBoardMin: 8 },
  { date: '2020-07-06', waveBoost: 1.35, limitUpDelta: 125, limitDownDelta: -25, brokenBoost: -0.15, ydayRetDelta: 5.1, maxBoardMin: 7 },
  { date: '2024-02-05', waveBoost: -1.4, limitUpDelta: -45, limitDownDelta: 190, brokenBoost: 0.24, ydayRetDelta: -5.8 },
  { date: '2024-02-08', waveBoost: 1.15, limitUpDelta: 96, limitDownDelta: -35, brokenBoost: -0.12, ydayRetDelta: 4.2, maxBoardMin: 6 },
  { date: '2024-09-24', waveBoost: 1.3, limitUpDelta: 118, limitDownDelta: -30, brokenBoost: -0.14, ydayRetDelta: 4.9, maxBoardMin: 8 },
  { date: '2024-10-08', waveBoost: 0.25, limitUpDelta: 55, limitDownDelta: 18, brokenBoost: 0.32, ydayRetDelta: -1.6, maxBoardMin: 6 },
];

interface MockDailyRow extends Bar {
  date: string;
  touchedUp: boolean;
  broken: boolean;
  pctChg: number;
  volumeRatio: number;
  factor: number; // simulated split/dividend factor
}

// Lazy singleton cache of generated market data
class MockMarketStore {
  readonly tradingDays: string[];
  readonly minuteStartDate: string;
  readonly dailyMap = new Map<string, MockDailyRow[]>();
  readonly sentimentList: SentimentDay[] = [];
  readonly sentimentByDate = new Map<string, SentimentDay>();
  readonly minuteCache = new Map<string, Bar[]>();
  readonly stockByCode = new Map<string, MockStockDef>();

  constructor() {
    this.tradingDays = generateTradingDaysRange('2015-01-05', '2025-12-31');
    this.minuteStartDate = this.tradingDays[Math.max(0, this.tradingDays.length - 120)];
    for (const s of MOCK_STOCKS) {
      this.stockByCode.set(s.code, s);
    }
    this.buildDailyAndSentiment();
  }

  private buildDailyAndSentiment(): void {
    const nDays = this.tradingDays.length;
    const dateToIdx = new Map<string, number>();
    for (let i = 0; i < nDays; i++) dateToIdx.set(this.tradingDays[i], i);

    const pulseByIdx = new Map<number, (typeof HISTORIC_REGIME_PULSES)[number]>();
    const waveOffset = new Float64Array(nDays);
    for (const pulse of HISTORIC_REGIME_PULSES) {
      const idx = dateToIdx.get(pulse.date);
      if (idx === undefined) continue;
      pulseByIdx.set(idx, pulse);
      for (let d = -6; d <= 10; d++) {
        const j = idx + d;
        if (j >= 0 && j < nDays) {
          const decay = Math.exp(-Math.abs(d) / (d >= 0 ? 4.5 : 2.5));
          waveOffset[j] += pulse.waveBoost * decay;
        }
      }
    }

    // Generate an underlying market cycle wave for cohesive sentiment & stocks
    const marketWave: number[] = [];
    const randMkt = mulberry32(20250924);
    let regime = 0;
    for (let i = 0; i < nDays; i++) {
      const cycle = Math.sin(i / 17) * 0.55 + Math.cos(i / 41) * 0.35 + Math.sin(i / 130) * 0.25;
      regime = regime * 0.72 + (randMkt() - 0.48) * 0.8 + cycle * 0.26;
      marketWave.push(regime + waveOffset[i]);
    }

    // Curated iconic leader runs (5-7 boards) in 2024-2025 so Stage 2 "推荐龙头" has vivid multi-board examples
    const scriptedLeaders: Array<{ code: string; peakDate: string; boards: number }> = [
      { code: '601127.SH', peakDate: '2024-10-08', boards: 7 },
      { code: '600418.SH', peakDate: '2025-03-14', boards: 6 },
      { code: '300059.SZ', peakDate: '2024-09-30', boards: 5 },
      { code: '603019.SH', peakDate: '2025-06-18', boards: 6 },
      { code: '000977.SZ', peakDate: '2025-09-12', boards: 5 },
      { code: '300418.SZ', peakDate: '2025-11-11', boards: 5 },
    ];
    const scriptedMap = new Map<string, Set<number>>();
    for (const sl of scriptedLeaders) {
      const peakIdx = dateToIdx.get(sl.peakDate);
      if (peakIdx === undefined) continue;
      let set = scriptedMap.get(sl.code);
      if (!set) {
        set = new Set<number>();
        scriptedMap.set(sl.code, set);
      }
      for (let k = 0; k < sl.boards; k++) {
        if (peakIdx - k >= 1) set.add(peakIdx - k);
      }
    }

    // Generate daily series per stock
    for (const stock of MOCK_STOCKS) {
      const rng = mulberry32(stock.seed * 9973);
      const rows: MockDailyRow[] = [];
      let prevClose = stock.basePrice;
      const limPct = limitPctForBoard(stock.board);
      let streak = 0;
      let hotRunLeft = 0;
      let prevVol = stock.circSharesYi * 1e8 * 0.02;
      const forcedDays = scriptedMap.get(stock.code);

      for (let i = 0; i < nDays; i++) {
        const date = this.tradingDays[i];
        const wave = marketWave[i];
        const limitUp = round2(prevClose * (1 + limPct));
        const limitDown = round2(prevClose * (1 - limPct));
        const isScriptedBoard = Boolean(forcedDays?.has(i));

        // Occasionally kick off a short-term momentum run (2-5 boards) on active stocks
        if (!isScriptedBoard && hotRunLeft === 0 && stock.volatility >= 0.03 && wave > 0.35 && rng() < 0.014) {
          hotRunLeft = 2 + Math.floor(rng() * 3);
        }

        let open: number;
        let high: number;
        let low: number;
        let close: number;
        let touchedUp = false;
        let isLimitUp = false;
        let broken = false;

        if (isScriptedBoard) {
          const gap = (0.018 + rng() * 0.045) * (limPct / 0.1);
          open = Math.min(limitUp, Math.max(limitDown, round2(prevClose * (1 + gap))));
          high = limitUp;
          close = limitUp;
          low = Math.max(limitDown, Math.min(open, round2(open * (1 - rng() * 0.025))));
          touchedUp = true;
          isLimitUp = true;
        } else if (hotRunLeft > 0) {
          hotRunLeft--;
          const gap = (rng() * 0.05 + 0.015) * (limPct / 0.1);
          open = Math.min(limitUp, Math.max(limitDown, round2(prevClose * (1 + gap))));
          const willSeal = rng() < 0.78;
          if (willSeal) {
            high = limitUp;
            close = limitUp;
            low = Math.min(open, round2(open * (1 - rng() * 0.03)));
            low = Math.max(limitDown, low);
            touchedUp = true;
            isLimitUp = true;
          } else {
            // Broken board (炸板)!
            high = limitUp;
            close = round2(prevClose * (1 + limPct * (0.35 + rng() * 0.48)));
            low = Math.min(open, close, round2(prevClose * (1 + limPct * (0.1 + rng() * 0.25))));
            touchedUp = true;
            isLimitUp = false;
            broken = true;
            hotRunLeft = 0;
          }
        } else {
          // Gentle mean-reversion toward basePrice over multi-year span so prices stay realistic
          const meanPull = Math.log(stock.basePrice / Math.max(4, prevClose)) * 0.004;
          const drift = wave * 0.0075 + meanPull + (rng() - 0.495) * stock.volatility * 1.85;
          const openGap = (rng() - 0.5) * stock.volatility * 0.65 + wave * 0.0025;
          open = round2(prevClose * (1 + openGap));
          let rawClose = round2(prevClose * (1 + drift));
          if (rawClose >= limitUp * 0.996) {
            rawClose = limitUp;
          } else if (rawClose <= limitDown * 1.004) {
            rawClose = limitDown;
          }
          open = Math.min(limitUp, Math.max(limitDown, open));
          close = Math.min(limitUp, Math.max(limitDown, rawClose));

          const upperWick = rng() * stock.volatility * 0.85;
          const lowerWick = rng() * stock.volatility * 0.85;
          high = Math.min(limitUp, round2(Math.max(open, close) * (1 + upperWick)));
          low = Math.max(limitDown, round2(Math.min(open, close) * (1 - lowerWick)));

          if (high >= limitUp - 0.01 && close < limitUp) {
            high = limitUp;
            touchedUp = true;
            broken = true;
          }
          if (close >= limitUp - 0.005) {
            close = limitUp;
            high = limitUp;
            touchedUp = true;
            isLimitUp = true;
          }
        }

        if (isLimitUp) {
          streak += 1;
        } else {
          streak = 0;
        }

        const pctChg = round2(((close - prevClose) / prevClose) * 100);
        const turnBase = (stock.volatility * 75 + (isLimitUp || broken ? 4.8 : 0)) * (0.65 + rng() * 1.15);
        const turnover = round2(Math.min(35, Math.max(0.4, turnBase)));
        const volume = Math.round((turnover / 100) * stock.circSharesYi * 1e8 / 100) * 100;
        const avgPrice = (open + high + low + close) / 4;
        const amount = Math.round(volume * avgPrice);
        const volumeRatio = round2(prevVol > 0 ? Math.min(6, Math.max(0.35, volume / prevVol)) : 1);
        prevVol = prevVol * 0.6 + volume * 0.4;

        // Simulated dividend/split factor change so qfq/hfq/none differ visibly
        const factor = i >= nDays - 150 ? 1.06 : i >= nDays - 400 ? 1.03 : 1.0;

        rows.push({
          date,
          t: shanghaiToMs(date, '15:00'),
          open,
          high,
          low,
          close,
          volume,
          amount,
          turnover,
          preClose: prevClose,
          limitUp,
          limitDown,
          isLimitUp,
          board: streak,
          touchedUp,
          broken,
          pctChg,
          volumeRatio,
          factor,
        });

        prevClose = Math.max(4.0, close);
      }
      this.dailyMap.set(stock.code, rows);
    }

    // Build daily market sentiment consistent with wave & actual mock stock boards
    const rngSent = mulberry32(888888);
    for (let i = 0; i < nDays; i++) {
      const date = this.tradingDays[i];
      const w = marketWave[i];
      const pulse = pulseByIdx.get(i);
      const heat = Math.max(0, Math.min(1, 0.5 + w * 0.4 + (rngSent() - 0.5) * 0.18));

      const yearNum = Number(date.slice(0, 4));
      const nStocks = Math.round(2700 + Math.max(0, yearNum - 2015) * 245 + (i % 60));
      const upRatio = Math.max(0.06, Math.min(0.94, 0.24 + heat * 0.6 + (rngSent() - 0.5) * 0.1));
      const nUp = Math.round(nStocks * upRatio);
      const nDown = Math.max(80, nStocks - nUp - Math.round(50 + rngSent() * 70));

      let stockLu = 0;
      let stockBr = 0;
      let actualMaxBoard = 1;
      const ladderCounts: Record<string, number> = {};
      for (const stock of MOCK_STOCKS) {
        const row = this.dailyMap.get(stock.code)?.[i];
        if (!row) continue;
        if (row.isLimitUp) {
          stockLu++;
          const b = Math.max(1, row.board ?? 1);
          actualMaxBoard = Math.max(actualMaxBoard, b);
          ladderCounts[String(b)] = (ladderCounts[String(b)] ?? 0) + 1;
        } else if (row.broken) {
          stockBr++;
        }
      }

      const rawLu = Math.round(14 + heat * 106 + (rngSent() - 0.4) * 18 + (pulse?.limitUpDelta ?? 0));
      const nLimitUp = Math.max(stockLu + 4, rawLu);
      const rawLd = Math.round((1 - heat) * 40 + (rngSent() - 0.5) * 10 + (pulse?.limitDownDelta ?? 0));
      const nLimitDown = Math.max(0, rawLd);
      const rawBrokenRatio = Math.max(
        0.08,
        Math.min(0.72, 0.17 + (1 - heat) * 0.32 + rngSent() * 0.11 + (pulse?.brokenBoost ?? 0))
      );
      const nBroken = Math.max(
        stockBr + 3,
        Math.round((nLimitUp * rawBrokenRatio) / Math.max(0.15, 1 - rawBrokenRatio))
      );
      const brokenRate = Math.round((nBroken / Math.max(1, nLimitUp + nBroken)) * 1000) / 1000;

      const baseMaxBoard = Math.min(5, Math.max(2, Math.round(2 + heat * 2.5 + (rngSent() - 0.4) * 1.2)));
      const maxBoard = Math.max(actualMaxBoard, pulse?.maxBoardMin ?? 0, baseMaxBoard);
      const boardLadder: Record<string, number> = {};
      let remaining = nLimitUp;
      for (let b = maxBoard; b >= 2; b--) {
        const base = ladderCounts[String(b)] ?? 0;
        const extra = b === maxBoard ? Math.max(1, base) : Math.max(base, Math.round((remaining / (b * 2.4)) * (0.5 + rngSent() * 0.8)));
        const count = Math.min(remaining - 1, Math.max(b === maxBoard ? 1 : 0, extra));
        if (count > 0) {
          boardLadder[String(b)] = count;
          remaining -= count;
        }
      }
      boardLadder['1'] = Math.max(1, remaining);

      const ydayLimitupRet = round2((heat - 0.44) * 6.8 + (rngSent() - 0.5) * 1.5 + (pulse?.ydayRetDelta ?? 0));
      const ydayBoardRet = round2(ydayLimitupRet * 1.18 + (rngSent() - 0.5) * 1.7);
      const totalAmountYi = Math.round(5200 + heat * 14500 + (yearNum >= 2024 ? 2200 : 0) + (rngSent() - 0.5) * 1800);
      const totalAmount = totalAmountYi * 1e8;

      const day: SentimentDay = {
        date,
        nStocks,
        nUp,
        nDown,
        nLimitUp,
        nLimitDown,
        nBroken,
        brokenRate,
        maxBoard,
        boardLadder,
        ydayLimitupRet,
        ydayBoardRet,
        totalAmount,
      };
      this.sentimentList.push(day);
      this.sentimentByDate.set(date, day);
    }
  }

  getDailyRows(code: string): MockDailyRow[] {
    return this.dailyMap.get(code) ?? this.dailyMap.get(MOCK_STOCKS[0].code)!;
  }

  /** Deterministically synthesize 241 realistic 1m bars matching that day's OHLC */
  getDayMinuteBars(code: string, date: string): Bar[] {
    const cacheKey = `${code}_${date}`;
    const hit = this.minuteCache.get(cacheKey);
    if (hit) return hit;

    const rows = this.getDailyRows(code);
    const row = rows.find((r) => r.date === date) ?? rows[rows.length - 1];
    const times = getAShareMinuteTimes(); // 241 bars
    const seed =
      code.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7) ^
      date.split('').reduce((a, c) => a * 17 + c.charCodeAt(0), 13);
    const rng = mulberry32(seed);

    const n = times.length;
    const preClose = row.preClose ?? row.open;
    const limitUp = row.limitUp ?? round2(preClose * 1.1);
    const limitDown = row.limitDown ?? round2(preClose * 0.9);

    // Build a smooth Brownian bridge from open -> close, touching high & low
    const highIdx = 12 + Math.floor(rng() * (n - 35));
    const lowIdx = 8 + Math.floor(rng() * (n - 30));
    const sealIdx = row.isLimitUp ? Math.min(n - 5, 25 + Math.floor(rng() * 140)) : -1;

    const rawPath: number[] = new Array(n);
    let val = row.open;
    const stepVol = Math.max(0.01, (row.high - row.low) / 18);
    for (let i = 0; i < n; i++) {
      if (sealIdx > 0 && i >= sealIdx) {
        val = limitUp;
      } else {
        const progress = i / (n - 1);
        const target = row.open + (row.close - row.open) * progress;
        val = val + (target - val) * 0.08 + (rng() - 0.5) * stepVol;
        if (i === highIdx) val = row.high;
        if (i === lowIdx && sealIdx < 0) val = row.low;
        val = Math.min(row.high, Math.max(row.low, val));
      }
      rawPath[i] = round2(val);
    }
    rawPath[0] = row.open;
    rawPath[n - 1] = row.close;

    // Volume U-shape (higher at open & close, surge around limit-up)
    const volWeights: number[] = [];
    let wSum = 0;
    for (let i = 0; i < n; i++) {
      const distEdge = Math.min(i, n - 1 - i);
      let w = 0.6 + 1.8 * Math.exp(-distEdge / 18) + rng() * 0.9;
      if (sealIdx > 0 && Math.abs(i - sealIdx) <= 4) w *= 3.8;
      if (sealIdx > 0 && i > sealIdx + 4) w *= 0.22; // 缩量封板
      volWeights.push(w);
      wSum += w;
    }

    const bars: Bar[] = [];
    let prevPx = row.open;
    for (let i = 0; i < n; i++) {
      const close = rawPath[i];
      const open = i === 0 ? row.open : prevPx;
      const spread = sealIdx > 0 && i >= sealIdx ? 0 : Math.abs(close - open) * 0.4 + stepVol * 0.18 * rng();
      const high = Math.min(limitUp, round2(Math.max(open, close) + spread));
      const low = Math.max(limitDown, round2(Math.min(open, close) - spread));
      const volume = Math.max(100, Math.round((row.volume * (volWeights[i] / wSum)) / 100) * 100);
      const amount = Math.round(volume * ((open + high + low + close) / 4));
      bars.push({
        t: shanghaiToMs(date, times[i]),
        open,
        high,
        low,
        close,
        volume,
        amount,
      });
      prevPx = close;
    }

    this.minuteCache.set(cacheKey, bars);
    return bars;
  }
}

let _store: MockMarketStore | null = null;
function getStore(): MockMarketStore {
  if (!_store) _store = new MockMarketStore();
  return _store;
}

// LocalStorage persistence for mock user data
const LS_SETTINGS = 'kdojo_mock_settings_v2';
const LS_WATCHLIST = 'kdojo_mock_watchlist_v1';
const LS_DRAWINGS = 'kdojo_mock_drawings_v1';
const LS_JOURNAL = 'kdojo_mock_journal_v5';
const LS_TRAINING = 'kdojo_mock_training_v1';
const LS_CHECKINS = 'kdojo_mock_checkins_v1';
const LS_MISTAKES = 'kdojo_mock_mistakes_v1';
const LS_COACH_HAS_KEY = 'kdojo_mock_coach_has_key_v1';
const LS_COACH_HISTORY = 'kdojo_mock_coach_history_v1';

const THRESHOLD_PCT = DEFAULT_THRESHOLD_PCT; // 0.5%
const BULL_TX_COST_PCT = 0.2;
const WILSON_Z = 1.959963984540054;
const LEGACY_MINUTE_POOL_ERROR = '该题池会泄漏当日结果，分时盲测请用冲高题/接力题';
const poolBaselineCache = new Map<string, PoolBaseline>();

const DEFAULT_COACH_SETTINGS = {
  enabled: false,
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
};

const MISTAKE_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const;

interface ActiveMockNewsQuiz {
  quizId: string;
  date: string;
  prevDate: string;
  scenario: NewsQuizScenario;
  items: NewsQuizItem[];
  correctIds: string[];
}

const activeNewsQuizzes = new Map<string, ActiveMockNewsQuiz>();
let newsQuizRoundRobin = 0;

function todayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DEFAULT_WATCHLIST_CODES = [
  '601127.SH',
  '300750.SZ',
  '300059.SZ',
  '688981.SH',
  '600519.SH',
  '300308.SZ',
  '603019.SH',
  '002594.SZ',
];

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLS(key: string, val: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

function getInitialSettings(): Settings {
  const urlWizard =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('wizard') === '1';
  const saved = readLS<Settings | null>(LS_SETTINGS, null);
  const coach = {
    enabled: saved?.coach?.enabled ?? DEFAULT_COACH_SETTINGS.enabled,
    baseUrl: saved?.coach?.baseUrl ?? DEFAULT_COACH_SETTINGS.baseUrl,
    model: saved?.coach?.model ?? DEFAULT_COACH_SETTINGS.model,
  };
  if (urlWizard) {
    return {
      dataDir: null,
      theme: saved?.theme ?? 'dark',
      upColor: saved?.upColor ?? 'red',
      coach,
    };
  }
  if (saved) return { ...saved, coach };
  return {
    dataDir: '/mock/kdojo-store',
    theme: 'dark',
    upColor: 'red',
    coach,
  };
}

function seedDefaultJournal(): JournalEntry[] {
  const store = getStore();
  const days = store.tradingDays;
  const rng = mulberry32(20251201);
  const entries: JournalEntry[] = [];
  let nextId = 1;

  // Pre-collect balanced candidate slots where comparative return > +0.5% vs <= +0.5%
  // so mock baselines naturally sit around 48%–54% (realistic market base rate).
  interface CandidateSlot {
    code: string;
    dayIdx: number;
    stepTime?: string;
  }
  const dailyUpSlots: CandidateSlot[] = [];
  const dailyDownSlots: CandidateSlot[] = [];
  const dailyBandSlots: CandidateSlot[] = []; // 0 < ret <= THRESHOLD_PCT (legacyCorrect !== correct)
  const minuteUpSlots: CandidateSlot[] = [];
  const minuteDownSlots: CandidateSlot[] = [];
  const minuteStartIdx = Math.max(2, days.indexOf(store.minuteStartDate));
  const minuteTimes = ['09:42', '09:56', '10:15', '10:38', '13:18', '13:45', '14:12'];

  for (const stock of MOCK_STOCKS) {
    const rows = store.getDailyRows(stock.code);
    for (let i = Math.max(40, days.length - 360); i < days.length - 2; i++) {
      const cur = rows[i];
      const next = rows[i + 1];
      if (!cur || !next) continue;
      const ret = ((next.close - cur.close) / cur.close) * 100;
      if (ret > THRESHOLD_PCT) dailyUpSlots.push({ code: stock.code, dayIdx: i });
      else {
        dailyDownSlots.push({ code: stock.code, dayIdx: i });
        if (ret > 0) dailyBandSlots.push({ code: stock.code, dayIdx: i });
      }
    }
    for (let i = minuteStartIdx; i < days.length - 2; i++) {
      const cur = rows[i];
      const next = rows[i + 1];
      if (!cur || !next) continue;
      const st = minuteTimes[(i + stock.seed) % minuteTimes.length];
      const minBars = store.getDayMinuteBars(stock.code, cur.date);
      const targetMs = shanghaiToMs(cur.date, st);
      const mIdx = minBars.findIndex((b) => b.t >= targetMs);
      const fillBar = minBars[Math.min(minBars.length - 1, Math.max(0, mIdx) + 1)];
      const entryPx = fillBar?.open ?? cur.close;
      const ret = ((next.open - entryPx) / entryPx) * 100;
      if (ret > THRESHOLD_PCT) minuteUpSlots.push({ code: stock.code, dayIdx: i, stepTime: st });
      else minuteDownSlots.push({ code: stock.code, dayIdx: i, stepTime: st });
    }
  }

  // Deterministic shuffle of candidate slots
  const shuffleSlots = (arr: CandidateSlot[]) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  };
  shuffleSlots(dailyUpSlots);
  shuffleSlots(dailyDownSlots);
  shuffleSlots(dailyBandSlots);
  shuffleSlots(minuteUpSlots);
  shuffleSlots(minuteDownSlots);
  // Front-load a few (0%, +0.5%] boundary slots into dailyDownSlots so seeded logs include
  // concrete legacyCorrect !== correct examples without changing aggregate counts or verdicts.
  if (dailyBandSlots.length > 0) {
    dailyDownSlots.unshift(...dailyBandSlots.slice(0, 6));
  }

  let dUpPtr = 0;
  let dDownPtr = 0;
  let mUpPtr = 0;
  let mDownPtr = 0;

  const pickBalancedSlot = (mode: 'daily' | 'minute', wantUpMarket: boolean): CandidateSlot => {
    if (mode === 'minute') {
      const list = wantUpMarket ? minuteUpSlots : minuteDownSlots;
      if (list.length > 0) {
        const idx = wantUpMarket ? mUpPtr++ : mDownPtr++;
        return list[idx % list.length];
      }
    }
    const list = wantUpMarket ? dailyUpSlots : dailyDownSlots;
    const idx = wantUpMarket ? dUpPtr++ : dDownPtr++;
    return list[idx % list.length];
  };

  const pushSeed = (cfg: {
    mode: JournalMode;
    createdDate: string;
    confidence: number;
    wantCorrect: boolean;
    wantUpMarket?: boolean;
    pool?: QuizPool;
    tags?: string[];
    sentimentPhase?: SentimentPhase;
    role?: StockRole;
    note: string;
    forcedCode?: string;
    forcedOffsetFromEnd?: number;
    forcedAction?: JournalAction;
  }) => {
    let code: string;
    let dayIdx: number;
    let stepTime: string | undefined;

    if (cfg.forcedCode && cfg.forcedOffsetFromEnd !== undefined) {
      code = cfg.forcedCode;
      dayIdx = Math.max(40, Math.min(days.length - 3, days.length - cfg.forcedOffsetFromEnd));
    } else {
      const slot = pickBalancedSlot(
        cfg.mode === 'minute' ? 'minute' : 'daily',
        cfg.wantUpMarket ?? rng() < 0.49
      );
      code = slot.code;
      dayIdx = slot.dayIdx;
      stepTime = cfg.mode === 'minute' ? slot.stepTime : undefined;
    }

    const stepDate = days[dayIdx];
    const snapDate = cfg.mode === 'minute' ? days[Math.max(0, dayIdx - 1)] : stepDate;
    const snap = store.sentimentByDate.get(snapDate) ?? null;
    const stock = store.stockByCode.get(code);

    const probe: JournalEntry = {
      id: nextId,
      createdAt: `${cfg.createdDate}T11:30:00Z`,
      quizId: cfg.mode === 'free' ? undefined : `seed-${nextId}`,
      mode: cfg.mode,
      code,
      name: stock?.name ?? code,
      date: stepDate,
      stepDate,
      stepTime,
      action: cfg.forcedAction ?? 'buy',
      confidence: cfg.confidence,
      note: cfg.note,
      pool: cfg.pool,
      tags: cfg.tags,
      sentimentPhase: cfg.sentimentPhase,
      role: cfg.role,
      sentimentSnapshot: snap,
      outcome: null,
    };

    if (!cfg.forcedAction) {
      const probeOut = computeJournalOutcome(probe);
      if (probeOut.available && probeOut.correct !== null && probeOut.correct !== cfg.wantCorrect) {
        probe.action = cfg.mode === 'minute' ? 'flat' : nextId % 3 === 0 ? 'sell' : 'flat';
      } else if (cfg.mode === 'daily' && probe.action === 'buy' && nextId % 4 === 0) {
        probe.action = 'hold';
      }
    }
    probe.outcome = computeJournalOutcome(probe);
    entries.push(probe);
    nextId++;
  };

  const now = new Date();
  const months: string[] = [];
  for (let mOff = 3; mOff >= 0; mOff--) {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - mOff, 1));
    months.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  const stage3Notes: Record<SentimentPhase, string> = {
    ice: '情绪：冰点末端跌停收窄\n地位：试错活口龙头\n判断：量能温和放量，博弈次日修复溢价',
    repair: '情绪：修复初期昨涨停溢价转正\n地位：前排核心龙头\n判断：换手充分承接强，次日仍有接力溢价',
    climax: '情绪：高潮加速一致过强\n地位：中位跟风股\n判断：板块一致容易次日分歧兑现，先谨慎观望',
    ebb: '情绪：退潮期高位跌停增加\n地位：后排补涨\n判断：炸板率升高亏钱效应扩散，回避接力',
  };

  // Helper for deterministic calibrated accuracy targets
  const hitByIndex = (i: number, n: number, targetHits: number): boolean => {
    return Math.floor(((i + 1) * targetHits) / n) > Math.floor((i * targetHits) / n);
  };

  // Per-confidence counter with gentle realistic bear skew (~47%–48% up rate -> 52%–53% baseline)
  // so every confidence level & major bucket has an authentic ~51%–54% baseline.
  const confMarketCounter = new Map<number, number>();
  const nextBalancedUpForConf = (conf: number): boolean => {
    const c = confMarketCounter.get(conf) ?? 0;
    confMarketCounter.set(conf, c + 1);
    return c % 2 === 0 && c % 24 !== 22;
  };

  // 1) Comprehensive assessment samples (pool='all'): 38 daily + 14 minute = 52 evaluated
  //    ~71% accuracy (37/52) vs ~52% baseline -> CI ≈ [57.7%, 81.7%] -> verdict='better'
  for (let i = 0; i < 38; i++) {
    const monthIdx = Math.min(3, Math.floor((i / 38) * 4));
    const createdDay = String(Math.min(25, 2 + ((i * 2) % 23))).padStart(2, '0');
    const phase: SentimentPhase =
      i < 18 ? 'repair' : i < 28 ? 'climax' : i < 34 ? 'ebb' : 'ice';
    const role: StockRole =
      i < 18 ? 'leader' : i < 28 ? 'follower' : i < 34 ? 'laggard' : 'unknown';
    const confidence =
      i < 10 ? 5 : i < 22 ? 4 : i < 30 ? 3 : i < 35 ? 2 : 1;
    const wantCorrect =
      confidence === 5
        ? hitByIndex(i, 10, 8) // 80%
        : confidence === 4
        ? hitByIndex(i - 10, 12, 9) // 75%
        : confidence === 3
        ? hitByIndex(i - 22, 8, 5) // 62.5%
        : confidence === 2
        ? hitByIndex(i - 30, 5, 2) // 40%
        : hitByIndex(i - 35, 3, 1); // 33%

    pushSeed({
      mode: 'daily',
      createdDate: `${months[monthIdx]}-${createdDay}`,
      confidence,
      wantCorrect,
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'all',
      sentimentPhase: phase,
      role,
      note: stage3Notes[phase],
    });
  }

  for (let i = 0; i < 14; i++) {
    const monthIdx = Math.min(3, 1 + Math.floor((i / 14) * 3));
    const createdDay = String(Math.min(26, 3 + ((i * 3) % 22))).padStart(2, '0');
    const phase: SentimentPhase = i < 8 ? 'repair' : i < 12 ? 'climax' : 'ice';
    const role: StockRole = i < 8 ? 'leader' : 'follower';
    const confidence = i < 4 ? 5 : i < 10 ? 4 : 3;
    const wantCorrect =
      confidence === 5
        ? hitByIndex(i, 4, 4) // 100%
        : confidence === 4
        ? hitByIndex(i - 4, 6, 5) // 83%
        : hitByIndex(i - 10, 4, 3); // 75% -> 12/14 = 85.7%, overall comp = 37/52 = 71.2%

    pushSeed({
      mode: 'minute',
      createdDate: `${months[monthIdx]}-${createdDay}`,
      confidence,
      wantCorrect,
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'all',
      sentimentPhase: phase,
      role,
      note: '综合分时盲测：观察开盘承接与均价线支撑，再决定是否低吸或放弃',
    });
  }

  // 2) Stage 3 daily limitup training samples (36 records, ~75% acc -> verdict='better', progressing toward 100)
  for (let i = 0; i < 36; i++) {
    const monthIdx = Math.min(3, Math.floor((i / 36) * 4));
    const createdDay = String(Math.min(24, 2 + ((i * 3) % 21))).padStart(2, '0');
    const isAdvantageCombo = i < 22;
    const phase: SentimentPhase = isAdvantageCombo
      ? 'repair'
      : (['climax', 'ebb', 'ice', 'climax', 'ebb'][i % 5] as SentimentPhase);
    const role: StockRole = isAdvantageCombo
      ? i % 3 === 0 ? 'follower' : 'leader'
      : (['follower', 'laggard', 'follower', 'unknown', 'leader'][i % 5] as StockRole);
    const confidence =
      i < 12 ? 5 : i < 26 ? 4 : i < 32 ? 3 : i < 34 ? 2 : 1;
    const wantCorrect =
      confidence === 5
        ? hitByIndex(i, 12, 10) // 83%
        : confidence === 4
        ? hitByIndex(i - 12, 14, 11) // 79%
        : confidence === 3
        ? hitByIndex(i - 26, 6, 3) // 50%
        : confidence === 2
        ? hitByIndex(i - 32, 2, 1) // 50%
        : hitByIndex(i - 34, 2, 1); // 50% -> total 26/36 = 72.2%

    pushSeed({
      mode: 'daily',
      createdDate: `${months[monthIdx]}-${createdDay}`,
      confidence,
      wantCorrect,
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'limitup',
      tags: ['stage3'],
      sentimentPhase: phase,
      role,
      note: stage3Notes[phase],
    });
  }

  // 2b) Daily broken pool (32 records, ~31.3% acc -> demonstrates verdict='worse'!)
  for (let i = 0; i < 32; i++) {
    const monthIdx = Math.min(3, Math.floor((i / 32) * 4));
    const createdDay = String(Math.min(25, 3 + ((i * 2) % 21))).padStart(2, '0');
    const phase: SentimentPhase = i < 22 ? 'ebb' : 'climax';
    const role: StockRole = i < 22 ? 'laggard' : 'follower';
    const confidence = i < 22 ? 2 : i < 28 ? 1 : 3;
    const wantCorrect = hitByIndex(i, 32, 10); // 10/32 = 31.3% vs ~50-53% baseline -> worse!

    pushSeed({
      mode: 'daily',
      createdDate: `${months[monthIdx]}-${createdDay}`,
      confidence,
      wantCorrect,
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'broken',
      sentimentPhase: phase,
      role,
      note: '炸板次日反包博弈，退潮期承接偏弱容易继续低开核按钮',
    });
  }

  // 2c) Daily first_board pool (10 records -> demonstrates verdict='insufficient'!)
  for (let i = 0; i < 10; i++) {
    const monthIdx = Math.min(3, 2 + Math.floor(i / 5));
    const createdDay = String(4 + i).padStart(2, '0');
    const confidence = i < 6 ? 4 : 3;
    pushSeed({
      mode: 'daily',
      createdDate: `${months[monthIdx]}-${createdDay}`,
      confidence,
      wantCorrect: hitByIndex(i, 10, 7),
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'first_board',
      sentimentPhase: i % 2 === 0 ? 'repair' : 'ice',
      role: 'leader',
      note: '首板启动放量突破平台，关注次日弱转强承接',
    });
  }

  // 3) Stage 4 minute new anti-leakage pools:
  //    - surge5 (32 records, ~56.3% acc vs ~50-53% baseline -> verdict='unclear'!)
  for (let i = 0; i < 32; i++) {
    const monthIdx = Math.min(3, 1 + Math.floor((i / 32) * 3));
    const createdDay = String(Math.min(27, 3 + ((i * 2) % 23))).padStart(2, '0');
    const phase: SentimentPhase =
      i % 4 === 0 ? 'repair' : i % 4 === 1 ? 'climax' : i % 4 === 2 ? 'ebb' : 'ice';
    const role: StockRole = i % 3 === 0 ? 'leader' : i % 3 === 1 ? 'follower' : 'laggard';
    const confidence = i < 12 ? 4 : i < 24 ? 3 : 2;
    const wantCorrect =
      confidence === 4
        ? hitByIndex(i, 12, 9) // 75%
        : confidence === 3
        ? hitByIndex(i - 12, 12, 6) // 50%
        : hitByIndex(i - 24, 8, 2); // 25% -> total 17/32 = 53.1%

    pushSeed({
      mode: 'minute',
      createdDate: `${months[monthIdx]}-${createdDay}`,
      confidence,
      wantCorrect,
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'surge5',
      tags: ['stage4'],
      sentimentPhase: phase,
      role,
      note: '冲高至 +5% 切入：观察量能持续性与均价线承接，防范脉冲回落',
    });
  }

  //    - relay (10 records -> insufficient)
  for (let i = 0; i < 10; i++) {
    const monthIdx = Math.min(3, 2 + Math.floor(i / 5));
    const createdDay = String(5 + i).padStart(2, '0');
    const confidence = i < 6 ? 5 : 3;
    pushSeed({
      mode: 'minute',
      createdDate: `${months[monthIdx]}-${createdDay}`,
      confidence,
      wantCorrect: hitByIndex(i, 10, 7),
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'relay',
      tags: ['stage4'],
      sentimentPhase: i % 2 === 0 ? 'repair' : 'climax',
      role: 'leader',
      note: '昨日涨停接力：09:30 起看竞价高开幅度与早盘换手承接',
    });
  }

  //    - relay_surge (6 records -> insufficient)
  for (let i = 0; i < 6; i++) {
    const confidence = 4;
    pushSeed({
      mode: 'minute',
      createdDate: `${months[3]}-${String(10 + i).padStart(2, '0')}`,
      confidence,
      wantCorrect: hitByIndex(i, 6, 4),
      wantUpMarket: nextBalancedUpForConf(confidence),
      pool: 'relay_surge',
      tags: ['stage4'],
      sentimentPhase: 'repair',
      role: 'leader',
      note: '昨涨停今日再度冲高 +5%：辨别加速封板还是兑现出货',
    });
  }

  // 3b) Legacy minute pool records (4 old logs: kept in history, labeled 旧题池（含结果信息）, excluded from assessment)
  for (let i = 0; i < 4; i++) {
    const legacyPool: QuizPool = i < 2 ? 'broken' : 'first_board';
    pushSeed({
      mode: 'minute',
      createdDate: `${months[0]}-${String(8 + i * 2).padStart(2, '0')}`,
      confidence: 3,
      wantCorrect: i % 2 === 0,
      wantUpMarket: nextBalancedUpForConf(3),
      pool: legacyPool,
      sentimentPhase: 'climax',
      role: 'follower',
      note:
        legacyPool === 'broken'
          ? '旧版本分时炸板题记录（历史保留，不计入真实水平评估）'
          : '旧版本分时首板题记录（历史保留，不计入真实水平评估）',
    });
  }

  // 4) Free replay & Stage 2 leader-marking records (3 distinct recent days with role='leader')
  const freeSamples: Array<{
    code: string;
    offset: number;
    action: JournalAction;
    confidence: number;
    phase: SentimentPhase;
    role: StockRole;
    note: string;
  }> = [
    {
      code: '601127.SH',
      offset: 5,
      action: 'buy',
      confidence: 5,
      phase: 'repair',
      role: 'leader',
      note: '板块最早封板且连板最高，分时回踩均价线承接强，标为当日主线龙头',
    },
    {
      code: '603019.SH',
      offset: 4,
      action: 'buy',
      confidence: 4,
      phase: 'repair',
      role: 'leader',
      note: '弱转强换手连板，带动算力板块集体走强，确认为龙头',
    },
    {
      code: '300059.SZ',
      offset: 3,
      action: 'hold',
      confidence: 4,
      phase: 'climax',
      role: 'leader',
      note: '大容量趋势中军领涨，继续跟踪分歧承接',
    },
    {
      code: '300308.SZ',
      offset: 8,
      action: 'sell',
      confidence: 4,
      phase: 'ebb',
      role: 'follower',
      note: '冲高遇前高压力且高标转弱，兑现利润',
    },
  ];
  for (const [fIdx, fs] of freeSamples.entries()) {
    const dayStr = String(Math.min(22, 14 + fIdx * 2)).padStart(2, '0');
    pushSeed({
      mode: 'free',
      createdDate: `${months[3]}-${dayStr}`,
      confidence: fs.confidence,
      wantCorrect: true,
      sentimentPhase: fs.phase,
      role: fs.role,
      note: fs.note,
      forcedCode: fs.code,
      forcedOffsetFromEnd: fs.offset,
      forcedAction: fs.action,
    });
  }

  // 5) News discrimination training seeded entries (matches initial newsStats)
  const newsSeeds = seedDefaultNewsRecent(days, nextId);
  for (const [nIdx, ns] of newsSeeds.entries()) {
    const snap = store.sentimentByDate.get(ns.date) ?? null;
    const isPlunge = ns.code === '300418.SZ' || ns.code === '002475.SZ' || ns.code === '300750.SZ';
    const actualPct = isPlunge ? -8.4 : 10.0;
    const pickedDirUp = isPlunge ? !ns.directionCorrect : ns.directionCorrect;
    entries.push({
      id: nextId++,
      createdAt: ns.createdAt ?? `${ns.date}T16:10:00Z`,
      quizId: ns.quizId,
      mode: 'news',
      code: ns.code ?? '601127.SH',
      name: ns.name ?? '赛力斯',
      date: ns.date,
      stepDate: ns.date,
      action: pickedDirUp ? 'buy' : 'sell',
      confidence: ns.hit ? (nIdx % 2 === 0 ? 5 : 3) : 2,
      note: ns.hit
        ? '盘中/盘前主线催化直接提及公司订单或核心题材，属于强催化'
        : '误把宏观行业资讯当成个股直接催化，忽略了公告与订单直接性',
      tags: ['news'],
      picks: !ns.hit ? ['3'] : ns.precision === 1 ? ['1'] : ns.precision > 0.5 ? ['1', '2', '3'] : ['1', '3'],
      correctIds: ['1', '2'],
      actualPct,
      directionCorrect: ns.directionCorrect,
      sentimentSnapshot: snap,
      outcome: {
        available: true,
        ...NO_ENTRY,
        nextDate: ns.date,
        entryPrice: null,
        executionTime: '当日收盘',
        nextOpen: null,
        nextClose: null,
        nextOpenRet: actualPct,
        nextCloseRet: actualPct,
        correct: ns.directionCorrect,
        legacyCorrect: null,
        scoring: 'v2',
        thresholdPct: null,
        signedRet: null,
      },
    });
  }

  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
}

function getMistakesReviewMap(): Record<string, MistakeReview> {
  const existing = readLS<Record<string, MistakeReview> | null>(LS_MISTAKES, null);
  if (existing && typeof existing === 'object') return existing;
  // Seed initial spaced-repetition states across stages 0..3 with several due today
  const journal = getJournalStorage();
  const wrong = journal.filter((e) => e.outcome?.available && e.outcome.correct === false);
  const today = todayIsoLocal();
  const map: Record<string, MistakeReview> = {};
  wrong.forEach((e, idx) => {
    const stage = idx < 5 ? 0 : idx < 9 ? 1 : idx < 12 ? 2 : idx % 4;
    // First ~7 wrong entries are already due (today or overdue) so Mistake Book is ready for review!
    const dueDelta = idx < 4 ? -((idx % 3) + 1) : idx < 8 ? 0 : (idx % 5) + 1;
    map[String(e.id)] = {
      stage,
      dueDate: shiftCalendarDays(today, dueDelta),
      lastReviewedAt: stage > 0 ? new Date(Date.now() - (stage + 1) * 86_400_000).toISOString() : null,
    };
  });
  writeLS(LS_MISTAKES, map);
  return map;
}

function getCoachHistoryStorage(): CoachHistoryItem[] {
  const existing = readLS<CoachHistoryItem[] | null>(LS_COACH_HISTORY, null);
  if (existing && Array.isArray(existing)) return existing;
  const seeded = seedDefaultCoachHistory(getJournalStorage());
  writeLS(LS_COACH_HISTORY, seeded);
  return seeded;
}

function synthesizeNewsMinuteBars(
  store: MockMarketStore,
  code: string,
  date: string,
  actualPct: number,
  catalystMinute: string
): Bar[] {
  const rows = store.getDailyRows(code);
  const row = rows.find((r) => r.date === date) ?? rows[rows.length - 1];
  const preClose = row.preClose ?? row.open;
  const targetClose = round2(preClose * (1 + actualPct / 100));
  const times = getAShareMinuteTimes();
  const catIdxRaw = times.findIndex((t) => t >= catalystMinute);
  const catIdx = catIdxRaw >= 0 ? catIdxRaw : 10;
  const rng = mulberry32(
    code.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 19) ^
      date.split('').reduce((a, c) => a * 17 + c.charCodeAt(0), 23)
  );

  const isUp = actualPct >= 0;
  const isPreMarket = catalystMinute <= '09:35';
  const startPrice = isPreMarket
    ? round2(preClose * (1 + (actualPct / 100) * 0.35))
    : round2(preClose * (1 + (rng() - 0.5) * 0.014));
  const bars: Bar[] = [];
  let px = startPrice;
  const baseVol = Math.max(400, Math.round((row.volume / times.length) / 100) * 100);

  for (let i = 0; i < times.length; i++) {
    const open = px;
    let close: number;
    let volMult = 0.75 + rng() * 0.7;
    if (i < catIdx) {
      // Quiet consolidation before catalyst
      const drift = (preClose * (1 + (isUp ? 0.008 : -0.008)) - open) * 0.04;
      close = round2(open + drift + (rng() - 0.5) * preClose * 0.003);
    } else if (i < Math.min(times.length - 1, catIdx + 28)) {
      // Sharp impulse right after catalyst!
      const prog = (i - catIdx + 1) / Math.max(1, Math.min(28, times.length - catIdx));
      const rampTarget = open + (targetClose - open) * Math.min(1, prog * 0.42 + 0.14);
      close = round2(rampTarget + (rng() - 0.5) * preClose * 0.003);
      volMult = 2.6 + rng() * 2.2;
    } else {
      // Hold near targetClose (or sealed limit)
      const pull = (targetClose - open) * 0.18;
      close = round2(open + pull + (rng() - 0.5) * preClose * (Math.abs(actualPct) >= 9.9 ? 0.0005 : 0.0022));
      volMult = Math.abs(actualPct) >= 9.9 ? 0.35 + rng() * 0.3 : 0.85 + rng() * 0.65;
    }
    if (i === times.length - 1) close = targetClose;
    const spread = Math.abs(close - open) * 0.35 + preClose * 0.0012 * rng();
    const high = round2(Math.max(open, close) + spread);
    const low = round2(Math.min(open, close) - spread);
    const volume = Math.max(100, Math.round((baseVol * volMult) / 100) * 100);
    bars.push({
      t: shanghaiToMs(date, times[i]),
      open,
      high,
      low,
      close,
      volume,
      amount: Math.round(volume * ((open + high + low + close) / 4)),
      preClose,
    });
    px = close;
  }
  return bars;
}

function seedDefaultCheckins(): PhaseCheckin[] {
  const store = getStore();
  const days = store.tradingDays;
  // Seed 7 recent trading days ending 1 day before the latest trading day so user can immediately check in today!
  const offsets = [11, 10, 8, 5, 4, 3, 2];
  const templates: Array<{ phase: SentimentPhase; note: string }> = [
    { phase: 'ice', note: '涨停偏少、昨涨停溢价转负，短线先空仓观察冰点拐点' },
    { phase: 'repair', note: '跌停明显减少，昨涨停溢价转正，前排出现连板试错' },
    { phase: 'repair', note: '赚钱效应延续，炸板率回落，2-3板梯队开始完整' },
    { phase: 'climax', note: '涨停家数放大且连板高度打开，注意次日分歧兑现' },
    { phase: 'ebb', note: '高位股炸板率抬升，后排掉队，控制回撤不追高' },
    { phase: 'ice', note: '连板高度压低，跌停家数抬头，情绪再次回落至冰点' },
    { phase: 'repair', note: '早盘分歧后承接回流，昨涨停溢价转正，进入温和修复' },
  ];
  return offsets.map((off, idx) => {
    const d = days[Math.max(0, days.length - off)];
    const t = templates[idx % templates.length];
    return {
      date: d,
      phase: t.phase,
      note: t.note,
      createdAt: `${d}T15:35:00Z`,
    };
  });
}

function getCheckinsStorage(): PhaseCheckin[] {
  const existing = readLS<PhaseCheckin[] | null>(LS_CHECKINS, null);
  if (existing && Array.isArray(existing)) return existing;
  const seeded = seedDefaultCheckins();
  writeLS(LS_CHECKINS, seeded);
  return seeded;
}

function recomputeEntryOutcome(entry: JournalEntry): JournalEntry {
  if (entry.mode === 'news') return entry;
  return { ...entry, outcome: computeJournalOutcome(entry) };
}

function getJournalStorage(): JournalEntry[] {
  const existing = readLS<JournalEntry[] | null>(LS_JOURNAL, null);
  if (existing && Array.isArray(existing)) {
    return existing.map(recomputeEntryOutcome);
  }
  const seeded = seedDefaultJournal();
  writeLS(LS_JOURNAL, seeded);
  return seeded;
}

const NO_ENTRY = {
  fillable: null, limitUnknown: false, entryRule: null, entryDate: null, exitDate: null, exitPrice: null,
};

function atLimit(price: number, limit?: number | null): boolean {
  return limit != null && Number.isFinite(limit) && price >= limit - 0.005;
}

function returnPct(exit: number, entry: number): number {
  return Math.round((exit / entry - 1) * 1e12) / 1e10;
}

function computeJournalOutcome(entry: JournalEntry): JournalOutcome {
  if (entry.mode === 'news' && entry.outcome) {
    return entry.outcome;
  }
  const store = getStore();
  const rows = store.getDailyRows(entry.code);
  const idx = rows.findIndex((r) => r.date === entry.stepDate);
  const unavailable: JournalOutcome = {
    available: false,
    ...NO_ENTRY,
    nextDate: null,
    entryPrice: null,
    executionTime: null,
    nextOpen: null,
    nextClose: null,
    nextOpenRet: null,
    nextCloseRet: null,
    correct: null,
    legacyCorrect: null,
    scoring: 'v3',
    thresholdPct: THRESHOLD_PCT,
    signedRet: null,
  };
  if (idx < 0 || idx + 1 >= rows.length) return unavailable;
  const cur = rows[idx];
  const next = rows[idx + 1];
  let entryPrice = cur.close;
  let executionTime = '15:00';
  const bullish = entry.action === 'buy' || entry.action === 'hold';
  const checkFill = bullish && (entry.mode === 'daily' || entry.mode === 'minute');
  let fillable = checkFill ? true : null;
  let limitUnknown = checkFill && !Number.isFinite(cur.limitUp);
  let entryRule: JournalOutcome['entryRule'] = 'close';
  let exit: MockDailyRow | undefined;
  if (entry.mode === 'minute') {
    if (!entry.stepTime) return unavailable;
    const minBars = store.getDayMinuteBars(entry.code, entry.stepDate);
    const targetMs = shanghaiToMs(entry.stepDate, entry.stepTime);
    const expected = entry.stepTime === '11:30' ? shanghaiToMs(entry.stepDate, '13:01') : targetMs + 60_000;
    const fillBar = minBars.find((bar) => bar.t === expected);
    if (!fillBar) return unavailable;
    entryPrice = fillBar.open;
    executionTime = new Date(expected + 8 * 3600_000).toISOString().slice(11, 16);
    entryRule = 'next_minute_open';
    if (checkFill && atLimit(entryPrice, cur.limitUp)) fillable = false;
  } else if (checkFill && atLimit(cur.close, cur.limitUp)) {
    if (!rows[idx + 2]) return unavailable;
    limitUnknown = !Number.isFinite(next.limitUp);
    if (atLimit(next.open, next.limitUp)) fillable = false;
    else {
      entryPrice = next.open;
      executionTime = '次日开盘';
      entryRule = 'deferred_open';
      exit = rows[idx + 2];
    }
  } else if (entry.mode === 'free') {
    entryPrice = next.open;
    entryRule = null;
    executionTime = '次日开盘';
  }

  const nextOpenRet = returnPct(next.open, entryPrice);
  const nextCloseRet = returnPct(next.close, entryPrice);
  const evalRet = exit ? returnPct(exit.open, entryPrice) : entry.mode === 'minute' ? nextOpenRet : nextCloseRet;
  const correct = bullish ? evalRet > THRESHOLD_PCT : evalRet <= THRESHOLD_PCT;
  const legacyCorrect = bullish ? evalRet > 0 : evalRet <= 0;
  const signedRet = bullish ? evalRet : -evalRet;

  return {
    available: true,
    fillable, limitUnknown, entryRule: fillable === false ? 'unfilled' : entryRule,
    entryDate: exit ? next.date : null, exitDate: exit?.date ?? null, exitPrice: exit?.open ?? null,
    nextDate: next.date,
    entryPrice: fillable === false ? null : entryPrice,
    executionTime,
    nextOpen: next.open,
    nextClose: next.close,
    nextOpenRet,
    nextCloseRet,
    correct: fillable === false ? null : correct,
    legacyCorrect: fillable === false ? null : legacyCorrect,
    scoring: 'v3',
    thresholdPct: THRESHOLD_PCT,
    signedRet: fillable === false ? null : signedRet,
  };
}

function aggregateIntraday(bars1m: Bar[], period: '5m' | '15m' | '30m' | '60m'): Bar[] {
  const span = period === '5m' ? 5 : period === '15m' ? 15 : period === '30m' ? 30 : 60;
  const buckets = new Map<string, Bar>();

  for (const b of bars1m) {
    const d = new Date(b.t + 8 * 3600 * 1000);
    const ymd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')}`;
    const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
    let bucketEndMin: number;
    if (mins <= 11 * 60 + 30) {
      // Morning session: 09:30 merged into 09:31..09:35 -> 09:35 etc.
      const offset = Math.max(1, mins - (9 * 60 + 30));
      const idx = Math.ceil(offset / span);
      bucketEndMin = Math.min(11 * 60 + 30, 9 * 60 + 30 + idx * span);
    } else {
      // Afternoon session: 13:01..15:00
      const offset = Math.max(1, mins - 13 * 60);
      const idx = Math.ceil(offset / span);
      bucketEndMin = Math.min(15 * 60, 13 * 60 + idx * span);
    }
    const hh = String(Math.floor(bucketEndMin / 60)).padStart(2, '0');
    const mm = String(bucketEndMin % 60).padStart(2, '0');
    const key = `${ymd} ${hh}:${mm}`;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        t: shanghaiToMs(ymd, `${hh}:${mm}`),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        amount: b.amount,
      });
    } else {
      existing.high = Math.max(existing.high, b.high);
      existing.low = Math.min(existing.low, b.low);
      existing.close = b.close;
      existing.volume += b.volume;
      existing.amount += b.amount;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.t - b.t);
}

function aggregateDailyToHigher(rows: MockDailyRow[], period: '1w' | '1M'): Bar[] {
  const buckets = new Map<string, Bar>();
  for (const r of rows) {
    let key: string;
    if (period === '1M') {
      key = r.date.slice(0, 7);
    } else {
      // ISO week bucket by Monday date
      const dt = new Date(`${r.date}T00:00:00Z`);
      const day = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() - (day - 1));
      key = dt.toISOString().slice(0, 10);
    }
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        t: r.t,
        open: r.open,
        high: r.high,
        low: r.low,
        close: r.close,
        volume: r.volume,
        amount: r.amount,
        turnover: r.turnover,
        preClose: r.preClose,
        isLimitUp: r.isLimitUp,
        board: r.board,
      });
    } else {
      existing.t = r.t;
      existing.high = Math.max(existing.high, r.high);
      existing.low = Math.min(existing.low, r.low);
      existing.close = r.close;
      existing.volume += r.volume;
      existing.amount += r.amount;
      existing.turnover = round2((existing.turnover ?? 0) + (r.turnover ?? 0));
      existing.isLimitUp = Boolean(existing.isLimitUp || r.isLimitUp);
      existing.board = Math.max(existing.board ?? 0, r.board ?? 0);
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.t - b.t);
}

function applyAdjustToRows(rows: MockDailyRow[], adjust: AdjustMode): MockDailyRow[] {
  if (rows.length === 0 || adjust === 'none') return rows;
  const refFactor = rows[rows.length - 1].factor; // qfq ref = last returned bar's factor (no future leak!)
  return rows.map((r) => {
    const mult = adjust === 'qfq' ? r.factor / refFactor : r.factor;
    if (Math.abs(mult - 1) < 1e-6) return r;
    return {
      ...r,
      open: round2(r.open * mult),
      high: round2(r.high * mult),
      low: round2(r.low * mult),
      close: round2(r.close * mult),
      preClose: r.preClose ? round2(r.preClose * mult) : undefined,
      limitUp: r.limitUp ? round2(r.limitUp * mult) : undefined,
      limitDown: r.limitDown ? round2(r.limitDown * mult) : undefined,
    };
  });
}

function wilson95(correct: number, total: number): [number, number] {
  if (total <= 0) return [0, 0];
  const p = correct / total;
  const z2 = WILSON_Z * WILSON_Z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin =
    (WILSON_Z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

function makeBucket(items: JournalEntry[]): StatBucket {
  const count = items.length;
  const unfilled = items.filter((entry) => entry.outcome?.fillable === false).length;
  const evaluatedItems = items.filter((e) => e.outcome?.available && e.outcome.correct !== null);
  const evaluated = evaluatedItems.length;
  const correct = evaluatedItems.filter((e) => e.outcome?.correct === true).length;
  if (evaluated === 0) {
    return {
      count,
      unfilled,
      evaluated: 0,
      correct: 0,
      accuracy: null,
      ciLow: null,
      ciHigh: null,
      baselineBull: null,
      baselineBear: null,
      baseline: null,
      edge: null,
      verdict: null,
      avgSignedRet: null,
      avgBullRet: null,
    };
  }

  const accuracy = correct / evaluated;
  const [ciLow, ciHigh] = wilson95(correct, evaluated);

  let comparisons = 0;
  let bullHits = 0;
  let signedRetSum = 0;
  let bullRetSum = 0;
  let bullRetCount = 0;

  for (const e of evaluatedItems) {
    const out = e.outcome!;
    if (e.mode === 'news') continue;
    if (out.signedRet == null) continue;
    const bullish = e.action === 'buy' || e.action === 'hold';
    const evalRet = bullish ? out.signedRet : -out.signedRet;
    comparisons++;
    if (evalRet > THRESHOLD_PCT) bullHits++;
    signedRetSum += out.signedRet;
    if (bullish) {
      bullRetSum += evalRet - BULL_TX_COST_PCT;
      bullRetCount++;
    }
  }

  // Match Rust backend Counts::add: when any evaluated news entry is mixed in,
  // trading baselines/edge/verdict/returns are null to avoid mixing incompatible rules.
  if (comparisons !== evaluated) {
    return {
      count,
      unfilled,
      evaluated,
      correct,
      accuracy,
      ciLow,
      ciHigh,
      baselineBull: null,
      baselineBear: null,
      baseline: null,
      edge: null,
      verdict: null,
      avgSignedRet: null,
      avgBullRet: null,
    };
  }

  const baselineBull = bullHits / comparisons;
  const baselineBear = 1 - baselineBull;
  const baseline = Math.max(baselineBull, baselineBear);
  const edge = accuracy - baseline;

  let verdict: StatVerdict;
  if (evaluated < 30) {
    verdict = 'insufficient';
  } else if (ciLow > baseline) {
    verdict = 'better';
  } else if (ciHigh < baseline) {
    verdict = 'worse';
  } else {
    verdict = 'unclear';
  }

  return {
    count,
    unfilled,
    evaluated,
    correct,
    accuracy,
    ciLow,
    ciHigh,
    baselineBull,
    baselineBear,
    baseline,
    edge,
    verdict,
    avgSignedRet: round2(signedRetSum / comparisons),
    avgBullRet: bullRetCount > 0 ? round2(bullRetSum / bullRetCount) : null,
  };
}

function findFirstSurge5Time(
  store: MockMarketStore,
  code: string,
  date: string
): string | null {
  const rows = store.getDailyRows(code);
  const row = rows.find((r) => r.date === date);
  if (!row) return null;
  const preClose = row.preClose ?? row.open;
  if (!preClose || preClose <= 0) return null;
  const targetPx = preClose * 1.05;
  const bars = store.getDayMinuteBars(code, date);
  for (const b of bars) {
    if (b.high >= targetPx || b.close >= targetPx) {
      return msToShanghaiTime(b.t);
    }
  }
  return null;
}

const LS_SENTIMENT_QUIZ = 'kdojo_mock_sentiment_quiz_v1';
type StoredSentimentQuiz = Omit<SentimentQuizRecord, 'outcome'>;
let pendingSentimentQuiz: { quizId: string; date: string; saved?: StoredSentimentQuiz } | null = null;

function saveSentimentQuiz(rows: StoredSentimentQuiz[]): void {
  try {
    window.localStorage.setItem(LS_SENTIMENT_QUIZ, JSON.stringify(rows));
  } catch {
    throw new Error('保存情绪判断失败，请检查浏览器存储空间后重试');
  }
}

function sentimentOutcome(date: string, forecast: string): SentimentQuizOutcome | null {
  const series = getStore().sentimentList;
  const index = series.findIndex((row) => row.date === date);
  if (index < 0 || index + 5 >= series.length) return null;
  const future = series.slice(index + 1, index + 6);
  const l0 = series[index].nLimitUp;
  const l5 = future.reduce((sum, row) => sum + row.nLimitUp, 0) / 5;
  const actual = l5 > l0 ? 'up' : 'down';
  const premiums = future.flatMap((row) => row.ydayLimitupRet == null ? [] : [row.ydayLimitupRet]);
  return {
    horizon: 5, l0, l5, actual, correct: actual === forecast,
    premium5: premiums.length ? premiums.reduce((sum, value) => sum + value, 0) / premiums.length : null,
    maxBoard5: Math.max(...future.map((row) => row.maxBoard)),
    limitDown5: future.reduce((sum, row) => sum + row.nLimitDown, 0) / 5,
    rule: '未来5日涨停家数均值 > T0 涨停家数 为升温',
  };
}

function sentimentQuizStorage(): StoredSentimentQuiz[] {
  const stored = readLS<StoredSentimentQuiz[] | null>(LS_SENTIMENT_QUIZ, null);
  if (stored) return stored;
  const series = getStore().sentimentList;
  const phases: SentimentPhase[] = ['ice', 'repair', 'climax', 'ebb'];
  const rows = Array.from({ length: 36 }, (_, index): StoredSentimentQuiz => {
    const day = series[Math.max(19, series.length - 220 + index * 5)];
    const actual = sentimentOutcome(day.date, 'up')!.actual;
    const forecast = index % 3 === 0 ? (actual === 'up' ? 'down' : 'up') : actual;
    const phase = day.nLimitUp < 30 ? 'ice' : day.nLimitUp > 70 ? 'climax' : phases[index % 4];
    return {
      id: index + 1, date: day.date, phase, forecast,
      note: `涨停 ${day.nLimitUp} 家，连板高度 ${day.maxBoard}，结合溢价判断后续情绪`,
      createdAt: `${series[series.length - 40 + index].date}T08:00:00.000Z`,
    };
  });
  saveSentimentQuiz(rows);
  return rows;
}

function sentimentMetrics(rows: SentimentQuizRecord[]): SentimentQuizMetrics {
  const outcomes = rows.flatMap((row) => row.outcome ? [row.outcome] : []);
  const evaluated = outcomes.length;
  const correct = outcomes.filter((outcome) => outcome.correct).length;
  if (!evaluated) return {
    evaluated, correct, accuracy: null, ciLow: null, ciHigh: null,
    baselineUp: null, baselineDown: null, baseline: null, edge: null, verdict: 'insufficient',
  };
  const accuracy = correct / evaluated;
  const [ciLow, ciHigh] = wilson95(correct, evaluated);
  const baselineUp = outcomes.filter((outcome) => outcome.actual === 'up').length / evaluated;
  const baselineDown = 1 - baselineUp;
  const baseline = Math.max(baselineUp, baselineDown);
  return {
    evaluated, correct, accuracy, ciLow, ciHigh, baselineUp, baselineDown, baseline,
    edge: accuracy - baseline,
    verdict: evaluated < 30 ? 'insufficient' : ciLow > baseline ? 'better' : ciHigh < baseline ? 'worse' : 'unclear',
  };
}

export const mockApi = {
  async sentimentQuizRandom(): Promise<SentimentQuizQuestion> {
    const series = getStore().sentimentList;
    if (series.length < 25) throw new Error('需要至少 25 个交易日的历史情绪数据（含未来 5 日）');
    let index = 19 + Math.floor(Math.random() * (series.length - 24));
    if (series.length > 25 && series[index].date === pendingSentimentQuiz?.date) {
      index = index + 1 < series.length - 5 ? index + 1 : 19;
    }
    const quizId = crypto.randomUUID();
    pendingSentimentQuiz = { quizId, date: series[index].date };
    return {
      quizId,
      history: series.slice(index - 19, index + 1).map(({ nLimitUp, brokenRate, maxBoard, ydayLimitupRet }) => ({ nLimitUp, brokenRate, maxBoard, ydayLimitupRet })),
    };
  },

  async sentimentQuizAdd(input: SentimentQuizInput): Promise<SentimentQuizAdded> {
    if (!['ice', 'repair', 'climax', 'ebb'].includes(input.phase)) throw new Error('情绪阶段无效');
    if (!['up', 'down'].includes(input.forecast)) throw new Error('预判应为 up 或 down');
    if (Boolean(input.date) === Boolean(input.quizId)) throw new Error('date 与 quizId 必须且只能提供一个');
    const pending = input.quizId ? pendingSentimentQuiz : null;
    if (input.quizId && pending?.quizId !== input.quizId) throw new Error('题目已失效，请重新抽题');
    const date = input.date ?? pending!.date;
    const series = getStore().sentimentList;
    const index = series.findIndex((row) => row.date === date);
    if (index < 0) throw new Error('该日期没有情绪数据');
    const saved = pending?.saved;
    if (saved && (saved.phase !== input.phase || saved.forecast !== input.forecast || saved.note !== input.note)) {
      throw new Error('本题已保存，不能修改揭晓前的判断');
    }
    const rows = sentimentQuizStorage();
    const record: StoredSentimentQuiz = saved ?? {
      id: Math.max(0, ...rows.map((row) => row.id)) + 1,
      date, phase: input.phase, forecast: input.forecast, note: input.note, createdAt: new Date().toISOString(),
    };
    if (!saved) saveSentimentQuiz([...rows, record]);
    if (pending) pending.saved = record;
    const start = Math.max(0, index - 20);
    return {
      ...record, outcome: sentimentOutcome(date, record.forecast),
      ...(pending ? { reveal: { windowData: series.slice(start, index + 21), anchorIndex: index - start } } : {}),
    };
  },

  async sentimentQuizList(limit?: number): Promise<SentimentQuizRecord[]> {
    if (limit != null && (!Number.isInteger(limit) || limit < 0 || limit > 10000)) throw new Error('limit 应为 0..10000');
    return sentimentQuizStorage().slice().sort((left, right) => right.id - left.id).slice(0, limit)
      .map((record) => ({ ...record, outcome: sentimentOutcome(record.date, record.forecast) }));
  },

  async sentimentQuizStats(): Promise<SentimentQuizStats> {
    const rows = await this.sentimentQuizList();
    const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const forecastGroup = (forecast: string) => {
      const group = rows.filter((row) => row.forecast === forecast);
      return { count: group.length, ...sentimentMetrics(group) };
    };
    return {
      total: rows.length, ...sentimentMetrics(rows),
      byForecast: { up: forecastGroup('up'), down: forecastGroup('down') },
      byPhase: [...new Set(rows.map((row) => row.phase))].sort().map((phase) => {
        const group = rows.filter((row) => row.phase === phase);
        const outcomes = group.flatMap((row) => row.outcome ? [row.outcome] : []);
        const metrics = sentimentMetrics(group);
        return {
          phase, count: group.length, evaluated: metrics.evaluated, upRate: metrics.baselineUp,
          avgL5vsL0Pct: average(outcomes.filter((outcome) => outcome.l0 > 0).map((outcome) => (outcome.l5 / outcome.l0 - 1) * 100)),
          avgPremium5: average(outcomes.flatMap((outcome) => outcome.premium5 == null ? [] : [outcome.premium5])),
          forecastAccuracy: metrics.accuracy,
        };
      }),
    };
  },
  async getSettings(): Promise<Settings> {
    return getInitialSettings();
  },

  async setSettings(patch: SettingsPatch): Promise<Settings> {
    const cur = getInitialSettings();
    if (patch.upColor !== undefined && patch.upColor !== 'red') {
      throw new Error('A 股上涨颜色固定为 red');
    }
    if (patch.dataDir !== undefined && patch.dataDir !== null) {
      const trimmed = patch.dataDir.trim();
      if (!trimmed || trimmed.includes('invalid') || trimmed.includes('错误')) {
        throw new Error('数据目录校验失败：未找到 daily/ 或 sentiment.parquet');
      }
      patch = { ...patch, dataDir: trimmed };
    }
    const nextCoach = patch.coach
      ? {
          enabled: patch.coach.enabled ?? cur.coach?.enabled ?? false,
          baseUrl: patch.coach.baseUrl ?? cur.coach?.baseUrl ?? DEFAULT_COACH_SETTINGS.baseUrl,
          model: patch.coach.model ?? cur.coach?.model ?? DEFAULT_COACH_SETTINGS.model,
        }
      : cur.coach ?? DEFAULT_COACH_SETTINGS;
    const next: Settings = { ...cur, ...patch, coach: nextCoach };
    writeLS(LS_SETTINGS, next);
    return next;
  },

  async getMeta(): Promise<MetaInfo> {
    const store = getStore();
    const settings = getInitialSettings();
    const lastDay = store.tradingDays[store.tradingDays.length - 1];
    return {
      dataDir: settings.dataDir ?? '/mock/kdojo-store',
      dailyRange: [store.tradingDays[0], lastDay],
      minuteRange: [store.minuteStartDate, lastDay],
      symbolCount: MOCK_STOCKS.length,
      extras: {
        themes: { start: '2019-01-02', end: lastDay },
        news: { days: 120, start: store.minuteStartDate, end: lastDay },
      },
    };
  },

  async searchSymbols(query: string, limit = 30): Promise<SymbolItem[]> {
    const q = query.trim().toLowerCase();
    const filtered = !q
      ? MOCK_STOCKS
      : MOCK_STOCKS.filter(
          (s) =>
            s.code.toLowerCase().includes(q) ||
            s.name.toLowerCase().includes(q) ||
            s.pinyin.includes(q)
        );
    return filtered.slice(0, limit).map(({ code, name, board }) => ({ code, name, board }));
  },

  async getBars(params: {
    code: string;
    period: BarPeriod;
    end?: string;
    limit?: number;
    adjust?: AdjustMode;
  }): Promise<BarsResponse> {
    const store = getStore();
    const stock = store.stockByCode.get(params.code);
    if (!stock) {
      throw new Error(`股票不存在：${params.code}`);
    }
    const adjust: AdjustMode = params.adjust ?? 'qfq';
    const limit = Math.min(5000, Math.max(1, params.limit ?? 500));
    const endMs = params.end ? parseEndParamToMs(params.end) : Number.MAX_SAFE_INTEGER;

    if (params.period === '1d' || params.period === '1w' || params.period === '1M') {
      const allDaily = store.getDailyRows(params.code);
      const validDaily = allDaily.filter((r) => r.t <= endMs);
      const adjusted = applyAdjustToRows(validDaily, adjust);
      if (params.period === '1d') {
        const hasMore = adjusted.length > limit;
        const slice = adjusted.slice(-limit).map<Bar>((r) => ({
          t: r.t,
          open: r.open,
          high: r.high,
          low: r.low,
          close: r.close,
          volume: r.volume,
          amount: r.amount,
          turnover: r.turnover,
          preClose: r.preClose,
          limitUp: r.limitUp,
          limitDown: r.limitDown,
          isLimitUp: r.isLimitUp,
          board: r.board,
        }));
        return {
          code: stock.code,
          name: stock.name,
          period: params.period,
          adjust,
          bars: slice,
          hasMore,
        };
      }
      const agg = aggregateDailyToHigher(adjusted, params.period);
      const hasMore = agg.length > limit;
      return {
        code: stock.code,
        name: stock.name,
        period: params.period,
        adjust,
        bars: agg.slice(-limit),
        hasMore,
      };
    }

    // Intraday periods: gather needed trading days ending <= endMs
    const endDateStr = params.end
      ? msToShanghaiDate(endMs)
      : store.tradingDays[store.tradingDays.length - 1];
    const validDays = store.tradingDays.filter(
      (d) => d >= store.minuteStartDate && d <= endDateStr
    );
    const barsPerDay =
      params.period === '1m'
        ? 241
        : params.period === '5m'
        ? 48
        : params.period === '15m'
        ? 16
        : params.period === '30m'
        ? 8
        : 4;
    const daysNeeded = Math.min(validDays.length, Math.ceil(limit / barsPerDay) + 2);
    const selectedDays = validDays.slice(-daysNeeded);
    const hasEarlierDays = validDays.length > daysNeeded;

    const allDaily = store.getDailyRows(params.code);
    const dailyByDate = new Map(allDaily.map((r) => [r.date, r]));
    const refDay = selectedDays[selectedDays.length - 1];
    const refFactor = dailyByDate.get(refDay)?.factor ?? 1;

    const raw1m: Bar[] = [];
    for (const day of selectedDays) {
      const dayBars = store.getDayMinuteBars(params.code, day);
      const dayFactor = dailyByDate.get(day)?.factor ?? 1;
      const mult = adjust === 'qfq' ? dayFactor / refFactor : adjust === 'hfq' ? dayFactor : 1;
      for (const b of dayBars) {
        if (b.t <= endMs) {
          if (Math.abs(mult - 1) < 1e-6) {
            raw1m.push(b);
          } else {
            raw1m.push({
              ...b,
              open: round2(b.open * mult),
              high: round2(b.high * mult),
              low: round2(b.low * mult),
              close: round2(b.close * mult),
            });
          }
        }
      }
    }

    const fullSeries =
      params.period === '1m' ? raw1m : aggregateIntraday(raw1m, params.period);
    const hasMore = hasEarlierDays || fullSeries.length > limit;
    return {
      code: stock.code,
      name: stock.name,
      period: params.period,
      adjust,
      bars: fullSeries.slice(-limit),
      hasMore,
    };
  },

  async getDayInfo(code: string, date: string): Promise<DayInfo> {
    const store = getStore();
    const stock = store.stockByCode.get(code);
    if (!stock) throw new Error(`股票不存在：${code}`);
    const rows = store.getDailyRows(code);
    let row = rows.find((r) => r.date === date);
    if (!row) {
      // Fallback to nearest <= date
      const before = rows.filter((r) => r.date <= date);
      row = before[before.length - 1] ?? rows[rows.length - 1];
    }
    const priceScale = row.close / stock.basePrice;
    const totalMv = Math.round(stock.totalSharesYi * 1e8 * row.close);
    const circMv = Math.round(stock.circSharesYi * 1e8 * row.close);
    return {
      date: row.date,
      preClose: row.preClose ?? row.open,
      limitUp: row.limitUp ?? round2(row.open * 1.1),
      limitDown: row.limitDown ?? round2(row.open * 0.9),
      isLimitUp: Boolean(row.isLimitUp),
      touchedUp: row.touchedUp,
      broken: row.broken,
      board: row.board ?? 0,
      isSt: false,
      pctChg: row.pctChg,
      turnover: row.turnover ?? 1.5,
      turnoverFree: round2((row.turnover ?? 1.5) * 1.28),
      volumeRatio: row.volumeRatio,
      pe: round2(stock.peBase * priceScale),
      peTtm: round2(stock.peBase * priceScale * 0.94),
      pb: round2(stock.pbBase * priceScale),
      totalMv,
      circMv,
    };
  },

  async getSentiment(start: string, end: string): Promise<SentimentDay[]> {
    const store = getStore();
    return store.sentimentList.filter((d) => (!start || d.date >= start) && (!end || d.date <= end));
  },

  async getSentimentOverview(bucket: OverviewBucket): Promise<SentimentOverviewBucket[]> {
    const store = getStore();
    const groups = new Map<string, SentimentDay[]>();
    for (const d of store.sentimentList) {
      let key: string;
      if (bucket === 'month') {
        key = d.date.slice(0, 7);
      } else {
        const dt = new Date(`${d.date}T00:00:00Z`);
        const dow = dt.getUTCDay() || 7;
        dt.setUTCDate(dt.getUTCDate() - (dow - 1));
        key = dt.toISOString().slice(0, 10);
      }
      const arr = groups.get(key);
      if (arr) arr.push(d);
      else groups.set(key, [d]);
    }
    const result: SentimentOverviewBucket[] = [];
    for (const items of groups.values()) {
      const n = items.length;
      if (n === 0) continue;
      let luSum = 0;
      let ldSum = 0;
      let brSum = 0;
      let mbMax = 0;
      let ydaySum = 0;
      for (const it of items) {
        luSum += it.nLimitUp;
        ldSum += it.nLimitDown;
        brSum += it.brokenRate;
        if (it.maxBoard > mbMax) mbMax = it.maxBoard;
        ydaySum += it.ydayLimitupRet;
      }
      result.push({
        start: items[0].date,
        end: items[n - 1].date,
        nLimitUpAvg: round2(luSum / n),
        nLimitDownAvg: round2(ldSum / n),
        brokenRateAvg: Math.round((brSum / n) * 1000) / 1000,
        maxBoardMax: mbMax,
        ydayLimitupRetAvg: round2(ydaySum / n),
      });
    }
    return result.sort((a, b) => a.start.localeCompare(b.start));
  },

  async getLadder(date: string, revealReasons = true, asOf?: string): Promise<LadderStock[]> {
    const store = getStore();
    let idx = store.tradingDays.indexOf(date);
    if (idx < 0) {
      // Nearest trading day <= date
      for (let i = store.tradingDays.length - 1; i >= 0; i--) {
        if (store.tradingDays[i] <= date) {
          idx = i;
          break;
        }
      }
    }
    if (idx < 0) return [];
    const targetDate = store.tradingDays[idx];
    const hasThemes = targetDate >= '2019-01-02' && (!asOf || asOf >= `${date} 15:00:00`);

    const attachThemes = (code: string) => {
      if (!hasThemes) return {};
      const plates = getStockPlates(code, revealReasons);
      const reason = revealReasons ? getStockReason(code) : undefined;
      return {
        ...(plates.length > 0 ? { plates } : {}),
        ...(reason ? { reason } : {}),
      };
    };

    const list: LadderStock[] = [];
    for (const stock of MOCK_STOCKS) {
      const row = store.getDailyRows(stock.code)[idx];
      if (!row) continue;
      if (row.isLimitUp || row.broken) {
        list.push({
          code: stock.code,
          name: stock.name,
          board: row.isLimitUp ? Math.max(1, row.board ?? 1) : 0,
          isLimitUp: Boolean(row.isLimitUp),
          broken: row.broken,
          pctChg: row.pctChg,
          amount: row.amount,
          turnover: row.turnover ?? 3.2,
          circMv: Math.round(stock.circSharesYi * 1e8 * row.close),
          ...attachThemes(stock.code),
        });
      }
    }

    // Ensure every day has at least a few realistic ladder entries for demo richness
    if (list.length < 7) {
      const rng = mulberry32(idx * 7919 + 42);
      const used = new Set(list.map((x) => x.code));
      const candidates = MOCK_STOCKS.filter((s) => !used.has(s.code));
      const need = Math.min(candidates.length, 8 - list.length);
      for (let k = 0; k < need; k++) {
        const s = candidates[(idx + k * 2) % candidates.length];
        if (used.has(s.code)) continue;
        used.add(s.code);
        const row = store.getDailyRows(s.code)[idx];
        const isBroken = k === need - 1;
        const board = isBroken ? 0 : k === 0 ? Math.min(4, 2 + Math.floor(rng() * 3)) : k === 1 ? 2 : 1;
        const limPct = limitPctForBoard(s.board) * 100;
        list.push({
          code: s.code,
          name: s.name,
          board,
          isLimitUp: !isBroken,
          broken: isBroken,
          pctChg: isBroken ? round2(limPct * (0.45 + rng() * 0.35)) : round2(limPct),
          amount: row ? row.amount : Math.round((4 + rng() * 20) * 1e8),
          turnover: row ? row.turnover ?? 5.5 : round2(3 + rng() * 12),
          circMv: row ? Math.round(s.circSharesYi * 1e8 * row.close) : Math.round(s.circSharesYi * 1e8 * s.basePrice),
          ...attachThemes(s.code),
        });
      }
    }

    return list.sort((a, b) => b.board - a.board || (b.amount ?? 0) - (a.amount ?? 0));
  },

  async getThemes(date: string, asOf?: string): Promise<ThemeItem[]> {
    if (date < '2019-01-02') return [];
    const ladder = await mockApi.getLadder(date, true, asOf);
    const limitUps = ladder.filter((s) => s.isLimitUp);
    const groups = new Map<
      string,
      {
        plate: string;
        stocks: Array<{ code: string; name: string; board: number; firstLimitTime: string }>;
        reasonCounts: Map<string, number>;
      }
    >();

    const rng = mulberry32(date.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 17));
    const slotTimes = ['09:30', '09:33', '09:38', '09:45', '09:56', '10:12', '10:28', '11:04', '13:18', '14:06'];

    for (const [idx, st] of limitUps.entries()) {
      const plates = st.plates ?? [];
      const firstLimitTime = slotTimes[(idx + Math.floor(rng() * 3)) % slotTimes.length];
      for (const pl of plates) {
        let g = groups.get(pl.name);
        if (!g) {
          g = { plate: pl.name, stocks: [], reasonCounts: new Map() };
          groups.set(pl.name, g);
        }
        g.stocks.push({
          code: st.code,
          name: st.name,
          board: st.board,
          firstLimitTime,
        });
        if (pl.reason) {
          g.reasonCounts.set(pl.reason, (g.reasonCounts.get(pl.reason) ?? 0) + 1);
        }
      }
    }

    const result: ThemeItem[] = [];
    for (const g of groups.values()) {
      const sorted = [...g.stocks].sort(
        (a, b) => b.board - a.board || a.firstLimitTime.localeCompare(b.firstLimitTime)
      );
      let topReason: string | undefined;
      let maxR = 0;
      for (const [r, cnt] of g.reasonCounts.entries()) {
        if (cnt > maxR) {
          maxR = cnt;
          topReason = r;
        }
      }
      result.push({
        plate: g.plate,
        count: g.stocks.length,
        maxBoard: sorted[0]?.board ?? 1,
        leaders: sorted.slice(0, 3),
        reason: topReason,
      });
    }
    return result.sort((a, b) => b.count - a.count || b.maxBoard - a.maxBoard);
  },

  async getNews(params: {
    start: string;
    end: string;
    limit?: number;
    query?: string;
  }): Promise<NewsItem[]> {
    const store = getStore();
    const startDate = params.start.slice(0, 10);
    const endDate = params.end.slice(0, 10);
    const minNewsDate = store.minuteStartDate;
    const maxNewsDate = store.tradingDays[store.tradingDays.length - 1];

    // Only days covered by mock extras.news window have news (earlier days return [] to demo empty state!)
    const candidateDays = store.tradingDays.filter(
      (d) =>
        d >= minNewsDate &&
        d <= maxNewsDate &&
        d >= startDate &&
        d <= shiftCalendarDays(endDate, 2)
    );

    const seenIds = new Set<string>();
    const all: NewsItem[] = [];
    for (const d of candidateDays) {
      const idx = store.tradingDays.indexOf(d);
      const prevD = idx > 0 ? store.tradingDays[idx - 1] : shiftCalendarDays(d, -1);
      const hash = d.split('').reduce((a, c) => a * 13 + c.charCodeAt(0), 5);
      const items = generateTelegraphsForDay(prevD, d, hash);
      for (const it of items) {
        if (seenIds.has(it.id)) continue;
        if (it.time >= params.start && it.time <= params.end) {
          seenIds.add(it.id);
          all.push(it);
        }
      }
    }

    const q = params.query?.trim().toLowerCase();
    const filtered = q
      ? all.filter(
          (it) => it.title.toLowerCase().includes(q) || it.content.toLowerCase().includes(q)
        )
      : all;

    filtered.sort((a, b) => b.time.localeCompare(a.time));
    const lim = params.limit ?? 120;
    return filtered.slice(0, lim);
  },

  async newsQuizRandom(kind: NewsQuizKind = 'any'): Promise<NewsQuiz> {
    const store = getStore();
    const pool =
      kind === 'any'
        ? NEWS_QUIZ_SCENARIOS
        : NEWS_QUIZ_SCENARIOS.filter((s) => s.kind === kind);
    const list = pool.length > 0 ? pool : NEWS_QUIZ_SCENARIOS;
    const scenario = list[newsQuizRoundRobin % list.length];
    newsQuizRoundRobin++;

    const days = store.tradingDays;
    const dayIdx = Math.max(
      days.indexOf(store.minuteStartDate) + 2,
      Math.min(days.length - 3, days.length - scenario.dayOffsetFromEnd)
    );
    const date = days[dayIdx];
    const prevDate = days[Math.max(0, dayIdx - 1)];
    const quizId = `nq-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

    const built = scenario.items.map((it, idx) => ({
      id: `${Date.now()}${String(idx + 1).padStart(2, '0')}`,
      time: `${it.dayOffset === -1 ? prevDate : date} ${it.hms}`,
      title: it.title,
      content: it.content.slice(0, 300),
      level: it.level,
      isCatalyst: it.isCatalyst,
    }));

    // Deterministic Fisher-Yates shuffle
    const rng = mulberry32(
      quizId.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 97)
    );
    for (let i = built.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [built[i], built[j]] = [built[j], built[i]];
    }

    const correctIds = built.filter((b) => b.isCatalyst).map((b) => b.id);
    const publicItems: NewsQuizItem[] = built.map(({ id, time, title, content }) => ({
      id,
      time,
      title,
      content,
    }));

    activeNewsQuizzes.set(quizId, {
      quizId,
      date,
      prevDate,
      scenario,
      items: publicItems,
      correctIds,
    });

    return {
      quizId,
      date,
      code: scenario.code,
      name: scenario.name,
      items: publicItems,
    };
  },

  async newsQuizAnswer(params: NewsQuizAnswerInput): Promise<NewsQuizAnswerResult> {
    const store = getStore();
    const quiz = activeNewsQuizzes.get(params.quizId);
    if (!quiz) {
      throw new Error('该新闻辨析题已过期，请点击“换一题”重新出题');
    }

    const correctSet = new Set(quiz.correctIds);
    const pickedCorrect = params.picks.filter((id) => correctSet.has(id));
    const falsePicks = params.picks.filter((id) => !correctSet.has(id));
    const actualUp = quiz.scenario.actualPct >= 0;
    const directionCorrect = (params.direction === 'up') === actualUp;

    const bars = synthesizeNewsMinuteBars(
      store,
      quiz.scenario.code,
      quiz.date,
      quiz.scenario.actualPct,
      quiz.scenario.catalystMinute
    );

    const markers: NewsMinuteMarker[] = quiz.items
      .map((it) => ({
        id: it.id,
        time: it.time,
        t: Date.parse(`${it.time.replace(' ', 'T')}+08:00`),
      }))
      .sort((first, second) => first.t - second.t);

    // Write journal_add entry (mode = 'news')
    const confidence = params.strength === 1 ? 2 : params.strength === 2 ? 3 : 5;
    const list = getJournalStorage();
    const nextId = list.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    const snap = store.sentimentByDate.get(quiz.date) ?? null;
    const newEntry: JournalEntry = {
      id: nextId,
      quizId: quiz.quizId,
      mode: 'news',
      code: quiz.scenario.code,
      name: quiz.scenario.name,
      date: quiz.date,
      stepDate: quiz.date,
      action: params.direction === 'up' ? 'buy' : 'sell',
      confidence,
      note: params.note?.trim() ?? '',
      tags: ['news'],
      picks: [...params.picks],
      correctIds: [...quiz.correctIds],
      actualPct: quiz.scenario.actualPct,
      directionCorrect,
      createdAt: new Date().toISOString(),
      sentimentSnapshot: snap,
      outcome: {
        available: true,
        ...NO_ENTRY,
        nextDate: quiz.date,
        entryPrice: bars[0]?.open ?? null,
        executionTime: '当日收盘',
        nextOpen: bars[0]?.open ?? null,
        nextClose: bars[bars.length - 1]?.close ?? null,
        nextOpenRet: quiz.scenario.actualPct,
        nextCloseRet: quiz.scenario.actualPct,
        correct: directionCorrect,
        legacyCorrect: null,
        scoring: 'v2',
        thresholdPct: null,
        signedRet: null,
      },
    };
    writeLS(LS_JOURNAL, [newEntry, ...list]);

    activeNewsQuizzes.delete(params.quizId);

    // If wrong, initialize stage 0 in mistake book
    if (!directionCorrect) {
      const mMap = getMistakesReviewMap();
      mMap[String(nextId)] = {
        stage: 0,
        dueDate: shiftCalendarDays(todayIsoLocal(), 1),
        lastReviewedAt: null,
      };
      writeLS(LS_MISTAKES, mMap);
    }

    return {
      correctIds: quiz.correctIds,
      pickedCorrect,
      falsePicks,
      directionCorrect,
      actualPct: quiz.scenario.actualPct,
      reason: quiz.scenario.reason,
      plates: quiz.scenario.plates,
      minute: {
        bars,
        markers,
      },
      journalId: nextId,
    };
  },

  async newsStats(): Promise<NewsStats> {
    let selectedCount = 0;
    let correctCount = 0;
    const history = getJournalStorage()
      .filter((entry) => entry.mode === 'news')
      .sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.id - second.id)
      .map((entry) => {
        const picks = entry.picks ?? [];
        const correctIds = new Set(entry.correctIds ?? []);
        const hits = picks.filter((id) => correctIds.has(id)).length;
        selectedCount += picks.length;
        correctCount += hits;
        return {
          id: entry.id,
          quizId: entry.quizId ?? undefined,
          date: entry.date,
          code: entry.code,
          hit: hits > 0,
          precision: picks.length > 0 ? hits / picks.length : 0,
          directionCorrect: entry.directionCorrect ?? false,
          createdAt: entry.createdAt,
        };
      });
    const n = history.length;
    if (n === 0) {
      return { quizzes: 0, hitRate: 0, precision: 0, directionAccuracy: 0, recent: [] };
    }
    const hits = history.filter((h) => h.hit).length;
    const dirOk = history.filter((h) => h.directionCorrect).length;
    return {
      quizzes: n,
      hitRate: hits / n,
      precision: selectedCount > 0 ? correctCount / selectedCount : 0,
      directionAccuracy: dirOk / n,
      recent: history.slice(-20),
    };
  },

  async getTradingDays(start: string, end: string): Promise<string[]> {
    const store = getStore();
    return store.tradingDays.filter((d) => (!start || d >= start) && (!end || d <= end));
  },

  async randomQuiz(params: {
    mode: QuizMode;
    pool: QuizPool;
    start?: string;
    end?: string;
  }): Promise<QuizInfo> {
    if (params.mode === 'minute' && LEGACY_MINUTE_POOLS.has(params.pool)) {
      throw new Error(LEGACY_MINUTE_POOL_ERROR);
    }

    const store = getStore();
    const days = store.tradingDays;
    const minIdx = params.mode === 'daily' ? 120 : Math.max(1, days.indexOf(store.minuteStartDate));
    const maxIdx = params.mode === 'daily' ? days.length - 31 : days.length - 2;

    const candidates: Array<{ code: string; date: string; startTime?: string }> = [];
    for (const stock of MOCK_STOCKS) {
      const rows = store.getDailyRows(stock.code);
      for (let i = Math.max(1, minIdx); i <= maxIdx; i++) {
        const r = rows[i];
        const prev = rows[i - 1];
        if (params.start && r.date < params.start) continue;
        if (params.end && r.date > params.end) continue;

        if (params.mode === 'daily') {
          if (params.pool === 'limitup' && !r.isLimitUp) continue;
          if (params.pool === 'broken' && !r.broken) continue;
          if (params.pool === 'first_board' && (!r.isLimitUp || (r.board ?? 0) !== 1)) continue;
          if (params.pool === 'board2plus' && (!r.isLimitUp || (r.board ?? 0) < 2)) continue;
          candidates.push({ code: stock.code, date: r.date });
        } else {
          // Minute mode: strictly non-leaking pools (all / surge5 / relay / relay_surge)
          const preClose = r.preClose ?? r.open;
          const reached5 = preClose > 0 && r.high >= preClose * 1.05;
          const ydayLimitUp = Boolean(prev?.isLimitUp);

          if (params.pool === 'all') {
            candidates.push({ code: stock.code, date: r.date, startTime: '09:30' });
          } else if (params.pool === 'relay') {
            if (!ydayLimitUp) continue;
            candidates.push({ code: stock.code, date: r.date, startTime: '09:30' });
          } else if (params.pool === 'surge5') {
            if (!reached5) continue;
            candidates.push({ code: stock.code, date: r.date });
          } else if (params.pool === 'relay_surge') {
            if (!ydayLimitUp || !reached5) continue;
            candidates.push({ code: stock.code, date: r.date });
          }
        }
      }
    }

    let picked: { code: string; date: string; startTime?: string };
    if (candidates.length > 0) {
      // For surge5 / relay_surge, resolve exact first minute reaching >= +5% (preferring < 14:45 so playback has room)
      if (params.mode === 'minute' && (params.pool === 'surge5' || params.pool === 'relay_surge')) {
        const attempts = Math.min(20, candidates.length);
        let found: { code: string; date: string; startTime: string } | null = null;
        for (let a = 0; a < attempts; a++) {
          const cand = candidates[Math.floor(Math.random() * candidates.length)];
          const st = findFirstSurge5Time(store, cand.code, cand.date);
          if (st) {
            found = { code: cand.code, date: cand.date, startTime: st };
            if (st <= '14:40') break;
          }
        }
        picked = found ?? { ...candidates[0], startTime: '10:05' };
      } else {
        picked = candidates[Math.floor(Math.random() * candidates.length)];
      }
    } else {
      const stock = MOCK_STOCKS[Math.floor(Math.random() * MOCK_STOCKS.length)];
      const idx = Math.max(
        minIdx,
        Math.min(maxIdx, Math.floor(minIdx + Math.random() * Math.max(1, maxIdx - minIdx)))
      );
      picked = {
        code: stock.code,
        date: days[idx],
        startTime:
          params.mode === 'minute'
            ? params.pool === 'surge5' || params.pool === 'relay_surge'
              ? '10:12'
              : '09:30'
            : undefined,
      };
    }

    return {
      quizId: `quiz-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      mode: params.mode,
      code: picked.code,
      date: picked.date,
      ...(params.mode === 'minute' ? { startTime: picked.startTime ?? '09:30' } : {}),
    };
  },

  async poolBaseline(mode: QuizMode, pool: QuizPool): Promise<PoolBaseline> {
    if (mode === 'minute' && LEGACY_MINUTE_POOLS.has(pool)) {
      throw new Error(LEGACY_MINUTE_POOL_ERROR);
    }
    const cacheKey = `${mode}:${pool}`;
    const cached = poolBaselineCache.get(cacheKey);
    if (cached) return cached;

    const store = getStore();
    let samples = 0;
    let upCount = 0;

    for (const stock of MOCK_STOCKS) {
      const rows = store.getDailyRows(stock.code);
      for (let i = 0; i < rows.length - 1; i++) {
        const prev = rows[i - 1];
        const cur = rows[i];
        const next = rows[i + 1];
        const preClose = cur.preClose ?? cur.open;
        const reached5 = preClose > 0 && cur.high >= preClose * 1.05;

        let match = false;
        if (pool === 'all') match = true;
        else if (pool === 'limitup') match = Boolean(cur.isLimitUp);
        else if (pool === 'broken') match = Boolean(cur.broken);
        else if (pool === 'first_board') match = Boolean(cur.isLimitUp && (cur.board ?? 0) === 1);
        else if (pool === 'board2plus') match = Boolean(cur.isLimitUp && (cur.board ?? 0) >= 2);
        else if (pool === 'surge5') match = reached5;
        else if (pool === 'relay') match = Boolean(prev?.isLimitUp);
        else if (pool === 'relay_surge') match = Boolean(prev?.isLimitUp && reached5);

        if (!match) continue;
        if (mode === 'minute' && cur.date < store.minuteStartDate) continue;
        const sealed = atLimit(cur.close, cur.limitUp);
        if (sealed && (mode === 'minute' || !rows[i + 2] || atLimit(next.open, next.limitUp))) continue;
        samples++;
        const retPct = sealed ? returnPct(rows[i + 2].open, next.open) : returnPct(mode === 'minute' ? next.open : next.close, cur.close);
        if (retPct > THRESHOLD_PCT) upCount++;
      }
    }

    const upRate = samples > 0 ? upCount / samples : null;
    const baseline = upRate !== null ? Math.max(upRate, 1 - upRate) : null;
    const result: PoolBaseline = { samples, upRate, baseline };
    poolBaselineCache.set(cacheKey, result);
    return result;
  },

  async journalAdd(entryInput: JournalEntryInput): Promise<{ id: number }> {
    const store = getStore();
    const list = getJournalStorage();
    const nextId = list.reduce((m, e) => Math.max(m, e.id), 0) + 1;

    // SPEC: daily/free takes stepDate sentiment, minute takes previous trading day
    let snapDate = entryInput.stepDate;
    if (entryInput.mode === 'minute') {
      const idx = store.tradingDays.indexOf(entryInput.stepDate);
      if (idx > 0) snapDate = store.tradingDays[idx - 1];
    }
    const snap = store.sentimentByDate.get(snapDate) ?? null;
    const stock = store.stockByCode.get(entryInput.code);

    const newEntry: JournalEntry = {
      ...entryInput,
      id: nextId,
      name: stock?.name ?? entryInput.code,
      createdAt: new Date().toISOString(),
      sentimentSnapshot: snap,
      outcome: null,
    };
    newEntry.outcome = computeJournalOutcome(newEntry);
    const updated = [newEntry, ...list];
    writeLS(LS_JOURNAL, updated);
    return { id: nextId };
  },

  async journalList(limit = 200): Promise<JournalEntry[]> {
    const list = getJournalStorage();
    return list.slice(0, limit);
  },

  async journalOutcome(id: number): Promise<JournalOutcome> {
    const list = getJournalStorage();
    const entry = list.find((e) => e.id === id);
    if (!entry) throw new Error(`日志记录不存在：#${id}`);
    return computeJournalOutcome(entry);
  },

  async journalStats(params?: JournalStatsParams): Promise<JournalStats> {
    let list = getJournalStorage();
    if (params?.mode) {
      list = list.filter((e) => e.mode === params.mode);
    }
    if (params?.pool) {
      list = list.filter((e) => e.pool === params.pool);
    }
    if (params?.since) {
      const since = params.since;
      list = list.filter((e) => e.createdAt.slice(0, since.length) >= since);
    }

    const byMode: Record<string, StatBucket> = {};
    const byAction: Record<string, StatBucket> = {};
    const bySentiment: Record<string, StatBucket> = {};
    const byConfidence: Record<string, StatBucket> = {};
    const byPool: Record<string, StatBucket> = {};
    const byPhase: Record<string, StatBucket> = {};
    const byRole: Record<string, StatBucket> = {};
    const byMonth: Record<string, StatBucket> = {};

    const modeGroups: Record<string, JournalEntry[]> = {};
    const scoringGroups: Record<string, JournalEntry[]> = {};
    const actionGroups: Record<string, JournalEntry[]> = {};
    const sentGroups: Record<string, JournalEntry[]> = {};
    const confGroups: Record<string, JournalEntry[]> = {};
    const poolGroups: Record<string, JournalEntry[]> = {};
    const phaseGroups: Record<string, JournalEntry[]> = {};
    const roleGroups: Record<string, JournalEntry[]> = {};
    const monthGroups: Record<string, JournalEntry[]> = {};

    const comprehensiveItems: JournalEntry[] = [];
    const specialItems: JournalEntry[] = [];

    for (const e of list) {
      (modeGroups[e.mode] ??= []).push(e);
      (scoringGroups[e.outcome?.scoring ?? '旧版'] ??= []).push(e);
      (actionGroups[e.action] ??= []).push(e);
      const lu = e.sentimentSnapshot?.nLimitUp;
      const tier =
        lu === undefined
          ? '未知'
          : lu < 25
          ? 'ice'
          : lu < 50
          ? 'weak'
          : lu < 85
          ? 'normal'
          : 'hot';
      (sentGroups[tier] ??= []).push(e);

      const confKey = String(Math.min(5, Math.max(1, Math.round(e.confidence || 3))));
      (confGroups[confKey] ??= []).push(e);

      const legacyMinute = isLegacyMinutePool(e.pool, e.mode);
      if (e.pool) {
        const poolKey = legacyMinute ? `${e.pool} · 旧题池（含结果信息）` : e.pool;
        (poolGroups[poolKey] ??= []).push(e);
      }
      if ((e.mode === 'daily' || e.mode === 'minute') && !legacyMinute) {
        if (e.pool === 'all') {
          comprehensiveItems.push(e);
        } else {
          specialItems.push(e);
        }
      }
      if (e.sentimentPhase) {
        (phaseGroups[e.sentimentPhase] ??= []).push(e);
      }
      if (e.role) {
        (roleGroups[e.role] ??= []).push(e);
      }
      const ym = (e.createdAt || e.stepDate || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) {
        (monthGroups[ym] ??= []).push(e);
      }
    }

    for (const [k, items] of Object.entries(modeGroups)) byMode[k] = makeBucket(items);
    for (const [k, items] of Object.entries(actionGroups)) byAction[k] = makeBucket(items);
    for (const [k, items] of Object.entries(sentGroups)) bySentiment[k] = makeBucket(items);
    for (const [k, items] of Object.entries(confGroups)) byConfidence[k] = makeBucket(items);
    for (const [k, items] of Object.entries(poolGroups)) byPool[k] = makeBucket(items);
    for (const [k, items] of Object.entries(phaseGroups)) byPhase[k] = makeBucket(items);
    for (const [k, items] of Object.entries(roleGroups)) byRole[k] = makeBucket(items);
    for (const [k, items] of Object.entries(monthGroups).sort(([a], [b]) => a.localeCompare(b))) {
      byMonth[k] = makeBucket(items);
    }

    const emptyBucket = makeBucket([]);
    const calibration: CalibrationBucket[] = [1, 2, 3, 4, 5].map((lv) => {
      const b = byConfidence[String(lv)] ?? emptyBucket;
      return {
        ...b,
        confidence: lv,
      };
    });

    const assessment: StatsAssessment = {
      comprehensive: makeBucket(comprehensiveItems),
      special: makeBucket(specialItems),
    };

    return {
      total: makeBucket(list),
      byScoring: Object.fromEntries(Object.entries(scoringGroups).map(([version, items]) => [version, makeBucket(items)])),
      assessment,
      byMode,
      byAction,
      bySentiment,
      byConfidence,
      calibration,
      byPool,
      byPhase,
      byRole,
      byMonth,
    };
  },

  async mistakesList(due = false): Promise<MistakeEntry[]> {
    const journal = getJournalStorage();
    const revMap = getMistakesReviewMap();
    const today = todayIsoLocal();
    let changed = false;

    const result: MistakeEntry[] = [];
    for (const e of journal) {
      if (!e.outcome?.available || e.outcome.correct !== false) continue;
      let rev = revMap[String(e.id)];
      if (!rev) {
        const createdDay = (e.createdAt || today).slice(0, 10);
        rev = {
          stage: 0,
          dueDate: shiftCalendarDays(createdDay, 1),
          lastReviewedAt: null,
        };
        revMap[String(e.id)] = rev;
        changed = true;
      }
      if (due && rev.dueDate > today) continue;
      result.push({ ...e, review: rev });
    }
    if (changed) writeLS(LS_MISTAKES, revMap);

    return result.sort(
      (a, b) => a.review.dueDate.localeCompare(b.review.dueDate) || a.review.stage - b.review.stage
    );
  },

  async mistakeReview(id: number, correct: boolean): Promise<MistakeReview> {
    const revMap = getMistakesReviewMap();
    const cur = revMap[String(id)] ?? {
      stage: 0,
      dueDate: todayIsoLocal(),
      lastReviewedAt: null,
    };
    const nextStage = correct ? Math.min(4, cur.stage + 1) : 0;
    const days = MISTAKE_INTERVAL_DAYS[nextStage] ?? 1;
    const next: MistakeReview = {
      stage: nextStage,
      dueDate: shiftCalendarDays(todayIsoLocal(), days),
      lastReviewedAt: new Date().toISOString(),
    };
    revMap[String(id)] = next;
    writeLS(LS_MISTAKES, revMap);
    return next;
  },

  async coachSetKey(key: string): Promise<{ ok: boolean; saved: boolean }> {
    // SECURITY: Never store the raw API key string anywhere in frontend/localStorage!
    const has = Boolean(key && key.trim().length > 0);
    writeLS(LS_COACH_HAS_KEY, has);
    return { ok: true, saved: has };
  },

  async coachHasKey(): Promise<boolean> {
    return readLS<boolean>(LS_COACH_HAS_KEY, false);
  },

  async coachReview(entryIds: number[], refresh = false): Promise<CoachReviewResult> {
    const settings = getInitialSettings();
    const hasKey = readLS<boolean>(LS_COACH_HAS_KEY, false);
    if (!settings.coach?.enabled) {
      throw new Error('请先在设置中启用 AI 复盘教练');
    }
    if (!hasKey) {
      throw new Error('请先在设置中保存 AI 教练 API Key');
    }

    const sortedIds = Array.from(new Set(entryIds.map(Number).filter((n) => !Number.isNaN(n)))).sort(
      (a, b) => a - b
    );
    const cacheKey = sortedIds.join(',');
    const history = getCoachHistoryStorage();
    const cached = history.find((h) => (h.key ?? h.entryIds.join(',')) === cacheKey);
    if (cached && !refresh) {
      return { markdown: cached.markdown };
    }

    // Small realistic delay so loading UI is visibly demonstrated
    await new Promise((r) => window.setTimeout(r, 380));

    const allJournal = getJournalStorage();
    const targetEntries = sortedIds
      .map((id) => allJournal.find((e) => e.id === id))
      .filter((e): e is JournalEntry => Boolean(e));

    const markdown = buildMockCoachReview(targetEntries);
    const item: CoachHistoryItem = {
      key: cacheKey,
      entryIds: sortedIds,
      markdown,
      createdAt: new Date().toISOString(),
      model: settings.coach.model || DEFAULT_COACH_SETTINGS.model,
    };
    writeLS(LS_COACH_HISTORY, [item, ...history.filter((entry) => entry.key !== cacheKey)]);
    return { markdown };
  },

  async coachHistory(limit = 100): Promise<CoachHistoryItem[]> {
    return getCoachHistoryStorage().slice(0, limit);
  },

  async trainingGet(): Promise<TrainingData> {
    const saved = readLS<TrainingData | null>(LS_TRAINING, null);
    if (saved && typeof saved === 'object') return saved;
    return {};
  },

  async trainingSet(data: TrainingData): Promise<{ ok: boolean }> {
    writeLS(LS_TRAINING, data ?? {});
    return { ok: true };
  },

  async phaseCheckin(params: {
    date: string;
    phase: SentimentPhase;
    note: string;
  }): Promise<{ ok: boolean }> {
    const list = getCheckinsStorage();
    const filtered = list.filter((c) => c.date !== params.date);
    const next: PhaseCheckin = {
      date: params.date,
      phase: params.phase,
      note: params.note.trim(),
      createdAt: new Date().toISOString(),
    };
    const merged = [...filtered, next].sort((a, b) => a.date.localeCompare(b.date));
    writeLS(LS_CHECKINS, merged);
    return { ok: true };
  },

  async phaseCheckins(params?: { start?: string; end?: string }): Promise<PhaseCheckin[]> {
    const list = getCheckinsStorage();
    return list
      .filter((c) => (!params?.start || c.date >= params.start) && (!params?.end || c.date <= params.end))
      .sort((a, b) => a.date.localeCompare(b.date));
  },

  async journalDelete(id: number): Promise<{ ok: boolean }> {
    const list = getJournalStorage();
    const next = list.filter((e) => e.id !== id);
    writeLS(LS_JOURNAL, next);
    return { ok: true };
  },

  async watchlistGet(): Promise<WatchlistItem[]> {
    const store = getStore();
    const codes = readLS<string[]>(LS_WATCHLIST, DEFAULT_WATCHLIST_CODES);
    return codes
      .map((code) => {
        const stock = store.stockByCode.get(code);
        if (!stock) return null;
        const rows = store.getDailyRows(code);
        const last = rows[rows.length - 1];
        return {
          code: stock.code,
          name: stock.name,
          lastClose: last.close,
          pctChg: last.pctChg,
          date: last.date,
        };
      })
      .filter((x): x is WatchlistItem => x !== null);
  },

  async watchlistSet(codes: string[]): Promise<WatchlistItem[]> {
    const dedup = Array.from(new Set(codes));
    writeLS(LS_WATCHLIST, dedup);
    return mockApi.watchlistGet();
  },

  async drawingsGet(code: string): Promise<SavedDrawing[]> {
    const all = readLS<Record<string, SavedDrawing[]>>(LS_DRAWINGS, {});
    return all[code] ?? [];
  },

  async drawingsSave(code: string, data: SavedDrawing[]): Promise<{ ok: boolean }> {
    const all = readLS<Record<string, SavedDrawing[]>>(LS_DRAWINGS, {});
    all[code] = data;
    writeLS(LS_DRAWINGS, all);
    return { ok: true };
  },
};
