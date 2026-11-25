import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  PhaseCheckin,
  SentimentDay,
  StatBucket,
  ThemeMode,
} from '../api/types';
import { getChartPalette } from '../utils/chartTokens';
import {
  PHASE_LABELS,
  PHASE_ORDER,
  formatPct,
  formatRatePct,
  normalizeRateRatio,
  pctColorClass,
} from '../utils/format';
import { tip } from './Tooltip';

// ==================== 1. Phase Calendar Heatmap (Stage 1) ====================

interface PhaseHeatmapProps {
  checkins: PhaseCheckin[];
  anchorDate: string; // latest trading day YYYY-MM-DD
  selectedDate: string | null;
  onSelectCheckin: (c: PhaseCheckin) => void;
}

function isoDateOffset(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function PhaseHeatmap({
  checkins,
  anchorDate,
  selectedDate,
  onSelectCheckin,
}: PhaseHeatmapProps) {
  const byDate = useMemo(() => {
    const m = new Map<string, PhaseCheckin>();
    for (const c of checkins) m.set(c.date, c);
    return m;
  }, [checkins]);

  // Build 16 weeks (112 calendar days) aligned to Mon..Sun columns ending on week containing anchorDate
  const weeks = useMemo(() => {
    const endIso = anchorDate || new Date().toISOString().slice(0, 10);
    const endDt = new Date(`${endIso}T00:00:00Z`);
    const dow = (endDt.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
    const sundayEnd = isoDateOffset(endIso, 6 - dow);
    const numWeeks = 16;
    const startMonday = isoDateOffset(sundayEnd, -(numWeeks * 7 - 1));

    const cols: Array<{ monthLabel: string; days: Array<{ iso: string; isFuture: boolean; isWeekend: boolean }> }> = [];
    let lastMonth = '';
    for (let w = 0; w < numWeeks; w++) {
      const days: Array<{ iso: string; isFuture: boolean; isWeekend: boolean }> = [];
      for (let r = 0; r < 7; r++) {
        const iso = isoDateOffset(startMonday, w * 7 + r);
        days.push({
          iso,
          isFuture: iso > endIso,
          isWeekend: r >= 5,
        });
      }
      const mStr = days[0].iso.slice(5, 7);
      const monthLabel = mStr !== lastMonth ? `${Number(mStr)}月` : '';
      lastMonth = mStr;
      cols.push({ monthLabel, days });
    }
    return cols;
  }, [anchorDate]);

  return (
    <div class="heatmap-wrap" data-testid="phase-heatmap">
      <div class="heatmap-months">
        <span class="heatmap-row-spacer" />
        {weeks.map((w, idx) => (
          <span key={idx} class="heatmap-month-lbl num">
            {w.monthLabel}
          </span>
        ))}
      </div>

      <div class="heatmap-body">
        <div class="heatmap-weekdays">
          <span>一</span>
          <span />
          <span>三</span>
          <span />
          <span>五</span>
          <span />
          <span />
        </div>
        <div class="heatmap-grid">
          {weeks.map((w, wIdx) => (
            <div key={wIdx} class="heatmap-col">
              {w.days.map((d) => {
                const hit = byDate.get(d.iso);
                const cls = hit
                  ? `hm-cell phase-${hit.phase} checked ${selectedDate === d.iso ? 'selected' : ''}`
                  : d.isFuture
                  ? 'hm-cell future'
                  : d.isWeekend
                  ? 'hm-cell weekend'
                  : 'hm-cell empty';
                const tipText = hit
                  ? `${hit.date} · ${PHASE_LABELS[hit.phase]}${hit.note ? `：${hit.note}` : ''}`
                  : `${d.iso}（未打卡）`;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    class={cls}
                    disabled={!hit}
                    onClick={() => hit && onSelectCheckin(hit)}
                    {...tip(tipText, undefined, 'top')}
                    aria-label={tipText}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div class="heatmap-legend">
        <span class="text-muted" style={{ fontSize: '10.5px' }}>
          阶段图例：
        </span>
        {PHASE_ORDER.map((p) => (
          <span key={p} class="heatmap-legend-item">
            <span class={`hm-swatch phase-${p}`} />
            {PHASE_LABELS[p]}
          </span>
        ))}
      </div>
    </div>
  );
}

// ==================== 2. Practice Mini 20-Day Spark Chart (Stage 1) ====================

export function PracticeMiniChart({
  title,
  valueText,
  valueClass,
  values,
  color,
  zeroLine = false,
  formatVal,
}: {
  title: string;
  valueText: string;
  valueClass?: string;
  values: number[];
  color: string;
  zeroLine?: boolean;
  formatVal?: (v: number) => string;
}) {
  const w = 220;
  const h = 58;
  const padX = 4;
  const padY = 6;
  const minVal = values.length ? Math.min(...values, zeroLine ? 0 : Infinity) : 0;
  const maxVal = values.length ? Math.max(...values, zeroLine ? 0 : -Infinity) : 1;
  const span = maxVal - minVal || 1;
  const n = values.length;

  const pts = values.map((v, i) => {
    const x = padX + (n <= 1 ? (w - padX * 2) / 2 : (i / (n - 1)) * (w - padX * 2));
    const y = padY + (1 - (v - minVal) / span) * (h - padY * 2);
    return { x, y };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    pts.length > 1
      ? `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(h - padY).toFixed(1)} L${pts[0].x.toFixed(1)},${(h - padY).toFixed(1)} Z`
      : '';
  const zeroY = padY + (1 - (0 - minVal) / span) * (h - padY * 2);
  const lastPt = pts[pts.length - 1];

  return (
    <div class="practice-metric-card">
      <div class="practice-metric-head">
        <span class="kv-label" style={{ marginBottom: 0 }}>
          {title}
        </span>
        <span class={`num ${valueClass ?? 'text-bright'}`} style={{ fontSize: '14px', fontWeight: 700 }}>
          {valueText}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} class="practice-mini-svg" preserveAspectRatio="none">
        {zeroLine && (
          <line
            x1={padX}
            y1={zeroY}
            x2={w - padX}
            y2={zeroY}
            stroke="var(--border-strong)"
            stroke-width="1"
            stroke-dasharray="3 3"
          />
        )}
        {areaPath && <path d={areaPath} fill={color} fill-opacity="0.12" />}
        {linePath && (
          <path d={linePath} fill="none" stroke={color} stroke-width="1.8" stroke-linejoin="round" />
        )}
        {lastPt && (
          <circle cx={lastPt.x} cy={lastPt.y} r="3.2" fill={color} stroke="var(--bg-panel)" stroke-width="1.4" />
        )}
      </svg>
      <div class="practice-metric-foot num text-muted">
        <span>近20日低 {formatVal ? formatVal(minVal) : minVal.toFixed(0)}</span>
        <span>高 {formatVal ? formatVal(maxVal) : maxVal.toFixed(0)}</span>
      </div>
    </div>
  );
}

// ==================== 3. Practice Reveal Chart: T-20 .. T+20 Limit-Ups ====================

export function PracticeRevealChart({
  windowData,
  anchorIndex,
  theme,
}: {
  windowData: SentimentDay[];
  anchorIndex: number;
  theme: ThemeMode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(560);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const height = 168;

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

  const padLeft = 14;
  const padRight = 44;
  const padTop = 18;
  const padBottom = 24;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || windowData.length === 0) return;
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

    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);
    const n = windowData.length;
    const stepX = plotW / Math.max(1, n);
    const xAt = (i: number) => padLeft + (i + 0.5) * stepX;

    // Subtle shaded background for future half (T+1 .. T+20)
    const splitX = xAt(anchorIndex);
    ctx.fillStyle = pal.accentSoft;
    ctx.fillRect(splitX, padTop, padLeft + plotW - splitX, plotH);

    // Horizontal grid lines
    ctx.strokeStyle = pal.gridLine;
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const y = Math.round(padTop + (plotH * g) / 4) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
    }

    const maxVal = Math.max(30, ...windowData.map((d) => Math.max(d.nLimitUp, d.nLimitDown))) * 1.12;
    const yAt = (v: number) => padTop + (1 - v / maxVal) * plotH;

    // Bars for nLimitUp
    const barW = Math.max(2, Math.min(10, stepX * 0.6));
    for (let i = 0; i < n; i++) {
      const y = yAt(windowData[i].nLimitUp);
      ctx.fillStyle = i === anchorIndex ? pal.accent : i > anchorIndex ? pal.up : pal.upVolume;
      ctx.fillRect(xAt(i) - barW / 2, y, barW, padTop + plotH - y);
    }

    // Green line for nLimitDown
    ctx.strokeStyle = pal.down;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = yAt(windowData[i].nLimitDown);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Vertical anchor marker line at T0
    const ax = Math.round(splitX) + 0.5;
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(ax, padTop);
    ctx.lineTo(ax, padTop + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Label T0
    ctx.fillStyle = pal.accent;
    ctx.font = `600 10px ${pal.monoFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`T0 (${windowData[anchorIndex]?.date ?? ''})`, Math.min(width - 70, Math.max(60, ax)), padTop - 3);

    // Right Y-axis ticks
    ctx.fillStyle = pal.axisText;
    ctx.font = `10px ${pal.monoFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= 4; g++) {
      const val = Math.round((maxVal * (4 - g)) / 4);
      ctx.fillText(String(val), padLeft + plotW + 6, padTop + (plotH * g) / 4);
    }

    // X-axis relative ticks
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const keyIdxs = [0, Math.floor(anchorIndex / 2), anchorIndex, Math.floor((anchorIndex + n - 1) / 2), n - 1];
    for (const idx of new Set(keyIdxs)) {
      if (idx < 0 || idx >= n) continue;
      const rel = idx - anchorIndex;
      const lbl = rel === 0 ? 'T0' : rel > 0 ? `T+${rel}` : `T${rel}`;
      ctx.fillText(lbl, xAt(idx), padTop + plotH + 6);
    }

    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      const hx = Math.round(xAt(hoverIdx)) + 0.5;
      ctx.strokeStyle = pal.crosshairLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();
    }

    ctx.restore();
  }, [width, height, windowData, anchorIndex, theme, hoverIdx]);

  const active = hoverIdx !== null ? windowData[hoverIdx] : windowData[anchorIndex];
  const activeRel = hoverIdx !== null ? hoverIdx - anchorIndex : 0;

  return (
    <div class="practice-reveal-chart-box">
      <div class="curve-card-head" style={{ padding: '6px 10px' }}>
        <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-bright)' }}>
          前后 20 交易日涨停家数走势（浅蓝底为 T0 后 20 日验证区）
        </span>
        {active && (
          <span class="num" style={{ fontSize: '11px', display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
            <span class="badge badge-muted mono">
              {activeRel === 0 ? 'T0' : activeRel > 0 ? `T+${activeRel}` : `T${activeRel}`} · {active.date}
            </span>
            <span class="text-up">涨停 <b>{active.nLimitUp}</b></span>
            <span class="text-down">跌停 <b>{active.nLimitDown}</b></span>
            <span class="text-warn">炸板 <b>{formatRatePct(active.brokenRate)}</b></span>
            <span class={pctColorClass(active.ydayLimitupRet)}>昨涨停 <b>{formatPct(active.ydayLimitupRet)}</b></span>
          </span>
        )}
      </div>
      <div ref={wrapRef} style={{ width: '100%', height: `${height}px` }}>
        <canvas
          ref={canvasRef}
          style={{ width: `${width}px`, height: `${height}px`, display: 'block', cursor: 'crosshair' }}
          onMouseMove={(e) => {
            const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
            const plotW = Math.max(10, width - padLeft - padRight);
            const ratio = (e.clientX - rect.left - padLeft) / plotW;
            if (ratio < 0 || ratio > 1) {
              setHoverIdx(null);
            } else {
              setHoverIdx(Math.max(0, Math.min(windowData.length - 1, Math.floor(ratio * windowData.length))));
            }
          }}
          onMouseLeave={() => setHoverIdx(null)}
        />
      </div>
    </div>
  );
}

// ==================== 4. Stage 3 Confidence Comparison Bar Chart ====================

export function ConfidenceCompareChart({
  byConfidence,
}: {
  byConfidence: Record<string, StatBucket> | undefined;
}) {
  const sumLevels = (levels: string[]) => {
    let count = 0;
    let evaluated = 0;
    let correct = 0;
    for (const lv of levels) {
      const b = byConfidence?.[lv];
      if (!b) continue;
      count += b.count;
      evaluated += b.evaluated;
      correct += b.correct;
    }
    return {
      count,
      evaluated,
      correct,
      accuracy: evaluated > 0 ? correct / evaluated : null,
    };
  };

  const high = sumLevels(['4', '5']);
  const mid = sumLevels(['3']);
  const low = sumLevels(['1', '2']);

  const highPct = (high.accuracy ?? 0) * 100;
  const lowPct = (low.accuracy ?? 0) * 100;
  const midPct = (mid.accuracy ?? 0) * 100;
  const isCalibrated =
    high.evaluated > 0 && low.evaluated > 0 && (high.accuracy ?? 0) > (low.accuracy ?? 0);

  return (
    <div class="conf-compare-box" data-testid="confidence-compare-chart">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
        <span style={{ fontWeight: 650, fontSize: '12.5px', color: 'var(--text-bright)' }}>
          高信心 (4–5分) vs 低信心 (1–2分) 正确率对比
        </span>
        {high.evaluated > 0 && low.evaluated > 0 ? (
          <span class={`badge ${isCalibrated ? 'badge-up' : 'badge-warn'}`}>
            {isCalibrated
              ? `校准良好 (+${(highPct - lowPct).toFixed(1)}%)`
              : `高信心暂未领先 (${(highPct - lowPct).toFixed(1)}%)`}
          </span>
        ) : (
          <span class="badge badge-muted">样本积累中</span>
        )}
      </div>

      {/* Side-by-side column bars */}
      <div class="conf-cols-wrap">
        {[
          { label: '高信心 (4–5分)', data: high, pct: highPct, tone: 'high' },
          { label: '中信心 (3分)', data: mid, pct: midPct, tone: 'mid' },
          { label: '低信心 (1–2分)', data: low, pct: lowPct, tone: 'low' },
        ].map((g) => (
          <div key={g.label} class="conf-col-item">
            <div class="conf-col-stage">
              <div class="conf-col-val num">
                {g.data.evaluated > 0 ? `${g.pct.toFixed(1)}%` : '--'}
              </div>
              <div class="conf-col-track">
                <div class="conf-ref-line" style={{ bottom: '55%' }} />
                <div
                  class={`conf-col-bar tone-${g.tone}`}
                  style={{ height: `${g.data.evaluated > 0 ? Math.max(4, Math.min(100, g.pct)) : 0}%` }}
                />
              </div>
            </div>
            <div class="conf-col-label">{g.label}</div>
            <div class="conf-col-sub num text-muted">
              {g.data.correct}/{g.data.evaluated} (共{g.data.count}笔)
            </div>
          </div>
        ))}
      </div>

      {/* Fine-grained 1..5 strip */}
      <div class="conf-fine-grid num">
        {['1', '2', '3', '4', '5'].map((lv) => {
          const b = byConfidence?.[lv];
          const acc = b && b.evaluated > 0 ? `${((b.accuracy ?? 0) * 100).toFixed(0)}%` : '--';
          return (
            <div key={lv} class="conf-fine-cell">
              <span class="text-muted">{lv}分</span>
              <b class={b && (b.accuracy ?? 0) >= 0.55 ? 'text-up' : 'text-primary'}>{acc}</b>
              <span class="text-muted" style={{ fontSize: '10px' }}>
                {b?.count ?? 0}笔
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ==================== 5. Monthly Review Accuracy Curve (byMonth) ====================

export function MonthlyAccuracyChart({
  byMonth,
  theme,
}: {
  byMonth: Record<string, StatBucket> | undefined;
  theme: ThemeMode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(460);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const height = 162;

  const points = useMemo(() => {
    return Object.entries(byMonth ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, bucket]) => ({
        month,
        bucket,
        accPct: bucket.evaluated > 0 ? (bucket.accuracy ?? 0) * 100 : 0,
      }));
  }, [byMonth]);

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
  const padRight = 18;
  const padTop = 16;
  const padBottom = 26;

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

    if (points.length === 0) {
      ctx.restore();
      return;
    }

    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);
    const n = points.length;
    const xAt = (i: number) =>
      n === 1 ? padLeft + plotW / 2 : padLeft + ((i + 0.5) / n) * plotW;
    const yAcc = (pct: number) => padTop + (1 - pct / 100) * plotH;

    // Horizontal grid lines (0, 25, 50, 75, 100%)
    ctx.strokeStyle = pal.gridLine;
    ctx.lineWidth = 1;
    ctx.fillStyle = pal.axisText;
    ctx.font = `10px ${pal.monoFamily}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [0, 25, 50, 75, 100]) {
      const y = Math.round(yAcc(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.fillText(`${v}%`, padLeft - 6, y);
    }

    // 55% pass reference line
    const y55 = Math.round(yAcc(55)) + 0.5;
    ctx.strokeStyle = pal.warn;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, y55);
    ctx.lineTo(padLeft + plotW, y55);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle volume bars behind line
    const maxCnt = Math.max(5, ...points.map((p) => p.bucket.count));
    const barW = Math.max(10, Math.min(34, (plotW / Math.max(1, n)) * 0.42));
    ctx.fillStyle = pal.accentSoft;
    for (let i = 0; i < n; i++) {
      const bh = (points[i].bucket.count / maxCnt) * (plotH * 0.45);
      ctx.fillRect(xAt(i) - barW / 2, padTop + plotH - bh, barW, bh);
    }

    // Accuracy line
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = yAcc(points[i].accPct);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Dots & value labels
    for (let i = 0; i < n; i++) {
      const x = xAt(i);
      const y = yAcc(points[i].accPct);
      ctx.beginPath();
      ctx.arc(x, y, hoverIdx === i ? 5 : 3.6, 0, Math.PI * 2);
      ctx.fillStyle = points[i].accPct >= 55 ? pal.up : pal.accent;
      ctx.fill();
      ctx.strokeStyle = pal.canvasBg;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Month label
      ctx.fillStyle = pal.axisText;
      ctx.font = `10px ${pal.monoFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(points[i].month, x, padTop + plotH + 7);
    }

    ctx.restore();
  }, [width, height, points, theme, hoverIdx]);

  const active = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

  return (
    <div data-testid="monthly-accuracy-chart">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '12px', fontWeight: 650, color: 'var(--text-bright)' }}>
          月度正确率走势（虚线 55% 基准 · 底柱为月度样本量）
        </span>
        {active && (
          <span class="num text-muted" style={{ fontSize: '11px' }}>
            <b class="mono text-primary">{active.month}</b>：正确率{' '}
            <b class={active.accPct >= 55 ? 'text-up' : 'text-accent'}>
              {active.bucket.evaluated > 0 ? `${active.accPct.toFixed(1)}%` : '--'}
            </b>{' '}
            ({active.bucket.correct}/{active.bucket.evaluated}，共 {active.bucket.count} 笔)
          </span>
        )}
      </div>

      {points.length === 0 ? (
        <div class="text-muted" style={{ padding: '24px 0', textAlign: 'center', fontSize: '12px' }}>
          暂无按月统计样本，完成几次盲测或记一笔后将自动生成趋势曲线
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
              if (ratio < 0 || ratio > 1) {
                setHoverIdx(null);
              } else {
                setHoverIdx(Math.max(0, Math.min(points.length - 1, Math.floor(ratio * points.length))));
              }
            }}
            onMouseLeave={() => setHoverIdx(null)}
          />
        </div>
      )}
    </div>
  );
}

// Re-export helper so callers can format brokenRate cleanly
export { normalizeRateRatio };
