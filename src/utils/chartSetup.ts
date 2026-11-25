import {
  registerIndicator,
  registerOverlay,
  type AxisRange,
  type CandleType,
  type DeepPartial,
  type KLineData,
  type Styles,
} from 'klinecharts';
import type { ThemeMode, UpColorMode } from '../api/types';
import type { ActiveIndicator, SimTradeMark } from '../state/types';

export interface IndicatorMeta {
  name: string;
  label: string;
  isMain: boolean;
  defaultParams: number[];
  paramLabels: string[];
}

export const MAIN_INDICATOR_CATALOG: IndicatorMeta[] = [
  { name: 'MA', label: 'MA 移动平均线', isMain: true, defaultParams: [5, 10, 20, 60], paramLabels: ['MA1', 'MA2', 'MA3', 'MA4'] },
  { name: 'EMA', label: 'EMA 指数均线', isMain: true, defaultParams: [6, 12, 20], paramLabels: ['EMA1', 'EMA2', 'EMA3'] },
  { name: 'BOLL', label: 'BOLL 布林带', isMain: true, defaultParams: [20, 2], paramLabels: ['周期', '倍数'] },
  { name: 'SAR', label: 'SAR 抛物线转向', isMain: true, defaultParams: [2, 2, 20], paramLabels: ['起始', '步长', '极值'] },
];

export const SUB_INDICATOR_CATALOG: IndicatorMeta[] = [
  { name: 'VOL', label: 'VOL 成交量', isMain: false, defaultParams: [5, 10, 20], paramLabels: ['MA1', 'MA2', 'MA3'] },
  { name: 'MACD', label: 'MACD 指数平滑异同', isMain: false, defaultParams: [12, 26, 9], paramLabels: ['快线', '慢线', 'DEA'] },
  { name: 'KDJ', label: 'KDJ 随机指标', isMain: false, defaultParams: [9, 3, 3], paramLabels: ['N', 'M1', 'M2'] },
  { name: 'RSI', label: 'RSI 相对强弱', isMain: false, defaultParams: [6, 12, 24], paramLabels: ['RSI1', 'RSI2', 'RSI3'] },
  { name: 'OBV', label: 'OBV 能量潮', isMain: false, defaultParams: [30], paramLabels: ['MA'] },
  { name: 'DMI', label: 'DMI 趋向指标', isMain: false, defaultParams: [14, 6], paramLabels: ['N', 'M'] },
  { name: 'WR', label: 'WR 威廉指标', isMain: false, defaultParams: [6, 10, 14], paramLabels: ['WR1', 'WR2', 'WR3'] },
  { name: 'CCI', label: 'CCI 顺势指标', isMain: false, defaultParams: [13], paramLabels: ['周期'] },
  { name: 'BIAS', label: 'BIAS 乖离率', isMain: false, defaultParams: [6, 12, 24], paramLabels: ['B1', 'B2', 'B3'] },
  { name: 'ROC', label: 'ROC 变动率', isMain: false, defaultParams: [12, 6], paramLabels: ['N', 'M'] },
  { name: 'MTM', label: 'MTM 动量指标', isMain: false, defaultParams: [6, 10], paramLabels: ['N', 'M'] },
];

export const DEFAULT_MAIN_INDICATORS: ActiveIndicator[] = [
  { name: 'MA', isMain: true, calcParams: [5, 10, 20, 60] },
];

export const DEFAULT_SUB_INDICATORS: ActiveIndicator[] = [
  { name: 'VOL', isMain: false, calcParams: [5, 10, 20] },
];

export interface TimeSharingExtendData {
  preClose: number;
  limitUp: number;
  limitDown: number;
  theme?: ThemeMode;
  upColor?: UpColorMode;
}

/**
 * Compute Y-axis range for A-share intraday time-sharing chart:
 * - Always includes preClose (昨收), symmetrically centered when intraday volatility is mild.
 * - Automatically expands to limitUp / limitDown when intraday price approaches >=55% of the limit,
 *   so limit lines appear directly on the price grid without squishing quiet days.
 */
