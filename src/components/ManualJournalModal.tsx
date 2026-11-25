import { useEffect, useRef, useState } from 'preact/hooks';
import { Calendar, Loader2, PenLine, X } from 'lucide-preact';
import { backend } from '../api/backend';
import type { JournalAction, SentimentPhase, StockRole } from '../api/types';
import { PHASE_LABELS, PHASE_ORDER, ROLE_LABELS, ROLE_ORDER } from '../utils/format';

interface ManualJournalModalProps {
  open: boolean;
  code: string;
  name: string;
  date: string;
  stepTime?: string;
  isReplay: boolean;
  initialPhase?: SentimentPhase;
  initialRole?: StockRole;
  onSaved: () => void;
  onError: (msg: string) => void;
  onClose: () => void;
}

const ACTION_OPTIONS: Array<{
  value: JournalAction;
  label: string;
  activeClass: string;
}> = [
  { value: 'buy', label: '看多', activeClass: 'btn-buy' },
  { value: 'hold', label: '持有', activeClass: 'btn-active' },
  { value: 'sell', label: '卖出', activeClass: 'btn-sell' },
  { value: 'flat', label: '观望', activeClass: 'btn-active' },
];

const CONFIDENCE_HINTS: Record<number, string> = {
  1: '1 · 试探观察',
  2: '2 · 轻度把握',
  3: '3 · 常规判断',
  4: '4 · 较强把握',
  5: '5 · 核心高信',
};

export function ManualJournalModal({
  open,
  code,
  name,
  date,
  stepTime,
  isReplay,
  initialPhase,
  initialRole,
  onSaved,
  onError,
  onClose,
}: ManualJournalModalProps) {
  const [action, setAction] = useState<JournalAction>('buy');
  const [confidence, setConfidence] = useState<number>(3);
  const [sentimentPhase, setSentimentPhase] = useState<SentimentPhase | undefined>(undefined);
  const [role, setRole] = useState<StockRole | undefined>(undefined);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      setAction('buy');
      setConfidence(3);
      setSentimentPhase(initialPhase);
      setRole(initialRole);
      setNote('');
      setSaving(false);
      window.setTimeout(() => noteRef.current?.focus(), 20);
    }
  }, [open, initialPhase, initialRole]);

  if (!open) return null;

  const canSubmit = Boolean(code && date) && !saving;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      await backend.journalAdd({
        mode: 'free',
        code,
        date,
        stepDate: date,
        stepTime: isReplay ? stepTime : undefined,
        action,
        confidence,
        note: note.trim(),
        sentimentPhase,
        role,
      });
      onSaved();
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : '写入判断日志失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        class="modal-box"
        style={{ maxWidth: '500px' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="手动记录判断"
      >
        <div class="modal-header">
          <h3>
            <PenLine size={15} strokeWidth={1.8} class="text-accent" />
            记一笔复盘判断
          </h3>
          <button
            type="button"
            class="btn btn-sm btn-ghost btn-icon-sm"
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>

        <div class="modal-body">
          {/* Context summary */}
          <div class="manual-journal-context">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <span style={{ fontWeight: 650, color: 'var(--text-bright)', fontSize: '13px' }}>
                {name || code}
              </span>
              <span class="mono text-muted" style={{ fontSize: '11.5px' }}>
                {code}
              </span>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span class={`badge ${isReplay ? 'badge-warn' : 'badge-muted'}`}>
                <Calendar size={10} strokeWidth={1.9} />
                {isReplay ? '回放光标日' : '最新 K 线日'}
              </span>
              <span class="mono text-bright" style={{ fontSize: '11.5px', fontWeight: 600 }}>
                {date || '--'}
                {isReplay && stepTime ? ` ${stepTime}` : ''}
              </span>
            </div>
          </div>

          {/* Action choice */}
          <div>
            <div class="kv-label" style={{ marginBottom: '6px' }}>
              判断方向
            </div>
            <div class="manual-action-grid">
              {ACTION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  class={`btn ${action === opt.value ? opt.activeClass : ''}`}
                  style={{ height: '32px' }}
                  onClick={() => setAction(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Optional quick tags: Sentiment Phase & Stock Role */}
          <div class="quick-tags-grid">
            <div>
              <div class="kv-label" style={{ marginBottom: '6px' }}>
                情绪阶段 <span class="text-muted" style={{ fontWeight: 400 }}>（可选）</span>
              </div>
              <div class="tag-pill-row">
                {PHASE_ORDER.map((p) => (
                  <button
                    key={p}
                    type="button"
                    class={`tag-pill phase-${p} ${sentimentPhase === p ? 'active' : ''}`}
                    onClick={() => setSentimentPhase((cur) => (cur === p ? undefined : p))}
                  >
                    {PHASE_LABELS[p]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div class="kv-label" style={{ marginBottom: '6px' }}>
                个股地位 <span class="text-muted" style={{ fontWeight: 400 }}>（可选）</span>
              </div>
              <div class="tag-pill-row">
                {ROLE_ORDER.map((r) => (
                  <button
                    key={r}
                    type="button"
                    class={`tag-pill role-${r} ${role === r ? 'active' : ''}`}
                    onClick={() => setRole((cur) => (cur === r ? undefined : r))}
                  >
                    {ROLE_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Confidence 1-5 */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '6px',
              }}
            >
              <span class="kv-label" style={{ marginBottom: 0 }}>
                信心度 (1–5)
              </span>
              <span class="text-muted num" style={{ fontSize: '11px' }}>
                {CONFIDENCE_HINTS[confidence]}
              </span>
            </div>
            <div class="conf-strip" style={{ width: '100%', padding: '3px' }}>
              {[1, 2, 3, 4, 5].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  class={`conf-dot num ${confidence === lv ? 'active' : ''}`}
                  style={{ flex: 1, height: '26px', fontSize: '12px' }}
                  onClick={() => setConfidence(lv)}
                >
                  {lv}
                </button>
              ))}
            </div>
          </div>

          {/* Note */}
          <div>
            <div class="kv-label" style={{ marginBottom: '6px' }}>
              判断理由与备注
            </div>
            <textarea
              ref={noteRef}
              class="input manual-journal-textarea"
              rows={4}
              placeholder="例如：明天这个板块会继续走强还是分歧？龙头承接和量能如何？"
              value={note}
              onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
            />
            <div class="text-muted" style={{ fontSize: '11px', marginTop: '4px' }}>
              将写入判断日志（模式：自由回放），次日数据就绪后自动评估对错。按 <kbd class="kbd">⌘↵</kbd> 快速保存。
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
          >
            {saving ? (
              <Loader2 size={13} strokeWidth={2} class="kd-spin" />
            ) : (
              <PenLine size={13} strokeWidth={1.8} />
            )}
            <span>{saving ? '保存中...' : '保存判断'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
