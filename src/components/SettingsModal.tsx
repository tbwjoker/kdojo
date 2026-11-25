import { useState } from 'preact/hooks';
import { backend } from '../api/backend';
import type { MetaInfo, Settings, ThemeMode } from '../api/types';

interface SettingsModalProps {
  open: boolean;
  settings: Settings;
  meta: MetaInfo | null;
  onUpdateSettings: (next: Settings) => void;
  onOpenWizard: () => void;
  onClose: () => void;
}

const SHORTCUTS: Array<[string, string]> = [
  ['直接敲字母/数字', '图表区快速弹出股票搜索'],
  ['Ctrl/⌘ + K', '打开股票搜索框'],
  ['Space', '回放 / 盲测 播放或暂停'],
  ['Shift + →', '回放 / 盲测 前进一根 K 线'],
  ['B / H / S / F', '盲测快捷判断：买 / 持 / 卖 / 观望'],
  ['1 ~ 5', '盲测快捷选择信心度'],
  ['Esc', '取消画线工具 / 关闭弹窗'],
  ['右键画线', '删除所选画线对象'],
  ['滚轮 / 拖拽', '图表缩放与平移（左滑自动加载更早数据）'],
];

export function SettingsModal({
  open,
  settings,
  meta,
  onUpdateSettings,
  onOpenWizard,
  onClose,
}: SettingsModalProps) {
  const [dirInput, setDirInput] = useState(settings.dataDir ?? '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  if (!open) return null;

  const applyTheme = async (theme: ThemeMode) => {
    setErr(null);
    try {
      const next = await backend.setSettings({ theme });
      onUpdateSettings(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存主题失败');
    }
  };

  const pickAndSaveDir = async () => {
    setErr(null);
    setOkMsg(null);
    try {
      const picked = await backend.pickDataDirectory();
      if (!picked) return;
      setDirInput(picked);
      setSaving(true);
      const next = await backend.setSettings({ dataDir: picked });
      onUpdateSettings(next);
      setOkMsg('数据目录校验通过并已更新');
    } catch (e) {
      setErr(e instanceof Error ? e.message : '数据目录校验失败');
    } finally {
      setSaving(false);
    }
  };

  const saveManualDir = async () => {
    setErr(null);
    setOkMsg(null);
    setSaving(true);
    try {
      const next = await backend.setSettings({ dataDir: dirInput.trim() });
      onUpdateSettings(next);
      setOkMsg('数据目录校验通过并已更新');
    } catch (e) {
      setErr(e instanceof Error ? e.message : '数据目录校验失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal-box wide" onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <h3>设置与快捷键</h3>
          <button type="button" class="btn btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="modal-body">
          {/* Data directory */}
          <div class="kv-card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div class="kv-label" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-bright)' }}>
                数据仓库目录 (store)
              </div>
              <button
                type="button"
                class="btn btn-sm"
                onClick={() => {
                  onClose();
                  onOpenWizard();
                }}
              >
                打开首次配置向导
              </button>
            </div>

            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                class="input mono"
                style={{ flex: 1 }}
                value={dirInput}
                placeholder="/path/to/store"
                onInput={(e) => setDirInput((e.target as HTMLInputElement).value)}
              />
              <button type="button" class="btn" disabled={saving} onClick={pickAndSaveDir}>
                浏览目录
              </button>
              <button
                type="button"
                class="btn btn-primary"
                disabled={saving}
                onClick={saveManualDir}
              >
                {saving ? '校验中...' : '保存'}
              </button>
            </div>

            {meta && (
              <div class="text-muted" style={{ fontSize: '11.5px' }}>
                当前库状态：日线 <span class="mono">{meta.dailyRange[0]} ~ {meta.dailyRange[1]}</span> ·
                分钟{' '}
                <span class="mono">
                  {meta.minuteRange ? `${meta.minuteRange[0]} ~ ${meta.minuteRange[1]}` : '未配置'}
                </span>{' '}
                · 标的数 <b>{meta.symbolCount}</b>
              </div>
            )}
            {err && <div class="text-up" style={{ fontSize: '11.5px' }}>{err}</div>}
            {okMsg && <div class="text-down" style={{ fontSize: '11.5px' }}>{okMsg}</div>}
          </div>

          {/* Theme & Color */}
          <div class="kv-grid">
            <div class="kv-card">
              <div class="kv-label" style={{ marginBottom: '6px' }}>界面主题</div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  class={`btn btn-sm ${settings.theme === 'dark' ? 'btn-active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => void applyTheme('dark')}
                >
                  深色看盘（默认）
                </button>
                <button
                  type="button"
                  class={`btn btn-sm ${settings.theme === 'light' ? 'btn-active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => void applyTheme('light')}
                >
                  浅色日间
                </button>
              </div>
            </div>

            <div class="kv-card">
              <div class="kv-label" style={{ marginBottom: '6px' }}>涨跌配色</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '2px' }}>
                <span class="badge badge-up">红涨</span>
                <span class="badge badge-down">绿跌</span>
                <span class="text-muted" style={{ fontSize: '11.5px' }}>A 股标准习惯</span>
              </div>
            </div>
          </div>

          {/* Keyboard Shortcuts */}
          <div class="kv-card">
            <div
              class="kv-label"
              style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-bright)', marginBottom: '8px' }}
            >
              键盘快捷键列表
            </div>
            <div class="shortcut-grid">
              {SHORTCUTS.map(([k, desc]) => (
                <div key={k} class="shortcut-row">
                  <span class="text-secondary">{desc}</span>
                  <span class="kbd">{k}</span>
                </div>
              ))}
            </div>
          </div>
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
