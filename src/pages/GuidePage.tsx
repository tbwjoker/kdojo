import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Marked } from 'marked';
import { ArrowLeft, BookOpen, Compass, List, X } from 'lucide-preact';
import guideMarkdownRaw from '../../docs/guide/README.md?raw';

interface GuidePageProps {
  onReplayTour: () => void;
  onBackToChart: () => void;
}

interface TocItem {
  id: string;
  text: string;
}

const GUIDE_IMAGE_MODULES = import.meta.glob<string>(
  '../../docs/guide/img/*.{png,jpg,jpeg,webp,svg}',
  { eager: true, import: 'default' }
);

const GUIDE_IMAGE_MAP = new Map<string, string>();
for (const [path, url] of Object.entries(GUIDE_IMAGE_MODULES)) {
  const filename = path.split('/').pop();
  if (filename) {
    GUIDE_IMAGE_MAP.set(filename, url);
    GUIDE_IMAGE_MAP.set(`img/${filename}`, url);
    GUIDE_IMAGE_MAP.set(`./img/${filename}`, url);
  }
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

function resolveGuideImage(href: string): string | null {
  const clean = href.trim().replace(/^\.\//, '');
  if (GUIDE_IMAGE_MAP.has(clean)) return GUIDE_IMAGE_MAP.get(clean)!;
  const filename = clean.split('/').pop();
  if (filename && GUIDE_IMAGE_MAP.has(filename)) return GUIDE_IMAGE_MAP.get(filename)!;
  return null;
}

function renderGuideDocument(markdown: string): { html: string; toc: TocItem[] } {
  const toc: TocItem[] = [];
  const usedIds = new Map<string, number>();

  const nextUniqueId = (rawText: string): string => {
    const base = slugifyHeading(rawText) || 'section';
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  const md = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        const id = nextUniqueId(text);
        if (depth === 2 && id !== '目录') {
          toc.push({ id, text: text.trim() });
        }
        return `<h${depth} id="${escapeAttr(id)}" class="guide-h${depth}">${inner}</h${depth}>\n`;
      },
      image({ href, title, text }) {
        const resolved = resolveGuideImage(href);
        const alt = text || title || '';
        if (!resolved) {
          return `<div class="guide-img-missing">图片未找到：${escapeAttr(alt || href)}</div>`;
        }
        const caption = alt ? `<figcaption class="guide-figcaption">${escapeAttr(alt)}</figcaption>` : '';
        return `<figure class="guide-figure"><img src="${escapeAttr(resolved)}" alt="${escapeAttr(alt)}" class="guide-img" data-lightbox-src="${escapeAttr(resolved)}" data-lightbox-alt="${escapeAttr(alt)}" decoding="async" />${caption}</figure>`;
      },
      table(token) {
        let headerHtml = '';
        for (const cell of token.header) {
          const align = cell.align ? ` style="text-align:${cell.align}"` : '';
          headerHtml += `<th${align}>${this.parser.parseInline(cell.tokens)}</th>`;
        }
        let bodyHtml = '';
        for (const row of token.rows) {
          let rowHtml = '';
          for (const cell of row) {
            const align = cell.align ? ` style="text-align:${cell.align}"` : '';
            rowHtml += `<td${align}>${this.parser.parseInline(cell.tokens)}</td>`;
          }
          bodyHtml += `<tr>${rowHtml}</tr>`;
        }
        return `<div class="guide-table-wrap"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>\n`;
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
        if (href.startsWith('#')) {
          return `<a href="${escapeAttr(href)}"${titleAttr} class="guide-anchor-link">${inner}</a>`;
        }
        return `<a href="${escapeAttr(href)}"${titleAttr} target="_blank" rel="noopener noreferrer">${inner}</a>`;
      },
    },
  });

  const html = md.parse(markdown) as string;
  return { html, toc };
}

