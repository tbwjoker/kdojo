import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  Bar,
  NewsQuizItem,
  NewsMinuteMarker,
  NewsQuizRecentPoint,
  ThemeMode,
  UpColorMode,
} from '../api/types';
import { getChartPalette } from '../utils/chartTokens';
import {
  formatPct,
  formatPrice,
  msToShanghaiDate,
  msToShanghaiTime,
  pctColorClass,
} from '../utils/format';

// ==================== 1. Prev-60d Daily Mini Candlestick Chart ====================

export function NewsDailyMiniChart({
  bars,
  theme,
  upColor = 'red',
  height = 176,
}: {
  bars: Bar[];
  theme: ThemeMode;
  upColor?: UpColorMode;
  height?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(540);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.floor(e.contentRect.width);
        if (w > 80) setWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padLeft = 10;
  const padRight = 54;
  const padTop = 12;
  const padBottom = 22;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || bars.length === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = getChartPalette(theme, upColor);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = pal.canvasBg;
    ctx.fillRect(0, 0, width, height);

    const plotW = Math.max(10, width - padLeft - padRight);
    const totalH = Math.max(20, height - padTop - padBottom);
    const priceH = totalH * 0.72;
    const volTop = padTop + priceH + 6;
    const volH = Math.max(12, totalH - priceH - 6);

    const n = bars.length;
    const stepX = plotW / Math.max(1, n);
    const xAt = (i: number) => padLeft + (i + 0.5) * stepX;

    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 1;
    for (const b of bars) {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (b.volume > maxV) maxV = b.volume;
    }
    const padP = Math.max(0.02, (maxP - minP) * 0.08);
    minP -= padP;
    maxP += padP;
    const spanP = Math.max(0.01, maxP - minP);
    const yPrice = (v: number) => padTop + (1 - (v - minP) / spanP) * priceH;

    // Horizontal grid + right Y-axis labels
    ctx.strokeStyle = pal.gridLine;
    ctx.lineWidth = 1;
    ctx.fillStyle = pal.axisText;
    ctx.font = `10px ${pal.monoFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= 3; g++) {
      const y = Math.round(padTop + (priceH * g) / 3) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      const val = maxP - (spanP * g) / 3;
      ctx.fillText(val.toFixed(2), padLeft + plotW + 6, y);
    }

    // Candles + Volume
    const bodyW = Math.max(2, Math.min(8, stepX * 0.64));
    for (let i = 0; i < n; i++) {
      const b = bars[i];
      const x = xAt(i);
      const isUp = b.close >= b.open;
      const col = isUp ? pal.up : pal.down;

      // Wick
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yPrice(b.high));
      ctx.lineTo(Math.round(x) + 0.5, yPrice(b.low));
      ctx.stroke();

      // Body
      const yO = yPrice(b.open);
      const yC = yPrice(b.close);
      const top = Math.min(yO, yC);
      const bh = Math.max(1.2, Math.abs(yC - yO));
      ctx.fillStyle = col;
      ctx.fillRect(x - bodyW / 2, top, bodyW, bh);

      // Volume
      const vh = (b.volume / maxV) * volH;
      ctx.fillStyle = isUp ? pal.upVolume : pal.downVolume;
      ctx.fillRect(x - bodyW / 2, volTop + volH - vh, bodyW, vh);
    }

    // MA5 & MA20
    const drawMA = (period: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      let started = false;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        sum += bars[i].close;
        if (i >= period) sum -= bars[i - period].close;
        if (i >= period - 1) {
          const avg = sum / period;
          const x = xAt(i);
          const y = yPrice(avg);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
      ctx.stroke();
    };
    drawMA(5, pal.indicatorLines[0]);
    drawMA(20, pal.indicatorLines[2]);

    // X-axis date ticks
    ctx.fillStyle = pal.axisText;
    ctx.font = `10px ${pal.monoFamily}`;
    ctx.textBaseline = 'top';
    const ticks = Array.from(new Set([0, Math.floor(n / 2), n - 1]));
    for (const idx of ticks) {
      if (idx < 0 || idx >= n) continue;
      ctx.textAlign = idx === 0 ? 'left' : idx === n - 1 ? 'right' : 'center';
      ctx.fillText(msToShanghaiDate(bars[idx].t).slice(5), xAt(idx), padTop + totalH + 5);
    }

    // Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      const hx = Math.round(xAt(hoverIdx)) + 0.5;
      ctx.strokeStyle = pal.crosshairLine;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + totalH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [bars, width, height, theme, upColor, hoverIdx]);

  const activeBar = hoverIdx !== null ? bars[hoverIdx] : bars[bars.length - 1];
  const prevBar =
    hoverIdx !== null
      ? hoverIdx > 0
        ? bars[hoverIdx - 1]
        : null
      : bars.length > 1
      ? bars[bars.length - 2]
      : null;
  const activePct =
    activeBar && (prevBar?.close ?? activeBar.preClose)
      ? ((activeBar.close - (prevBar?.close ?? activeBar.preClose!)) /
          (prevBar?.close ?? activeBar.preClose!)) *
        100
      : null;

  return (
    <div class="nq-chart-card">
      <div class="nq-chart-head">
        <span style={{ fontWeight: 650, fontSize: '12px', color: 'var(--text-bright)' }}>
          前 60 日日 K 线（截至前一日，MA5 / MA20）
        </span>
        {activeBar && (
          <span class="num text-muted" style={{ fontSize: '11px', display: 'inline-flex', gap: '8px', flexWrap: 'wrap' }}>
            <span class="mono">{msToShanghaiDate(activeBar.t)}</span>
            <span>开 <b class="text-primary">{formatPrice(activeBar.open)}</b></span>
            <span>高 <b class="text-up">{formatPrice(activeBar.high)}</b></span>
            <span>低 <b class="text-down">{formatPrice(activeBar.low)}</b></span>
            <span>收 <b class="text-bright">{formatPrice(activeBar.close)}</b></span>
            <span class={pctColorClass(activePct)}><b>{formatPct(activePct)}</b></span>
          </span>
        )}
      </div>
      <div ref={wrapRef} style={{ width: '100%', height: `${height}px` }}>
        <canvas
          ref={canvasRef}
          style={{ width: `${width}px`, height: `${height}px`, display: 'block', cursor: 'crosshair' }}
          onMouseMove={(e) => {
            if (bars.length === 0) return;
            const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
            const plotW = Math.max(10, width - padLeft - padRight);
            const ratio = (e.clientX - rect.left - padLeft) / plotW;
            if (ratio < 0 || ratio > 1) setHoverIdx(null);
            else setHoverIdx(Math.max(0, Math.min(bars.length - 1, Math.floor(ratio * bars.length))));
          }}
          onMouseLeave={() => setHoverIdx(null)}
        />
      </div>
    </div>
  );
}

// ==================== 2. Reveal 1m Intraday Chart with Clickable News Markers ====================

interface ResolvedMarker {
  id: string;
  time: string;
  hhmm: string;
  barIdx: number;
  isPreMarket: boolean;
  isCatalyst: boolean;
  isPicked: boolean;
  title: string;
}

export function NewsMinuteRevealChart({
  bars,
  markers,
  items,
  correctIds,
  pickedIds,
  activeMarkerId,
  onSelectMarker,
  theme,
  upColor = 'red',
  height = 228,
}: {
  bars: Bar[];
  markers: NewsMinuteMarker[];
  items: NewsQuizItem[];
  correctIds: string[];
  pickedIds: string[];
  activeMarkerId: string | null;
  onSelectMarker: (id: string) => void;
  theme: ThemeMode;
  upColor?: UpColorMode;
  height?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(640);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.floor(e.contentRect.width);
        if (w > 80) setWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const correctSet = useMemo(() => new Set(correctIds.map(String)), [correctIds]);
  const pickedSet = useMemo(() => new Set(pickedIds.map(String)), [pickedIds]);
  const itemById = useMemo(() => {
    const m = new Map<string, NewsQuizItem>();
    for (const it of items) m.set(String(it.id), it);
    return m;
  }, [items]);

  const resolvedMarkers = useMemo<ResolvedMarker[]>(() => {
    if (bars.length === 0) return [];
    return markers.map((mk) => {
      const idStr = String(mk.id);
      const fullTime = mk.time;
      const hhmm = msToShanghaiTime(mk.t);
      const isPreMarket = mk.t < bars[0].t;
      const firstBar = bars.findIndex((bar) => bar.t >= mk.t);
      const barIdx = firstBar < 0 ? bars.length - 1 : firstBar;
      return {
        id: mk.id,
        time: fullTime,
        hhmm,
        barIdx,
        isPreMarket,
        isCatalyst: correctSet.has(idStr),
        isPicked: pickedSet.has(idStr),
        title: itemById.get(idStr)?.title ?? '电报消息',
      };
    });
  }, [bars, markers, correctSet, pickedSet, itemById]);

  const padLeft = 12;
  const padRight = 56;
  const padTop = 22;
  const padBottom = 24;

  // Store marker pixel coordinates for direct canvas click hit-testing
  const markerCoordsRef = useRef<Array<{ id: string; x: number; y: number }>>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || bars.length === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = getChartPalette(theme, upColor);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = pal.canvasBg;
    ctx.fillRect(0, 0, width, height);

    const plotW = Math.max(10, width - padLeft - padRight);
    const totalH = Math.max(20, height - padTop - padBottom);
    const priceH = totalH * 0.72;
    const volTop = padTop + priceH + 6;
    const volH = Math.max(12, totalH - priceH - 6);

    const n = bars.length;
    const preClose = bars[0].preClose ?? bars[0].open;
    let minP = preClose;
    let maxP = preClose;
    let maxV = 1;
    for (const b of bars) {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (b.volume > maxV) maxV = b.volume;
    }
    const maxDev = Math.max(preClose * 0.01, Math.abs(maxP - preClose), Math.abs(preClose - minP)) * 1.12;
    const lo = preClose - maxDev;
    const hi = preClose + maxDev;
    const spanP = Math.max(0.01, hi - lo);

    const xAt = (i: number) => padLeft + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const yPrice = (v: number) => padTop + (1 - (v - lo) / spanP) * priceH;

    // Grid & Right Y-axis (price + pct)
    ctx.strokeStyle = pal.gridLine;
    ctx.lineWidth = 1;
    ctx.font = `10px ${pal.monoFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= 4; g++) {
      const y = Math.round(padTop + (priceH * g) / 4) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      const val = hi - (spanP * g) / 4;
      const pct = ((val - preClose) / preClose) * 100;
      ctx.fillStyle = g === 2 ? pal.axisText : pct >= 0 ? pal.up : pal.down;
      ctx.fillText(`${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`, padLeft + plotW + 6, y);
    }

    // Pre-close zero dashed line
    const yZero = Math.round(yPrice(preClose)) + 0.5;
    ctx.strokeStyle = pal.preCloseLine;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, yZero);
    ctx.lineTo(padLeft + plotW, yZero);
    ctx.stroke();
    ctx.setLineDash([]);

    // Volume bars
    const barW = Math.max(1, plotW / n - 0.5);
    for (let i = 0; i < n; i++) {
      const b = bars[i];
      const prevC = i === 0 ? preClose : bars[i - 1].close;
      ctx.fillStyle = b.close >= prevC ? pal.upVolume : pal.downVolume;
      const vh = (b.volume / maxV) * volH;
      ctx.fillRect(xAt(i) - barW / 2, volTop + volH - vh, barW, vh);
    }

    // Intraday area fill & price line
    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + priceH);
    grad.addColorStop(0, pal.timeSharingAreaBottom);
    grad.addColorStop(1, pal.timeSharingAreaTop);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = yPrice(bars[i].close);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(xAt(n - 1), padTop + priceH);
    ctx.lineTo(xAt(0), padTop + priceH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // VWAP average line
    ctx.strokeStyle = pal.timeSharingAvg;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    let cumV = 0;
    let cumA = 0;
    for (let i = 0; i < n; i++) {
      cumV += bars[i].volume;
      cumA += bars[i].amount || bars[i].volume * bars[i].close;
      const avg = cumV > 0 ? cumA / cumV : bars[i].close;
      const x = xAt(i);
      const y = yPrice(avg);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Main price curve
    ctx.strokeStyle = pal.timeSharingLine;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = yPrice(bars[i].close);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // X-axis key time marks (09:30, 10:30, 11:30/13:00, 14:00, 15:00)
    ctx.fillStyle = pal.axisText;
    ctx.font = `10px ${pal.monoFamily}`;
    ctx.textBaseline = 'top';
    const keySlots = [0, 60, 120, 180, n - 1];
    for (const idx of keySlots) {
      if (idx < 0 || idx >= n) continue;
      ctx.textAlign = idx === 0 ? 'left' : idx === n - 1 ? 'right' : 'center';
      ctx.fillText(msToShanghaiTime(bars[idx].t), xAt(idx), padTop + totalH + 6);
    }

    // Plot News Markers directly on chart!
    const coords: Array<{ id: string; x: number; y: number }> = [];
    const usedX: number[] = [];
    for (const [mIdx, mk] of resolvedMarkers.entries()) {
      let mx = xAt(mk.barIdx);
      const myPrice = yPrice(bars[mk.barIdx].close);
      // Slight horizontal offset if multiple markers share barIdx 0 (pre-market)
      let stagger = 0;
      for (const ux of usedX) {
        if (Math.abs(ux - mx) < 14) stagger++;
      }
      mx = Math.min(padLeft + plotW - 10, mx + stagger * 14);
      usedX.push(mx);

      const isActive = activeMarkerId !== null && String(activeMarkerId) === String(mk.id);
      const pinColor = mk.isCatalyst ? pal.up : mk.isPicked ? pal.warn : pal.axisText;

      // Vertical pin line
      ctx.strokeStyle = isActive ? pal.accent : pinColor;
      ctx.lineWidth = isActive ? 1.8 : 1;
      ctx.setLineDash(isActive ? [] : [2, 2]);
      ctx.beginPath();
      ctx.moveTo(Math.round(mx) + 0.5, padTop);
      ctx.lineTo(Math.round(mx) + 0.5, padTop + priceH);
      ctx.stroke();
      ctx.setLineDash([]);

      // Price dot
      ctx.beginPath();
      ctx.arc(mx, myPrice, isActive ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? pal.accent : pinColor;
      ctx.fill();
      ctx.strokeStyle = pal.canvasBg;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Top badge circle (M1 / C1 etc.)
      const badgeY = padTop - 9;
      ctx.beginPath();
      ctx.arc(mx, badgeY, isActive ? 8.5 : 7.5, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? pal.accent : pinColor;
      ctx.fill();
      ctx.fillStyle = pal.textOnSolid;
      ctx.font = `700 9px ${pal.monoFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(mIdx + 1), mx, badgeY + 0.5);

      coords.push({ id: mk.id, x: mx, y: myPrice });
      coords.push({ id: mk.id, x: mx, y: badgeY });
    }
    markerCoordsRef.current = coords;

    // Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      const hx = Math.round(xAt(hoverIdx)) + 0.5;
      ctx.strokeStyle = pal.crosshairLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + totalH);
      ctx.stroke();
    }

    ctx.restore();
  }, [bars, resolvedMarkers, activeMarkerId, width, height, theme, upColor, hoverIdx]);

  const activeBar = hoverIdx !== null ? bars[hoverIdx] : bars[bars.length - 1];
  const preClose = bars[0]?.preClose ?? bars[0]?.open ?? 0;
  const activePct = activeBar && preClose ? ((activeBar.close - preClose) / preClose) * 100 : null;

  const handleCanvasClick = (e: MouseEvent) => {
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    let bestId: string | null = null;
    let bestDist = 20;
    for (const c of markerCoordsRef.current) {
      const dist = Math.hypot(c.x - cx, c.y - cy);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = c.id;
      }
    }
    if (bestId) {
      onSelectMarker(bestId);
    }
  };

  return (
    <div class="nq-chart-card" data-testid="news-reveal-minute-chart">
      <div class="nq-chart-head">
        <span style={{ fontWeight: 650, fontSize: '12px', color: 'var(--text-bright)' }}>
          当日 1 分钟分时走势与消息时间标记（点击标记高亮对应快讯）
        </span>
        {activeBar && (
          <span class="num text-muted" style={{ fontSize: '11px', display: 'inline-flex', gap: '8px' }}>
            <span class="mono">{msToShanghaiTime(activeBar.t)}</span>
            <span>价 <b class="text-bright">{formatPrice(activeBar.close)}</b></span>
            <span class={pctColorClass(activePct)}><b>{formatPct(activePct)}</b></span>
          </span>
        )}
      </div>

      {/* Interactive marker pin strip (handles pre-market + intraday cleanly) */}
      {resolvedMarkers.length > 0 && (
        <div class="nq-marker-strip">
          {resolvedMarkers.map((mk, idx) => {
            const isActive = activeMarkerId !== null && String(activeMarkerId) === String(mk.id);
            return (
              <button
                key={String(mk.id)}
                type="button"
                data-testid={`news-marker-btn-${idx}`}
                class={`nq-marker-pill ${mk.isCatalyst ? 'catalyst' : mk.isPicked ? 'false-pick' : ''} ${
                  isActive ? 'active' : ''
                }`}
                onClick={() => onSelectMarker(mk.id)}
              >
                <span class="nq-marker-num num">{idx + 1}</span>
                <span class="mono">{mk.isPreMarket ? `盘前 ${mk.hhmm}` : mk.hhmm}</span>
                <span class="nq-marker-label">
                  {mk.isCatalyst ? '催化' : mk.isPicked ? '误选' : '干扰'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div ref={wrapRef} style={{ width: '100%', height: `${height}px` }}>
        <canvas
          ref={canvasRef}
          style={{ width: `${width}px`, height: `${height}px`, display: 'block', cursor: 'pointer' }}
          onClick={handleCanvasClick}
          onMouseMove={(e) => {
            if (bars.length === 0) return;
            const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
            const plotW = Math.max(10, width - padLeft - padRight);
            const ratio = (e.clientX - rect.left - padLeft) / plotW;
            if (ratio < 0 || ratio > 1) setHoverIdx(null);
            else setHoverIdx(Math.max(0, Math.min(bars.length - 1, Math.round(ratio * (bars.length - 1)))));
          }}
          onMouseLeave={() => setHoverIdx(null)}
        />
      </div>
    </div>
  );
}

// ==================== 3. Recent 20 Quizzes Trend Chart ====================

export function NewsTrendChart({
  recent,
  theme,
}: {
  recent: NewsQuizRecentPoint[];
  theme: ThemeMode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(540);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const height = 148;

  const series = useMemo(() => {
    const slice = recent.slice(-20);
    let hitSum = 0;
    let dirSum = 0;
    return slice.map((pt, i) => {
      if (pt.hit) hitSum++;
      if (pt.directionCorrect) dirSum++;
      return {
        ...pt,
        cumHitPct: (hitSum / (i + 1)) * 100,
        cumDirPct: (dirSum / (i + 1)) * 100,
      };
    });
  }, [recent]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.floor(e.contentRect.width);
        if (w > 60) setWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padLeft = 36;
  const padRight = 16;
  const padTop = 14;
  const padBottom = 24;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = getChartPalette(theme, 'red');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = pal.canvasBg;
    ctx.fillRect(0, 0, width, height);

    if (series.length === 0) {
      ctx.restore();
      return;
    }

    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);
    const n = series.length;
    const xAt = (i: number) => (n === 1 ? padLeft + plotW / 2 : padLeft + ((i + 0.5) / n) * plotW);
    const yPct = (v: number) => padTop + (1 - v / 100) * plotH;

    // Horizontal grid
    ctx.strokeStyle = pal.gridLine;
    ctx.lineWidth = 1;
    ctx.fillStyle = pal.axisText;
    ctx.font = `10px ${pal.monoFamily}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [0, 50, 100]) {
      const y = Math.round(yPct(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.fillText(`${v}%`, padLeft - 6, y);
    }

    // Per-quiz precision bars
    const barW = Math.max(6, Math.min(20, (plotW / n) * 0.45));
    for (let i = 0; i < n; i++) {
      const p = series[i];
      const bh = Math.max(2, p.precision * plotH * 0.7);
      ctx.fillStyle = p.hit ? pal.accentSoft : pal.downSoft;
      ctx.fillRect(xAt(i) - barW / 2, padTop + plotH - bh, barW, bh);
    }

    // Cumulative hit-rate line
    ctx.strokeStyle = pal.up;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    series.forEach((p, i) => {
      const x = xAt(i);
      const y = yPct(p.cumHitPct);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Cumulative direction accuracy line
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 2]);
    ctx.beginPath();
    series.forEach((p, i) => {
      const x = xAt(i);
      const y = yPct(p.cumDirPct);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Dots & index ticks
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = yPct(series[i].cumHitPct);
      ctx.beginPath();
      ctx.arc(x, y, hoverIdx === i ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = series[i].hit ? pal.up : pal.down;
      ctx.fill();
      ctx.strokeStyle = pal.canvasBg;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (n <= 10 || i === 0 || i === n - 1 || (i + 1) % 5 === 0) {
        ctx.fillStyle = pal.axisText;
        ctx.font = `10px ${pal.monoFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(`#${i + 1}`, x, padTop + plotH + 6);
      }
    }

    ctx.restore();
  }, [series, width, height, theme, hoverIdx]);

  const active = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div data-testid="news-trend-chart">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
        <span style={{ fontSize: '12px', fontWeight: 650, color: 'var(--text-bright)' }}>
          最近 {series.length} 题趋势（红线累计命中率 · 蓝虚线方向正确率 · 底柱单题精确率）
        </span>
        {active && (
          <span class="num text-muted" style={{ fontSize: '11px' }}>
            <b class="text-primary">{active.name ?? active.code ?? active.date}</b> ·{' '}
            {active.hit ? <span class="text-up">命中催化</span> : <span class="text-down">未命中</span>} ·{' '}
            {active.directionCorrect ? <span class="text-up">方向对</span> : <span class="text-down">方向错</span>} ·
            精确率 {(active.precision * 100).toFixed(0)}%
          </span>
        )}
      </div>

      {series.length === 0 ? (
        <div class="text-muted" style={{ padding: '20px 0', textAlign: 'center', fontSize: '12px' }}>
          完成首道新闻辨析题后，将自动绘制最近 20 题趋势
        </div>
      ) : (
        <div ref={wrapRef} style={{ width: '100%', height: `${height}px`, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
          <canvas
            ref={canvasRef}
            style={{ width: `${width}px`, height: `${height}px`, display: 'block', cursor: 'crosshair' }}
            onMouseMove={(e) => {
              const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
              const plotW = Math.max(10, width - padLeft - padRight);
              const ratio = (e.clientX - rect.left - padLeft) / plotW;
              if (ratio < 0 || ratio > 1) setHoverIdx(null);
              else setHoverIdx(Math.max(0, Math.min(series.length - 1, Math.floor(ratio * series.length))));
            }}
            onMouseLeave={() => setHoverIdx(null)}
          />
        </div>
      )}
    </div>
  );
}
