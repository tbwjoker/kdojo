import { useEffect, useRef, useState } from 'preact/hooks';
import { Plus, Search, SearchX, Star, X } from 'lucide-preact';
import { backend } from '../api/backend';
import type { SymbolItem } from '../api/types';
import { BOARD_LABELS } from '../utils/format';
import { EmptyState, TopProgressBar } from './UiPrimitives';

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
      <div class="modal-box palette" onClick={(e) => e.stopPropagation()}>
        <TopProgressBar active={loading} />

        <div class="palette-search-bar">
          <Search size={16} strokeWidth={1.8} class="text-muted" style={{ flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            class="palette-input"
            placeholder={
              mode === 'watchlist'
                ? '搜索并添加自选股（代码 / 名称 / 拼音）...'
                : '输入代码、名称或拼音首字母（如 600519 / 茅台 / gzmt）...'
            }
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            onKeyDown={handleKeyDown}
          />
          {query && (
            <button
              type="button"
              class="btn btn-sm btn-ghost btn-icon-sm"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
            >
              <X size={13} strokeWidth={1.8} />
            </button>
          )}
          <kbd class="kbd">Esc</kbd>
        </div>

        <div class="palette-list">
          {!loading && results.length === 0 ? (
            <EmptyState
              compact
              icon={<SearchX size={18} strokeWidth={1.6} />}
              title="未找到匹配标的"
              description="尝试输入 6 位代码前缀、股票简称或拼音首字母"
              actionLabel={query ? '清空关键词' : undefined}
              onAction={query ? () => setQuery('') : undefined}
            />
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <span class="mono" style={{ fontWeight: 650, color: 'var(--text-bright)', width: '78px' }}>
                      {item.code}
                    </span>
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.name}</span>
                    <span class="badge badge-muted">{BOARD_LABELS[item.board]}</span>
                  </div>

                  {onAddWatchlist && mode === 'switch' && (
                    <button
                      type="button"
                      class={`btn btn-sm ${inWl ? 'btn-active' : 'btn-ghost'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddWatchlist(item);
                      }}
                    >
                      <Star size={11} strokeWidth={1.8} fill={inWl ? 'currentColor' : 'none'} />
                      <span>{inWl ? '已自选' : '自选'}</span>
                    </button>
                  )}
                  {mode === 'watchlist' && (
                    <span class={`badge ${inWl ? 'badge-accent' : 'badge-muted'}`}>
                      {inWl ? (
                        '已在自选'
                      ) : (
                        <>
                          <Plus size={10} strokeWidth={2.2} />
                          加入
                        </>
                      )}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div class="palette-footer">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
            <span>
              <kbd class="kbd">↑</kbd> <kbd class="kbd">↓</kbd> 选择
            </span>
            <span>
              <kbd class="kbd">↵</kbd> {mode === 'watchlist' ? '加入自选' : '切换图表'}
            </span>
          </div>
          <span class="num">{results.length} 个结果</span>
        </div>
      </div>
    </div>
  );
}
