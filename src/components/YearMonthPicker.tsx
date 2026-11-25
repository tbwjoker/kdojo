import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Calendar, X } from 'lucide-preact';

interface YearMonthPickerProps {
  open: boolean;
  /** Currently focused date YYYY-MM-DD used to highlight initial year/month */
  activeDate: string;
  /** Available data date range [minIso, maxIso] */
  dataRange?: [string, string] | null;
  onSelectMonth: (year: number, month1To12: number) => void;
  onSelectYear: (year: number) => void;
  onClose: () => void;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function YearMonthPicker({
  open,
  activeDate,
  dataRange,
  onSelectMonth,
  onSelectYear,
  onClose,
}: YearMonthPickerProps) {
  const popRef = useRef<HTMLDivElement>(null);

  const minDataYear = dataRange ? Number(dataRange[0].slice(0, 4)) : 2000;
  const maxDataYear = dataRange ? Number(dataRange[1].slice(0, 4)) : new Date().getFullYear();
  const maxGridYear = Math.max(new Date().getFullYear(), maxDataYear || new Date().getFullYear());

  const initialYear = useMemo(() => {
    const parsed = Number(activeDate?.slice(0, 4));
    if (parsed >= 2000 && parsed <= maxGridYear) return parsed;
    return maxDataYear || new Date().getFullYear();
  }, [activeDate, maxGridYear, maxDataYear]);

  const activeMonth = useMemo(() => {
    const m = Number(activeDate?.slice(5, 7));
    return m >= 1 && m <= 12 ? m : null;
  }, [activeDate]);

  const activeYear = useMemo(() => {
    const y = Number(activeDate?.slice(0, 4));
    return y >= 2000 ? y : null;
  }, [activeDate]);

  const [pickedYear, setPickedYear] = useState<number>(initialYear);

  useEffect(() => {
    if (open) {
      setPickedYear(initialYear);
    }
  }, [open, initialYear]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const el = popRef.current;
      const target = e.target as HTMLElement | null;
      if (el && !el.contains(target) && !target?.closest('[data-ym-trigger]')) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const years: number[] = [];
  for (let y = 2000; y <= maxGridYear; y++) {
    years.push(y);
  }

  return (
    <div
      ref={popRef}
      class="ym-popover"
      role="dialog"
      aria-label="年份与月份快速跳转"
      data-testid="ym-popover"
    >
      <div class="ym-popover-head">
        <span class="ym-popover-title">
          <Calendar size={13} strokeWidth={1.8} class="text-accent" />
          年份 / 月份快速跳转
        </span>
        {dataRange && (
          <span class="text-muted mono" style={{ fontSize: '10.5px', marginLeft: 'auto', marginRight: '6px' }}>
            数据 {dataRange[0].slice(0, 4)}–{dataRange[1].slice(0, 4)}
          </span>
        )}
        <button
          type="button"
          class="btn btn-sm btn-ghost btn-icon-sm"
          onClick={onClose}
          aria-label="关闭年月选择"
        >
          <X size={13} strokeWidth={1.8} />
        </button>
      </div>

      <div class="ym-section-label">
        <span>1. 选择年份（2000–{maxGridYear}）</span>
        <button
          type="button"
          class="btn btn-sm btn-active"
          style={{ height: '20px', fontSize: '10.5px', padding: '0 7px' }}
          onClick={() => {
            onSelectYear(pickedYear);
            onClose();
          }}
        >
          查看 {pickedYear} 全年
        </button>
      </div>

      <div class="ym-year-grid num">
        {years.map((y) => {
          const inData = y >= minDataYear && y <= maxDataYear;
          const isSelected = y === pickedYear;
          return (
            <button
              key={y}
              type="button"
              class={`ym-cell ${isSelected ? 'active' : ''} ${!inData ? 'out-of-range' : ''}`}
              onClick={() => setPickedYear(y)}
              title={inData ? `选择 ${y} 年` : `${y} 年超出当前本地数据区间，选择后将自动吸附边界`}
            >
              {y}
            </button>
          );
        })}
      </div>

      <div class="ym-divider" />

      <div class="ym-section-label">
        <span>2. 选择月份（点击即定位 {pickedYear} 年整月）</span>
      </div>

      <div class="ym-month-grid num">
        {MONTHS.map((m) => {
          const isCurrentMonth = pickedYear === activeYear && activeMonth === m;
          return (
            <button
              key={m}
              type="button"
              class={`ym-cell ym-month-cell ${isCurrentMonth ? 'current' : ''}`}
              onClick={() => {
                onSelectMonth(pickedYear, m);
                onClose();
              }}
            >
              {m}月
            </button>
          );
        })}
      </div>
    </div>
  );
}
