import { useEffect, useState } from 'preact/hooks';
import {
  BookMarked,
  Check,
  Columns2,
  Eye,
  EyeOff,
  FileText,
  LogOut,
  Pause,
  Play,
  Radio,
  Rewind,
  RotateCcw,
  Scissors,
  StepForward,
  Tag,
  X,
} from 'lucide-preact';
import type { ChartPeriod, JournalAction, SentimentPhase, StockPlate, StockRole } from '../api/types';
import type { BlindSession, ReplaySession } from '../state/types';
import {
  ACTION_LABELS,
  PERIOD_ITEMS,
  PHASE_LABELS,
  PHASE_ORDER,
  ROLE_LABELS,
  ROLE_ORDER,
  actionBadgeClass,
  formatPct,
  formatPrice,
  pctColorClass,
} from '../utils/format';
import { getAccountSummary } from '../utils/simAccount';
import { tip } from './Tooltip';

const REPLAY_SPEEDS = [0.5, 1, 2, 5, 10] as const;
const STAGE3_TEMPLATE = '情绪：\n地位：\n判断：';

export interface JournalTagExtra {
  sentimentPhase?: SentimentPhase;
  role?: StockRole;
}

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
  onReplayTrade: (
    action: 'buy' | 'sell',
    shares: number,
    note: string,
    confidence: number,
    extra?: JournalTagExtra
  ) => void;
  onReplayChangeLotSize: (shares: number) => void;
  // Blind Test handlers
  blindPlates?: StockPlate[];
  blindConfidence: number;
  onChangeBlindConfidence: (c: number) => void;
  blindPhase: SentimentPhase | undefined;
  onChangeBlindPhase: (p: SentimentPhase | undefined) => void;
  blindRole: StockRole | undefined;
  onChangeBlindRole: (r: StockRole | undefined) => void;
  onBlindTogglePlay: () => void;
  onBlindStep: () => void;
  onBlindSpeed: (s: 0.5 | 1 | 2 | 5 | 10) => void;
  onBlindJudge: (
    action: JournalAction | 'skip',
    confidence: number,
    note: string,
    extra?: JournalTagExtra
  ) => void;
  onBlindReveal: () => void;
  onBlindRestart: () => void;
  onBlindExit: () => void;
  onBlindToggleDailyContext: () => void;
}