export function GuidePage({ onReplayTour, onBackToChart }: GuidePageProps) {
  const { html, toc } = useMemo(() => renderGuideDocument(guideMarkdownRaw), []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const [activeId, setActiveId] = useState<string>(toc[0]?.id ?? '');
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);

  const scrollToHeading = (id: string) => {
    const container = scrollRef.current;
    if (!container) return;
    if (!id) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      setActiveId('');
      return;
    }
    const target = articleRef.current?.querySelector<HTMLElement>(
      `[id="${CSS.escape(id)}"]`
    );
    if (target) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const offsetTop = container.scrollTop + (targetRect.top - containerRect.top) - 20;
      container.scrollTo({ top: Math.max(0, offsetTop), behavior: 'smooth' });
      setActiveId(id);
    }
  };

  // Sync active TOC item while scrolling
  useEffect(() => {
    const container = scrollRef.current;
    const article = articleRef.current;
    if (!container || !article) return;

    const onScroll = () => {
      const headings = Array.from(article.querySelectorAll<HTMLElement>('h2[id]')).filter(
        (h) => h.id !== '目录'
      );
      if (headings.length === 0) return;
      const containerTop = container.getBoundingClientRect().top;
      let current = headings[0].id;
      for (const h of headings) {
        if (h.getBoundingClientRect().top - containerTop <= 72) {
          current = h.id;
        } else {
          break;
        }
      }
      setActiveId(current);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, [toc]);

  // Close lightbox on Escape
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLightbox(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lightbox]);

  const handleArticleClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // Anchor jump
    const anchor = target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (anchor) {
      e.preventDefault();
      const rawHash = anchor.getAttribute('href')?.slice(1) ?? '';
      let decoded = rawHash;
      try {
        decoded = decodeURIComponent(rawHash);
      } catch {
        // keep raw
      }
      scrollToHeading(decoded);
      return;
    }

    // Image lightbox preview
    const img = target.closest<HTMLImageElement>('img[data-lightbox-src]');
    if (img) {
      const src = img.getAttribute('data-lightbox-src');
      const alt = img.getAttribute('data-lightbox-alt') ?? '';
      if (src) setLightbox({ src, alt });
    }
  };

  return (
    <div class="full-page">
      <div class="page-toolbar">
        <span class="page-title">
          <BookOpen size={15} strokeWidth={1.8} class="text-accent" />
          使用教程
        </span>
        <span class="text-muted" style={{ fontSize: '11.5px' }}>
          KDojo 复盘与盘感训练手册 · 点击截图可放大查看
        </span>

        <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            data-testid="guide-replay-tour"
            onClick={onReplayTour}
          >
            <Compass size={13} strokeWidth={1.8} />
            <span>重新播放新手引导</span>
          </button>
          <button type="button" class="btn btn-sm" onClick={onBackToChart}>
            <ArrowLeft size={13} strokeWidth={1.8} />
            <span>返回图表</span>
          </button>
        </div>
      </div>

      <div class="guide-layout">
        <aside class="guide-sidebar" aria-label="教程章节目录">
          <div class="guide-sidebar-head">
            <List size={13} strokeWidth={1.8} class="text-muted" />
            <span>章节目录</span>
          </div>
          <nav class="guide-toc-list">
            <button
              type="button"
              class={`guide-toc-item ${activeId === '' ? 'active' : ''}`}
              onClick={() => scrollToHeading('')}
            >
              顶部 · 30 秒上手
            </button>
            {toc.map((item) => (
              <button
                key={item.id}
                type="button"
                class={`guide-toc-item ${activeId === item.id ? 'active' : ''}`}
                onClick={() => scrollToHeading(item.id)}
              >
                {item.text}
              </button>
            ))}
          </nav>
        </aside>

        <div ref={scrollRef} class="guide-scroll">
          <article
            ref={articleRef}
            class="guide-article"
            onClick={handleArticleClick}
            // Bundled local documentation from docs/guide/README.md
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </div>
      </div>

      {lightbox && (
        <div
          class="modal-backdrop guide-lightbox-backdrop"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.alt || '截图预览'}
        >
          <div class="guide-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div class="guide-lightbox-bar">
              <span class="guide-lightbox-title">{lightbox.alt || '界面截图'}</span>
              <button
                type="button"
                class="btn btn-sm btn-ghost btn-icon-sm"
                onClick={() => setLightbox(null)}
                aria-label="关闭预览"
              >
                <X size={15} strokeWidth={1.8} />
              </button>
            </div>
            <img src={lightbox.src} alt={lightbox.alt} class="guide-lightbox-img" />
          </div>
        </div>
      )}
    </div>
  );
}