export function computeTimeSharingYAxisRange(
  defaultRange: AxisRange,
  ext: TimeSharingExtendData | null
): AxisRange {
  if (!ext || !ext.preClose || Number.isNaN(ext.preClose) || ext.preClose <= 0) {
    return defaultRange;
  }
  const { preClose, limitUp, limitDown } = ext;
  const dataMin = defaultRange.realFrom;
  const dataMax = defaultRange.realTo;
  if (!Number.isFinite(dataMin) || !Number.isFinite(dataMax) || dataMax <= 0) {
    return defaultRange;
  }

  // Defensive guard if adjustment mode (e.g. hfq) shifted prices far away from unadjusted preClose
  const dataMid = (dataMin + dataMax) / 2;
  if (Math.abs(dataMid - preClose) / preClose > 0.35) {
    return defaultRange;
  }

  const upLimit = limitUp > preClose ? limitUp : preClose * 1.1;
  const downLimit = limitDown > 0 && limitDown < preClose ? limitDown : preClose * 0.9;
  const limitUpSpan = Math.max(0.01, upLimit - preClose);
  const limitDownSpan = Math.max(0.01, preClose - downLimit);

  const upDev = Math.max(0, dataMax - preClose);
  const downDev = Math.max(0, preClose - dataMin);
  const minHalf = Math.max(0.01, preClose * 0.006);

  const nearUp = upDev >= limitUpSpan * 0.55;
  const nearDown = downDev >= limitDownSpan * 0.55;

  let lo: number;
  let hi: number;

  if (nearUp && nearDown) {
    lo = Math.min(dataMin, downLimit);
    hi = Math.max(dataMax, upLimit);
  } else if (nearUp) {
    hi = Math.max(dataMax, upLimit);
    const belowPad = Math.max(downDev, (hi - preClose) * 0.22, minHalf);
    lo = Math.min(dataMin, Math.max(downLimit, preClose - belowPad));
  } else if (nearDown) {
    lo = Math.min(dataMin, downLimit);
    const abovePad = Math.max(upDev, (preClose - lo) * 0.22, minHalf);
    hi = Math.max(dataMax, Math.min(upLimit, preClose + abovePad));
  } else {
    const half = Math.max(upDev, downDev, minHalf);
    lo = Math.min(dataMin, Math.max(downLimit, preClose - half));
    hi = Math.max(dataMax, Math.min(upLimit, preClose + half));
  }

  const span = Math.max(0.01, hi - lo);
  return {
    ...defaultRange,
    from: lo,
    to: hi,
    range: span,
    realFrom: lo,
    realTo: hi,
    realRange: span,
    displayFrom: lo,
    displayTo: hi,
    displayRange: span,
  };
}

let _registered = false;