function updateTemplateLine(note: string, prefix: string, value: string | undefined): string {
  const lines = note.split('\n');
  const idx = lines.findIndex((l) => l.startsWith(prefix));
  if (idx < 0) return note;
  const rest = lines[idx].slice(prefix.length).trim();
  const knownVals = new Set([
    '',
    ...Object.values(PHASE_LABELS),
    ...Object.values(ROLE_LABELS),
  ]);
  if (knownVals.has(rest)) {
    lines[idx] = `${prefix}${value ?? ''}`;
    return lines.join('\n');
  }
  return note;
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
  blindPlates = [],
  blindConfidence,
  onChangeBlindConfidence,
  blindPhase,
  onChangeBlindPhase,
  blindRole,
  onChangeBlindRole,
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
  const [useTemplate, setUseTemplate] = useState(false);
  const [replayPhase, setReplayPhase] = useState<SentimentPhase | undefined>(undefined);
  const [replayRole, setReplayRole] = useState<StockRole | undefined>(undefined);

  const isStage3Blind = Boolean(blind?.tags?.includes('stage3'));

  // Auto-activate 3-line template when entering a Stage 3 training blind session
  useEffect(() => {
    if (blind && blind.tags?.includes('stage3')) {
      setUseTemplate(true);
      setNote(STAGE3_TEMPLATE);
    } else if (blind) {
      setUseTemplate(false);
      setNote('');
    }
  }, [blind?.quizId]);

  const confidence = blindConfidence;
  const setConfidence = onChangeBlindConfidence;

  if (!replay && !blind) return null;

  // ========== 1. BAR REPLAY PICKING PHASE ==========
  if (replay && replay.phase === 'picking') {
    return (
      <div class="replay-bar replay-theme">
        <div class="replay-row">
          <span class="replay-badge replay">
            <Scissors size={12} strokeWidth={1.9} />
            选择回放起点
          </span>
          <span class="text-secondary">在图表中点击任意 K 线，或指定起始日期：</span>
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
            <Play size={11} strokeWidth={2.2} fill="currentColor" />
            开始回放
          </button>
          <div style={{ marginLeft: 'auto' }}>
            <button type="button" class="btn btn-sm" onClick={onReplayExit}>
              <LogOut size={12} strokeWidth={1.8} />
              退出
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
          <span class="replay-badge replay">
            <Rewind size={12} strokeWidth={1.9} />
            回放中
          </span>
          <span class="badge badge-muted mono">
            {replay.cursorTime ? `${replay.cursorDate} ${replay.cursorTime}` : replay.cursorDate}
          </span>
          <span class="num" style={{ fontWeight: 650, color: 'var(--text-bright)' }}>
            {formatPrice(replay.lastClose)}
          </span>

          <div class="tb-divider" />

          <button
            type="button"
            class={`btn btn-sm ${replay.playing ? 'btn-warn' : 'btn-primary'}`}
            disabled={atEnd}
            onClick={onReplayTogglePlay}
            {...tip('播放 / 暂停', 'Space', 'top')}
          >
            {replay.playing ? (
              <Pause size={11} strokeWidth={2.2} fill="currentColor" />
            ) : (
              <Play size={11} strokeWidth={2.2} fill="currentColor" />
            )}
            <span>{replay.playing ? '暂停' : '播放'}</span>
            <kbd class="kbd">Space</kbd>
          </button>

          <button
            type="button"
            class="btn btn-sm"
            disabled={atEnd}
            onClick={onReplayStep}
            {...tip('前进一根 K 线', 'Shift+→', 'top')}
          >
            <StepForward size={12} strokeWidth={2} />
            <span>下一根</span>
            <kbd class="kbd">Shift+→</kbd>
          </button>

          <div class="seg-group" role="group" aria-label="回放速度">
            {REPLAY_SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                class={`seg-btn num ${replay.speed === sp ? 'active' : ''}`}
                style={{ height: '20px', padding: '0 6px', fontSize: '11px' }}
                onClick={() => onReplaySpeed(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>

          <select
            class="tb-select tb-select-sm"
            aria-label="回放周期"
            value={replay.period}
            onChange={(e) =>
              onReplayChangePeriod((e.target as HTMLSelectElement).value as ChartPeriod)
            }
            {...tip('切换回放周期', undefined, 'top')}
          >
            {PERIOD_ITEMS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>

          <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '6px' }}>
            <button type="button" class="btn btn-sm" onClick={onReplayJumpRealtime}>
              <Radio size={12} strokeWidth={1.8} />
              跳回实时
            </button>
            <button type="button" class="btn btn-sm" onClick={onReplayExit}>
              <LogOut size={12} strokeWidth={1.8} />
              退出
            </button>
          </div>
        </div>

        {/* Row 2: A-share T+1 Simulated Position & Order Controls + Optional Phase/Role Tags */}
        <div class="replay-row">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <select
              class="tb-select tb-select-sm num"
              value={replay.account.lotSize}
              onChange={(e) =>
                onReplayChangeLotSize(Number((e.target as HTMLSelectElement).value))
              }
              {...tip('委托数量（A 股整手 100 股）', undefined, 'top')}
            >
              <option value={100}>100股 (1手)</option>
              <option value={200}>200股 (2手)</option>
              <option value={500}>500股 (5手)</option>
              <option value={1000}>1000股 (10手)</option>
            </select>

            <button
              type="button"
              class="btn btn-sm btn-buy"
              disabled={atEnd}
              onClick={() => {
                onReplayTrade('buy', replay.account.lotSize, note.trim(), confidence, {
                  sentimentPhase: replayPhase,
                  role: replayRole,
                });
                setNote('');
              }}
              {...tip('按次根开盘价成交买入并写入日志', undefined, 'top')}
            >
              买入（次根开盘）
            </button>

            <button
              type="button"
              class="btn btn-sm btn-sell"
              disabled={atEnd || summary.sellableShares === 0}
              onClick={() => {
                const qty = Math.min(replay.account.lotSize, summary.sellableShares);
                onReplayTrade('sell', qty, note.trim(), confidence, {
                  sentimentPhase: replayPhase,
                  role: replayRole,
                });
                setNote('');
              }}
              {...tip(
                summary.sellableShares === 0
                  ? summary.lockedShares > 0
                    ? 'A 股 T+1 限制：当日买入次日方可卖出'
                    : '当前无持仓'
                  : '按次根开盘价卖出并写入日志',
                undefined,
                'top'
              )}
            >
              卖出{summary.lockedShares > 0 && summary.sellableShares === 0 ? ' (T+1锁定)' : ''}
            </button>
          </div>

          <div class="inline-tag-strip" {...tip('情绪阶段标签（可选）', undefined, 'top')}>
            <span class="inline-tag-lbl">情绪</span>
            {PHASE_ORDER.map((p) => (
              <button
                key={p}
                type="button"
                class={`tag-pill tag-pill-xs phase-${p} ${replayPhase === p ? 'active' : ''}`}
                onClick={() => setReplayPhase((cur) => (cur === p ? undefined : p))}
              >
                {PHASE_LABELS[p]}
              </button>
            ))}
          </div>

          <div class="inline-tag-strip" {...tip('个股地位标签（可选）', undefined, 'top')}>
            <span class="inline-tag-lbl">地位</span>
            {ROLE_ORDER.map((r) => (
              <button
                key={r}
                type="button"
                class={`tag-pill tag-pill-xs role-${r} ${replayRole === r ? 'active' : ''}`}
                onClick={() => setReplayRole((cur) => (cur === r ? undefined : r))}
              >
                {ROLE_LABELS[r]}
              </button>
            ))}
          </div>

          <input
            type="text"
            class="input input-sm"
            style={{ width: '150px' }}
            placeholder="买卖理由备注（入日志）..."
            value={note}
            onInput={(e) => setNote((e.target as HTMLInputElement).value)}
          />

          {replay.account.pendingOrder && (
            <span class="badge badge-warn num">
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
    const awaitingExit = !blind.revealed && lastRec?.exitDate && blind.cursorDate < lastRec.exitDate;
    const summary = getAccountSummary(blind.account, blind.lastClose, blind.cursorDate);

    const submitBlindAction = (action: JournalAction) => {
      const cleaned = note.trim() === STAGE3_TEMPLATE.trim() ? '' : note.trim();
      onBlindJudge(action, confidence, cleaned, {
        sentimentPhase: blindPhase,
        role: blindRole,
      });
      setNote(useTemplate ? STAGE3_TEMPLATE : '');
    };

    const toggleBlindPhase = (p: SentimentPhase) => {
      const next = blindPhase === p ? undefined : p;
      onChangeBlindPhase(next);
      if (useTemplate) {
        setNote((cur) => updateTemplateLine(cur, '情绪：', next ? PHASE_LABELS[next] : undefined));
      }
    };

    const toggleBlindRole = (r: StockRole) => {
      const next = blindRole === r ? undefined : r;
      onChangeBlindRole(next);
      if (useTemplate) {
        setNote((cur) => updateTemplateLine(cur, '地位：', next ? ROLE_LABELS[next] : undefined));
      }
    };

    return (
      <div class="replay-bar blind-theme">
        {/* Row 1: Blind test status & playback */}
        <div class="replay-row">
          <span class="replay-badge blind">
            <EyeOff size={12} strokeWidth={1.9} />
            {isDaily ? '日线盲测' : '分时盲测'}
          </span>
          {blind.mistakeReview && (
            <span class="badge badge-warn" data-testid="blind-mistake-badge">
              <BookMarked size={10} strokeWidth={2} />
              错题复习 · Stage {blind.mistakeReview.stage}
            </span>
          )}
          {isStage3Blind && <span class="badge badge-warn">阶段 3 训练</span>}
          {blind.tags?.includes('stage4') && <span class="badge badge-board">阶段 4 训练</span>}
          {!blind.revealed && blind.hideThemes ? (
            <span class="badge badge-muted">隐藏题材</span>
          ) : (
            blindPlates.length > 0 && (
              <span class="theme-pills-wrap" data-testid="blind-bar-themes">
                {blindPlates.slice(0, 2).map((pl) => (
                  <span
                    key={pl.name}
                    class="theme-pill theme-pill-xs"
                    {...(blind.revealed && pl.reason
                      ? tip(`${pl.name}：${pl.reason}`, undefined, 'top')
                      : tip('盲测揭晓后显示题材归因', undefined, 'top'))}
                  >
                    <Tag size={9} strokeWidth={2} />
                    {pl.name}
                  </span>
                ))}
              </span>
            )
          )}
          <span class="badge badge-muted mono">
            {blind.revealed
              ? `${blind.name} (${blind.code}) · ${blind.cursorDate}${
                  blind.cursorTime ? ` ${blind.cursorTime}` : ''
                }`
              : isDaily
              ? `T+${blind.stepIdx} / ${blind.maxSteps}`
              : `${blind.cursorTime ?? '09:30'} (${blind.stepIdx + 1}/${blind.timeline.length})`}
          </span>

          <span class="num" style={{ fontWeight: 650, color: 'var(--text-bright)' }}>
            {formatPrice(blind.lastClose)}
          </span>

          <div class="tb-divider" />

          <button
            type="button"
            class={`btn btn-sm ${blind.playing ? 'btn-warn' : 'btn-primary'}`}
            disabled={isFinished}
            onClick={onBlindTogglePlay}
            {...tip('播放 / 暂停', 'Space', 'top')}
          >
            {blind.playing ? (
              <Pause size={11} strokeWidth={2.2} fill="currentColor" />
            ) : (
              <Play size={11} strokeWidth={2.2} fill="currentColor" />
            )}
            <span>{blind.playing ? '暂停' : '播放'}</span>
            <kbd class="kbd">Space</kbd>
          </button>

          <button
            type="button"
            class="btn btn-sm"
            disabled={isFinished}
            onClick={onBlindStep}
            {...tip('前进一根 K 线', 'Shift+→', 'top')}
          >
            <StepForward size={12} strokeWidth={2} />
            <span>下一根</span>
            <kbd class="kbd">Shift+→</kbd>
          </button>

          <div class="seg-group" role="group" aria-label="盲测速度">
            {REPLAY_SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                class={`seg-btn num ${blind.speed === sp ? 'active' : ''}`}
                style={{ height: '20px', padding: '0 6px', fontSize: '11px' }}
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
              {...tip('并排显示历史日K线与当日截至光标的实时K线（无收盘泄漏）', undefined, 'top')}
            >
              <Columns2 size={12} strokeWidth={1.8} />
              日K参考
            </button>
          )}

          {lastRec && (
            <span style={{ fontSize: '11.5px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span class="text-muted">上步</span>
              <span
                class={`badge ${
                  lastRec.action === 'skip' ? 'badge-muted' : actionBadgeClass(lastRec.action)
                }`}
              >
                {lastRec.action === 'skip' ? '跳过' : ACTION_LABELS[lastRec.action]}
              </span>
              {lastRec.fillable === false ? <span>未成交（涨停买不到）</span> : lastRec.entryRule === 'deferred_open' ? (
                <span>顺延至次日开盘买入、T+2 开盘卖出：{awaitingExit ? '待评估' : formatPct(lastRec.signedRet)}</span>
              ) : lastRec.nextCloseRet !== null && (
                <span class={`num ${pctColorClass(lastRec.nextCloseRet)}`} style={{ fontWeight: 600 }}>
                  {formatPct(lastRec.nextCloseRet)}
                </span>
              )}
              {!awaitingExit && lastRec.correct === true && (
                <span class="badge badge-up">
                  <Check size={10} strokeWidth={2.4} />对
                </span>
              )}
              {!awaitingExit && lastRec.correct === false && (
                <span class="badge badge-down">
                  <X size={10} strokeWidth={2.4} />错
                </span>
              )}
            </span>
          )}

          <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '6px' }}>
            <button type="button" class="btn btn-sm btn-primary" onClick={onBlindReveal}>
              <Eye size={12} strokeWidth={1.8} />
              {blind.revealed ? '查看总结' : '提前揭晓'}
            </button>
            <button type="button" class="btn btn-sm" onClick={onBlindRestart}>
              <RotateCcw size={12} strokeWidth={1.8} />
              再开一局
            </button>
            <button type="button" class="btn btn-sm" onClick={onBlindExit}>
              <LogOut size={12} strokeWidth={1.8} />
              退出
            </button>
          </div>
        </div>

        {/* Row 2: Judgment Actions + Quick Tags (Phase / Role) + Confidence */}
        {!isFinished && (
          <>
            <div class="replay-row">
              {isDaily ? (
                <>
                  <button
                    type="button"
                    class="btn btn-sm btn-buy"
                    onClick={() => submitBlindAction('buy')}
                  >
                    看多/买入 <kbd class="kbd">B</kbd>
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-active"
                    onClick={() => submitBlindAction('hold')}
                  >
                    持有 <kbd class="kbd">H</kbd>
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-sell"
                    onClick={() => submitBlindAction('sell')}
                  >
                    卖出 <kbd class="kbd">S</kbd>
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => submitBlindAction('flat')}
                  >
                    观望 <kbd class="kbd">F</kbd>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    class="btn btn-sm btn-buy"
                    onClick={() => submitBlindAction('buy')}
                  >
                    买入（次分钟开盘） <kbd class="kbd">B</kbd>
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => submitBlindAction('flat')}
                  >
                    放弃/观望 <kbd class="kbd">F</kbd>
                  </button>
                </>
              )}

              <div class="conf-strip" {...tip('判断信心度', '1-5', 'top')}>
                <span class="text-muted" style={{ fontSize: '11px', marginRight: '3px' }}>
                  信心
                </span>
                {[1, 2, 3, 4, 5].map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    class={`conf-dot num ${confidence === lv ? 'active' : ''}`}
                    onClick={() => setConfidence(lv)}
                  >
                    {lv}
                  </button>
                ))}
              </div>

              <div class="inline-tag-strip" data-testid="blind-phase-picker">
                <span class="inline-tag-lbl">情绪阶段</span>
                {PHASE_ORDER.map((p) => (
                  <button
                    key={p}
                    type="button"
                    class={`tag-pill tag-pill-xs phase-${p} ${blindPhase === p ? 'active' : ''}`}
                    onClick={() => toggleBlindPhase(p)}
                  >
                    {PHASE_LABELS[p]}
                  </button>
                ))}
              </div>

              <div class="inline-tag-strip" data-testid="blind-role-picker">
                <span class="inline-tag-lbl">个股地位</span>
                {ROLE_ORDER.map((r) => (
                  <button
                    key={r}
                    type="button"
                    class={`tag-pill tag-pill-xs role-${r} ${blindRole === r ? 'active' : ''}`}
                    onClick={() => toggleBlindRole(r)}
                  >
                    {ROLE_LABELS[r]}
                  </button>
                ))}
              </div>

              <button
                type="button"
                class={`btn btn-sm ${useTemplate ? 'btn-active' : 'btn-ghost'}`}
                onClick={() => {
                  const next = !useTemplate;
                  setUseTemplate(next);
                  if (next && !note.trim()) {
                    let tpl = STAGE3_TEMPLATE;
                    if (blindPhase) tpl = updateTemplateLine(tpl, '情绪：', PHASE_LABELS[blindPhase]);
                    if (blindRole) tpl = updateTemplateLine(tpl, '地位：', ROLE_LABELS[blindRole]);
                    setNote(tpl);
                  } else if (!next && note.trim() === STAGE3_TEMPLATE.trim()) {
                    setNote('');
                  }
                }}
                {...tip('切换三行备注模板（情绪/地位/判断）', undefined, 'top')}
              >
                <FileText size={11} strokeWidth={1.9} />
                三行模板
              </button>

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

            {/* Row 3: Note input or 3-line Stage 3 template */}
            <div class="replay-row">
              {useTemplate ? (
                <textarea
                  class="input blind-template-textarea"
                  data-testid="blind-template-note"
                  rows={3}
                  placeholder={'情绪：现在是什么阶段\n地位：龙头/跟风/补涨\n判断：为什么看多或观望'}
                  value={note}
                  onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)}
                />
              ) : (
                <input
                  type="text"
                  class="input input-sm"
                  style={{ flex: 1, minWidth: '220px' }}
                  placeholder="输入判断依据备注（可点右侧“三行模板”按 情绪/地位/判断 记录）..."
                  value={note}
                  onInput={(e) => setNote((e.target as HTMLInputElement).value)}
                />
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  return null;
}
