import { useEffect, useRef, useState } from 'preact/hooks';
import type { SentimentDay, ThemeMode } from '../api/types';
import {
  formatMarketAmountYi,
  formatPct,
  formatRatePct,
  normalizeRateRatio,
  pctColorClass,
} from '../utils/format';

export type SentimentTrackKind = 'limits' | 'broken_board' | 'yday_ret';

interface SentimentCurveChartProps {
  title: string;
  subtitle: string;
  data: SentimentDay[];
  kind: SentimentTrackKind;
  theme: ThemeMode;
  selectedDate: string;
  hoveredIdx: number | null;
  viewRange: { start: number; end: number };
  onHoverIdx: (idx: number | null) => void;
  onSelectDate: (date: string) => void;
  onChangeViewRange: (range: { start: number; end: number }) => void;
  height?: number;
}

export function SentimentCurveChart({
  title,
  subtitle,
  data,
  kind,
  theme,
  selectedDate,
  hoveredIdx,
  viewRange,
  onHoverIdx,
  onSelectDate,
  onChangeViewRange,
  height = 198,
}: SentimentCurveChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(720);
  const dragRef = useRef<{ active: boolean; startX: number; origStart: number; origEnd: number; moved: boolean }>({
    active: false,
    startX: 0,
    origStart: 0,
    origEnd: 0,
    moved: false,
  });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.floor(e.contentRect.width);
        if (w > 40) setWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padLeft = kind === 'broken_board' ? 40 : 12;
  const padRight = 50;
  const padTop = 12;
  const padBottom = 22;

  const visibleStart = Math.max(0, Math.min(viewRange.start, Math.max(0, data.length - 1)));
  const visibleEnd = Math.max(visibleStart + 1, Math.min(viewRange.end, data.length));
  const slice = data.slice(visibleStart, visibleEnd);

  // Render high-DPI Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const dark = theme === 'dark';
    const bg = dark ? '#131722' : '#ffffff';
    const grid = dark ? 'rgba(42, 46, 57, 0.7)' : 'rgba(224, 227, 235, 0.9)';
    const textCol = dark ? '#8a919e' : '#5d6575';
    const crossCol = dark ? 'rgba(148, 163, 184, 0.5)' : 'rgba(71, 85, 105, 0.5)';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);

    if (slice.length === 0) {
      ctx.restore();
      return;
    }

    const n = slice.length;
    const stepX = plotW / Math.max(1, n);
    const xAt = (localIdx: number) => padLeft + (localIdx + 0.5) * stepX;

    // Horizontal grid lines
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const y = Math.round(padTop + (plotH * g) / 4) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
    }

    // Series rendering by kind
    let rightMin = 0;
    let rightMax = 100;
    let leftMax = 10;

    if (kind === 'limits') {
      rightMax = Math.max(20, ...slice.map((d) => Math.max(d.nLimitUp, d.nLimitDown))) * 1.12;
      rightMin = 0;
      const yRight = (v: number) => padTop + (1 - (v - rightMin) / (rightMax - rightMin || 1)) * plotH;

      // Red histogram: nLimitUp
      const barW = Math.max(1.5, Math.min(10, stepX * 0.62));
      ctx.fillStyle = 'rgba(239, 83, 80, 0.72)';
      for (let i = 0; i < n; i++) {
        const y = yRight(slice[i].nLimitUp);
        ctx.fillRect(xAt(i) - barW / 2, y, barW, padTop + plotH - y);
      }

      // Green line: nLimitDown
      ctx.strokeStyle = '#26a69a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = xAt(i);
        const y = yRight(slice[i].nLimitDown);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (kind === 'broken_board') {
      rightMin = 0;
      rightMax = Math.max(45, ...slice.map((d) => normalizeRateRatio(d.brokenRate) * 100)) * 1.1;
      leftMax = Math.max(6, ...slice.map((d) => d.maxBoard)) + 1;
      const yRight = (v: number) => padTop + (1 - (v - rightMin) / (rightMax - rightMin || 1)) * plotH;
      const yLeft = (v: number) => padTop + (1 - v / (leftMax || 1)) * plotH;

      // Purple bars: maxBoard (left axis)
      const barW = Math.max(1.5, Math.min(10, stepX * 0.58));
      ctx.fillStyle = 'rgba(168, 85, 247, 0.45)';
      for (let i = 0; i < n; i++) {
        const y = yLeft(slice[i].maxBoard);
        ctx.fillRect(xAt(i) - barW / 2, y, barW, padTop + plotH - y);
      }

      // Orange line: brokenRate % (right axis)
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = xAt(i);
        const y = yRight(normalizeRateRatio(slice[i].brokenRate) * 100);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Left axis ticks
      ctx.fillStyle = '#a855f7';
      ctx.font = '10px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let g = 0; g <= 4; g++) {
        const val = Math.round((leftMax * (4 - g)) / 4);
        const y = padTop + (plotH * g) / 4;
        ctx.fillText(`${val}板`, padLeft - 5, y);
      }
    } else {
      // yday_ret
      const allVals = slice.flatMap((d) => [d.ydayLimitupRet, d.ydayBoardRet]);
      const absMax = Math.max(3, ...allVals.map((v) => Math.abs(v))) * 1.15;
      rightMin = -absMax;
      rightMax = absMax;
      const yRight = (v: number) => padTop + (1 - (v - rightMin) / (rightMax - rightMin || 1)) * plotH;
      const zeroY = yRight(0);

      // Zero reference line
      ctx.strokeStyle = dark ? '#475569' : '#94a3b8';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padLeft, Math.round(zeroY) + 0.5);
      ctx.lineTo(padLeft + plotW, Math.round(zeroY) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);

      // Histogram: ydayLimitupRet
      const barW = Math.max(1.5, Math.min(10, stepX * 0.62));
      for (let i = 0; i < n; i++) {
        const v = slice[i].ydayLimitupRet;
        const y = yRight(v);
        ctx.fillStyle = v >= 0 ? 'rgba(239, 83, 80, 0.74)' : 'rgba(38, 166, 154, 0.74)';
        ctx.fillRect(xAt(i) - barW / 2, Math.min(y, zeroY), barW, Math.max(1, Math.abs(y - zeroY)));
      }

      // Sky blue line: ydayBoardRet
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = xAt(i);
        const y = yRight(slice[i].ydayBoardRet);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Right Y-axis tick labels
    ctx.fillStyle = textCol;
    ctx.font = '10px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= 4; g++) {
      const val = rightMax - ((rightMax - rightMin) * g) / 4;
      const y = padTop + (plotH * g) / 4;
      const txt =
        kind === 'limits'
          ? `${Math.round(val)}`
          : kind === 'broken_board'
          ? `${val.toFixed(0)}%`
          : `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`;
      ctx.fillText(txt, padLeft + plotW + 6, y);
    }

    // X-axis date ticks
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const tickCount = Math.min(7, Math.max(2, Math.floor(plotW / 86)));
    for (let t = 0; t < tickCount; t++) {
      const li = Math.min(n - 1, Math.round((t * (n - 1)) / Math.max(1, tickCount - 1)));
      const d = slice[li];
      if (!d) continue;
      ctx.fillText(n > 180 ? d.date.slice(0, 7) : d.date.slice(5), xAt(li), padTop + plotH + 5);
    }

    // Selected date vertical highlight line
    const selLocal = slice.findIndex((d) => d.date === selectedDate);
    if (selLocal >= 0) {
      const sx = Math.round(xAt(selLocal)) + 0.5;
      ctx.strokeStyle = 'rgba(41, 98, 255, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, padTop);
      ctx.lineTo(sx, padTop + plotH);
      ctx.stroke();
    }

    // Synchronized crosshair
    if (hoveredIdx !== null && hoveredIdx >= visibleStart && hoveredIdx < visibleEnd) {
      const lx = Math.round(xAt(hoveredIdx - visibleStart)) + 0.5;
      ctx.strokeStyle = crossCol;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(lx, padTop);
      ctx.lineTo(lx, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [width, height, slice, kind, theme, selectedDate, hoveredIdx, visibleStart, visibleEnd, padLeft, padRight, padTop, padBottom]);

  const xToGlobalIdx = (clientX: number): number | null => {
    const canvas = canvasRef.current;
    if (!canvas || slice.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const plotW = Math.max(10, width - padLeft - padRight);
    const ratio = (x - padLeft) / plotW;
    if (ratio < 0 || ratio > 1) return null;
    const localIdx = Math.max(0, Math.min(slice.length - 1, Math.floor(ratio * slice.length)));
    return visibleStart + localIdx;
  };

  const handleWheel = (e: WheelEvent) => {
    if (data.length < 10) return;
    e.preventDefault();
    const span = visibleEnd - visibleStart;
    const factor = e.deltaY > 0 ? 1.18 : 0.84;
    const newSpan = Math.max(15, Math.min(data.length, Math.round(span * factor)));
    const center = hoveredIdx ?? Math.round((visibleStart + visibleEnd) / 2);
    const ratio = (center - visibleStart) / Math.max(1, span);
    let ns = Math.round(center - ratio * newSpan);
    ns = Math.max(0, Math.min(data.length - newSpan, ns));
    onChangeViewRange({ start: ns, end: ns + newSpan });
  };

  const handleMouseDown = (e: MouseEvent) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      origStart: visibleStart,
      origEnd: visibleEnd,
      moved: false,
    };
  };

  const handleMouseMove = (e: MouseEvent) => {
    const idx = xToGlobalIdx(e.clientX);
    onHoverIdx(idx);

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      if (Math.abs(dx) > 4) dragRef.current.moved = true;
      const plotW = Math.max(10, width - padLeft - padRight);
      const span = dragRef.current.origEnd - dragRef.current.origStart;
      const shiftBars = Math.round((-dx / plotW) * span);
      const ns = Math.max(0, Math.min(data.length - span, dragRef.current.origStart + shiftBars));
      onChangeViewRange({ start: ns, end: ns + span });
    }
  };

  const handleMouseUp = (e: MouseEvent) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved) {
      const idx = xToGlobalIdx(e.clientX);
      if (idx !== null && data[idx]) {
        onSelectDate(data[idx].date);
      }
    }
  };

  const activeDay =
    (hoveredIdx !== null ? data[hoveredIdx] : null) ??
    data.find((d) => d.date === selectedDate) ??
    data[data.length - 1] ??
    null;

  return (
    <div
      style={{
        background: 'var(--bg-panel)',
        border: '1px solid var(--border)',
        borderRadius: '6px',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          borderBottom: '1px solid var(--border)',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <strong style={{ color: 'var(--text-bright)', fontSize: '12.5px' }}>{title}</strong>
          <span class="text-muted" style={{ fontSize: '11px' }}>{subtitle}</span>
        </div>

        {activeDay && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11.5px' }} class="num">
            <span class="badge badge-muted">{activeDay.date}</span>
            {kind === 'limits' && (
              <>
                <span class="text-up">涨停 <b>{activeDay.nLimitUp}</b></span>
                <span class="text-down">跌停 <b>{activeDay.nLimitDown}</b></span>
                <span class="text-muted">两市 {formatMarketAmountYi(activeDay.totalAmount)}</span>
              </>
            )}
            {kind === 'broken_board' && (
              <>
                <span class="text-warn">炸板率 <b>{formatRatePct(activeDay.brokenRate)}</b></span>
                <span class="text-purple">最高连板 <b>{activeDay.maxBoard}板</b></span>
              </>
            )}
            {kind === 'yday_ret' && (
              <>
                <span class={pctColorClass(activeDay.ydayLimitupRet)}>
                  昨涨停 <b>{formatPct(activeDay.ydayLimitupRet)}</b>
                </span>
                <span style={{ color: '#38bdf8' }}>
                  昨连板 <b>{formatPct(activeDay.ydayBoardRet)}</b>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div ref={wrapRef} style={{ width: '100%', height: `${height}px` }}>
        <canvas
          ref={canvasRef}
          style={{ width: `${width}px`, height: `${height}px`, display: 'block', cursor: 'crosshair' }}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            dragRef.current.active = false;
            onHoverIdx(null);
          }}
        />
      </div>
    </div>
  );
}
