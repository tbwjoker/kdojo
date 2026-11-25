import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { OverviewBucket, SentimentDay, SentimentOverviewBucket, ThemeMode } from '../api/types';
import { getChartPalette } from '../utils/chartTokens';
import { formatRatePct } from '../utils/format';

interface SentimentOverviewSliderProps {
  overview: SentimentOverviewBucket[];
  bucket: OverviewBucket;
  onChangeBucket: (b: OverviewBucket) => void;
  series: SentimentDay[];
  viewRange: { start: number; end: number };
  theme: ThemeMode;
  onChangeViewRange: (range: { start: number; end: number }) => void;
  onResetAll: () => void;
}

type DragMode = 'move' | 'left' | 'right' | null;

const MIN_VISIBLE_BARS = 8;

export function SentimentOverviewSlider({
  overview,
  bucket,
  onChangeBucket,
  series,
  viewRange,
  theme,
  onChangeViewRange,
  onResetAll,
}: SentimentOverviewSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(720);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [dragging, setDragging] = useState<DragMode>(null);

  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    origStart: number;
    origEnd: number;
  }>({ mode: null, startX: 0, origStart: 0, origEnd: 0 });

  const height = 54;
  const padX = 6;

  useEffect(() => {
    const el = trackRef.current;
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

  const totalBars = series.length;
  const clampedStart = Math.max(0, Math.min(viewRange.start, Math.max(0, totalBars - 1)));
  const clampedEnd = Math.max(clampedStart + 1, Math.min(viewRange.end, totalBars));

  const startRatio = totalBars > 0 ? clampedStart / totalBars : 0;
  const endRatio = totalBars > 0 ? clampedEnd / totalBars : 1;

  // Compute year tick labels on overview
  const yearTicks = useMemo(() => {
    if (overview.length === 0) return [];
    const seen = new Set<string>();
    const ticks: Array<{ idx: number; year: string }> = [];
    for (let i = 0; i < overview.length; i++) {
      const y = overview[i].start.slice(0, 4);
      if (!seen.has(y)) {
        seen.add(y);
        ticks.push({ idx: i, year: y });
      }
    }
    return ticks;
  }, [overview]);

  // Draw mini full-history limit-up curve on high-DPI canvas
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

    ctx.fillStyle = pal.surfaceBg;
    ctx.fillRect(0, 0, width, height);

    const plotW = Math.max(10, width - padX * 2);
    const topPad = 6;
    const bottomPad = 16;
    const plotH = Math.max(10, height - topPad - bottomPad);

    if (overview.length > 0) {
      const maxVal = Math.max(30, ...overview.map((b) => b.nLimitUpAvg)) * 1.1;
      const n = overview.length;
      const xAt = (i: number) => padX + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
      const yAt = (v: number) => topPad + (1 - v / maxVal) * plotH;

      // Year vertical gridlines & bottom ticks
      ctx.strokeStyle = pal.gridLine;
      ctx.lineWidth = 1;
      ctx.fillStyle = pal.axisText;
      ctx.font = `9.5px ${pal.monoFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const minSpacing = 44;
      let lastTickX = -999;
      for (const tick of yearTicks) {
        const x = Math.round(xAt(tick.idx)) + 0.5;
        if (x - lastTickX < minSpacing) continue;
        lastTickX = x;
        ctx.beginPath();
        ctx.moveTo(x, topPad);
        ctx.lineTo(x, topPad + plotH);
        ctx.stroke();
        ctx.fillText(tick.year, Math.min(width - 30, x + 2), height - 2);
      }

      // Filled area curve for limit-up average
      ctx.beginPath();
      ctx.moveTo(xAt(0), topPad + plotH);
      for (let i = 0; i < n; i++) {
        ctx.lineTo(xAt(i), yAt(overview[i].nLimitUpAvg));
      }
      ctx.lineTo(xAt(n - 1), topPad + plotH);
      ctx.closePath();
      ctx.fillStyle = pal.upSoft;
      ctx.fill();

      // Line stroke
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = xAt(i);
        const y = yAt(overview[i].nLimitUpAvg);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = pal.up;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Hovered bucket hairline
      if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
        const hx = Math.round(xAt(hoverIdx)) + 0.5;
        ctx.strokeStyle = pal.crosshairLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, topPad);
        ctx.lineTo(hx, topPad + plotH);
        ctx.stroke();
      }
    }

    ctx.restore();
  }, [width, height, overview, theme, yearTicks, hoverIdx]);

  // Global mouse drag handling for smooth panning and edge resizing
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const ds = dragStateRef.current;
      if (!ds.mode || totalBars <= 0) return;
      const plotW = Math.max(10, width - padX * 2);
      const dxRatio = (e.clientX - ds.startX) / plotW;
      const deltaBars = Math.round(dxRatio * totalBars);
      const minSpan = Math.min(MIN_VISIBLE_BARS, totalBars);

      if (ds.mode === 'move') {
        const span = ds.origEnd - ds.origStart;
        const ns = Math.max(0, Math.min(totalBars - span, ds.origStart + deltaBars));
        onChangeViewRange({ start: ns, end: ns + span });
      } else if (ds.mode === 'left') {
        const maxStart = Math.max(0, ds.origEnd - minSpan);
        const ns = Math.max(0, Math.min(maxStart, ds.origStart + deltaBars));
        onChangeViewRange({ start: ns, end: ds.origEnd });
      } else if (ds.mode === 'right') {
        const minEnd = Math.min(totalBars, ds.origStart + minSpan);
        const ne = Math.max(minEnd, Math.min(totalBars, ds.origEnd + deltaBars));
        onChangeViewRange({ start: ds.origStart, end: ne });
      }
    };
    const onUp = () => {
      dragStateRef.current.mode = null;
      setDragging(null);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, totalBars, width, onChangeViewRange]);

  const beginDrag = (mode: DragMode, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragStateRef.current = {
      mode,
      startX: e.clientX,
      origStart: clampedStart,
      origEnd: clampedEnd,
    };
    setDragging(mode);
  };

  const handleTrackMouseDown = (e: MouseEvent) => {
    if (totalBars === 0) return;
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const plotW = Math.max(10, rect.width - padX * 2);
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left - padX) / plotW));
    const centerIdx = Math.round(ratio * totalBars);
    const span = clampedEnd - clampedStart;
    const ns = Math.max(0, Math.min(totalBars - span, Math.round(centerIdx - span / 2)));
    onChangeViewRange({ start: ns, end: ns + span });
  };

  const handleTrackMouseMove = (e: MouseEvent) => {
    if (overview.length === 0) return;
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const plotW = Math.max(10, rect.width - padX * 2);
    const ratio = (e.clientX - rect.left - padX) / plotW;
    if (ratio < 0 || ratio > 1) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.max(0, Math.min(overview.length - 1, Math.round(ratio * (overview.length - 1))));
    setHoverIdx(idx);
  };

  const plotW = Math.max(10, width - padX * 2);
  const selLeftPx = padX + startRatio * plotW;
  const selRightPx = padX + endRatio * plotW;
  const selWidthPx = Math.max(14, selRightPx - selLeftPx);
  const clampedSelLeft = Math.min(selLeftPx, width - padX - selWidthPx);

  const hoveredBucket = hoverIdx !== null ? overview[hoverIdx] : null;
  const visibleStartDate = series[clampedStart]?.date ?? '--';
  const visibleEndDate = series[Math.max(0, clampedEnd - 1)]?.date ?? '--';

  return (
    <div class="overview-nav-card" data-testid="sentiment-overview-slider">
      <div class="overview-nav-head">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <span class="overview-nav-title">全历史缩略导航</span>
          <span class="badge badge-muted mono" style={{ fontSize: '10.5px' }}>
            {visibleStartDate} ~ {visibleEndDate} ({clampedEnd - clampedStart} 交易日)
          </span>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
          {hoveredBucket ? (
            <span class="text-muted num" style={{ fontSize: '11px' }}>
              <span class="mono">{hoveredBucket.start}</span> 均涨停{' '}
              <b class="text-up">{hoveredBucket.nLimitUpAvg.toFixed(0)}</b> · 炸板{' '}
              <b>{formatRatePct(hoveredBucket.brokenRateAvg)}</b> · 最高{' '}
              <b class="text-board">{hoveredBucket.maxBoardMax}板</b>
            </span>
          ) : (
            <span class="text-muted" style={{ fontSize: '10.5px' }}>
              拖动窗口平移 · 拖拽左右边缩放 · 双击看全部
            </span>
          )}

          <div class="seg-group" role="group" aria-label="缩略粒度">
            <button
              type="button"
              class={`seg-btn ${bucket === 'week' ? 'active' : ''}`}
              style={{ height: '18px', padding: '0 6px', fontSize: '10.5px' }}
              onClick={() => onChangeBucket('week')}
            >
              周
            </button>
            <button
              type="button"
              class={`seg-btn ${bucket === 'month' ? 'active' : ''}`}
              style={{ height: '18px', padding: '0 6px', fontSize: '10.5px' }}
              onClick={() => onChangeBucket('month')}
            >
              月
            </button>
          </div>
        </div>
      </div>

      <div
        ref={trackRef}
        class={`overview-track ${dragging ? `dragging-${dragging}` : ''}`}
        style={{ height: `${height}px` }}
        onMouseDown={handleTrackMouseDown}
        onMouseMove={handleTrackMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        onDblClick={onResetAll}
      >
        <canvas
          ref={canvasRef}
          style={{ width: `${width}px`, height: `${height}px`, display: 'block' }}
        />

        {/* Dimmed masks outside selected window */}
        <div
          class="overview-mask"
          style={{ left: 0, width: `${Math.max(0, clampedSelLeft)}px` }}
        />
        <div
          class="overview-mask"
          style={{
            left: `${clampedSelLeft + selWidthPx}px`,
            right: 0,
          }}
        />

        {/* Interactive selection window */}
        <div
          class="overview-window"
          data-testid="overview-window"
          style={{
            left: `${clampedSelLeft}px`,
            width: `${selWidthPx}px`,
          }}
          onMouseDown={(e) => beginDrag('move', e)}
        >
          <div
            class="overview-handle left"
            data-testid="overview-handle-left"
            onMouseDown={(e) => beginDrag('left', e)}
            title="拖拽左边界调整起始日期"
          >
            <span class="overview-grip" />
          </div>
          <div
            class="overview-handle right"
            data-testid="overview-handle-right"
            onMouseDown={(e) => beginDrag('right', e)}
            title="拖拽右边界调整结束日期"
          >
            <span class="overview-grip" />
          </div>
        </div>
      </div>
    </div>
  );
}
