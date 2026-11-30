import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  Activity,
  Award,
  BookMarked,
  CandlestickChart,
  Check,
  ClipboardList,
  EyeOff,
  Info,
  Loader2,
  Play,
  RotateCcw,
  Tag,
  X,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type { LadderStock, MetaInfo, PoolBaseline, QuizMode, QuizPool } from '../api/types';
import type { BlindSession } from '../state/types';
import {
  ACTION_LABELS,
  DAILY_POOLS,
  DEFAULT_THRESHOLD_PCT,
  MINUTE_POOLS,
  POOL_LABELS,
  actionBadgeClass,
  formatPct,
  formatPoolLabel,
  formatRatioPct,
  formatScoringDiffNote,
  formatThresholdRule,
  pctColorClass,
} from '../utils/format';
import { getAccountSummary } from '../utils/simAccount';
import { CoachReviewSection } from './CoachReviewBox';
import { EmptyState, ToggleSwitch } from './UiPrimitives';

const POOL_DESC_HINT: Partial<Record<QuizPool, string>> = {
  all: '无筛选偏置，计入「真实水平」综合评估',
  surge5: '起始光标停在盘中首次 +5% 那一分钟',
  relay: '昨日涨停，09:30 开盘起盲测',
  relay_surge: '昨日涨停且盘中首次 +5% 时切入',
};

interface BlindLaunchModalProps {
  open: boolean;
  meta: MetaInfo | null;
  loading: boolean;
  onStart: (opts: {
    mode: QuizMode;
    pool: QuizPool;
    start?: string;
    end?: string;
    maxSteps: number;
    hideThemes?: boolean;
  }) => void;
  onClose: () => void;
}

