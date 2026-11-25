import type { ThemeMode, UpColorMode } from '../api/types';

export interface ChartPalette {
  canvasBg: string;
  surfaceBg: string;
  panelBg: string;
  gridLine: string;
  axisLine: string;
  axisText: string;
  crosshairLine: string;
  crosshairBg: string;
  crosshairBorder: string;
  crosshairText: string;
  zeroLine: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  up: string;
  upSoft: string;
  upVolume: string;
  down: string;
  downSoft: string;
  downVolume: string;
  flat: string;
  warn: string;
  board: string;
  boardBar: string;
  secondarySeries: string;
  limitUpSingle: string;
  limitUpHigh: string;
  timeSharingLine: string;
  timeSharingAreaTop: string;
  timeSharingAreaBottom: string;
  timeSharingAvg: string;
  timeSharingPillBg: string;
  preCloseLine: string;
  indicatorLines: [string, string, string, string, string];
  textOnSolid: string;
  fontFamily: string;
  monoFamily: string;
}

const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif';
const FONT_MONO = '"SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

/**
 * Single source of truth for Canvas & KLineChart colors,
 * strictly aligned with `src/styles/tokens.css`.
 */
export function getChartPalette(theme: ThemeMode, upColorMode: UpColorMode = 'red'): ChartPalette {
  const dark = theme === 'dark';
  const redHex = '#F23645';
  const greenHex = '#089981';

  const up = upColorMode === 'red' ? redHex : greenHex;
  const down = upColorMode === 'red' ? greenHex : redHex;
  const upRgb = upColorMode === 'red' ? '242, 54, 69' : '8, 153, 129';
  const downRgb = upColorMode === 'red' ? '8, 153, 129' : '242, 54, 69';

  if (dark) {
    return {
      canvasBg: '#0D1017',
      surfaceBg: '#12161F',
      panelBg: '#171C27',
      gridLine: 'rgba(255, 255, 255, 0.036)',
      axisLine: '#222836',
      axisText: '#768096',
      crosshairLine: 'rgba(148, 163, 184, 0.34)',
      crosshairBg: '#242B3C',
      crosshairBorder: '#374157',
      crosshairText: '#F2F5FA',
      zeroLine: '#3B455B',
      accent: '#3B82F6',
      accentSoft: 'rgba(59, 130, 246, 0.16)',
      accentBorder: '#60A5FA',
      up,
      upSoft: `rgba(${upRgb}, 0.14)`,
      upVolume: `rgba(${upRgb}, 0.56)`,
      down,
      downSoft: `rgba(${downRgb}, 0.14)`,
      downVolume: `rgba(${downRgb}, 0.56)`,
      flat: '#64748B',
      warn: '#E5A00D',
      board: '#A78BFA',
      boardBar: 'rgba(167, 139, 250, 0.36)',
      secondarySeries: '#56B4F9',
      limitUpSingle: '#E03140',
      limitUpHigh: '#F23645',
      timeSharingLine: '#E8EEF7',
      timeSharingAreaTop: 'rgba(232, 238, 247, 0.01)',
      timeSharingAreaBottom: 'rgba(96, 165, 250, 0.13)',
      timeSharingAvg: '#F3B83A',
      timeSharingPillBg: 'rgba(13, 16, 23, 0.9)',
      preCloseLine: '#768096',
      indicatorLines: ['#F5B74F', '#56B4F9', '#C084FC', '#FB923C', '#94A3B8'],
      textOnSolid: '#FFFFFF',
      fontFamily: FONT_SANS,
      monoFamily: FONT_MONO,
    };
  }

  return {
    canvasBg: '#FFFFFF',
    surfaceBg: '#F7F8FB',
    panelBg: '#FFFFFF',
    gridLine: 'rgba(15, 23, 42, 0.055)',
    axisLine: '#E2E6EF',
    axisText: '#64748B',
    crosshairLine: 'rgba(71, 85, 105, 0.36)',
    crosshairBg: '#1E293B',
    crosshairBorder: '#334155',
    crosshairText: '#F8FAFC',
    zeroLine: '#94A3B8',
    accent: '#2563EB',
    accentSoft: 'rgba(37, 99, 235, 0.12)',
    accentBorder: '#3B82F6',
    up,
    upSoft: `rgba(${upRgb}, 0.12)`,
    upVolume: `rgba(${upRgb}, 0.52)`,
    down,
    downSoft: `rgba(${downRgb}, 0.12)`,
    downVolume: `rgba(${downRgb}, 0.52)`,
    flat: '#94A3B8',
    warn: '#D97706',
    board: '#7C3AED',
    boardBar: 'rgba(124, 58, 237, 0.28)',
    secondarySeries: '#0284C7',
    limitUpSingle: '#E03140',
    limitUpHigh: '#F23645',
    timeSharingLine: '#1E293B',
    timeSharingAreaTop: 'rgba(37, 99, 235, 0.01)',
    timeSharingAreaBottom: 'rgba(37, 99, 235, 0.12)',
    timeSharingAvg: '#D97706',
    timeSharingPillBg: 'rgba(255, 255, 255, 0.94)',
    preCloseLine: '#64748B',
    indicatorLines: ['#D97706', '#0284C7', '#9333EA', '#EA580C', '#64748B'],
    textOnSolid: '#FFFFFF',
    fontFamily: FONT_SANS,
    monoFamily: FONT_MONO,
  };
}
