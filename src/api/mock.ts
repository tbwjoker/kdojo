import type {
  AdjustMode,
  Bar,
  BarPeriod,
  BarsResponse,
  BoardType,
  DayInfo,
  JournalAction,
  JournalEntry,
  JournalEntryInput,
  JournalMode,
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
  StatBucket,
  SymbolItem,
  WatchlistItem,
} from './types';
import {
  getAShareMinuteTimes,
  msToShanghaiDate,
  parseEndParamToMs,
  shanghaiToMs,
} from '../utils/format';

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

function generateTradingDays(startIso: string, count: number): string[] {
  const days: string[] = [];
  const d = new Date(`${startIso}T00:00:00Z`);
  while (days.length < count) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      // Skip a few golden-week dates for realism
      const mmdd = d.toISOString().slice(5, 10);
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
        days.push(d.toISOString().slice(0, 10));
      }
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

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
    this.tradingDays = generateTradingDays('2024-01-02', 460);
    this.minuteStartDate = this.tradingDays[Math.max(0, this.tradingDays.length - 120)];
    for (const s of MOCK_STOCKS) {
      this.stockByCode.set(s.code, s);
    }
    this.buildDailyAndSentiment();
  }

  private buildDailyAndSentiment(): void {
    const nDays = this.tradingDays.length;
    // Generate an underlying market cycle wave for cohesive sentiment & stocks
    const marketWave: number[] = [];
    const randMkt = mulberry32(20250924);
    let regime = 0;
    for (let i = 0; i < nDays; i++) {
      const cycle = Math.sin(i / 17) * 0.55 + Math.cos(i / 41) * 0.35;
      regime = regime * 0.72 + (randMkt() - 0.48) * 0.8 + cycle * 0.28;
      marketWave.push(regime);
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

      for (let i = 0; i < nDays; i++) {
        const date = this.tradingDays[i];
        const wave = marketWave[i];
        const limitUp = round2(prevClose * (1 + limPct));
        const limitDown = round2(prevClose * (1 - limPct));

        // Occasionally kick off a short-term momentum run (2-5 boards) on active stocks
        if (hotRunLeft === 0 && stock.volatility >= 0.03 && wave > 0.35 && rng() < 0.016) {
          hotRunLeft = 2 + Math.floor(rng() * 3);
        }

        let open: number;
        let high: number;
        let low: number;
        let close: number;
        let touchedUp = false;
        let isLimitUp = false;
        let broken = false;

        if (hotRunLeft > 0) {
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
          const drift = wave * 0.0085 + (rng() - 0.493) * stock.volatility * 1.9;
          const openGap = (rng() - 0.5) * stock.volatility * 0.7 + wave * 0.003;
          open = round2(prevClose * (1 + openGap));
          let rawClose = round2(prevClose * (1 + drift));
          // Occasional natural first board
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

          // Occasional touched-up broken board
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
        const volume = Math.round((turnover / 100) * stock.circSharesYi * 1e8 / 100) * 100; // 股, multiple of 100
        const avgPrice = (open + high + low + close) / 4;
        const amount = Math.round(volume * avgPrice);
        const volumeRatio = round2(prevVol > 0 ? Math.min(6, Math.max(0.35, volume / prevVol)) : 1);
        prevVol = prevVol * 0.6 + volume * 0.4;

        // Simulated dividend/split factor change mid-2025 so qfq/hfq/none differ visibly
        const factor = i >= 300 ? 1.06 : i >= 140 ? 1.03 : 1.0;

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

        prevClose = Math.max(3.5, close);
      }
      this.dailyMap.set(stock.code, rows);
    }

    // Build daily market sentiment consistent with wave & actual mock stock boards
    const rngSent = mulberry32(888888);
    for (let i = 0; i < nDays; i++) {
      const date = this.tradingDays[i];
      const w = marketWave[i];
      const heat = Math.max(0, Math.min(1, 0.5 + w * 0.42 + (rngSent() - 0.5) * 0.2));

      const nStocks = 5120 + Math.floor((i / nDays) * 140);
      const upRatio = Math.max(0.12, Math.min(0.9, 0.25 + heat * 0.58 + (rngSent() - 0.5) * 0.1));
      const nUp = Math.round(nStocks * upRatio);
      const nDown = Math.max(100, nStocks - nUp - Math.round(60 + rngSent() * 80));

      // Count actual boards in mock stocks so ladder matches maxBoard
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

      const nLimitUp = Math.max(stockLu + 10, Math.round(14 + heat * 108 + (rngSent() - 0.4) * 20));
      const nLimitDown = Math.max(0, Math.round((1 - heat) * 42 + (rngSent() - 0.5) * 10));
      const nBroken = Math.max(stockBr + 4, Math.round(nLimitUp * (0.16 + (1 - heat) * 0.34 + rngSent() * 0.12)));
      const brokenRate = Math.round((nBroken / Math.max(1, nLimitUp + nBroken)) * 1000) / 1000;

      const maxBoard = Math.max(actualMaxBoard, Math.min(9, Math.max(2, Math.round(2 + heat * 5 + (rngSent() - 0.4) * 2))));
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

      const ydayLimitupRet = round2((heat - 0.44) * 6.8 + (rngSent() - 0.5) * 1.6);
      const ydayBoardRet = round2(ydayLimitupRet * 1.18 + (rngSent() - 0.5) * 1.8);
      const totalAmountYi = Math.round(6800 + heat * 13500 + (rngSent() - 0.5) * 1800);
      const totalAmount = totalAmountYi * 1e8; // 元 per SPEC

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
const LS_SETTINGS = 'kdojo_mock_settings_v1';
const LS_WATCHLIST = 'kdojo_mock_watchlist_v1';
const LS_DRAWINGS = 'kdojo_mock_drawings_v1';
const LS_JOURNAL = 'kdojo_mock_journal_v1';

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
  if (urlWizard) {
    return {
      dataDir: null,
      theme: saved?.theme ?? 'dark',
      upColor: saved?.upColor ?? 'red',
    };
  }
  if (saved) return saved;
  return {
    dataDir: '/mock/kdojo-store',
    theme: 'dark',
    upColor: 'red',
  };
}

function seedDefaultJournal(): JournalEntry[] {
  const store = getStore();
  const days = store.tradingDays;
  const samples: Array<{
    code: string;
    mode: JournalMode;
    offset: number;
    action: JournalAction;
    confidence: number;
    note: string;
    stepTime?: string;
  }> = [
    {
      code: '601127.SH',
      mode: 'daily',
      offset: 18,
      action: 'buy',
      confidence: 4,
      note: '放量反包站上5日线，情绪温和回暖，博弈二波启动',
    },
    {
      code: '300059.SZ',
      mode: 'minute',
      offset: 14,
      action: 'buy',
      confidence: 5,
      stepTime: '10:15',
      note: '分时回踩均价线承接强，板块协同拉升，半路低吸',
    },
    {
      code: '688981.SH',
      mode: 'daily',
      offset: 11,
      action: 'flat',
      confidence: 3,
      note: '高位放巨量滞涨且炸板率抬升，控制回撤先观望',
    },
    {
      code: '300308.SZ',
      mode: 'free',
      offset: 8,
      action: 'buy',
      confidence: 4,
      note: '缩量回踩20日线企稳，模拟建仓1手',
    },
    {
      code: '300308.SZ',
      mode: 'free',
      offset: 5,
      action: 'sell',
      confidence: 4,
      note: '冲高遇前高压力，兑现利润',
    },
    {
      code: '603019.SH',
      mode: 'minute',
      offset: 6,
      action: 'flat',
      confidence: 3,
      stepTime: '13:42',
      note: '午后拉升无量配合，防假突破不追高',
    },
  ];

  return samples.map((s, idx) => {
    const dayIdx = Math.max(30, days.length - s.offset);
    const stepDate = days[dayIdx];
    const snapDate = s.mode === 'minute' ? days[Math.max(0, dayIdx - 1)] : stepDate;
    const snap = store.sentimentByDate.get(snapDate) ?? null;
    const stock = store.stockByCode.get(s.code);
    const entry: JournalEntry = {
      id: idx + 1,
      createdAt: `${stepDate}T09:00:00Z`,
      quizId: s.mode === 'free' ? undefined : `seed-${idx + 1}`,
      mode: s.mode,
      code: s.code,
      name: stock?.name ?? s.code,
      date: stepDate,
      stepDate,
      stepTime: s.stepTime,
      action: s.action,
      confidence: s.confidence,
      note: s.note,
      sentimentSnapshot: snap,
      outcome: null,
    };
    entry.outcome = computeJournalOutcome(entry);
    return entry;
  });
}

function getJournalStorage(): JournalEntry[] {
  const existing = readLS<JournalEntry[] | null>(LS_JOURNAL, null);
  if (existing && Array.isArray(existing)) return existing;
  const seeded = seedDefaultJournal();
  writeLS(LS_JOURNAL, seeded);
  return seeded;
}

function computeJournalOutcome(entry: JournalEntry): JournalOutcome {
  const store = getStore();
  const rows = store.getDailyRows(entry.code);
  const idx = rows.findIndex((r) => r.date === entry.stepDate);
  if (idx < 0 || idx + 1 >= rows.length) {
    return {
      available: false,
      nextDate: null,
      entryPrice: null,
      executionTime: null,
      nextOpen: null,
      nextClose: null,
      nextOpenRet: null,
      nextCloseRet: null,
      correct: null,
    };
  }
  const cur = rows[idx];
  const next = rows[idx + 1];
  let entryPrice = cur.close;
  let executionTime = '15:00';
  if (entry.mode === 'minute' && entry.stepTime) {
    const minBars = store.getDayMinuteBars(entry.code, entry.stepDate);
    const targetMs = shanghaiToMs(entry.stepDate, entry.stepTime);
    const mIdx = minBars.findIndex((b) => b.t >= targetMs);
    if (mIdx >= 0) {
      const fillBar = minBars[Math.min(minBars.length - 1, mIdx + 1)];
      entryPrice = fillBar.open;
      executionTime = `${entry.stepTime} +1m`;
    }
  } else if (entry.mode === 'free') {
    entryPrice = next.open;
    executionTime = '次日开盘';
  }

  const nextOpenRet = round2(((next.open - entryPrice) / entryPrice) * 100);
  const nextCloseRet = round2(((next.close - entryPrice) / entryPrice) * 100);
  const evalRet = entry.mode === 'minute' ? nextOpenRet : nextCloseRet;
  const bullish = entry.action === 'buy' || entry.action === 'hold';
  const correct = bullish ? evalRet > 0 : evalRet <= 0;

  return {
    available: true,
    nextDate: next.date,
    entryPrice,
    executionTime,
    nextOpen: next.open,
    nextClose: next.close,
    nextOpenRet,
    nextCloseRet,
    correct,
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

function makeBucket(items: JournalEntry[]): StatBucket {
  const count = items.length;
  const evaluatedItems = items.filter((e) => e.outcome?.available && e.outcome.correct !== null);
  const evaluated = evaluatedItems.length;
  const correct = evaluatedItems.filter((e) => e.outcome?.correct === true).length;
  return {
    count,
    evaluated,
    correct,
    accuracy: evaluated > 0 ? correct / evaluated : 0,
  };
}

export const mockApi = {
  async getSettings(): Promise<Settings> {
    return getInitialSettings();
  },

  async setSettings(patch: SettingsPatch): Promise<Settings> {
    const cur = getInitialSettings();
    if (patch.dataDir !== undefined && patch.dataDir !== null) {
      const trimmed = patch.dataDir.trim();
      if (!trimmed || trimmed.includes('invalid') || trimmed.includes('错误')) {
        throw new Error('数据目录校验失败：未找到 daily/ 或 sentiment.parquet');
      }
      patch = { ...patch, dataDir: trimmed };
    }
    const next: Settings = { ...cur, ...patch };
    writeLS(LS_SETTINGS, next);
    return next;
  },

  async getMeta(): Promise<MetaInfo> {
    const store = getStore();
    const settings = getInitialSettings();
    return {
      dataDir: settings.dataDir ?? '/mock/kdojo-store',
      dailyRange: [store.tradingDays[0], store.tradingDays[store.tradingDays.length - 1]],
      minuteRange: [store.minuteStartDate, store.tradingDays[store.tradingDays.length - 1]],
      symbolCount: MOCK_STOCKS.length,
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

  async getLadder(date: string): Promise<LadderStock[]> {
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
        });
      }
    }

    // Ensure every day has at least a few realistic ladder entries for demo richness
    if (list.length < 5) {
      const rng = mulberry32(idx * 7919 + 42);
      const used = new Set(list.map((x) => x.code));
      const candidates = MOCK_STOCKS.filter((s) => !used.has(s.code));
      const need = Math.min(candidates.length, 6 - list.length);
      for (let k = 0; k < need; k++) {
        const s = candidates[(idx + k * 3) % candidates.length];
        if (used.has(s.code)) continue;
        used.add(s.code);
        const row = store.getDailyRows(s.code)[idx];
        const isBroken = k === need - 1;
        const board = isBroken ? 0 : k === 0 ? Math.min(4, 2 + Math.floor(rng() * 3)) : 1;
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
        });
      }
    }

    void targetDate;
    return list.sort((a, b) => b.board - a.board || b.amount - a.amount);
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
    const store = getStore();
    const days = store.tradingDays;
    const minIdx = params.mode === 'daily' ? 120 : days.indexOf(store.minuteStartDate);
    const maxIdx = params.mode === 'daily' ? days.length - 31 : days.length - 2;

    const candidates: Array<{ code: string; date: string }> = [];
    for (const stock of MOCK_STOCKS) {
      const rows = store.getDailyRows(stock.code);
      for (let i = Math.max(1, minIdx); i <= maxIdx; i++) {
        const r = rows[i];
        if (params.start && r.date < params.start) continue;
        if (params.end && r.date > params.end) continue;
        if (params.pool === 'limitup' && !r.isLimitUp) continue;
        if (params.pool === 'broken' && !r.broken) continue;
        if (params.pool === 'first_board' && (!r.isLimitUp || (r.board ?? 0) !== 1)) continue;
        if (params.pool === 'board2plus' && (!r.isLimitUp || (r.board ?? 0) < 2)) continue;
        candidates.push({ code: stock.code, date: r.date });
      }
    }

    // Fallback to 'all' pool if strict filter has zero hits in tiny custom date range
    let picked: { code: string; date: string };
    if (candidates.length > 0) {
      picked = candidates[Math.floor(Math.random() * candidates.length)];
    } else {
      const stock = MOCK_STOCKS[Math.floor(Math.random() * MOCK_STOCKS.length)];
      const idx = Math.max(minIdx, Math.min(maxIdx, Math.floor(minIdx + Math.random() * Math.max(1, maxIdx - minIdx))));
      picked = { code: stock.code, date: days[idx] };
    }

    return {
      quizId: `quiz-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      mode: params.mode,
      code: picked.code,
      date: picked.date,
    };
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

  async journalStats(): Promise<JournalStats> {
    const list = getJournalStorage();
    const byMode: Record<string, StatBucket> = {};
    const byAction: Record<string, StatBucket> = {};
    const bySentiment: Record<string, StatBucket> = {};

    const modeGroups: Record<string, JournalEntry[]> = {};
    const actionGroups: Record<string, JournalEntry[]> = {};
    const sentGroups: Record<string, JournalEntry[]> = {};

    for (const e of list) {
      (modeGroups[e.mode] ??= []).push(e);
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
    }

    for (const [k, items] of Object.entries(modeGroups)) byMode[k] = makeBucket(items);
    for (const [k, items] of Object.entries(actionGroups)) byAction[k] = makeBucket(items);
    for (const [k, items] of Object.entries(sentGroups)) bySentiment[k] = makeBucket(items);

    return {
      total: makeBucket(list),
      byMode,
      byAction,
      bySentiment,
    };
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
