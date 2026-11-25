import { useEffect, useState } from 'preact/hooks';

export type TooltipPlacement = 'bottom' | 'right' | 'top';

interface ActiveTip {
  text: string;
  shortcut?: string;
  x: number;
  y: number;
  placement: TooltipPlacement;
}

/**
 * Helper to attach rich Linear/Raycast-style tooltip attributes to any element
 * without adding extra wrapper DOM nodes or breaking overflow clipping.
 */
export function tip(
  text: string,
  shortcut?: string,
  placement: TooltipPlacement = 'bottom'
): Record<string, string | undefined> {
  return {
    'data-tip': text,
    'data-tip-kbd': shortcut,
    'data-tip-pos': placement,
    'aria-label': shortcut ? `${text} (${shortcut})` : text,
  };
}

/** Mount once at app root to render fixed-position tooltips above all panels */
export function TooltipHost() {
  const [active, setActive] = useState<ActiveTip | null>(null);

  useEffect(() => {
    let showTimer: number | null = null;
    let currentEl: HTMLElement | null = null;

    const clear = () => {
      if (showTimer !== null) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      currentEl = null;
      setActive(null);
    };

    const computePos = (el: HTMLElement, placement: TooltipPlacement) => {
      const rect = el.getBoundingClientRect();
      if (placement === 'right') {
        return { x: rect.right + 8, y: rect.top + rect.height / 2 };
      }
      if (placement === 'top') {
        return { x: rect.left + rect.width / 2, y: rect.top - 8 };
      }
      return { x: rect.left + rect.width / 2, y: rect.bottom + 8 };
    };

    const onMouseOver = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.('[data-tip]') as HTMLElement | null;
      if (!target) {
        if (currentEl) clear();
        return;
      }
      if (target === currentEl) return;

      if (showTimer !== null) window.clearTimeout(showTimer);
      currentEl = target;
      const text = target.getAttribute('data-tip') ?? '';
      if (!text) return;
      const shortcut = target.getAttribute('data-tip-kbd') ?? undefined;
      const placement = (target.getAttribute('data-tip-pos') as TooltipPlacement) || 'bottom';

      showTimer = window.setTimeout(() => {
        if (currentEl !== target || !target.isConnected) return;
        const { x, y } = computePos(target, placement);
        setActive({ text, shortcut, x, y, placement });
      }, 240);
    };

    const onMouseOut = (e: MouseEvent) => {
      if (!currentEl) return;
      const related = e.relatedTarget as Node | null;
      if (related && currentEl.contains(related)) return;
      clear();
    };

    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mouseout', onMouseOut, true);
    document.addEventListener('mousedown', clear, true);
    window.addEventListener('scroll', clear, true);
    window.addEventListener('blur', clear);

    return () => {
      if (showTimer !== null) window.clearTimeout(showTimer);
      document.removeEventListener('mouseover', onMouseOver, true);
      document.removeEventListener('mouseout', onMouseOut, true);
      document.removeEventListener('mousedown', clear, true);
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('blur', clear);
    };
  }, []);

  if (!active) return null;

  // Keep tooltip safely inside viewport horizontally
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const safeX =
    active.placement === 'right'
      ? Math.min(vw - 24, active.x)
      : Math.max(76, Math.min(vw - 76, active.x));

  return (
    <div
      class={`kd-tooltip kd-tooltip-${active.placement}`}
      style={{ left: `${safeX}px`, top: `${active.y}px` }}
      role="tooltip"
    >
      <span>{active.text}</span>
      {active.shortcut && <kbd class="kd-tooltip-kbd">{active.shortcut}</kbd>}
    </div>
  );
}
