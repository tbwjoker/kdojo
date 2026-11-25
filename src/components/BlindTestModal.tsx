import { useState } from 'preact/hooks';
import {
  Activity,
  Award,
  CandlestickChart,
  Check,
  ClipboardList,
  EyeOff,
  Loader2,
  Play,
  RotateCcw,
  X,
} from 'lucide-preact';
import type { MetaInfo, QuizMode, QuizPool } from '../api/types';
import type { BlindSession } from '../state/types';
import {
  ACTION_LABELS,
  POOL_LABELS,
  actionBadgeClass,
  formatPct,
  pctColorClass,
} from '../utils/format';
import { getAccountSummary } from '../utils/simAccount';
import { EmptyState } from './UiPrimitives';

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

  if (!open) return null;

  const defaultRange = mode === 'minute' ? meta?.minuteRange ?? meta?.dailyRange : meta?.dailyRange;

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box" onClick={(e) => e.stopPropagation()}>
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
            <span class="mono text-primary">T-n</span> 标注），结束后揭晓标的并统计胜率与模拟收益。
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <div class="kv-label" style={{ marginBottom: '6px' }}>
                训练模式
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  class={`choice-card ${mode === 'daily' ? 'active' : ''}`}
                  onClick={() => setMode('daily')}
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
                  class={`choice-card ${mode === 'minute' ? 'active' : ''}`}
                  onClick={() => setMode('minute')}
                >
                  <span class="choice-card-ic">
                    <Activity size={15} strokeWidth={1.8} />
                  </span>
                  <div>
                    <div class="choice-card-title">分时盲测</div>
                    <div class="choice-card-desc">盘口承接、打板与低吸节奏</div>
                  </div>
                </button>
              </div>
              {mode === 'minute' && (
                <div class="text-muted" style={{ fontSize: '11px', marginTop: '6px' }}>
                  分时盲测期间，右侧情绪面板严格仅展示昨日市场情绪，避免泄露当日收盘结果。
                </div>
              )}
            </div>

            <div>
              <div class="kv-label" style={{ marginBottom: '6px' }}>
                出题标的池
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {(Object.keys(POOL_LABELS) as QuizPool[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    class={`btn btn-sm ${pool === p ? 'btn-active' : ''}`}
                    onClick={() => setPool(p)}
                  >
                    {POOL_LABELS[p]}
                  </button>
                ))}
              </div>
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
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={loading}
            onClick={() =>
              onStart({
                mode,
                pool,
                start: start || undefined,
                end: end || undefined,
                maxSteps,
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
  onRestart: () => void;
  onExit: () => void;
  onClose: () => void;
}

export function BlindRevealModal({
  open,
  blind,
  onRestart,
  onExit,
  onClose,
}: BlindRevealModalProps) {
  if (!open || !blind) return null;

  const judged = blind.records.filter((r) => r.action !== 'skip' && r.correct !== null);
  const correctCnt = judged.filter((r) => r.correct === true).length;
  const winRate = judged.length > 0 ? (correctCnt / judged.length) * 100 : 0;

  let stratEq = 1;
  let holdEq = 1;
  for (const r of blind.records) {
    const ret = blind.mode === 'minute' ? r.nextOpenRet ?? r.nextCloseRet : r.nextCloseRet;
    if (ret !== null) {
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
      <div class="modal-box wide" onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <div>
            <h3>
              <Award size={15} strokeWidth={1.8} class="text-warn" />
              盲测揭晓：{blind.name}
              <span class="mono text-muted" style={{ fontSize: '12px', fontWeight: 500 }}>
                {blind.code}
              </span>
            </h3>
            <div class="text-muted num" style={{ fontSize: '11.5px', marginTop: '2px' }}>
              {blind.mode === 'daily' ? '日线盲测' : '分时盲测'} · 起点 {blind.anchorDate} → 当前{' '}
              {blind.cursorDate}
              {blind.cursorTime ? ` ${blind.cursorTime}` : ''} · 标的池「{POOL_LABELS[blind.pool]}」
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-ghost btn-icon-sm" onClick={onClose} aria-label="关闭">
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>

        <div class="modal-body">
          <div class="kpi-row">
            <div class="kpi-box">
              <div class="lbl">本局判断胜率</div>
              <div class={`val ${winRate >= 50 ? 'text-up' : 'text-down'}`}>
                {judged.length > 0 ? `${winRate.toFixed(1)}%` : '--'}
              </div>
              <div class="sub num">
                正确 {correctCnt} / 已评 {judged.length} 次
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

          {blind.records.length > 0 ? (
            <div style={{ maxHeight: '280px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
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
                        {r.correct === true ? (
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
