import { useEffect, useRef, useState } from 'preact/hooks';
import { backend } from '../api/backend';
import type { SymbolItem } from '../api/types';
import { BOARD_LABELS } from '../utils/format';

interface SymbolSearchModalProps {
  open: boolean;
  initialQuery: string;
  mode: 'switch' | 'watchlist';
  watchlistCodes: Set<string>;
  onSelect: (item: SymbolItem) => void;
  onAddWatchlist?: (item: SymbolItem) => void;
  onClose: () => void;
}

export function SymbolSearchModal({
  open,
  initialQuery,
  mode,
  watchlistCodes,
  onSelect,
  onAddWatchlist,
  onClose,
}: SymbolSearchModalProps) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SymbolItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery(initialQuery);
      setHighlightIdx(0);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(initialQuery.length, initialQuery.length);
      }, 10);
    }
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      backend
        .searchSymbols(query, 30)
        .then((list) => {
          if (alive) {
            setResults(list);
            setHighlightIdx(0);
          }
        })
        .catch(() => {
          if (alive) setResults([]);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 60);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[highlightIdx]) {
      e.preventDefault();
      onSelect(results[highlightIdx]);
    }
  };

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <h3>{mode === 'watchlist' ? '添加自选股' : '搜索股票代码 / 名称 / 拼音'}</h3>
          <button type="button" class="btn btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="modal-body" style={{ gap: '8px' }}>
          <input
            ref={inputRef}
            type="text"
            class="input"
            style={{ width: '100%', height: '34px', fontSize: '13px' }}
            placeholder="输入 600519 / 茅台 / gzmt / 赛力斯..."
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            onKeyDown={handleKeyDown}
          />

          <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
            {loading && results.length === 0 ? (
              <div class="empty-state">搜索中...</div>
            ) : results.length === 0 ? (
              <div class="empty-state">未找到匹配标的</div>
            ) : (
              results.map((item, idx) => {
                const inWl = watchlistCodes.has(item.code);
                return (
                  <div
                    key={item.code}
                    class={`search-result-row ${idx === highlightIdx ? 'highlighted' : ''}`}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => onSelect(item)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span class="mono" style={{ fontWeight: 700, color: 'var(--text-bright)', width: '78px' }}>
                        {item.code}
                      </span>
                      <span style={{ fontWeight: 600 }}>{item.name}</span>
                      <span class="badge badge-muted">{BOARD_LABELS[item.board]}</span>
                    </div>

                    {onAddWatchlist && mode === 'switch' && (
                      <button
                        type="button"
                        class={`btn btn-sm ${inWl ? 'btn-active' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddWatchlist(item);
                        }}
                      >
                        {inWl ? '★ 已自选' : '+ 自选'}
                      </button>
                    )}
                    {mode === 'watchlist' && (
                      <span class={`badge ${inWl ? 'badge-accent' : 'badge-muted'}`}>
                        {inWl ? '已在自选' : '+ 加入'}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
