export interface ParsedDateInput {
  kind: 'day' | 'month' | 'year';
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
  raw: string;
}

function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

/**
 * Parse flexible date inputs:
 * - "2024" -> whole year (2024-01-01 ~ 2024-12-31)
 * - "2024-09" / "2024/9" / "2024.09" / "202409" -> whole month
 * - "2024-09-24" / "2024/9/24" / "2024.09.24" / "20240924" -> exact day
 */
export function parseFlexibleDateInput(raw: string): ParsedDateInput | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYY (4 digits)
  const yearMatch = /^(\d{4})$/.exec(s);
  if (yearMatch) {
    const y = Number(yearMatch[1]);
    if (y >= 1990 && y <= 2100) {
      return { kind: 'year', start: `${y}-01-01`, end: `${y}-12-31`, raw: s };
    }
    return null;
  }

  // YYYYMM (6 digits)
  const ymCompact = /^(\d{4})(\d{2})$/.exec(s);
  if (ymCompact) {
    const y = Number(ymCompact[1]);
    const m = Number(ymCompact[2]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12) {
      const last = daysInMonth(y, m);
      return {
        kind: 'month',
        start: `${y}-${pad2(m)}-01`,
        end: `${y}-${pad2(m)}-${pad2(last)}`,
        raw: s,
      };
    }
    return null;
  }

  // YYYYMMDD (8 digits)
  const ymdCompact = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (ymdCompact) {
    const y = Number(ymdCompact[1]);
    const m = Number(ymdCompact[2]);
    const d = Number(ymdCompact[3]);
    if (isValidYmd(y, m, d)) {
      const iso = `${y}-${pad2(m)}-${pad2(d)}`;
      return { kind: 'day', start: iso, end: iso, raw: s };
    }
    return null;
  }

  // YYYY-M or YYYY/MM or YYYY.MM
  const ymSep = /^(\d{4})[-/.](\d{1,2})$/.exec(s);
  if (ymSep) {
    const y = Number(ymSep[1]);
    const m = Number(ymSep[2]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12) {
      const last = daysInMonth(y, m);
      return {
        kind: 'month',
        start: `${y}-${pad2(m)}-01`,
        end: `${y}-${pad2(m)}-${pad2(last)}`,
        raw: s,
      };
    }
    return null;
  }

  // YYYY-M-D or YYYY/MM/DD or YYYY.MM.DD
  const ymdSep = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (ymdSep) {
    const y = Number(ymdSep[1]);
    const m = Number(ymdSep[2]);
    const d = Number(ymdSep[3]);
    if (isValidYmd(y, m, d)) {
      const iso = `${y}-${pad2(m)}-${pad2(d)}`;
      return { kind: 'day', start: iso, end: iso, raw: s };
    }
    return null;
  }

  return null;
}

function isoToEpochDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

/**
 * Binary-search nearest trading day index in a sorted YYYY-MM-DD array.
 * Ties prefer the earlier trading day (mode = 'nearest'), or strict side for 'ceil'/'floor'.
 */
export function snapDateToTradingIdx(
  sortedDates: string[],
  targetIso: string,
  mode: 'nearest' | 'ceil' | 'floor' = 'nearest'
): { idx: number; date: string; exact: boolean } {
  const n = sortedDates.length;
  if (n === 0) return { idx: -1, date: targetIso, exact: false };
  if (targetIso <= sortedDates[0]) {
    return { idx: 0, date: sortedDates[0], exact: sortedDates[0] === targetIso };
  }
  if (targetIso >= sortedDates[n - 1]) {
    return { idx: n - 1, date: sortedDates[n - 1], exact: sortedDates[n - 1] === targetIso };
  }

  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = sortedDates[mid];
    if (v === targetIso) return { idx: mid, date: v, exact: true };
    if (v < targetIso) lo = mid + 1;
    else hi = mid - 1;
  }
  // Now hi < lo, sortedDates[hi] < targetIso < sortedDates[lo]
  if (mode === 'ceil') return { idx: lo, date: sortedDates[lo], exact: false };
  if (mode === 'floor') return { idx: hi, date: sortedDates[hi], exact: false };

  const tDay = isoToEpochDay(targetIso);
  const dLo = Math.abs(isoToEpochDay(sortedDates[lo]) - tDay);
  const dHi = Math.abs(tDay - isoToEpochDay(sortedDates[hi]));
  const best = dHi <= dLo ? hi : lo;
  return { idx: best, date: sortedDates[best], exact: false };
}

export function getMonthRange(year: number, month1To12: number): { start: string; end: string } {
  const last = daysInMonth(year, month1To12);
  return {
    start: `${year}-${pad2(month1To12)}-01`,
    end: `${year}-${pad2(month1To12)}-${pad2(last)}`,
  };
}

export interface SavedSentimentView {
  startDate: string;
  endDate: string;
  preset: string | null;
  selectedDate: string;
}

const LS_SENTIMENT_VIEW = 'kdojo_sentiment_view_v1';

export function loadSavedSentimentView(): SavedSentimentView | null {
  try {
    const raw = window.localStorage.getItem(LS_SENTIMENT_VIEW);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSentimentView>;
    if (typeof parsed.startDate === 'string' && typeof parsed.endDate === 'string') {
      return {
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        preset: typeof parsed.preset === 'string' ? parsed.preset : null,
        selectedDate: typeof parsed.selectedDate === 'string' ? parsed.selectedDate : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSentimentView(view: SavedSentimentView): void {
  try {
    window.localStorage.setItem(LS_SENTIMENT_VIEW, JSON.stringify(view));
  } catch {
    // ignore storage quota errors
  }
}
