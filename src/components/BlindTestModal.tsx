import { useState } from 'preact/hooks';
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
          <h3>盲测盘感训练</h3>
          <button type="button" class="btn btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="modal-body">
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            系统将通过 <span class="mono">random_quiz</span> 随机抽取历史标的，严格隐藏代码、名称与真实日期（X 轴仅显示{' '}
            <span class="mono">T-n</span>）。训练结束后揭晓答案并自动统计本局胜率与收益。
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <div class="kv-label" style={{ marginBottom: '5px' }}>
                训练模式
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  class={`btn ${mode === 'daily' ? 'btn-active' : ''}`}
                  style={{ height: '38px' }}
                  onClick={() => setMode('daily')}
                >
                  日线盲测（波段/连板）
                </button>
                <button
                  type="button"
                  class={`btn ${mode === 'minute' ? 'btn-active' : ''}`}
                  style={{ height: '38px' }}
                  onClick={() => setMode('minute')}
                >
                  分时盲测（盘口/打板低吸）
                </button>
              </div>
              {mode === 'minute' && (
                <div class="text-muted" style={{ fontSize: '11px', marginTop: '4px' }}>
                  提示：分时盲测期间，右侧情绪面板严格只展示「昨日」市场情绪，绝不泄露当日收盘统计。
                </div>
              )}
            </div>

            <div>
              <div class="kv-label" style={{ marginBottom: '5px' }}>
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
                  开始日期（可选，默认 {defaultRange?.[0] ?? '--'}）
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
                  结束日期（可选，默认 {defaultRange?.[1] ?? '--'}）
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
                <div class="kv-label" style={{ marginBottom: '4px' }}>
                  每局推进步数
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  {[10, 15, 20, 30].map((n) => (
                    <button
                      key={n}
                      type="button"
                      class={`btn btn-sm ${maxSteps === n ? 'btn-active' : ''}`}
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
            {loading ? '正在出题...' : '开始盲测'}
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
              盲测揭晓：{blind.name}（{blind.code}）
            </h3>
            <div class="text-muted" style={{ fontSize: '11.5px', marginTop: '2px' }}>
              {blind.mode === 'daily' ? '日线盲测' : '分时盲测'} · 起点 {blind.anchorDate} → 当前{' '}
              {blind.cursorDate}
              {blind.cursorTime ? ` ${blind.cursorTime}` : ''} · 标的池「{POOL_LABELS[blind.pool]}」
            </div>
          </div>
          <button type="button" class="btn btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="modal-body">
          <div class="kpi-row">
            <div class="kpi-box">
              <div class="lbl">本局判断胜率</div>
              <div class={`val ${winRate >= 50 ? 'text-up' : 'text-down'}`}>
                {judged.length > 0 ? `${winRate.toFixed(1)}%` : '--'}
              </div>
              <div class="sub">
                正确 {correctCnt} / 已评 {judged.length} 次
              </div>
            </div>

            <div class="kpi-box">
              <div class="lbl">按判断复合收益</div>
              <div class={`val ${pctColorClass(stratRet)}`}>{formatPct(stratRet)}</div>
              <div class="sub">基准一直持有 {formatPct(holdRet)}</div>
            </div>

            <div class="kpi-box">
              <div class="lbl">模拟账户总盈亏</div>
              <div class={`val ${pctColorClass(summary.totalReturnPct)}`}>
                {formatPct(summary.totalReturnPct)}
              </div>
              <div class="sub">
                已实现 {summary.realizedPnl >= 0 ? '+' : ''}
                {summary.realizedPnl.toFixed(0)} · 浮盈 {summary.unrealizedPnl >= 0 ? '+' : ''}
                {summary.unrealizedPnl.toFixed(0)}
              </div>
            </div>
          </div>

          {blind.records.length > 0 ? (
            <div style={{ maxHeight: '280px', overflowY: 'auto' }}>
              <table class="data-table">
                <thead>
                  <tr>
                    <th>步</th>
                    <th>日期/时刻</th>
                    <th>操作</th>
                    <th>信心</th>
                    <th>次日开盘</th>
                    <th>次日收盘</th>
                    <th>判定</th>
                    <th>备注</th>
                  </tr>
                </thead>
                <tbody>
                  {blind.records.map((r) => (
                    <tr key={`${r.step}-${r.date}-${r.time ?? ''}`}>
                      <td class="text-muted">#{r.step}</td>
                      <td>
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
                      <td>{r.action === 'skip' ? '--' : `${r.confidence}/5`}</td>
                      <td class={pctColorClass(r.nextOpenRet)}>{formatPct(r.nextOpenRet)}</td>
                      <td class={pctColorClass(r.nextCloseRet)}>{formatPct(r.nextCloseRet)}</td>
                      <td>
                        {r.correct === true ? (
                          <span class="badge badge-up">✓ 正确</span>
                        ) : r.correct === false ? (
                          <span class="badge badge-down">✗ 错误</span>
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
            <div class="empty-state">本局尚未提交判断记录</div>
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
            再来一局
          </button>
        </div>
      </div>
    </div>
  );
}
