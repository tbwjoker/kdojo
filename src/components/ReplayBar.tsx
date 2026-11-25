import { useState } from 'preact/hooks';
import type { ChartPeriod, JournalAction } from '../api/types';
import type { BlindSession, ReplaySession } from '../state/types';
import {
  ACTION_LABELS,
  PERIOD_ITEMS,
  actionBadgeClass,
  formatPct,
  formatPrice,
  pctColorClass,
} from '../utils/format';
import { getAccountSummary } from '../utils/simAccount';

const REPLAY_SPEEDS = [0.5, 1, 2, 5, 10] as const;

interface ReplayBarProps {
  replay: ReplaySession | null;
  blind: BlindSession | null;
  defaultDate: string;
  // Bar Replay handlers
  onStartReplayAtDate: (date: string) => void;
  onReplayTogglePlay: () => void;
  onReplayStep: () => void;
  onReplaySpeed: (s: 0.5 | 1 | 2 | 5 | 10) => void;
  onReplayChangePeriod: (p: ChartPeriod) => void;
  onReplayJumpRealtime: () => void;
  onReplayExit: () => void;
  onReplayTrade: (action: 'buy' | 'sell', shares: number, note: string, confidence: number) => void;
  onReplayChangeLotSize: (shares: number) => void;
  // Blind Test handlers
  blindConfidence: number;
  onChangeBlindConfidence: (c: number) => void;
  onBlindTogglePlay: () => void;
  onBlindStep: () => void;
  onBlindSpeed: (s: 0.5 | 1 | 2 | 5 | 10) => void;
  onBlindJudge: (action: JournalAction | 'skip', confidence: number, note: string) => void;
  onBlindReveal: () => void;
  onBlindRestart: () => void;
  onBlindExit: () => void;
  onBlindToggleDailyContext: () => void;
}

