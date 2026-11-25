import { useMemo, useState } from 'preact/hooks';
import { Marked } from 'marked';
import { AlertCircle, Bot, Loader2, RefreshCw, Settings, Sparkles } from 'lucide-preact';
import { backend } from '../api/backend';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSafeMarkdown(markdown: string): string {
  const md = new Marked({
    gfm: true,
    breaks: true,
    renderer: {
      html({ text }) {
        return escapeHtml(text);
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const safeHref = /^https?:\/\//i.test(href) ? escapeHtml(href) : '#';
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        return `<a href="${safeHref}"${titleAttr} target="_blank" rel="noopener noreferrer">${inner}</a>`;
      },
      table(token) {
        let headerHtml = '';
        for (const cell of token.header) {
          headerHtml += `<th>${this.parser.parseInline(cell.tokens)}</th>`;
        }
        let bodyHtml = '';
        for (const row of token.rows) {
          let rowHtml = '';
          for (const cell of row) {
            rowHtml += `<td>${this.parser.parseInline(cell.tokens)}</td>`;
          }
          bodyHtml += `<tr>${rowHtml}</tr>`;
        }
        return `<div class="guide-table-wrap training-table-wrap"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>\n`;
      },
    },
  });
  return md.parse(markdown || '') as string;
}

export function CoachMarkdown({ markdown }: { markdown: string }) {
  const html = useMemo(() => renderSafeMarkdown(markdown), [markdown]);
  return <div class="coach-md" dangerouslySetInnerHTML={{ __html: html }} />;
}

interface CoachReviewSectionProps {
  entryIds: number[];
  coachReady: boolean;
  onOpenSettings: () => void;
  onReviewGenerated?: () => void;
  compact?: boolean;
  label?: string;
}

export function CoachReviewSection({
  entryIds,
  coachReady,
  onOpenSettings,
  onReviewGenerated,
  compact = false,
  label = 'AI 教练点评',
}: CoachReviewSectionProps) {
  const [loading, setLoading] = useState(false);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const validIds = useMemo(
    () => Array.from(new Set(entryIds.filter((n) => typeof n === 'number' && !Number.isNaN(n)))),
    [entryIds]
  );

  const runReview = async () => {
    if (validIds.length === 0 || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await backend.coachReview(validIds, markdown !== null);
      setMarkdown(res.markdown);
      onReviewGenerated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 教练点评请求失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div class={`coach-review-box ${compact ? 'compact' : ''}`} data-testid="coach-review-section">
      <div class="coach-review-head">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <Bot size={14} strokeWidth={1.8} class="text-accent" />
          <span style={{ fontWeight: 650, color: 'var(--text-bright)', fontSize: '12.5px' }}>
            AI 复盘教练
          </span>
          {validIds.length > 0 && (
            <span class="badge badge-muted num">针对 {validIds.length} 条判断</span>
          )}
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          {!coachReady ? (
            <button
              type="button"
              class="btn btn-sm btn-active"
              data-testid="coach-goto-settings-btn"
              onClick={onOpenSettings}
            >
              <Settings size={12} strokeWidth={1.8} />
              <span>去设置 AI 教练</span>
            </button>
          ) : (
            <button
              type="button"
              class="btn btn-sm btn-primary"
              data-testid="coach-request-btn"
              disabled={loading || validIds.length === 0}
              onClick={() => void runReview()}
            >
              {loading ? (
                <Loader2 size={12} strokeWidth={2} class="kd-spin" />
              ) : markdown ? (
                <RefreshCw size={12} strokeWidth={1.8} />
              ) : (
                <Sparkles size={12} strokeWidth={1.8} />
              )}
              <span>{loading ? '正在分析推理...' : markdown ? '重新生成点评' : label}</span>
            </button>
          )}
        </div>
      </div>

      {!coachReady && !markdown && (
        <div class="text-muted" style={{ fontSize: '11.5px', lineHeight: 1.5 }}>
          配置 OpenAI 兼容接口与 API Key（保存于系统钥匙串）后，可让 AI 教练逐条点评你的推理与情绪数据匹配度。
        </div>
      )}

      {loading && (
        <div class="coach-loading-row">
          <Loader2 size={14} strokeWidth={2} class="kd-spin text-accent" />
          <span>AI 教练正在对照当时的市场情绪与题材归因逐条点评，请稍候...</span>
        </div>
      )}

      {error && (
        <div class="coach-error-row">
          <AlertCircle size={13} strokeWidth={1.8} />
          <span>{error}</span>
        </div>
      )}

      {markdown && (
        <div class="coach-markdown-surface" data-testid="coach-markdown-output">
          <CoachMarkdown markdown={markdown} />
        </div>
      )}
    </div>
  );
}
