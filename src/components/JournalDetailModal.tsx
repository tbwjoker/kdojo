import { useEffect, useState } from 'preact/hooks';
import { backend } from '../api/backend';
import type { JournalEntry, JournalOutcome } from '../api/types';
import {
  ACTION_LABELS,
  MODE_LABELS,
  actionBadgeClass,
  formatPct,
  formatPrice,
  formatRatePct,
  pctColorClass,
} from '../utils/format';

interface JournalDetailModalProps {
  entry: JournalEntry | null;
  onClose: () => void;
  onDelete: (id: number) => void;
}

export function JournalDetailModal({
  entry,
  onClose,
  onDelete,
}: JournalDetailModalProps) {
  const [outcome, setOutcome] = useState<JournalOutcome | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!entry) return;
    setOutcome(entry.outcome);
    let alive = true;
    setLoading(true);
    backend
      .journalOutcome(entry.id)
      .then((res) => {
        if (alive) setOutcome(res);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [entry]);

  if (!entry) return null;

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box" onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <div>
            <h3>
              判断记录 #{entry.id} · {entry.name ?? entry.code}（{entry.code}）
            </h3>
            <div class="text-muted" style={{ fontSize: '11.5px', marginTop: '2px' }}>
              {MODE_LABELS[entry.mode]} · {entry.stepDate} {entry.stepTime ?? ''}
            </div>
          </div>
          <button type="button" class="btn btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="modal-body">
          <div class="kv-grid">
            <div class="kv-card">
              <div class="kv-label">操作 / 信心</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                <span class={`badge ${actionBadgeClass(entry.action)}`}>
                  {ACTION_LABELS[entry.action]}
                </span>
                <b>{entry.confidence} / 5</b>
              </div>
            </div>
            <div class="kv-card">
              <div class="kv-label">评估结果</div>
              <div style={{ marginTop: '4px' }}>
                {loading ? (
                  <span class="text-muted">加载中...</span>
                ) : outcome?.correct === true ? (
                  <span class="badge badge-up">判断正确 ✓</span>
                ) : outcome?.correct === false ? (
                  <span class="badge badge-down">判断错误 ✗</span>
                ) : (
                  <span class="badge badge-muted">暂不可评估</span>
                )}
              </div>
            </div>
            <div class="kv-card">
              <div class="kv-label">参考成交价 ({outcome?.executionTime ?? '--'})</div>
              <div class="kv-value">{formatPrice(outcome?.entryPrice)}</div>
            </div>
            <div class="kv-card">
              <div class="kv-label">次交易日</div>
              <div class="kv-value">{outcome?.nextDate ?? '--'}</div>
            </div>
            <div class="kv-card">
              <div class="kv-label">次日开盘 / 收益</div>
              <div class={`kv-value ${pctColorClass(outcome?.nextOpenRet)}`}>
                {formatPrice(outcome?.nextOpen)} ({formatPct(outcome?.nextOpenRet)})
              </div>
            </div>
            <div class="kv-card">
              <div class="kv-label">次日收盘 / 收益</div>
              <div class={`kv-value ${pctColorClass(outcome?.nextCloseRet)}`}>
                {formatPrice(outcome?.nextClose)} ({formatPct(outcome?.nextCloseRet)})
              </div>
            </div>
          </div>

          <div class="kv-card">
            <div class="kv-label">判断备注</div>
            <div style={{ marginTop: '4px', color: 'var(--text-primary)' }}>
              {entry.note || '（无备注）'}
            </div>
          </div>

          {entry.sentimentSnapshot && (
            <div class="kv-card">
              <div class="kv-label">
                当时市场情绪快照（{entry.sentimentSnapshot.date}）
              </div>
              <div style={{ marginTop: '5px', display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '12px' }}>
                <span>
                  涨停 <b class="text-up">{entry.sentimentSnapshot.nLimitUp}</b>
                </span>
                <span>
                  跌停 <b class="text-down">{entry.sentimentSnapshot.nLimitDown}</b>
                </span>
                <span>
                  炸板率 <b class="text-warn">{formatRatePct(entry.sentimentSnapshot.brokenRate)}</b>
                </span>
                <span>
                  高度 <b class="text-purple">{entry.sentimentSnapshot.maxBoard}板</b>
                </span>
                <span>
                  昨涨停{' '}
                  <b class={pctColorClass(entry.sentimentSnapshot.ydayLimitupRet)}>
                    {formatPct(entry.sentimentSnapshot.ydayLimitupRet)}
                  </b>
                </span>
              </div>
            </div>
          )}
        </div>

        <div class="modal-footer">
          <button
            type="button"
            class="btn"
            style={{ color: 'var(--up-bright)', marginRight: 'auto' }}
            onClick={() => {
              onDelete(entry.id);
              onClose();
            }}
          >
            删除记录
          </button>
          <button type="button" class="btn btn-primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