export function ReplayBar({
  replay,
  blind,
  defaultDate,
  onStartReplayAtDate,
  onReplayTogglePlay,
  onReplayStep,
  onReplaySpeed,
  onReplayChangePeriod,
  onReplayJumpRealtime,
  onReplayExit,
  onReplayTrade,
  onReplayChangeLotSize,
  blindConfidence,
  onChangeBlindConfidence,
  onBlindTogglePlay,
  onBlindStep,
  onBlindSpeed,
  onBlindJudge,
  onBlindReveal,
  onBlindRestart,
  onBlindExit,
  onBlindToggleDailyContext,
}: ReplayBarProps) {
  const [pickDate, setPickDate] = useState(defaultDate);
  const [note, setNote] = useState('');
  const confidence = blindConfidence;
  const setConfidence = onChangeBlindConfidence;

  if (!replay && !blind) return null;

  // ========== 1. BAR REPLAY PICKING PHASE ==========
  if (replay && replay.phase === 'picking') {
    return (
      <div class="replay-bar replay-theme">
        <div class="replay-row">
          <span class="replay-badge replay">K线回放 · 选择起点</span>
          <span class="text-muted">在上方图表中直接点击某根 K 线，或输入起始日期：</span>
          <input
            type="date"
            class="input input-sm"
            value={pickDate || defaultDate}
            onInput={(e) => setPickDate((e.target as HTMLInputElement).value)}
          />
          <button
            type="button"
            class="btn btn-sm btn-primary"
            onClick={() => onStartReplayAtDate(pickDate || defaultDate)}
          >
            从该日开始回放
          </button>
          <div style={{ marginLeft: 'auto' }}>
            <button type="button" class="btn btn-sm" onClick={onReplayExit}>
              退出回放
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ========== 2. BAR REPLAY ACTIVE PHASE ==========
  if (replay && replay.phase === 'active') {
    const summary = getAccountSummary(replay.account, replay.lastClose, replay.cursorDate);
    const atEnd = replay.timelineIdx >= replay.timeline.length - 1;

    return (
      <div class="replay-bar replay-theme">
        {/* Row 1: Playback controls */}
        <div class="replay-row">
          <span class="replay-badge replay">回放中</span>
          <span class="badge badge-muted num">
            {replay.cursorTime ? `${replay.cursorDate} ${replay.cursorTime}` : replay.cursorDate}
          </span>
          <span class="num" style={{ fontWeight: 600 }}>
            现价 {formatPrice(replay.lastClose)}
          </span>

          <div class="tb-divider" />

          <button
            type="button"
            class={`btn btn-sm ${replay.playing ? 'btn-warn' : 'btn-primary'}`}
            disabled={atEnd}
            onClick={onReplayTogglePlay}
            title="播放 / 暂停 (Space)"
          >
            {replay.playing ? '⏸ 暂停' : '▶ 播放'} <span class="kbd">Space</span>
          </button>

          <button
            type="button"
            class="btn btn-sm"
            disabled={atEnd}
            onClick={onReplayStep}
            title="前进一根 K 线 (Shift+→)"
          >
            ⏭ 下一根 <span class="kbd">Shift+→</span>
          </button>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <span class="text-muted" style={{ fontSize: '11px' }}>速度</span>
            {REPLAY_SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                class={`btn btn-sm ${replay.speed === sp ? 'btn-active' : ''}`}
                style={{ padding: '0 6px' }}
                onClick={() => onReplaySpeed(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span class="text-muted" style={{ fontSize: '11px' }}>回放周期</span>
            <select
              class="tb-select"
              style={{ height: '24px' }}
              value={replay.period}
              onChange={(e) =>
                onReplayChangePeriod((e.target as HTMLSelectElement).value as ChartPeriod)
              }
            >
              {PERIOD_ITEMS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '6px' }}>
            <button type="button" class="btn btn-sm" onClick={onReplayJumpRealtime}>
              跳回实时
            </button>
            <button type="button" class="btn btn-sm" onClick={onReplayExit}>
              退出回放
            </button>
          </div>
        </div>

        {/* Row 2: A-share T+1 Simulated Position & Order Controls */}
        <div class="replay-row">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <select
              class="tb-select"
              style={{ height: '24px' }}
              value={replay.account.lotSize}
              onChange={(e) =>
                onReplayChangeLotSize(Number((e.target as HTMLSelectElement).value))
              }
              title="委托股数（A 股整手 100 股整数倍）"
            >
              <option value={100}>100股(1手)</option>
              <option value={200}>200股(2手)</option>
              <option value={500}>500股(5手)</option>
              <option value={1000}>1000股(10手)</option>
            </select>

            <button
              type="button"
              class="btn btn-sm btn-buy"
              disabled={atEnd}
              onClick={() => {
                onReplayTrade('buy', replay.account.lotSize, note.trim(), confidence);
                setNote('');
              }}
              title="按下一根开盘价成交，并写入判断日志 (mode=free)"
            >
              买入（次根开盘）
            </button>

            <button
              type="button"
              class="btn btn-sm btn-sell"
              disabled={atEnd || summary.sellableShares === 0}
              onClick={() => {
                const qty = Math.min(replay.account.lotSize, summary.sellableShares);
                onReplayTrade('sell', qty, note.trim(), confidence);
                setNote('');
              }}
              title={
                summary.sellableShares === 0
                  ? summary.lockedShares > 0
                    ? 'A 股 T+1 限制：当日买入次日方可卖出'
                    : '当前无持仓'
                  : '按下一根开盘价卖出，并写入判断日志 (mode=free)'
              }
            >
              卖出{summary.lockedShares > 0 && summary.sellableShares === 0 ? ' (T+1锁定)' : ''}
            </button>
          </div>

          <input
            type="text"
            class="input input-sm"
            style={{ width: '175px' }}
            placeholder="买卖备注（写入日志）..."
            value={note}
            onInput={(e) => setNote((e.target as HTMLInputElement).value)}
          />

          {replay.account.pendingOrder && (
            <span class="badge badge-warn">
              待成交：{replay.account.pendingOrder.action === 'buy' ? '买入' : '卖出'}{' '}
              {replay.account.pendingOrder.shares}股 @ 次根开盘
            </span>
          )}

          {/* Account position & P&L telemetry */}
          <div class="sim-stats-strip" style={{ marginLeft: 'auto' }}>
            <span class="sim-stat-item">
              <span class="lbl">持仓(可卖)</span>
              <span class="val">
                {summary.totalShares} ({summary.sellableShares})
              </span>
            </span>
            <span class="sim-stat-item">
              <span class="lbl">成本</span>
              <span class="val">
                {summary.totalShares > 0 ? formatPrice(summary.avgCost) : '--'}
              </span>
            </span>
            <span class="sim-stat-item">
              <span class="lbl">浮盈</span>
              <span class={`val ${pctColorClass(summary.unrealizedPnl)}`}>
                {summary.unrealizedPnl >= 0 ? '+' : ''}
                {summary.unrealizedPnl.toFixed(0)} ({formatPct(summary.unrealizedPct)})
              </span>
            </span>
            <span class="sim-stat-item">
              <span class="lbl">已实现</span>
              <span class={`val ${pctColorClass(summary.realizedPnl)}`}>
                {summary.realizedPnl >= 0 ? '+' : ''}
                {summary.realizedPnl.toFixed(0)}
              </span>
            </span>
            <span class="sim-stat-item">
              <span class="lbl">现金</span>
              <span class="val">{Math.round(replay.account.cash).toLocaleString()}</span>
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ========== 3. BLIND TEST TRAINING BAR ==========
  if (blind) {
    const isDaily = blind.mode === 'daily';
    const isFinished = blind.revealed || blind.stepIdx >= blind.maxSteps;
    const lastRec = blind.records.length > 0 ? blind.records[blind.records.length - 1] : null;
    const summary = getAccountSummary(blind.account, blind.lastClose, blind.cursorDate);

    return (
      <div class="replay-bar blind-theme">
        {/* Row 1: Blind test status & playback */}
        <div class="replay-row">
          <span class="replay-badge blind">
            {isDaily ? '日线盲测' : '分时盲测'}
          </span>
          <span class="badge badge-muted num">
            {blind.revealed
              ? `${blind.name} (${blind.code}) · ${blind.cursorDate}${
                  blind.cursorTime ? ` ${blind.cursorTime}` : ''
                }`
              : isDaily
              ? `光标 T+${blind.stepIdx} / ${blind.maxSteps}`
              : `分时 ${blind.cursorTime ?? '09:30'} (${blind.stepIdx + 1}/${blind.timeline.length})`}
          </span>

          <span class="num" style={{ fontWeight: 600 }}>
            {formatPrice(blind.lastClose)}
          </span>

          <div class="tb-divider" />

          <button
            type="button"
            class={`btn btn-sm ${blind.playing ? 'btn-warn' : 'btn-primary'}`}
            disabled={isFinished}
            onClick={onBlindTogglePlay}
          >
            {blind.playing ? '⏸ 暂停' : '▶ 播放'} <span class="kbd">Space</span>
          </button>

          <button
            type="button"
            class="btn btn-sm"
            disabled={isFinished}
            onClick={onBlindStep}
            title="前进一步 (Shift+→)"
          >
            ⏭ 下一根 <span class="kbd">Shift+→</span>
          </button>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            {REPLAY_SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                class={`btn btn-sm ${blind.speed === sp ? 'btn-active' : ''}`}
                style={{ padding: '0 6px' }}
                onClick={() => onBlindSpeed(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>

          {!isDaily && (
            <button
              type="button"
              class={`btn btn-sm ${blind.showDailyContext ? 'btn-active' : ''}`}
              onClick={onBlindToggleDailyContext}
              title="并排显示截至昨日的前60日日K线"
            >
              前60日日K参考
            </button>
          )}

          {lastRec && (
            <span style={{ fontSize: '11.5px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span class="text-muted">上步:</span>
              <span
                class={`badge ${
                  lastRec.action === 'skip' ? 'badge-muted' : actionBadgeClass(lastRec.action)
                }`}
              >
                {lastRec.action === 'skip' ? '跳过' : ACTION_LABELS[lastRec.action]}
              </span>
              {lastRec.nextCloseRet !== null && (
                <span class={`num ${pctColorClass(lastRec.nextCloseRet)}`} style={{ fontWeight: 600 }}>
                  {formatPct(lastRec.nextCloseRet)}
                </span>
              )}
              {lastRec.correct === true && <span class="badge badge-up">✓ 对</span>}
              {lastRec.correct === false && <span class="badge badge-down">✗ 错</span>}
            </span>
          )}

          <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '6px' }}>
            <button type="button" class="btn btn-sm btn-primary" onClick={onBlindReveal}>
              {blind.revealed ? '查看总结' : '提前揭晓'}
            </button>
            <button type="button" class="btn btn-sm" onClick={onBlindRestart}>
              再开一局
            </button>
            <button type="button" class="btn btn-sm" onClick={onBlindExit}>
              退出盲测
            </button>
          </div>
        </div>

        {/* Row 2: Judgment & Simulated Order controls */}
        {!isFinished && (
          <div class="replay-row">
            {isDaily ? (
              <>
                <button
                  type="button"
                  class="btn btn-sm btn-buy"
                  onClick={() => {
                    onBlindJudge('buy', confidence, note.trim());
                    setNote('');
                  }}
                >
                  看多/买入 <span class="kbd">B</span>
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-active"
                  onClick={() => {
                    onBlindJudge('hold', confidence, note.trim());
                    setNote('');
                  }}
                >
                  持有 <span class="kbd">H</span>
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-sell"
                  onClick={() => {
                    onBlindJudge('sell', confidence, note.trim());
                    setNote('');
                  }}
                >
                  卖出 <span class="kbd">S</span>
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  onClick={() => {
                    onBlindJudge('flat', confidence, note.trim());
                    setNote('');
                  }}
                >
                  观望 <span class="kbd">F</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  class="btn btn-sm btn-buy"
                  onClick={() => {
                    onBlindJudge('buy', confidence, note.trim());
                    setNote('');
                  }}
                >
                  买入（次分钟开盘） <span class="kbd">B</span>
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  onClick={() => {
                    onBlindJudge('flat', confidence, note.trim());
                    setNote('');
                  }}
                >
                  放弃/观望 <span class="kbd">F</span>
                </button>
              </>
            )}

            <div class="conf-strip" title="信心度 (1-5)">
              <span class="text-muted" style={{ fontSize: '11px', marginRight: '2px' }}>
                信心
              </span>
              {[1, 2, 3, 4, 5].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  class={`conf-dot ${confidence === lv ? 'active' : ''}`}
                  onClick={() => setConfidence(lv)}
                >
                  {lv}
                </button>
              ))}
            </div>

            <input
              type="text"
              class="input input-sm"
              style={{ flex: 1, minWidth: '150px', maxWidth: '300px' }}
              placeholder="输入判断依据备注..."
              value={note}
              onInput={(e) => setNote((e.target as HTMLInputElement).value)}
            />

            <div class="sim-stats-strip" style={{ marginLeft: 'auto' }}>
              <span class="sim-stat-item">
                <span class="lbl">持仓</span>
                <span class="val">{summary.totalShares}股</span>
              </span>
              <span class="sim-stat-item">
                <span class="lbl">浮盈</span>
                <span class={`val ${pctColorClass(summary.unrealizedPnl)}`}>
                  {summary.unrealizedPnl >= 0 ? '+' : ''}
                  {summary.unrealizedPnl.toFixed(0)}
                </span>
              </span>
              <span class="sim-stat-item">
                <span class="lbl">已实现</span>
                <span class={`val ${pctColorClass(summary.realizedPnl)}`}>
                  {summary.realizedPnl >= 0 ? '+' : ''}
                  {summary.realizedPnl.toFixed(0)}
                </span>
              </span>
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