export function BlindLaunchModal({
  open,
  meta,
  loading,
  onStart,
  onClose,
}: BlindLaunchModalProps) {
  const [mode, setMode] = useState<QuizMode>('daily');
  const [pool, setPool] = useState<QuizPool>('all');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [maxSteps, setMaxSteps] = useState(20);
  const [hideThemes, setHideThemes] = useState(false);
  const [baselines, setBaselines] = useState<Record<string, PoolBaseline | null>>({});

  const activePools: readonly QuizPool[] = mode === 'daily' ? DAILY_POOLS : MINUTE_POOLS;

  const handleModeChange = (nextMode: QuizMode) => {
    setMode(nextMode);
    const allowed: readonly QuizPool[] = nextMode === 'daily' ? DAILY_POOLS : MINUTE_POOLS;
    if (!allowed.includes(pool)) {
      setPool('all');
    }
  };

  useEffect(() => {
    if (!open) return;
    const poolsToFetch = activePools.filter((p) => !(`${mode}:${p}` in baselines));
    if (poolsToFetch.length === 0) return;

    let alive = true;
    Promise.all(
      poolsToFetch.map(async (p) => {
        try {
          const res = await backend.poolBaseline(mode, p);
          return [`${mode}:${p}`, res] as const;
        } catch {
          return [`${mode}:${p}`, null] as const;
        }
      })
    ).then((pairs) => {
      if (!alive) return;
      setBaselines((prev) => {
        const next = { ...prev };
        for (const [k, v] of pairs) next[k] = v;
        return next;
      });
    });

    return () => {
      alive = false;
    };
  }, [open, mode, activePools, baselines]);

  if (!open) return null;

  const defaultRange = mode === 'minute' ? meta?.minuteRange ?? meta?.dailyRange : meta?.dailyRange;
  const selectedBaseline = baselines[`${mode}:${pool}`] ?? null;

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box wide" onClick={(e) => e.stopPropagation()} data-testid="blind-launch-modal">
        <div class="modal-header">
          <h3>
            <EyeOff size={15} strokeWidth={1.8} class="text-accent" />
            盲测盘感训练
          </h3>
          <button type="button" class="btn btn-sm btn-ghost btn-icon-sm" onClick={onClose} aria-label="关闭">
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>

        <div class="modal-body">
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            随机抽取历史行情切片，严格屏蔽代码、名称与真实日期（坐标轴以{' '}
            <span class="mono text-primary">T-n</span> 标注）。{formatThresholdRule(DEFAULT_THRESHOLD_PCT)}，结束后揭晓标的并统计方向判断正确率与基准对比。
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <div class="kv-label" style={{ marginBottom: '6px' }}>
                训练模式
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  data-testid="blind-mode-daily"
                  class={`choice-card ${mode === 'daily' ? 'active' : ''}`}
                  onClick={() => handleModeChange('daily')}
                >
                  <span class="choice-card-ic">
                    <CandlestickChart size={15} strokeWidth={1.8} />
                  </span>
                  <div>
                    <div class="choice-card-title">日线盲测</div>
                    <div class="choice-card-desc">波段结构与连板接力判断</div>
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="blind-mode-minute"
                  class={`choice-card ${mode === 'minute' ? 'active' : ''}`}
                  onClick={() => handleModeChange('minute')}
                >
                  <span class="choice-card-ic">
                    <Activity size={15} strokeWidth={1.8} />
                  </span>
                  <div>
                    <div class="choice-card-title">分时盲测</div>
                    <div class="choice-card-desc">盘口承接、冲高辨别与接力节奏</div>
                  </div>
                </button>
              </div>
              {mode === 'minute' && (
                <div class="text-muted" style={{ fontSize: '11px', marginTop: '6px' }}>
                  分时题池仅使用出题时刻已知信息（无当日收盘结果泄漏）；期间右侧情绪面板严格仅展示昨日市场情绪。
                </div>
              )}
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px' }}>
                <div class="kv-label" style={{ marginBottom: 0 }}>
                  出题标的池与天然基准
                </div>
                {mode === 'minute' && (
                  <span class="text-muted" style={{ fontSize: '10.5px' }}>
                    分时基准为近似口径（次日开盘相对当日收盘）
                  </span>
                )}
              </div>

              <div class="pool-option-grid">
                {activePools.map((p) => {
                  const bKey = `${mode}:${p}`;
                  const hasFetched = bKey in baselines;
                  const b = baselines[bKey];
                  const isActive = pool === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      data-testid={`blind-pool-${p}`}
                      class={`pool-option-btn ${isActive ? 'active' : ''}`}
                      onClick={() => setPool(p)}
                    >
                      <div class="pool-option-top">
                        <span class="pool-option-name">{POOL_LABELS[p]}</span>
                        <span
                          class="pool-baseline-pill num"
                          data-testid={`blind-pool-baseline-${p}`}
                        >
                          {!hasFetched
                            ? '计算基准...'
                            : b && b.samples > 0 && b.upRate !== null
                            ? `次日上涨率 ${formatRatioPct(b.upRate, 1)}`
                            : '暂无基准'}
                        </span>
                      </div>
                      {(POOL_DESC_HINT[p] || (b && b.samples > 0 && b.baseline !== null)) && (
                        <div class="pool-option-sub num">
                          {POOL_DESC_HINT[p] && <span>{POOL_DESC_HINT[p]}</span>}
                          {b && b.samples > 0 && b.baseline !== null && (
                            <span class="text-muted">
                              {POOL_DESC_HINT[p] ? ' · ' : ''}无脑基准 {formatRatioPct(b.baseline, 1)}（{b.samples.toLocaleString()}样本）
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedBaseline && selectedBaseline.samples > 0 && selectedBaseline.upRate !== null && (
                <div class="info-callout" style={{ marginTop: '8px' }} data-testid="blind-selected-baseline-info">
                  <Info size={13} strokeWidth={1.9} style={{ flexShrink: 0 }} />
                  <span class="num">
                    <strong>{POOL_LABELS[pool]}</strong>：该题池次日上涨率{' '}
                    <b>{formatRatioPct(selectedBaseline.upRate, 1)}</b>（收益 &gt; +0.5%），无脑策略基准{' '}
                    <b>{formatRatioPct(selectedBaseline.baseline, 1)}</b>（全市场历史{' '}
                    {selectedBaseline.samples.toLocaleString()} 样本
                    {mode === 'minute' ? '，分时按次日开盘相对当日收盘近似' : ''}）。
                  </span>
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <div class="kv-label" style={{ marginBottom: '4px' }}>
                  开始日期（默认 <span class="mono">{defaultRange?.[0] ?? '--'}</span>）
                </div>
                <input
                  type="date"
                  class="input"
                  style={{ width: '100%' }}
                  value={start}
                  onInput={(e) => setStart((e.target as HTMLInputElement).value)}
                />
              </div>
              <div>
                <div class="kv-label" style={{ marginBottom: '4px' }}>
                  结束日期（默认 <span class="mono">{defaultRange?.[1] ?? '--'}</span>）
                </div>
                <input
                  type="date"
                  class="input"
                  style={{ width: '100%' }}
                  value={end}
                  onInput={(e) => setEnd((e.target as HTMLInputElement).value)}
                />
              </div>
            </div>

            {mode === 'daily' && (
              <div>
                <div class="kv-label" style={{ marginBottom: '6px' }}>
                  每局推进步数
                </div>
                <div class="seg-group">
                  {[10, 15, 20, 30].map((n) => (
                    <button
                      key={n}
                      type="button"
                      class={`seg-btn num ${maxSteps === n ? 'active' : ''}`}
                      onClick={() => setMaxSteps(n)}
                    >
                      {n} 个交易日
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Advanced theme hiding switch (default OFF = show theme names, hide reasons) */}
            <div class="kv-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '10px 12px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-bright)' }}>
                  隐藏题材（进阶）
                </div>
                <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                  默认关闭（盲测中展示题材名，隐藏涨停归因文字；开启后连题材名也一并隐藏）
                </div>
              </div>
              <ToggleSwitch
                checked={hideThemes}
                onChange={setHideThemes}
                ariaLabel="隐藏题材（进阶）"
              />
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            class="btn btn-primary"
            data-testid="blind-start-submit-btn"
            disabled={loading}
            onClick={() =>
              onStart({
                mode,
                pool,
                start: start || undefined,
                end: end || undefined,
                maxSteps,
                hideThemes,
              })
            }
          >
            {loading ? (
              <Loader2 size={13} strokeWidth={2} class="kd-spin" />
            ) : (
              <Play size={12} strokeWidth={2.2} fill="currentColor" />
            )}
            <span>{loading ? '正在出题...' : '开始盲测'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface BlindRevealModalProps {
  open: boolean;
  blind: BlindSession | null;
  asOf?: string;
  coachReady: boolean;
  onOpenSettings: () => void;
  onRestart: () => void;
  onExit: () => void;
  onClose: () => void;
}

export function BlindRevealModal({
  open,
  blind,
  asOf,
  coachReady,
  onOpenSettings,
  onRestart,
  onExit,
  onClose,
}: BlindRevealModalProps) {
  const [revealedStock, setRevealedStock] = useState<LadderStock | null>(null);

  useEffect(() => {
    if (!open || !blind) {
      setRevealedStock(null);
      return;
    }
    let alive = true;
    setRevealedStock(null);
    backend
      .getLadder(blind.anchorDate, true, blind.revealed ? undefined : asOf)
      .then((list) => {
        if (!alive) return;
        const hit = list.find((s) => s.code === blind.code) ?? null;
        setRevealedStock(hit);
      })
      .catch(() => {
        if (alive) setRevealedStock(null);
      });
    return () => {
      alive = false;
    };
  }, [open, blind?.code, blind?.anchorDate, asOf]);

  const journalIds = useMemo(
    () =>
      (blind?.records ?? [])
        .map((r) => r.journalId)
        .filter((id): id is number => typeof id === 'number'),
    [blind?.records]
  );

  if (!open || !blind) return null;

  const judged = blind.records.filter((r) => r.action !== 'skip' && r.correct !== null);
  const correctCnt = judged.filter((r) => r.correct === true).length;
  const accRate = judged.length > 0 ? (correctCnt / judged.length) * 100 : 0;

  let stratEq = 1;
  let holdEq = 1;
  for (const r of judged) {
    const ret = r.entryRule === 'deferred_open' ? r.signedRet : blind.mode === 'minute' ? r.nextOpenRet : r.nextCloseRet;
    if (ret != null) {
      const f = 1 + ret / 100;
      holdEq *= f;
      if (r.action === 'buy' || r.action === 'hold') {
        stratEq *= f;
      }
    }
  }
  const stratRet = (stratEq - 1) * 100;
  const holdRet = (holdEq - 1) * 100;
  const summary = getAccountSummary(blind.account, blind.lastClose, blind.cursorDate);

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box wide" onClick={(e) => e.stopPropagation()} data-testid="blind-reveal-modal">
        <div class="modal-header">
          <div>
            <h3>
              <Award size={15} strokeWidth={1.8} class="text-warn" />
              {blind.mistakeReview ? '错题复习揭晓：' : '盲测揭晓：'}
              {blind.name}
              <span class="mono text-muted" style={{ fontSize: '12px', fontWeight: 500 }}>
                {blind.code}
              </span>
            </h3>
            <div class="text-muted num" style={{ fontSize: '11.5px', marginTop: '2px' }}>
              {blind.mode === 'daily' ? '日线盲测' : '分时盲测'} · 起点 {blind.anchorDate}
              {blind.startTime ? ` ${blind.startTime}` : ''} → 当前 {blind.cursorDate}
              {blind.cursorTime ? ` ${blind.cursorTime}` : ''} · 标的池「
              {formatPoolLabel(blind.pool, { short: true, mode: blind.mode })}」
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-ghost btn-icon-sm" onClick={onClose} aria-label="关闭">
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>

        <div class="modal-body">
          {/* Mistake Review Outcome Callout */}
          {blind.mistakeReview && (
            <div
              class={`calibration-diagnosis ${
                blind.mistakeReview.result?.correct ? 'tone-good' : 'tone-warn'
              }`}
              data-testid="mistake-review-result"
            >
              <BookMarked size={14} strokeWidth={1.8} style={{ flexShrink: 0 }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <div>
                  {blind.mistakeReview.result ? (
                    blind.mistakeReview.result.correct ? (
                      <>
                        <strong>错题复习答对！</strong> 已从 Stage {blind.mistakeReview.stage} 升级至{' '}
                        <strong class="num">Stage {blind.mistakeReview.result.review.stage}</strong>，下次复习日期{' '}
                        <span class="mono">{blind.mistakeReview.result.review.dueDate}</span>
                      </>
                    ) : (
                      <>
                        <strong>错题复习仍判错</strong>：已重置回{' '}
                        <strong class="num">Stage 0</strong>，下次复习日期{' '}
                        <span class="mono">{blind.mistakeReview.result.review.dueDate}</span>
                      </>
                    )
                  ) : (
                    <>错题复习会话（原 Stage {blind.mistakeReview.stage}），提交判断后自动更新间隔计划</>
                  )}
                </div>
                <div class="text-muted" style={{ fontSize: '11px' }}>
                  当初原判：{ACTION_LABELS[blind.mistakeReview.originalAction]}
                  {blind.mistakeReview.originalNote ? ` · 原备注：${blind.mistakeReview.originalNote}` : ''}
                </div>
              </div>
            </div>
          )}

          {/* Revealed Theme & Attribution */}
          {revealedStock && (revealedStock.plates?.length || revealedStock.reason) && (
            <div class="kv-card" style={{ padding: '10px 12px' }}>
              <div class="kv-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginBottom: '5px' }}>
                <Tag size={11} /> 起点日题材与归因（揭晓可见）
              </div>
              {revealedStock.plates && revealedStock.plates.length > 0 && (
                <div class="theme-pills-wrap" style={{ marginBottom: revealedStock.reason ? '6px' : 0 }}>
                  {revealedStock.plates.map((pl) => (
                    <span key={pl.name} class="theme-pill">
                      {pl.name}
                      {pl.reason ? ` · ${pl.reason}` : ''}
                    </span>
                  ))}
                </div>
              )}
              {revealedStock.reason && (
                <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {revealedStock.reason}
                </div>
              )}
            </div>
          )}

          <div class="kpi-row">
            <div class="kpi-box">
              <div class="lbl">本局方向判断正确率</div>
              <div class={`val ${accRate >= 50 ? 'text-up' : 'text-down'}`}>
                {judged.length > 0 ? `${accRate.toFixed(1)}%` : '--'}
              </div>
              <div class="sub num">
                正确 {correctCnt} / 已评 {judged.length} 次
                {' · '}未成交 {blind.records.filter((record) => record.fillable === false).length} 笔
              </div>
            </div>

            <div class="kpi-box">
              <div class="lbl">按判断复合收益</div>
              <div class={`val ${pctColorClass(stratRet)}`}>{formatPct(stratRet)}</div>
              <div class="sub num">同期持有基准 {formatPct(holdRet)}</div>
            </div>

            <div class="kpi-box">
              <div class="lbl">模拟账户总盈亏</div>
              <div class={`val ${pctColorClass(summary.totalReturnPct)}`}>
                {formatPct(summary.totalReturnPct)}
              </div>
              <div class="sub num">
                已实现 {summary.realizedPnl >= 0 ? '+' : ''}
                {summary.realizedPnl.toFixed(0)} · 浮盈 {summary.unrealizedPnl >= 0 ? '+' : ''}
                {summary.unrealizedPnl.toFixed(0)}
              </div>
            </div>
          </div>

          <div class="rule-callout" data-testid="blind-reveal-rule">
            <Info size={13} strokeWidth={1.9} style={{ flexShrink: 0 }} />
            <span>
              <strong>判定规则：</strong>
              {formatThresholdRule(
                blind.records.find((r) => typeof r.thresholdPct === 'number')?.thresholdPct ??
                  DEFAULT_THRESHOLD_PCT
              )}
              ；看空/观望在 ≤ +{blind.records.find((r) => typeof r.thresholdPct === 'number')?.thresholdPct ?? DEFAULT_THRESHOLD_PCT}% 时算对（
              {blind.mode === 'minute'
                ? '分时按次日开盘相对下分钟开盘收益比较'
                : '日线通常比较当日与次日收盘；看多遇收盘封板则顺延，次日开盘仍封板不计分'}
              ）。
            </span>
          </div>

          {blind.records.length > 0 ? (
            <div style={{ maxHeight: '240px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
              <table class="data-table">
                <thead>
                  <tr>
                    <th>步</th>
                    <th>日期 / 时刻</th>
                    <th>操作</th>
                    <th>信心</th>
                    <th class="td-right">次日开盘</th>
                    <th class="td-right">次日收盘</th>
                    <th>判定</th>
                    <th>备注</th>
                  </tr>
                </thead>
                <tbody>
                  {blind.records.map((r) => (
                    <tr key={`${r.step}-${r.date}-${r.time ?? ''}`}>
                      <td class="text-muted">#{r.step}</td>
                      <td class="mono" style={{ fontSize: '11px' }}>
                        {r.date} {r.time ?? ''}
                      </td>
                      <td>
                        <span
                          class={`badge ${
                            r.action === 'skip' ? 'badge-muted' : actionBadgeClass(r.action)
                          }`}
                        >
                          {r.action === 'skip' ? '跳过' : ACTION_LABELS[r.action]}
                        </span>
                      </td>
                      <td class="num">{r.action === 'skip' ? '--' : `${r.confidence}/5`}</td>
                      <td class={`td-right ${pctColorClass(r.nextOpenRet)}`}>{formatPct(r.nextOpenRet)}</td>
                      <td class={`td-right ${pctColorClass(r.nextCloseRet)}`}>{formatPct(r.nextCloseRet)}</td>
                      <td>
                        {(() => {
                          const diffNote = formatScoringDiffNote(r);
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                              {r.fillable === false ? <span class="text-muted">未成交（涨停买不到），涨跌仅为纸面值</span> : r.correct === true ? (
                                <span class="badge badge-up">
                                  <Check size={10} strokeWidth={2.4} />
                                  正确
                                </span>
                              ) : r.correct === false ? (
                                <span class="badge badge-down">
                                  <X size={10} strokeWidth={2.4} />
                                  错误
                                </span>
                              ) : (
                                <span class="text-muted">--</span>
                              )}
                              {diffNote && (
                                <span
                                  class="scoring-diff-note"
                                  data-testid="blind-record-scoring-diff"
                                >
                                  {diffNote}
                                </span>
                              )}
                              {r.entryRule === 'deferred_open' && <span>顺延至次日开盘买入、T+2 开盘卖出：{formatPct(r.signedRet)}</span>}
                            </div>
                          );
                        })()}
                      </td>
                      <td class="td-note text-muted">{r.note || '--'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              compact
              icon={<ClipboardList size={18} strokeWidth={1.6} />}
              title="本局未提交判断"
              description="下局可使用 B / H / S / F 快捷键记录关键决策点"
            />
          )}

          {/* AI Coach Review on Blind Test Reveal */}
          {journalIds.length > 0 && (
            <CoachReviewSection
              entryIds={journalIds}
              coachReady={coachReady}
              onOpenSettings={() => {
                onClose();
                onOpenSettings();
              }}
              label="AI 教练点评本局"
              compact
            />
          )}
        </div>

        <div class="modal-footer">
          <button type="button" class="btn" onClick={onClose}>
            留在当前图表复盘
          </button>
          <button type="button" class="btn" onClick={onExit}>
            退出盲测
          </button>
          <button type="button" class="btn btn-primary" onClick={onRestart}>
            <RotateCcw size={13} strokeWidth={1.8} />
            再来一局
          </button>
        </div>
      </div>
    </div>
  );
}
