import { useState } from 'preact/hooks';
import type { ActiveIndicator, ChartPaneConfig } from '../state/types';
import {
  MAIN_INDICATOR_CATALOG,
  SUB_INDICATOR_CATALOG,
  type IndicatorMeta,
} from '../utils/chartSetup';

interface IndicatorModalProps {
  open: boolean;
  pane: ChartPaneConfig;
  onUpdatePane: (patch: Partial<ChartPaneConfig>) => void;
  onClose: () => void;
}

export function IndicatorModal({
  open,
  pane,
  onUpdatePane,
  onClose,
}: IndicatorModalProps) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [paramDraft, setParamDraft] = useState<string[]>([]);

  if (!open) return null;

  const isMainActive = (name: string) => pane.mainIndicators.some((i) => i.name === name);
  const isSubActive = (name: string) => pane.subIndicators.some((i) => i.name === name);

  const toggleIndicator = (meta: IndicatorMeta) => {
    if (meta.isMain) {
      const exists = isMainActive(meta.name);
      const next: ActiveIndicator[] = exists
        ? pane.mainIndicators.filter((i) => i.name !== meta.name)
        : [...pane.mainIndicators, { name: meta.name, isMain: true, calcParams: [...meta.defaultParams] }];
      onUpdatePane({ mainIndicators: next });
    } else {
      const exists = isSubActive(meta.name);
      const next: ActiveIndicator[] = exists
        ? pane.subIndicators.filter((i) => i.name !== meta.name)
        : [...pane.subIndicators, { name: meta.name, isMain: false, calcParams: [...meta.defaultParams] }];
      onUpdatePane({ subIndicators: next });
    }
  };

  const openEditParams = (meta: IndicatorMeta, current: number[]) => {
    setEditingKey(`${meta.isMain ? 'm' : 's'}:${meta.name}`);
    setParamDraft(current.map((n) => String(n)));
  };

  const saveEditParams = (meta: IndicatorMeta) => {
    const parsed = paramDraft.map((s, idx) => {
      const v = Number(s);
      return Number.isFinite(v) && v > 0 ? v : meta.defaultParams[idx];
    });
    if (meta.isMain) {
      onUpdatePane({
        mainIndicators: pane.mainIndicators.map((i) =>
          i.name === meta.name ? { ...i, calcParams: parsed } : i
        ),
      });
    } else {
      onUpdatePane({
        subIndicators: pane.subIndicators.map((i) =>
          i.name === meta.name ? { ...i, calcParams: parsed } : i
        ),
      });
    }
    setEditingKey(null);
  };

  const renderSection = (title: string, catalog: IndicatorMeta[], activeList: ActiveIndicator[]) => (
    <div>
      <div class="kv-label" style={{ marginBottom: '6px', fontSize: '11.5px', fontWeight: 600 }}>
        {title}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        {catalog.map((meta) => {
          const active = activeList.find((a) => a.name === meta.name);
          const editId = `${meta.isMain ? 'm' : 's'}:${meta.name}`;
          const isEditing = editingKey === editId;
          return (
            <div
              key={meta.name}
              style={{
                background: active ? 'var(--bg-active)' : 'var(--bg-canvas)',
                border: `1px solid ${active ? 'rgba(41,98,255,0.45)' : 'var(--border)'}`,
                borderRadius: '5px',
                padding: '6px 10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(active)}
                    onChange={() => toggleIndicator(meta)}
                  />
                  <span style={{ fontWeight: 600, color: 'var(--text-bright)' }}>{meta.label}</span>
                  {active && (
                    <span class="text-muted mono" style={{ fontSize: '11px' }}>
                      ({active.calcParams.join(', ')})
                    </span>
                  )}
                </label>

                {active && !isEditing && (
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => openEditParams(meta, active.calcParams)}
                  >
                    参数
                  </button>
                )}
              </div>

              {active && isEditing && (
                <div
                  style={{
                    marginTop: '8px',
                    paddingTop: '8px',
                    borderTop: '1px dashed var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  {meta.paramLabels.map((lbl, idx) => (
                    <label key={lbl} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                      <span class="text-muted">{lbl}</span>
                      <input
                        type="number"
                        class="input input-sm"
                        style={{ width: '58px' }}
                        min={1}
                        max={500}
                        value={paramDraft[idx] ?? ''}
                        onInput={(e) => {
                          const next = [...paramDraft];
                          next[idx] = (e.target as HTMLInputElement).value;
                          setParamDraft(next);
                        }}
                      />
                    </label>
                  ))}
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    onClick={() => saveEditParams(meta)}
                  >
                    应用
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => setEditingKey(null)}
                  >
                    取消
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box" onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <h3>技术指标管理（{pane.name}）</h3>
          <button type="button" class="btn btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="modal-body">
          {/* Limit-up K-line marker toggle */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 10px',
              borderRadius: '5px',
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border)',
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={pane.showLimitUpMark}
                onChange={(e) =>
                  onUpdatePane({ showLimitUpMark: (e.target as HTMLInputElement).checked })
                }
              />
              <span style={{ fontWeight: 600, color: 'var(--text-bright)' }}>
                涨停 / 连板 K 线标记
              </span>
              <span class="badge badge-up">A股特色</span>
            </label>
          </div>

          {renderSection('主图叠加指标', MAIN_INDICATOR_CATALOG, pane.mainIndicators)}
          {renderSection('副图指标窗口', SUB_INDICATOR_CATALOG, pane.subIndicators)}
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