/** Register custom KLineChart v10 overlays and indicators once at startup */
export function ensureChartExtensionsRegistered(): void {
  if (_registered) return;
  _registered = true;

  // 1. Custom Overlay: 矩形 / 价格区间 (priceRangeRect)
  registerOverlay({
    name: 'priceRangeRect',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c1, c2] = coordinates;
      const x = Math.min(c1.x, c2.x);
      const y = Math.min(c1.y, c2.y);
      const width = Math.abs(c2.x - c1.x);
      const height = Math.abs(c2.y - c1.y);

      const p1 = overlay.points[0];
      const p2 = overlay.points[1];
      const v1 = p1?.value ?? 0;
      const v2 = p2?.value ?? 0;
      const diff = v2 - v1;
      const pct = v1 > 0 ? (diff / v1) * 100 : 0;
      const barSpan =
        typeof p1?.dataIndex === 'number' && typeof p2?.dataIndex === 'number'
          ? Math.abs(p2.dataIndex - p1.dataIndex) + 1
          : null;

      const isUp = diff >= 0;
      const strokeColor = isUp ? '#ef5350' : '#26a69a';
      const fillColor = isUp ? 'rgba(239, 83, 80, 0.14)' : 'rgba(38, 166, 154, 0.14)';
      const sign = diff > 0 ? '+' : '';
      const labelText = `${sign}${diff.toFixed(2)} (${sign}${pct.toFixed(2)}%)${
        barSpan !== null ? ` · ${barSpan}根` : ''
      }`;

      return [
        {
          type: 'rect',
          attrs: { x, y, width, height },
          styles: {
            style: 'stroke_fill',
            color: fillColor,
            borderColor: strokeColor,
            borderSize: 1,
            borderStyle: 'solid',
          },
        },
        {
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: x + width / 2,
            y: isUp ? y - 6 : y + height + 16,
            text: labelText,
            align: 'center',
            baseline: 'bottom',
          },
          styles: {
            color: '#f8fafc',
            backgroundColor: strokeColor,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 3,
            paddingBottom: 3,
            borderRadius: 3,
            size: 11,
            weight: '600',
          },
        },
      ];
    },
  });

  // 2. Custom Overlay: 文字标注 (textAnnotation)
  registerOverlay<string>({
    name: 'textAnnotation',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length === 0) return [];
      const c = coordinates[0];
      const text =
        typeof overlay.extendData === 'string' && overlay.extendData.trim()
          ? overlay.extendData.trim()
          : '标注文字';
      return [
        {
          type: 'text',
          attrs: {
            x: c.x,
            y: c.y - 8,
            text,
            align: 'center',
            baseline: 'bottom',
          },
          styles: {
            color: '#f8fafc',
            backgroundColor: 'rgba(41, 98, 255, 0.92)',
            borderColor: '#60a5fa',
            borderSize: 1,
            borderRadius: 4,
            paddingLeft: 8,
            paddingRight: 8,
            paddingTop: 4,
            paddingBottom: 4,
            size: 12,
            weight: '500',
          },
        },
      ];
    },
  });

  // 3. Custom Indicator: 涨停标记 (LIMIT_UP_MARK)
  registerIndicator<{ isLimitUp: boolean; board: number }>({
    name: 'LIMIT_UP_MARK',
    shortName: '',
    series: 'price',
    calc: (dataList: KLineData[]) =>
      dataList.map((d) => ({
        isLimitUp: Boolean(d.isLimitUp),
        board: typeof d.board === 'number' ? d.board : 0,
      })),
    createTooltipDataSource: () => ({
      name: '',
      calcParamsText: '',
      features: [],
      legends: [],
    }),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const dataList = chart.getDataList();
      const result = indicator.result;
      if (!dataList.length || !result.length) return false;

      ctx.save();
      ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      const from = Math.max(0, range.from);
      const to = Math.min(dataList.length - 1, range.to);

      for (let i = from; i <= to; i++) {
        const flag = result[i];
        if (!flag || !flag.isLimitUp) continue;
        const bar = dataList[i];
        const x = xAxis.convertToPixel(i);
        const yHigh = yAxis.convertToPixel(bar.high);
        if (x < bounding.left || x > bounding.left + bounding.width) continue;

        const label = flag.board >= 2 ? `${flag.board}板` : '涨';
        const pillW = flag.board >= 2 ? 22 : 16;
        const pillH = 14;
        const py = Math.max(bounding.top + pillH + 2, yHigh - 5);

        // Draw crisp micro-badge above limit-up candle
        ctx.fillStyle = flag.board >= 3 ? '#ff2e63' : '#ff6d00';
        ctx.beginPath();
        const rx = x - pillW / 2;
        const ry = py - pillH;
        const r = 3;
        ctx.moveTo(rx + r, ry);
        ctx.lineTo(rx + pillW - r, ry);
        ctx.quadraticCurveTo(rx + pillW, ry, rx + pillW, ry + r);
        ctx.lineTo(rx + pillW, ry + pillH - r);
        ctx.quadraticCurveTo(rx + pillW, ry + pillH, rx + pillW - r, ry + pillH);
        ctx.lineTo(rx + r, ry + pillH);
        ctx.quadraticCurveTo(rx, ry + pillH, rx, ry + pillH - r);
        ctx.lineTo(rx, ry + r);
        ctx.quadraticCurveTo(rx, ry, rx + r, ry);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, x, py - 1);
      }
      ctx.restore();
      return true;
    },
  });

  // 4. Custom Indicator: 分时均价线 + 昨收/涨跌停基准线 (TIMESHARING_LINES)
  registerIndicator<{ avg?: number }, number, TimeSharingExtendData | null>({
    name: 'TIMESHARING_LINES',
    shortName: '均价',
    series: 'price',
    figures: [
      {
        key: 'avg',
        title: '均价: ',
        type: 'line',
        styles: () => ({
          color: '#f59e0b',
          size: 1.5,
          style: 'solid',
        }),
      },
    ],
    calc: (dataList: KLineData[]) => {
      let cumVol = 0;
      let cumAmt = 0;
      return dataList.map((d) => {
        const vol = Number(d.volume ?? 0);
        const amt = Number(d.turnover ?? d.amount ?? vol * d.close);
        cumVol += vol;
        cumAmt += amt;
        const avg = cumVol > 0 ? cumAmt / cumVol : d.close;
        return { avg: Math.round(avg * 1000) / 1000 };
      });
    },
    draw: ({ ctx, indicator, bounding, yAxis }) => {
      const ext = indicator.extendData;
      if (!ext) return false;

      const isLight = ext.theme === 'light';
      const upHex = ext.upColor === 'green' ? '#26a69a' : '#ef5350';
      const downHex = ext.upColor === 'green' ? '#ef5350' : '#26a69a';
      const preCloseHex = isLight ? '#64748b' : '#94a3b8';
      const pillBg = isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(19, 23, 34, 0.88)';
      const pillH = 16;

      // Track vertical intervals of placed pills to avoid overlap
      const placedYs: number[] = [];
      const resolvePillY = (desiredTop: number): number => {
        const minY = bounding.top + 3;
        const maxY = bounding.top + bounding.height - pillH - 3;
        let top = Math.max(minY, Math.min(maxY, desiredTop));
        for (const used of placedYs) {
          if (Math.abs(top - used) < pillH + 2) {
            const below = used + pillH + 2;
            const above = used - pillH - 2;
            if (below <= maxY) top = below;
            else if (above >= minY) top = above;
          }
        }
        placedYs.push(top);
        return top;
      };

      const drawPill = (text: string, color: string, desiredTop: number) => {
        ctx.save();
        ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        const tw = Math.ceil(ctx.measureText(text).width) + 10;
        const bx = bounding.left + bounding.width - tw - 4;
        const by = resolvePillY(desiredTop);

        ctx.fillStyle = pillBg;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const r = 3;
        ctx.moveTo(bx + r, by);
        ctx.lineTo(bx + tw - r, by);
        ctx.quadraticCurveTo(bx + tw, by, bx + tw, by + r);
        ctx.lineTo(bx + tw, by + pillH - r);
        ctx.quadraticCurveTo(bx + tw, by + pillH, bx + tw - r, by + pillH);
        ctx.lineTo(bx + r, by + pillH);
        ctx.quadraticCurveTo(bx, by + pillH, bx, by + pillH - r);
        ctx.lineTo(bx, by + r);
        ctx.quadraticCurveTo(bx, by, bx + r, by);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.5;
        ctx.stroke();
        ctx.globalAlpha = 1;

        ctx.fillStyle = color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + 5, by + pillH / 2 + 0.5);
        ctx.restore();
      };

      const drawRefLine = (
        price: number,
        color: string,
        label: string,
        dash: number[],
        edgeKind?: 'up' | 'down'
      ) => {
        if (!price || Number.isNaN(price)) return;
        const y = yAxis.convertToPixel(price);
        const topEdge = bounding.top;
        const bottomEdge = bounding.top + bounding.height;

        if (y >= topEdge - 2 && y <= bottomEdge + 2) {
          const clampedY = Math.max(topEdge + 1, Math.min(bottomEdge - 1, y));
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.setLineDash(dash);
          ctx.beginPath();
          ctx.moveTo(bounding.left, Math.round(clampedY) + 0.5);
          ctx.lineTo(bounding.left + bounding.width, Math.round(clampedY) + 0.5);
          ctx.stroke();
          ctx.restore();

          drawPill(`${label} ${price.toFixed(2)}`, color, clampedY - pillH / 2);
        } else if (edgeKind === 'up' && y < topEdge) {
          drawPill(`▲ ${label} ${price.toFixed(2)}`, color, topEdge + 4);
        } else if (edgeKind === 'down' && y > bottomEdge) {
          drawPill(`▼ ${label} ${price.toFixed(2)}`, color, bottomEdge - pillH - 4);
        }
      };

      // Draw limits first so top/bottom edge pills claim corners before preClose
      drawRefLine(ext.limitUp, upHex, '涨停', [3, 3], 'up');
      drawRefLine(ext.limitDown, downHex, '跌停', [3, 3], 'down');
      drawRefLine(ext.preClose, preCloseHex, '昨收', [4, 4]);
      return false; // return false so KLineChart ALSO renders the 'avg' yellow line figure!
    },
  });

  // 5. Custom Indicator: 回放模拟买卖点标记 (REPLAY_TRADES)
  registerIndicator<Record<string, never>, number, SimTradeMark[]>({
    name: 'REPLAY_TRADES',
    shortName: '',
    series: 'price',
    calc: (dataList: KLineData[]) => dataList.map(() => ({})),
    createTooltipDataSource: () => ({
      name: '',
      calcParamsText: '',
      features: [],
      legends: [],
    }),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const trades = indicator.extendData;
      if (!trades || trades.length === 0) return false;
      const dataList = chart.getDataList();
      if (!dataList.length) return false;

      const indexByTs = new Map<number, number>();
      dataList.forEach((d, idx) => indexByTs.set(d.timestamp, idx));

      ctx.save();
      ctx.font = '700 10px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';

      for (const tr of trades) {
        let idx = indexByTs.get(tr.timestamp);
        if (idx === undefined) {
          // Match nearest bar <= timestamp
          for (let i = dataList.length - 1; i >= 0; i--) {
            if (dataList[i].timestamp <= tr.timestamp) {
              idx = i;
              break;
            }
          }
        }
        if (idx === undefined) continue;
        const bar = dataList[idx];
        const x = xAxis.convertToPixel(idx);
        if (x < bounding.left || x > bounding.left + bounding.width) continue;

        if (tr.action === 'buy') {
          const yLow = yAxis.convertToPixel(bar.low);
          const py = Math.min(bounding.top + bounding.height - 16, yLow + 16);
          ctx.fillStyle = '#ef5350';
          ctx.beginPath();
          ctx.moveTo(x, py - 12);
          ctx.lineTo(x - 6, py - 3);
          ctx.lineTo(x + 6, py - 3);
          ctx.closePath();
          ctx.fill();
          ctx.fillRect(x - 8, py - 3, 16, 13);
          ctx.fillStyle = '#ffffff';
          ctx.textBaseline = 'middle';
          ctx.fillText('B', x, py + 3.5);
        } else {
          const yHigh = yAxis.convertToPixel(bar.high);
          const py = Math.max(bounding.top + 18, yHigh - 16);
          ctx.fillStyle = '#26a69a';
          ctx.beginPath();
          ctx.moveTo(x, py + 12);
          ctx.lineTo(x - 6, py + 3);
          ctx.lineTo(x + 6, py + 3);
          ctx.closePath();
          ctx.fill();
          ctx.fillRect(x - 8, py - 10, 16, 13);
          ctx.fillStyle = '#ffffff';
          ctx.textBaseline = 'middle';
          ctx.fillText('S', x, py - 3.5);
        }
      }

      ctx.restore();
      return true;
    },
  });
}

