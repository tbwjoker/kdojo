import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Sparkles } from 'lucide-preact';
import type { CalibrationBucket, StatBucket, ThemeMode } from '../api/types';
import { getChartPalette } from '../utils/chartTokens';
import {
  formatCiHalfWidth,
  formatCiRange,
  formatRatioPct,
  VERDICT_SHORT_LABELS,
  verdictBadgeClass,
} from '../utils/format';
import { TopProgressBar } from './UiPrimitives';

export type CalibrationModeFilter = 'daily' | 'minute' | 'all';

interface CalibrationChartProps {
  calibration?: CalibrationBucket[];
  byConfidence?: Record<string, StatBucket>;
  modeFilter?: CalibrationModeFilter;
  onChangeModeFilter?: (mode: CalibrationModeFilter) => void;
  loading?: boolean;
  theme: ThemeMode;
}

function normalizeCalibration(
  calibration?: CalibrationBucket[],
  byConfidence?: Record<string, StatBucket>
): CalibrationBucket[] {
  const byLv = new Map<number, CalibrationBucket>();
  if (Array.isArray(calibration)) {
    for (const c of calibration) {
      byLv.set(c.confidence, c);
    }
  }
  return [1, 2, 3, 4, 5].map((lv) => {
    const hit = byLv.get(lv);
    const b = byConfidence?.[String(lv)];
    if (hit) {
      return {
        ...b,
        ...hit,
        confidence: lv,
      };
    }
    return {
      confidence: lv,
      count: b?.count ?? 0,
      evaluated: b?.evaluated ?? 0,
      correct: b?.correct ?? 0,
      accuracy: b?.accuracy ?? null,
      ciLow: b?.ciLow ?? null,
      ciHigh: b?.ciHigh ?? null,
      baselineBull: b?.baselineBull ?? null,
      baselineBear: b?.baselineBear ?? null,
      baseline: b?.baseline ?? null,
      edge: b?.edge ?? null,
      verdict: b?.verdict ?? null,
      avgSignedRet: b?.avgSignedRet ?? null,
      avgBullRet: b?.avgBullRet ?? null,
    };
  });
}

function interpretCalibration(buckets: CalibrationBucket[]): {
  tone: 'good' | 'warn' | 'muted';
  text: string;
} {
  const totalEval = buckets.reduce((s, b) => s + b.evaluated, 0);
  if (totalEval < 10) {
    return {
      tone: 'muted',
      text: `当前仅积累 ${totalEval} 笔已评估样本，建议完成至少 10–20 笔带信心打分的判断后再评估校准质量。`,
    };
  }

  const sumGroup = (lvs: number[]) => {
    let ev = 0;
    let cor = 0;
    for (const lv of lvs) {
      const b = buckets.find((x) => x.confidence === lv);
      if (b) {
        ev += b.evaluated;
        cor += b.correct;
      }
    }
    return { ev, cor, acc: ev > 0 ? cor / ev : null };
  };

  const high = sumGroup([4, 5]);
  const low = sumGroup([1, 2]);
  const lv4 = buckets.find((b) => b.confidence === 4);
  const lv5 = buckets.find((b) => b.confidence === 5);

  if (high.acc !== null && low.acc !== null) {
    const diffPct = (high.acc - low.acc) * 100;
    const highPct = high.acc * 100;
    const lowPct = low.acc * 100;
    if (diffPct <= 0) {
      return {
        tone: 'warn',
        text: `高信心并不更准（4–5分 ${highPct.toFixed(1)}% vs 1–2分 ${lowPct.toFixed(1)}%），说明直觉还没形成，警惕在“自以为很稳”时重仓追高。`,
      };
    }
    if (
      lv4 &&
      lv5 &&
      lv4.evaluated >= 3 &&
      lv5.evaluated >= 3 &&
      lv4.accuracy !== null &&
      lv5.accuracy !== null &&
      lv5.accuracy + 0.1 < lv4.accuracy
    ) {
      return {
        tone: 'warn',
        text: `整体高信心优于低信心（+${diffPct.toFixed(1)}%），但 5 分满信心正确率反低于 4 分，可能存在高潮一致过度自信倾向。`,
      };
    }
    if (diffPct >= 12 && highPct >= 55) {
      return {
        tone: 'good',
        text: `信心校准良好：高信心（${highPct.toFixed(1)}%）显著领先低信心（${lowPct.toFixed(1)}%，+${diffPct.toFixed(1)}%），且可结合各档虚线基准与误差区间判断把握是否真正超额。`,
      };
    }
    return {
      tone: 'good',
      text: `高信心略高于低信心（+${diffPct.toFixed(1)}%），直觉校准初见雏形，继续收敛 4–5 分的入场标准可拉大与基准的距离。`,
    };
  }

  return {
    tone: 'muted',
    text: '信心打分集中在单一档位，建议在盲测中拉开 1–5 分区分度，方便识别哪些信号真正有把握。',
  };
}

