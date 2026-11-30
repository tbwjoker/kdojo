import { useEffect, useState } from 'preact/hooks';
import { Check, FileText, Info, Trash2, X } from 'lucide-preact';
import { backend } from '../api/backend';
import type { JournalEntry, JournalOutcome } from '../api/types';
import {
  ACTION_LABELS,
  DEFAULT_THRESHOLD_PCT,
  MODE_LABELS,
  PHASE_LABELS,
  ROLE_LABELS,
  actionBadgeClass,
  formatPct,
  formatPoolLabel,
  formatPrice,
  formatRatePct,
  formatScoringDiffNote,
  formatThresholdRule,
  isLegacyMinutePool,
  pctColorClass,
  phaseBadgeClass,
  roleBadgeClass,
} from '../utils/format';
import { CoachReviewSection } from './CoachReviewBox';
import { TopProgressBar } from './UiPrimitives';

interface JournalDetailModalProps {
  entry: JournalEntry | null;
  coachReady: boolean;
  onOpenSettings: () => void;
  onCoachReviewed?: () => void;
  onClose: () => void;
  onDelete: (id: number) => void;
}

export function JournalDetailModal({
  entry,
  coachReady,
  onOpenSettings,
  onCoachReviewed,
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

  const scoringDiffNote = formatScoringDiffNote(outcome);

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box" onClick={(e) => e.stopPropagation()}>
        <TopProgressBar active={loading} />

        <div class="modal-header">
          <div>
            <h3>
              <FileText size={15} strokeWidth={1.8} class="text-accent" />
              判断记录 #{entry.id} · {entry.name ?? entry.code}
              <span class="mono text-muted" style={{ fontSize: '12px', fontWeight: 500 }}>
                {entry.code}
              </span>
            </h3>
            <div class="text-muted num" style={{ fontSize: '11.5px', marginTop: '2px' }}>
              {MODE_LABELS[entry.mode]} · {entry.stepDate} {entry.stepTime ?? ''}
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-ghost btn-icon-sm" onClick={onClose} aria-label="关闭">
            <X size={15} strokeWidth={1.8} />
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
                <b class="num text-bright">{entry.confidence} / 5</b>
              </div>
            </div>
            <div class="kv-card">
              <div class="kv-label">评估结果</div>
              <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {loading && !outcome ? (
                  <div class="kd-skeleton" style={{ width: '76px', height: '18px' }} />
                ) : outcome?.fillable === false ? (
                  <span class="badge badge-muted">未成交（涨停买不到），次日涨跌仅为纸面值</span>
                ) : outcome?.correct === true ? (
                  <span class="badge badge-up">
                    <Check size={10} strokeWidth={2.4} />
                    判断正确
                  </span>
                ) : outcome?.correct === false ? (
                  <span class="badge badge-down">
                    <X size={10} strokeWidth={2.4} />
                    判断错误
                  </span>
                ) : (
                  <span class="badge badge-muted">暂不可评估</span>
                )}
                {outcome?.signedRet != null && (
                  <span class={`num ${pctColorClass(outcome.signedRet)}`} style={{ fontSize: '12px', fontWeight: 600 }}>
                    判断收益 {formatPct(outcome.signedRet)}
                  </span>
                )}
              </div>
              {scoringDiffNote && (
                <div class="scoring-diff-note" style={{ marginTop: '5px' }} data-testid="journal-scoring-diff">
                  {scoringDiffNote}
                </div>
              )}
              {outcome?.entryRule === 'deferred_open' && <div>顺延至次日开盘买入、T+2 开盘卖出<br />{outcome.entryDate} 买入 {formatPrice(outcome.entryPrice)} → {outcome.exitDate} 卖出 {formatPrice(outcome.exitPrice)}</div>}
              {outcome?.limitUnknown && <div class="text-muted">缺少涨停价，按可成交处理</div>}
            </div>
            <div class="kv-card">
              <div class="kv-label">参考成交价 ({outcome?.executionTime ?? '--'})</div>
              <div class="kv-value">{formatPrice(outcome?.entryPrice)}</div>
            </div>
            <div class="kv-card">
              <div class="kv-label">次交易日</div>
              <div class="kv-value mono" style={{ fontSize: '12.5px' }}>{outcome?.nextDate ?? '--'}</div>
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

          {entry.mode !== 'news' && (
            <div class="rule-callout" data-testid="journal-detail-rule">
              <Info size={13} strokeWidth={1.9} style={{ flexShrink: 0 }} />
              <span>
                <strong>判定规则：</strong>
                {formatThresholdRule(outcome?.thresholdPct ?? DEFAULT_THRESHOLD_PCT)}
                ；看空/观望在 ≤ +{outcome?.thresholdPct ?? DEFAULT_THRESHOLD_PCT}% 时算对。
              </span>
            </div>
          )}

          {(entry.sentimentPhase || entry.role || entry.pool || (entry.tags && entry.tags.length > 0)) && (
            <div class="kv-card">
              <div class="kv-label">训练标签与分类</div>
              <div style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {entry.sentimentPhase && (
                  <span class={`badge ${phaseBadgeClass(entry.sentimentPhase)}`}>
                    情绪：{PHASE_LABELS[entry.sentimentPhase] ?? entry.sentimentPhase}
                  </span>
                )}
                {entry.role && (
                  <span class={`badge ${roleBadgeClass(entry.role)}`}>
                    地位：{ROLE_LABELS[entry.role] ?? entry.role}
                  </span>
                )}
                {entry.pool && (
                  <span class="badge badge-muted">
                    出题池：{formatPoolLabel(entry.pool, { short: true })}
                  </span>
                )}
                {isLegacyMinutePool(entry.pool, entry.mode) && (
                  <span class="badge badge-warn">旧题池（含结果信息）</span>
                )}
                {entry.tags?.map((t) => (
                  <span key={t} class="badge badge-muted mono">
                    #{t}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div class="kv-card">
            <div class="kv-label">判断备注</div>
            <div
              style={{
                marginTop: '4px',
                color: 'var(--text-primary)',
                lineHeight: 1.55,
                whiteSpace: 'pre-wrap',
              }}
            >
              {entry.note || '（无备注）'}
            </div>
          </div>

          {entry.sentimentSnapshot && (
            <div class="kv-card">
              <div class="kv-label">
                当时市场情绪快照（<span class="mono">{entry.sentimentSnapshot.date}</span>）
              </div>
              <div
                class="num"
                style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '12px' }}
              >
                <span class="text-secondary">
                  涨停 <b class="text-up">{entry.sentimentSnapshot.nLimitUp}</b>
                </span>
                <span class="text-secondary">
                  跌停 <b class="text-down">{entry.sentimentSnapshot.nLimitDown}</b>
                </span>
                <span class="text-secondary">
                  炸板率 <b class="text-warn">{formatRatePct(entry.sentimentSnapshot.brokenRate)}</b>
                </span>
                <span class="text-secondary">
                  高度 <b class="text-board">{entry.sentimentSnapshot.maxBoard}板</b>
                </span>
                <span class="text-secondary">
                  昨涨停{' '}
                  <b class={pctColorClass(entry.sentimentSnapshot.ydayLimitupRet)}>
                    {formatPct(entry.sentimentSnapshot.ydayLimitupRet)}
                  </b>
                </span>
              </div>
            </div>
          )}

          {/* AI Coach Review Section */}
          <CoachReviewSection
            key={entry.id}
            entryIds={[entry.id]}
            coachReady={coachReady}
            onOpenSettings={() => {
              onClose();
              onOpenSettings();
            }}
            onReviewGenerated={onCoachReviewed}
            compact
          />
        </div>

        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-danger-subtle"
            style={{ marginRight: 'auto' }}
            onClick={() => {
              onDelete(entry.id);
              onClose();
            }}
          >
            <Trash2 size={13} strokeWidth={1.8} />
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
