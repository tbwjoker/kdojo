import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import {
  BookMarked,
  CalendarClock,
  CheckCircle2,
  EyeOff,
  Play,
  RefreshCw,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type { MistakeEntry } from '../api/types';
import {
  ACTION_LABELS,
  MODE_LABELS,
  PHASE_LABELS,
  ROLE_LABELS,
  actionBadgeClass,
  formatPct,
  pctColorClass,
  phaseBadgeClass,
  roleBadgeClass,
} from '../utils/format';
import { EmptyState, SkeletonRows, TopProgressBar } from './UiPrimitives';

const STAGE_META = [
  { stage: 0, label: 'Stage 0', interval: '1天' },
  { stage: 1, label: 'Stage 1', interval: '3天' },
  { stage: 2, label: 'Stage 2', interval: '7天' },
  { stage: 3, label: 'Stage 3', interval: '14天' },
  { stage: 4, label: 'Stage 4', interval: '30天' },
] as const;

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

interface MistakeBookPanelProps {
  refreshNonce?: number;
  onStartMistakeReview: (entry: MistakeEntry) => void;
  onSelectEntry?: (entry: MistakeEntry) => void;
}

export function MistakeBookPanel({
  refreshNonce = 0,
  onStartMistakeReview,
  onSelectEntry,
}: MistakeBookPanelProps) {
  const [dueOnly, setDueOnly] = useState(true);
  const [allMistakes, setAllMistakes] = useState<MistakeEntry[]>([]);
  const [dueMistakes, setDueMistakes] = useState<MistakeEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const loadMistakes = useCallback(async () => {
    setLoading(true);
    try {
      const [all, due] = await Promise.all([
        backend.mistakesList(false).catch(() => [] as MistakeEntry[]),
        backend.mistakesList(true).catch(() => [] as MistakeEntry[]),
      ]);
      setAllMistakes(all);
      setDueMistakes(due);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMistakes();
  }, [loadMistakes, refreshNonce]);

  const stageCounts = useMemo(() => {
    const counts = [0, 0, 0, 0, 0];
    for (const m of allMistakes) {
      const s = Math.max(0, Math.min(4, m.review?.stage ?? 0));
      counts[s]++;
    }
    return counts;
  }, [allMistakes]);

  const displayList = dueOnly ? dueMistakes : allMistakes;
  const today = todayIso();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', position: 'relative' }} data-testid="mistake-book-panel">
      <TopProgressBar active={loading} />

      {/* Stage distribution strip */}
      <div class="stat-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h4 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <BookMarked size={14} strokeWidth={1.8} class="text-warn" />
              间隔重复错题本（答对升级，答错归零）
            </h4>
            <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
              点「复习」隐藏股票名称与日期，重新回到当初出错的那一步盲测；答完自动更新下次复习间隔
            </div>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <div class="seg-group">
              <button
                type="button"
                data-testid="mistakes-filter-due"
                class={`seg-btn num ${dueOnly ? 'active' : ''}`}
                onClick={() => setDueOnly(true)}
              >
                到期复习 ({dueMistakes.length})
              </button>
              <button
                type="button"
                data-testid="mistakes-filter-all"
                class={`seg-btn num ${!dueOnly ? 'active' : ''}`}
                onClick={() => setDueOnly(false)}
              >
                全部错题 ({allMistakes.length})
              </button>
            </div>
            <button
              type="button"
              class="btn btn-sm"
              disabled={loading}
              onClick={() => void loadMistakes()}
            >
              <RefreshCw size={12} strokeWidth={1.8} class={loading ? 'kd-spin' : ''} />
            </button>
          </div>
        </div>

        <div class="mistake-stage-grid num" data-testid="mistake-stage-counts">
          {STAGE_META.map((st) => (
            <div key={st.stage} class={`mistake-stage-box stage-${st.stage}`}>
              <div class="mistake-stage-top">
                <span class="mistake-stage-lbl">{st.label}</span>
                <span class="text-muted" style={{ fontSize: '10.5px' }}>
                  间隔 {st.interval}
                </span>
              </div>
              <div class="mistake-stage-val">{stageCounts[st.stage]}</div>
              <div class="text-muted" style={{ fontSize: '10.5px' }}>
                {st.stage === 0 ? '新错题/重做' : st.stage === 4 ? '已熟练巩固' : '复习巩固中'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Mistakes List */}
      <div class="stat-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 style={{ margin: 0 }}>
            {dueOnly ? '今日到期复习清单' : '全部错题档案'}{' '}
            <span class="text-muted num" style={{ fontWeight: 500 }}>({displayList.length})</span>
          </h4>
          {dueMistakes.length > 0 && (
            <button
              type="button"
              class="btn btn-sm btn-primary"
              data-testid="mistake-review-first-btn"
              onClick={() => onStartMistakeReview(dueMistakes[0])}
            >
              <Play size={11} strokeWidth={2.2} fill="currentColor" />
              开始复习第 1 题
            </button>
          )}
        </div>

        {loading && displayList.length === 0 ? (
          <SkeletonRows rows={5} />
        ) : displayList.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 size={20} strokeWidth={1.6} />}
            title={dueOnly ? '今日到期错题已全部复习完成' : '暂无错题记录'}
            description={
              dueOnly
                ? '可以切换到「全部错题」查看未来到期计划，或继续盲测训练'
                : '判断错误的盲测或回放日志会自动沉淀到这里，按 1/3/7/14/30 天间隔安排复习'
            }
            actionLabel={dueOnly && allMistakes.length > 0 ? '查看全部错题' : undefined}
            onAction={dueOnly && allMistakes.length > 0 ? () => setDueOnly(false) : undefined}
          />
        ) : (
          <div class="mistake-cards-list">
            {displayList.map((m, idx) => {
              const dueDiff = daysBetween(m.review.dueDate, today);
              const isOverdue = dueDiff > 0;
              const isDueToday = dueDiff === 0;
              const ret =
                m.outcome?.entryRule === 'deferred_open' ? m.outcome.signedRet : m.mode === 'minute'
                  ? m.outcome?.nextOpenRet ?? m.outcome?.nextCloseRet
                  : m.outcome?.nextCloseRet;

              return (
                <div key={m.id} class="mistake-book-row" data-testid={`mistake-row-${idx}`}>
                  <div class="mistake-row-main">
                    <div class="mistake-row-top">
                      <span class="badge badge-warn num">Stage {m.review.stage}</span>
                      <span
                        class={`badge num ${
                          isOverdue
                            ? 'badge-up'
                            : isDueToday
                            ? 'badge-accent'
                            : 'badge-muted'
                        }`}
                      >
                        <CalendarClock size={10} strokeWidth={1.9} />
                        {isOverdue
                          ? `已逾期 ${dueDiff} 天`
                          : isDueToday
                          ? '今日到期'
                          : `${m.review.dueDate} 到期`}
                      </span>
                      <span class="badge badge-muted">{MODE_LABELS[m.mode]}</span>
                      <span class="text-muted" style={{ fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <EyeOff size={10} /> 复习时隐藏名称与日期
                      </span>
                    </div>

                    <div class="mistake-row-meta num">
                      <span>
                        原判：
                        <span class={`badge ${actionBadgeClass(m.action)}`} style={{ marginLeft: '3px' }}>
                          {ACTION_LABELS[m.action]}
                        </span>
                      </span>
                      <span class="text-secondary">信心 {m.confidence}/5</span>
                      {m.sentimentPhase && (
                        <span class={`badge ${phaseBadgeClass(m.sentimentPhase)}`}>
                          {PHASE_LABELS[m.sentimentPhase]}
                        </span>
                      )}
                      {m.role && (
                        <span class={`badge ${roleBadgeClass(m.role)}`}>
                          {ROLE_LABELS[m.role]}
                        </span>
                      )}
                      <span class="text-muted">
                        当时结果：
                        <b class={pctColorClass(ret)}>{formatPct(ret)}</b>
                      </span>
                    </div>

                    {m.note && (
                      <div class="mistake-row-note text-secondary">
                        原备注：{m.note.replace(/\n+/g, ' · ')}
                      </div>
                    )}
                  </div>

                  <div class="mistake-row-actions">
                    {onSelectEntry && (
                      <button
                        type="button"
                        class="btn btn-sm"
                        onClick={() => onSelectEntry(m)}
                      >
                        看原记录
                      </button>
                    )}
                    <button
                      type="button"
                      class="btn btn-sm btn-primary"
                      data-testid={`mistake-review-btn-${idx}`}
                      onClick={() => onStartMistakeReview(m)}
                    >
                      <Play size={11} strokeWidth={2.2} fill="currentColor" />
                      复习
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
