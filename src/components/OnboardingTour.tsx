import { useCallback, useEffect, useState } from 'preact/hooks';
import { ArrowLeft, ArrowRight, Check, Compass, X } from 'lucide-preact';

export const LS_ONBOARDING_DONE = 'kdojo_onboarding_done_v1';

export function isOnboardingDone(): boolean {
  try {
    return window.localStorage.getItem(LS_ONBOARDING_DONE) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingDone(): void {
  try {
    window.localStorage.setItem(LS_ONBOARDING_DONE, '1');
  } catch {
    // ignore storage quota errors
  }
}

export interface TourStep {
  id: string;
  target: string;
  placement: 'bottom' | 'right' | 'left';
  title: string;
  body: string;
  requiresRightPanel?: boolean;
}

export const ONBOARDING_STEPS: TourStep[] = [
  {
    id: 'search-period',
    target: '[data-tour="search-period"]',
    placement: 'bottom',
    title: '搜索股票与切换周期',
    body: '点搜索框、按 ⌘K 或在图上直接敲代码/拼音即可换股；右侧一排可随时切换分时、分钟线与日/周/月 K 线。',
  },
  {
    id: 'indicators',
    target: '[data-tour="indicators"]',
    placement: 'bottom',
    title: '主图与副图技术指标',
    body: '点击「指标」可开关涨停/连板标记、主图 MA/EMA/BOLL/SAR 以及副图 VOL/MACD/KDJ/RSI，参数均可自定义。',
  },
  {
    id: 'drawing-rail',
    target: '[data-tour="drawing-rail"]',
    placement: 'right',
    title: '画线工具与磁吸标注',
    body: '左侧提供趋势线、水平线、平行通道、斐波那契与价格测距等工具；开启磁吸可吸附 OHLC，所有画线按股票自动保存。',
  },
  {
    id: 'right-panel',
    target: '[data-tour="right-panel"]',
    placement: 'left',
    title: '右侧面板：自选、详情、情绪与梯队',
    body: '汇总自选股、光标日详情、近 20 日市场情绪与当日涨停梯队；回放与盲测时严格按光标日对齐，不泄露未来行情。',
    requiresRightPanel: true,
  },
  {
    id: 'replay',
    target: '[data-tour="replay"]',
    placement: 'bottom',
    title: 'K 线回放与模拟 T+1 交易',
    body: '点击「回放」并选定历史起点，隐藏未来 K 线后逐根推进；可按次根开盘价模拟买卖，自动遵守 A 股 T+1 并写入日志。',
  },
  {
    id: 'blind',
    target: '[data-tour="blind"]',
    placement: 'bottom',
    title: '无泄密盲测盘感训练',
    body: '随机抽题并隐藏代码、名称与真实日期，支持日线和分时盲测；每步用 B/H/S/F 快速判断，结束后揭晓结果并统计正确率。',
  },
  {
    id: 'guide',
    target: '[data-tour="guide"]',
    placement: 'bottom',
    title: '随时查阅使用教程',
    body: '顶部「教程」内置完整图文手册与每日练习法；之后可随时在教程页顶部或右上角「设置」里重新播放本引导。',
  },
];

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface OnboardingTourProps {
  open: boolean;
  stepIndex: number;
  onChangeStep: (next: number) => void;
  onFinish: () => void;
  onSkip: () => void;
}

const POPOVER_W = 336;
const POPOVER_EST_H = 192;
const VIEWPORT_PAD = 12;
const SPOTLIGHT_PAD = 6;
const POPOVER_GAP = 14;

export function OnboardingTour({
  open,
  stepIndex,
  onChangeStep,
  onFinish,
  onSkip,
}: OnboardingTourProps) {
  const [rect, setRect] = useState<RectBox | null>(null);
  const step = ONBOARDING_STEPS[stepIndex] ?? ONBOARDING_STEPS[0];
  const isFirst = stepIndex <= 0;
  const isLast = stepIndex >= ONBOARDING_STEPS.length - 1;

  const measureTarget = useCallback(() => {
    if (!open || !step) return;
    const el = document.querySelector<HTMLElement>(step.target);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setRect(null);
      return;
    }
    const top = Math.max(4, r.top - SPOTLIGHT_PAD);
    const left = Math.max(4, r.left - SPOTLIGHT_PAD);
    const maxW = window.innerWidth - left - 4;
    const maxH = window.innerHeight - top - 4;
    setRect({
      top,
      left,
      width: Math.min(maxW, r.width + SPOTLIGHT_PAD * 2),
      height: Math.min(maxH, r.height + SPOTLIGHT_PAD * 2),
    });
  }, [open, step]);

  useEffect(() => {
    if (!open || !step) return;
    const el = document.querySelector<HTMLElement>(step.target);
    if (el) {
      el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    measureTarget();
    const raf = window.requestAnimationFrame(measureTarget);
    const t = window.setTimeout(measureTarget, 120);
    window.addEventListener('resize', measureTarget);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener('resize', measureTarget);
    };
  }, [open, step, measureTarget]);

  // Keyboard navigation for tour
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onSkip();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (isLast) onFinish();
        else onChangeStep(stepIndex + 1);
      } else if (e.key === 'ArrowLeft' && !isFirst) {
        e.preventDefault();
        e.stopPropagation();
        onChangeStep(stepIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, isFirst, isLast, stepIndex, onChangeStep, onFinish, onSkip]);

  if (!open || !step) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1480;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 920;

  let popTop = Math.round((vh - POPOVER_EST_H) / 2);
  let popLeft = Math.round((vw - POPOVER_W) / 2);

  if (rect) {
    if (step.placement === 'bottom') {
      popTop = rect.top + rect.height + POPOVER_GAP;
      popLeft = rect.left + rect.width / 2 - POPOVER_W / 2;
    } else if (step.placement === 'right') {
      popLeft = rect.left + rect.width + POPOVER_GAP;
      popTop = Math.max(64, rect.top + Math.min(120, rect.height / 4));
    } else if (step.placement === 'left') {
      popLeft = rect.left - POPOVER_W - POPOVER_GAP;
      popTop = Math.max(64, rect.top + Math.min(120, rect.height / 4));
    }
    popLeft = Math.max(VIEWPORT_PAD, Math.min(vw - POPOVER_W - VIEWPORT_PAD, popLeft));
    popTop = Math.max(VIEWPORT_PAD, Math.min(vh - POPOVER_EST_H - VIEWPORT_PAD, popTop));
  }

  return (
    <div class="tour-root" role="dialog" aria-modal="true" aria-label={`新手引导：${step.title}`}>
      {/* Interaction blocker behind spotlight */}
      <div class="tour-blocker" />

      {/* Spotlight cutout ring */}
      {rect ? (
        <div
          class="tour-spotlight"
          style={{
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
        />
      ) : (
        <div class="tour-fallback-scrim" />
      )}

      {/* Floating Popover Card */}
      <div
        class="tour-popover"
        data-tour-step={step.id}
        style={{
          top: `${Math.round(popTop)}px`,
          left: `${Math.round(popLeft)}px`,
          width: `${POPOVER_W}px`,
        }}
      >
        <div class="tour-popover-head">
          <span class="tour-step-badge num">
            <Compass size={12} strokeWidth={2} />
            新手引导 {stepIndex + 1} / {ONBOARDING_STEPS.length}
          </span>
          <button
            type="button"
            class="btn btn-sm btn-ghost btn-icon-sm"
            onClick={onSkip}
            aria-label="跳过新手引导"
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>

        <h4 class="tour-popover-title">{step.title}</h4>
        <p class="tour-popover-body">{step.body}</p>

        <div class="tour-dots" aria-hidden="true">
          {ONBOARDING_STEPS.map((s, idx) => (
            <span
              key={s.id}
              class={`tour-dot ${idx === stepIndex ? 'active' : idx < stepIndex ? 'done' : ''}`}
            />
          ))}
        </div>

        <div class="tour-popover-footer">
          <button type="button" class="btn btn-sm btn-ghost" onClick={onSkip}>
            跳过
          </button>

          <div style={{ display: 'inline-flex', gap: '6px' }}>
            {!isFirst && (
              <button
                type="button"
                class="btn btn-sm"
                onClick={() => onChangeStep(stepIndex - 1)}
              >
                <ArrowLeft size={12} strokeWidth={1.9} />
                上一步
              </button>
            )}
            {isLast ? (
              <button type="button" class="btn btn-sm btn-primary" onClick={onFinish}>
                <Check size={12} strokeWidth={2.2} />
                完成
              </button>
            ) : (
              <button
                type="button"
                class="btn btn-sm btn-primary"
                onClick={() => onChangeStep(stepIndex + 1)}
              >
                下一步
                <ArrowRight size={12} strokeWidth={1.9} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
