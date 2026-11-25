import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Sparkles } from 'lucide-preact';
import type { CalibrationBucket, StatBucket, ThemeMode } from '../api/types';
import { getChartPalette } from '../utils/chartTokens';

interface CalibrationChartProps {
  calibration?: CalibrationBucket[];
  byConfidence?: Record<string, StatBucket>;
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
    if (hit) return hit;
    const b = byConfidence?.[String(lv)];
    return {
      confidence: lv,
      count: b?.count ?? 0,
      evaluated: b?.evaluated ?? 0,
      correct: b?.correct ?? 0,
      accuracy: b?.accuracy ?? null,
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
        text: `信心校准良好：高信心（${highPct.toFixed(1)}%）显著领先低信心（${lowPct.toFixed(1)}%，+${diffPct.toFixed(1)}%），说明你已开始区分高确定性机会与模糊信号。`,
      };
    }
    return {
      tone: 'good',
      text: `高信心略高于低信心（+${diffPct.toFixed(1)}%），直觉校准初见雏形，继续收敛 4–5 分的入场标准可拉大胜率区分度。`,
    };
  }

  return {
    tone: 'muted',
    text: '信心打分集中在单一档位，建议在盲测中拉开 1–5 分区分度，方便识别哪些信号真正有把握。',
  };
}

export function CalibrationChart({ calibration, byConfidence, theme }: CalibrationChartProps) {
  const buckets = useMemo(
    () => normalizeCalibration(calibration, byConfidence),
    [calibration, byConfidence]
  );
  const diagnosis = useMemo(() => interpretCalibration(buckets), [buckets]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(520);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const height = 196;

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

  const padLeft = 40;
  const padRight = 20;
  const padTop = 24;
  const padBottom = 34;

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

    const plotW = Math.max(20, width - padLeft - padRight);
    const plotH = Math.max(20, height - padTop - padBottom);
    const n = buckets.length;
    const xAt = (i: number) => padLeft + ((i + 0.5) / n) * plotW;
    const yAcc = (pct: number) => padTop + (1 - pct / 100) * plotH;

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

    // 50% coin-flip baseline
    const y50 = Math.round(yAcc(50)) + 0.5;
    ctx.strokeStyle = pal.zeroLine;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, y50);
    ctx.lineTo(padLeft + plotW, y50);
    ctx.stroke();
    ctx.setLineDash([]);

    // Accuracy bars (柱) + sample-count overlay bar inside bottom
    const maxCnt = Math.max(5, ...buckets.map((b) => b.count));
    const barW = Math.max(26, Math.min(54, (plotW / n) * 0.44));

    for (let i = 0; i < n; i++) {
      const b = buckets[i];
      const cx = xAt(i);
      const isHover = hoverIdx === i;

      // Subtle background sample-count column
      const cntH = (b.count / maxCnt) * plotH * 0.35;
      ctx.fillStyle = pal.accentSoft;
      ctx.fillRect(cx - barW / 2 - 4, padTop + plotH - cntH, barW + 8, cntH);

      // Main accuracy column
      if (b.evaluated > 0 && b.accuracy !== null) {
        const pct = b.accuracy * 100;
        const topY = yAcc(pct);
        ctx.fillStyle =
          pct >= 55 ? pal.upSoft : pct >= 45 ? pal.accentSoft : pal.downSoft;
        ctx.strokeStyle =
          pct >= 55 ? pal.up : pct >= 45 ? pal.accent : pal.down;
        ctx.lineWidth = isHover ? 1.8 : 1.2;
        ctx.fillRect(cx - barW / 2, topY, barW, padTop + plotH - topY);
        ctx.strokeRect(cx - barW / 2, topY, barW, padTop + plotH - topY);
      }

      // X-axis confidence label + sample count
      ctx.fillStyle = isHover ? pal.crosshairText : pal.axisText;
      ctx.font = `600 11px ${pal.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`信心 ${b.confidence}`, cx, padTop + plotH + 6);

      ctx.fillStyle = pal.axisText;
      ctx.font = `10px ${pal.monoFamily}`;
      ctx.fillText(`n=${b.evaluated}`, cx, padTop + plotH + 20);
    }

    // Connected polyline across evaluated points (点 + 线)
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

    // Dots & accuracy labels
    for (let i = 0; i < n; i++) {
      const b = buckets[i];
      if (b.evaluated === 0 || b.accuracy === null) continue;
      const pct = b.accuracy * 100;
      const cx = xAt(i);
      const cy = yAcc(pct);
      const isHover = hoverIdx === i;

      ctx.beginPath();
      ctx.arc(cx, cy, isHover ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = pct >= 55 ? pal.up : pct >= 45 ? pal.accent : pal.down;
      ctx.fill();
      ctx.strokeStyle = pal.canvasBg;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = pct >= 55 ? pal.up : pal.axisText;
      ctx.font = `700 11px ${pal.monoFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${pct.toFixed(1)}%`, cx, Math.max(12, cy - 8));
    }

    ctx.restore();
  }, [buckets, width, height, theme, hoverIdx]);

  const active = hoverIdx !== null ? buckets[hoverIdx] : null;

  return (
    <div class="stat-card calibration-card" data-testid="calibration-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
        <div>
          <h4 style={{ margin: 0 }}>信心度校准曲线（1–5 分正确率 × 样本量）</h4>
          <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
            柱高与折线点表示正确率，浅蓝底柱与下方 n 表示样本数；理想曲线应从左到右单调上升
          </div>
        </div>
        {active && (
          <span class="badge badge-accent num">
            信心 {active.confidence} 分：
            {active.evaluated > 0 && active.accuracy !== null
              ? `${(active.accuracy * 100).toFixed(1)}% (${active.correct}/${active.evaluated}，共${active.count}笔)`
              : `暂无已评样本（共${active.count}笔）`}
          </span>
        )}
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