export function buildChartStyles(params: {
  theme: ThemeMode;
  upColorMode: UpColorMode;
  candleType: CandleType;
  isTimeSharing: boolean;
}): DeepPartial<Styles> {
  const { theme, upColorMode, candleType, isTimeSharing } = params;
  const dark = theme === 'dark';

  const upColor = upColorMode === 'red' ? '#ef5350' : '#26a69a';
  const downColor = upColorMode === 'red' ? '#26a69a' : '#ef5350';
  const upAlpha = upColorMode === 'red' ? 'rgba(239, 83, 80, 0.72)' : 'rgba(38, 166, 154, 0.72)';
  const downAlpha = upColorMode === 'red' ? 'rgba(38, 166, 154, 0.72)' : 'rgba(239, 83, 80, 0.72)';
  const gridColor = dark ? 'rgba(42, 46, 57, 0.55)' : 'rgba(224, 227, 235, 0.85)';
  const axisLineColor = dark ? '#2a2e39' : '#d6dae4';
  const axisTextColor = dark ? '#8a919e' : '#5d6575';
  const crossLineColor = dark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)';
  const crossBg = dark ? '#2a2e39' : '#334155';

  return {
    grid: {
      show: true,
      horizontal: {
        show: true,
        size: 1,
        color: gridColor,
        style: 'solid',
      },
      vertical: {
        show: true,
        size: 1,
        color: gridColor,
        style: 'solid',
      },
    },
    candle: {
      type: isTimeSharing ? 'area' : candleType,
      bar: {
        compareRule: 'current_open',
        upColor,
        downColor,
        noChangeColor: '#888888',
        upBorderColor: upColor,
        downBorderColor: downColor,
        noChangeBorderColor: '#888888',
        upWickColor: upColor,
        downWickColor: downColor,
        noChangeWickColor: '#888888',
      },
      area: isTimeSharing
        ? {
            lineSize: 1.8,
            lineColor: dark ? '#f8fafc' : '#1e293b',
            smooth: false,
            value: 'close',
            backgroundColor: [
              { offset: 0, color: dark ? 'rgba(248, 250, 252, 0.01)' : 'rgba(41, 98, 255, 0.02)' },
              { offset: 1, color: dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(41, 98, 255, 0.14)' },
            ],
            point: {
              show: true,
              color: dark ? '#f8fafc' : '#2962ff',
              radius: 3,
              rippleColor: 'rgba(248, 250, 252, 0.25)',
              rippleRadius: 7,
              animation: false,
            },
          }
        : {
            lineSize: 2,
            lineColor: '#2962ff',
            smooth: false,
            value: 'close',
            backgroundColor: [
              { offset: 0, color: 'rgba(41, 98, 255, 0.02)' },
              { offset: 1, color: 'rgba(41, 98, 255, 0.22)' },
            ],
            point: {
              show: false,
              color: '#2962ff',
              radius: 3,
              rippleColor: 'rgba(41, 98, 255, 0.3)',
              rippleRadius: 6,
              animation: false,
            },
          },
      priceMark: {
        show: true,
        high: {
          show: !isTimeSharing,
          color: axisTextColor,
          textSize: 10,
        },
        low: {
          show: !isTimeSharing,
          color: axisTextColor,
          textSize: 10,
        },
        last: {
          show: true,
          compareRule: 'current_open',
          upColor,
          downColor,
          noChangeColor: '#888888',
          line: {
            show: true,
            style: 'dashed',
            dashedValue: [3, 3],
            size: 1,
          },
          text: {
            show: true,
            size: 11,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 2,
            paddingBottom: 2,
            color: '#ffffff',
          },
        },
      },
      tooltip: {
        // Custom HTML OHLCV HUD renders cleanly at the top-left of each pane
        showRule: 'none',
        showType: 'standard',
      },
    },
    indicator: {
      ohlc: {
        compareRule: 'current_open',
        upColor: upAlpha,
        downColor: downAlpha,
        noChangeColor: '#888888',
      },
      bars: [
        {
          style: 'fill',
          borderStyle: 'solid',
          borderSize: 1,
          borderDashedValue: [2, 2],
          upColor: upAlpha,
          downColor: downAlpha,
          noChangeColor: '#888888',
        },
      ],
      circles: [
        {
          style: 'fill',
          borderStyle: 'solid',
          borderSize: 1,
          borderDashedValue: [2, 2],
          upColor: upAlpha,
          downColor: downAlpha,
          noChangeColor: '#888888',
        },
      ],
      lines: [
        { color: '#f59e0b', size: 1.2, style: 'solid', smooth: false, dashedValue: [2, 2] },
        { color: '#38bdf8', size: 1.2, style: 'solid', smooth: false, dashedValue: [2, 2] },
        { color: '#c084fc', size: 1.2, style: 'solid', smooth: false, dashedValue: [2, 2] },
        { color: '#f472b6', size: 1.2, style: 'solid', smooth: false, dashedValue: [2, 2] },
        { color: '#2dd4bf', size: 1.2, style: 'solid', smooth: false, dashedValue: [2, 2] },
      ],
      tooltip: {
        showRule: 'always',
        showType: 'standard',
        offsetLeft: 8,
        offsetTop: 4,
        title: {
          show: true,
          showName: true,
          showParams: true,
          color: axisTextColor,
          size: 11,
        },
        legend: {
          size: 11,
          color: axisTextColor,
        },
      },
    },
    xAxis: {
      show: true,
      axisLine: { show: true, color: axisLineColor, size: 1 },
      tickLine: { show: true, color: axisLineColor, size: 1, length: 3 },
      tickText: { show: true, color: axisTextColor, size: 11 },
    },
    yAxis: {
      show: true,
      axisLine: { show: true, color: axisLineColor, size: 1 },
      tickLine: { show: true, color: axisLineColor, size: 1, length: 3 },
      tickText: { show: true, color: axisTextColor, size: 11 },
    },
    separator: {
      size: 1,
      color: axisLineColor,
      fill: true,
      activeBackgroundColor: 'rgba(41, 98, 255, 0.25)',
    },
    crosshair: {
      show: true,
      horizontal: {
        show: true,
        line: { show: true, style: 'dashed', dashedValue: [4, 3], size: 1, color: crossLineColor },
        text: {
          show: true,
          color: '#f8fafc',
          size: 11,
          backgroundColor: crossBg,
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 3,
          paddingBottom: 3,
          borderRadius: 2,
        },
      },
      vertical: {
        show: true,
        line: { show: true, style: 'dashed', dashedValue: [4, 3], size: 1, color: crossLineColor },
        text: {
          show: true,
          color: '#f8fafc',
          size: 11,
          backgroundColor: crossBg,
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 3,
          paddingBottom: 3,
          borderRadius: 2,
        },
      },
    },
    overlay: {
      line: { color: '#2962ff', size: 1.5, style: 'solid' },
      point: {
        color: '#2962ff',
        borderColor: '#ffffff',
        borderSize: 1.5,
        radius: 4,
        activeColor: '#f59e0b',
        activeBorderColor: '#ffffff',
        activeBorderSize: 1.5,
        activeRadius: 5,
      },
      rect: {
        color: 'rgba(41, 98, 255, 0.15)',
        borderColor: '#2962ff',
        borderSize: 1,
      },
      text: {
        color: '#ffffff',
        backgroundColor: '#2962ff',
        size: 11,
      },
    },
  };
}