export function CalibrationChart({
  calibration,
  byConfidence,
  modeFilter = 'daily',
  onChangeModeFilter,
  loading = false,
  theme,
}: CalibrationChartProps) {
  const buckets = useMemo(
    () => normalizeCalibration(calibration, byConfidence),
    [calibration, byConfidence]
  );
  const diagnosis = useMemo(() => interpretCalibration(buckets), [buckets]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(560);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const height = 228;

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const initW = Math.floor(el.clientWidth);
    if (initW > 80) setWidth(initW);
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.floor(e.contentRect.width);
        if (w > 80) setWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padLeft = 42;
  const padRight = 22;
  const padTop = 30;
  const padBottom = 38;

  useLayoutEffect(() => {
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

    const plotW = Math.max(20, width - padLeft - padRight);
    const plotH = Math.max(20, height - padTop - padBottom);
    const n = buckets.length;
    const xAt = (i: number) => padLeft + ((i + 0.5) / n) * plotW;
    const yAcc = (pct: number) => padTop + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH;

    // Horizontal grid lines 0/25/50/75/100%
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

    // 50% coin-flip reference line (subtle)
    const y50 = Math.round(yAcc(50)) + 0.5;
    ctx.strokeStyle = pal.zeroLine;
    ctx.globalAlpha = 0.55;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, y50);
    ctx.lineTo(padLeft + plotW, y50);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    const maxCnt = Math.max(5, ...buckets.map((b) => b.count));
    const barW = Math.max(26, Math.min(54, (plotW / n) * 0.42));

    // Pass 1: Hover highlight + sample count + accuracy bars + CI error bars
    for (let i = 0; i < n; i++) {
      const b = buckets[i];
      const cx = xAt(i);
      const isHover = hoverIdx === i;
      const isLowN = b.evaluated > 0 && b.evaluated < 30;

      if (isHover) {
        const colW = plotW / n;
        ctx.fillStyle = pal.accentSoft;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(padLeft + i * colW + 2, padTop, colW - 4, plotH);
        ctx.globalAlpha = 1;
      }

      // Subtle background sample-count column
      const cntH = (b.count / maxCnt) * plotH * 0.28;
      ctx.fillStyle = pal.accentSoft;
      ctx.fillRect(cx - barW / 2 - 4, padTop + plotH - cntH, barW + 8, cntH);

      // Main accuracy column
      if (b.evaluated > 0 && b.accuracy !== null) {
        const pct = b.accuracy * 100;
        const basePct = (b.baseline ?? 0.5) * 100;
        const topY = yAcc(pct);
        const isBetter = b.verdict === 'better' || pct >= basePct + 5;
        const isWorse = b.verdict === 'worse' || pct < basePct - 5;

        ctx.globalAlpha = isLowN ? 0.58 : 0.92;
        ctx.fillStyle = isBetter ? pal.upSoft : isWorse ? pal.downSoft : pal.accentSoft;
        ctx.strokeStyle = isBetter ? pal.up : isWorse ? pal.down : pal.accent;
        ctx.lineWidth = isHover ? 1.8 : 1.2;
        ctx.fillRect(cx - barW / 2, topY, barW, padTop + plotH - topY);
        ctx.strokeRect(cx - barW / 2, topY, barW, padTop + plotH - topY);
        ctx.globalAlpha = 1;
      }

      // 95% Wilson CI whisker (± interval)
      if (b.evaluated > 0 && b.ciLow != null && b.ciHigh != null) {
        const yHigh = yAcc(b.ciHigh * 100);
        const yLow = yAcc(b.ciLow * 100);
        const capHalf = 6;

        // Soft CI band
        ctx.fillStyle = theme === 'dark' ? 'rgba(242, 245, 250, 0.08)' : 'rgba(15, 23, 42, 0.07)';
        ctx.fillRect(cx - 5, yHigh, 10, Math.max(2, yLow - yHigh));

        // Vertical whisker + end caps
        ctx.strokeStyle = isHover ? pal.crosshairText : pal.axisText;
        ctx.lineWidth = isHover ? 1.8 : 1.3;
        ctx.beginPath();
        ctx.moveTo(cx, yHigh);
        ctx.lineTo(cx, yLow);
        ctx.moveTo(cx - capHalf, yHigh);
        ctx.lineTo(cx + capHalf, yHigh);
        ctx.moveTo(cx - capHalf, yLow);
        ctx.lineTo(cx + capHalf, yLow);
        ctx.stroke();
      }

      // X-axis confidence label + sample count
      ctx.fillStyle = isHover ? pal.crosshairText : pal.axisText;
      ctx.font = `600 11px ${pal.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`信心 ${b.confidence}`, cx, padTop + plotH + 6);

      ctx.fillStyle = pal.axisText;
      ctx.font = `10px ${pal.monoFamily}`;
      ctx.fillText(
        isLowN ? `n=${b.evaluated} (<30)` : `n=${b.evaluated}`,
        cx,
        padTop + plotH + 21
      );
    }

    // Pass 2: Per-bucket baseline segments (amber dashed/solid marker) + subtle connector
    ctx.strokeStyle = pal.warn;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    let baseStarted = false;
    for (let i = 0; i < n; i++) {
      const b = buckets[i];
      if (b.evaluated === 0 || b.baseline == null) continue;
      const cx = xAt(i);
      const by = yAcc(b.baseline * 100);
      if (!baseStarted) {
        ctx.moveTo(cx, by);
        baseStarted = true;
      } else {
        ctx.lineTo(cx, by);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    for (let i = 0; i < n; i++) {
      const b = buckets[i];
      if (b.evaluated === 0 || b.baseline == null) continue;
      const cx = xAt(i);
      const by = Math.round(yAcc(b.baseline * 100)) + 0.5;
      const span = barW * 0.72;
      const isHover = hoverIdx === i;

      ctx.strokeStyle = pal.warn;
      ctx.lineWidth = isHover ? 2.6 : 2;
      ctx.beginPath();
      ctx.moveTo(cx - span, by);
      ctx.lineTo(cx + span, by);
      ctx.stroke();

      // Tiny end ticks on baseline segment
      ctx.beginPath();
      ctx.moveTo(cx - span, by - 3);
      ctx.lineTo(cx - span, by + 3);
      ctx.moveTo(cx + span, by - 3);
      ctx.lineTo(cx + span, by + 3);
      ctx.stroke();

      if (isHover) {
        ctx.fillStyle = pal.warn;
        ctx.font = `600 9.5px ${pal.monoFamily}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`基${(b.baseline * 100).toFixed(0)}%`, cx + span + 3, by + 3);
      }
    }

    // Pass 3: Connected polyline across evaluated accuracy points
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < n; i++) {
      const b = buckets[i];
      if (b.evaluated === 0 || b.accuracy === null) continue;
      const cx = xAt(i);
      const cy = yAcc(b.accuracy * 100);
      if (!started) {
        ctx.moveTo(cx, cy);
        started = true;
      } else {
        ctx.lineTo(cx, cy);
      }
    }
    ctx.stroke();

    // Pass 4: Dots & accuracy ± half-width labels
    for (let i = 0; i < n; i++) {
      const b = buckets[i];
      if (b.evaluated === 0 || b.accuracy === null) continue;
      const pct = b.accuracy * 100;
      const basePct = (b.baseline ?? 0.5) * 100;
      const cx = xAt(i);
      const cy = yAcc(pct);
      const isHover = hoverIdx === i;

      ctx.beginPath();
      ctx.arc(cx, cy, isHover ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle =
        b.verdict === 'better' || pct >= basePct + 5
          ? pal.up
          : b.verdict === 'worse' || pct < basePct - 5
          ? pal.down
          : pal.accent;
      ctx.fill();
      ctx.strokeStyle = pal.canvasBg;
      ctx.lineWidth = 2;
      ctx.stroke();

      const ciTopY = b.ciHigh != null ? yAcc(b.ciHigh * 100) : cy;
      const baseY = b.baseline != null ? yAcc(b.baseline * 100) : null;
      let labelY = Math.min(cy - 8, ciTopY - 6);
      if (baseY !== null && labelY >= baseY - 5 && labelY <= baseY + 14) {
        labelY = baseY - 7;
      }
      labelY = Math.max(14, labelY);

      const halfText =
        b.ciLow != null && b.ciHigh != null
          ? ` ${formatCiHalfWidth(b.ciLow, b.ciHigh, 0)}`
          : '';
      const labelText = `${pct.toFixed(1)}%${halfText}`;
      ctx.font = `700 10.5px ${pal.monoFamily}`;
      const tw = ctx.measureText(labelText).width;
      ctx.fillStyle = pal.canvasBg;
      ctx.globalAlpha = 0.86;
      ctx.fillRect(cx - tw / 2 - 3, labelY - 12, tw + 6, 13);
      ctx.globalAlpha = 1;

      ctx.fillStyle =
        b.verdict === 'better' || pct >= basePct + 5
          ? pal.up
          : b.verdict === 'worse' || pct < basePct - 5
          ? pal.down
          : pal.crosshairText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(labelText, cx, labelY);
    }

    ctx.restore();
  }, [buckets, width, height, theme, hoverIdx]);

  const active = hoverIdx !== null ? buckets[hoverIdx] : null;

  const scopeDesc =
    modeFilter === 'daily'
      ? '当前：日线盲测（仅含日线交易样本，各档基准完整）'
      : modeFilter === 'minute'
      ? '当前：分时盲测（仅含分时交易样本，各档基准完整）'
      : '当前：全部模式（含新闻题的档位不计算交易基准，切至日线/分时可查看完整基准）';

  return (
    <div class="stat-card calibration-card" data-testid="calibration-card">
      <TopProgressBar active={loading} />

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div>
          <h4 style={{ margin: 0 }}>信心度校准曲线（1–5 分方向判断正确率 ± 95% 区间 × 各档基准线）</h4>
          <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
            {scopeDesc} · 折线点为正确率，竖线为 95% Wilson 区间，橙色横杠为无脑基准线
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {onChangeModeFilter && (
            <div class="seg-group" role="tablist" aria-label="校准曲线模式筛选" data-testid="calibration-mode-filter">
              {(
                [
                  ['daily', '日线'],
                  ['minute', '分时'],
                  ['all', '全部'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={modeFilter === k}
                  data-testid={`cal-filter-${k}`}
                  class={`seg-btn ${modeFilter === k ? 'active' : ''}`}
                  onClick={() => onChangeModeFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          <div class="cal-legend-bar">
            <span class="cal-legend-item">
              <span class="cal-swatch-dot" />
              正确率
            </span>
            <span class="cal-legend-item">
              <span class="cal-swatch-ci" />
              95% 区间
            </span>
            <span class="cal-legend-item">
              <span class="cal-swatch-base" />
              各档无脑基准
            </span>
            {active && (
              <span class="badge badge-accent num" data-testid="calibration-hover-badge">
                信心 {active.confidence} 分：
                {active.evaluated > 0 && active.accuracy !== null
                  ? `${formatRatioPct(active.accuracy)} ${formatCiHalfWidth(
                      active.ciLow,
                      active.ciHigh
                    )} [${formatCiRange(active.ciLow, active.ciHigh)}] · 基准 ${formatRatioPct(
                      active.baseline
                    )} (${active.correct}/${active.evaluated})`
                  : `暂无已评样本（共${active.count}笔）`}
              </span>
            )}
          </div>
        </div>
      </div>

      <div
        ref={wrapRef}
        style={{
          width: '100%',
          height: `${height}px`,
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          overflow: 'hidden',
        }}
      >
        <canvas
          ref={canvasRef}
          style={{ width: `${width}px`, height: `${height}px`, display: 'block', cursor: 'crosshair' }}
          onMouseMove={(e) => {
            const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
            const plotW = Math.max(10, width - padLeft - padRight);
            const ratio = (e.clientX - rect.left - padLeft) / plotW;
            if (ratio < 0 || ratio > 1) setHoverIdx(null);
            else setHoverIdx(Math.max(0, Math.min(4, Math.floor(ratio * 5))));
          }}
          onMouseLeave={() => setHoverIdx(null)}
        />
      </div>

      {/* Per-confidence summary strip (accuracy ± CI & baseline always readable at a glance) */}
      <div class="cal-bucket-strip num" data-testid="calibration-bucket-strip">
        {buckets.map((b, idx) => {
          const isLowN = b.evaluated < 30;
          const v = isLowN ? 'insufficient' : b.verdict ?? (b.baseline != null ? 'unclear' : null);
          return (
            <div
              key={b.confidence}
              class={`cal-bucket-cell ${hoverIdx === idx ? 'active' : ''} ${
                isLowN ? 'is-low-n' : ''
              }`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <div class="cal-bucket-head">
                <span class="text-secondary" style={{ fontWeight: 600 }}>
                  信心 {b.confidence}
                </span>
                <span class={`badge ${verdictBadgeClass(v)}`}>
                  {b.evaluated === 0
                    ? '无样本'
                    : v
                    ? VERDICT_SHORT_LABELS[v]
                    : '含新闻'}
                </span>
              </div>
              <div class="cal-bucket-acc">
                <b
                  class={
                    b.verdict === 'better'
                      ? 'text-up'
                      : b.verdict === 'worse'
                      ? 'text-down'
                      : 'text-bright'
                  }
                >
                  {formatRatioPct(b.accuracy)}
                </b>
                {b.ciLow != null && b.ciHigh != null && (
                  <span class="text-muted" style={{ fontSize: '10.5px' }}>
                    {formatCiHalfWidth(b.ciLow, b.ciHigh)}
                  </span>
                )}
              </div>
              <div class="cal-bucket-meta text-muted">
                <span>区间 {formatCiRange(b.ciLow, b.ciHigh)}</span>
                <span>
                  基准 <b class="text-warn">{formatRatioPct(b.baseline)}</b> · {b.correct}/{b.evaluated}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 1-sentence calibration interpretation */}
      <div
        class={`calibration-diagnosis tone-${diagnosis.tone}`}
        data-testid="calibration-diagnosis"
      >
        <Sparkles size={13} strokeWidth={1.8} style={{ flexShrink: 0 }} />
        <span>{diagnosis.text}</span>
      </div>
    </div>
  );
}
