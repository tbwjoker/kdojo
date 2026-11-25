import { useEffect, useState } from 'preact/hooks';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Compass,
  Database,
  FolderOpen,
  Keyboard,
  Loader2,
  Moon,
  Settings as SettingsIcon,
  Sun,
  X,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type { MetaInfo, Settings, ThemeMode } from '../api/types';

interface SettingsModalProps {
  open: boolean;
  settings: Settings;
  meta: MetaInfo | null;
  onUpdateSettings: (next: Settings) => void;
  onOpenWizard: () => void;
  onReplayTour: () => void;
  onOpenGuide: () => void;
  onClose: () => void;
}

const SHORTCUTS: Array<[string, string]> = [
  ['直接敲字母/数字', '图表区快速弹出股票搜索'],
  ['⌘ / Ctrl + K', '打开股票搜索面板'],
  ['Space', '回放 / 盲测 播放或暂停'],
  ['Shift + →', '回放 / 盲测 前进一根 K 线'],
  ['B / H / S / F', '盲测快捷判断：买 / 持 / 卖 / 观望'],
  ['1 ~ 5', '盲测快捷设定信心度'],
  ['Esc', '取消画线工具 / 关闭弹窗'],
  ['右键画线', '删除所选画线对象'],
  ['滚轮 / 拖拽', '图表缩放平移（左滑加载更早数据）'],
];

export function SettingsModal({
  open,
  settings,
  meta,
  onUpdateSettings,
  onOpenWizard,
  onReplayTour,
  onOpenGuide,
  onClose,
}: SettingsModalProps) {
  const [dirInput, setDirInput] = useState(settings.dataDir ?? '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDirInput(settings.dataDir ?? '');
      setErr(null);
      setOkMsg(null);
    }
  }, [open, settings.dataDir]);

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
          <h3>
            <SettingsIcon size={15} strokeWidth={1.8} class="text-accent" />
            设置与快捷键
          </h3>
          <button type="button" class="btn btn-sm btn-ghost btn-icon-sm" onClick={onClose} aria-label="关闭">
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>

        <div class="modal-body">
          {/* Data directory */}
          <div class="kv-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12.5px',
                  fontWeight: 650,
                  color: 'var(--text-bright)',
                }}
              >
                <Database size={14} strokeWidth={1.8} class="text-muted" />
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
                打开首次引导页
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
                <FolderOpen size={13} strokeWidth={1.8} />
                浏览
              </button>
              <button
                type="button"
                class="btn btn-primary"
                disabled={saving}
                onClick={saveManualDir}
              >
                {saving && <Loader2 size={12} strokeWidth={2} class="kd-spin" />}
                <span>{saving ? '校验中' : '保存'}</span>
              </button>
            </div>

            {meta && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }} class="num">
                <span class="badge badge-muted mono">
                  日线 {meta.dailyRange[0]} ~ {meta.dailyRange[1]}
                </span>
                <span class="badge badge-muted mono">
                  分钟 {meta.minuteRange ? `${meta.minuteRange[0]} ~ ${meta.minuteRange[1]}` : '未配置'}
                </span>
                <span class="badge badge-muted">标的 {meta.symbolCount} 只</span>
              </div>
            )}

            {err && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px' }} class="text-up">
                <AlertCircle size={13} strokeWidth={1.8} />
                <span>{err}</span>
              </div>
            )}
            {okMsg && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px' }} class="text-down">
                <CheckCircle2 size={13} strokeWidth={1.8} />
                <span>{okMsg}</span>
              </div>
            )}
          </div>

          {/* Theme & Color */}
          <div class="kv-grid">
            <div class="kv-card" style={{ padding: '12px' }}>
              <div class="kv-label" style={{ marginBottom: '8px' }}>界面外观</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                <button
                  type="button"
                  class={`btn btn-sm ${settings.theme === 'dark' ? 'btn-active' : ''}`}
                  style={{ height: '30px' }}
                  onClick={() => void applyTheme('dark')}
                >
                  <Moon size={13} strokeWidth={1.8} />
                  深色看盘
                </button>
                <button
                  type="button"
                  class={`btn btn-sm ${settings.theme === 'light' ? 'btn-active' : ''}`}
                  style={{ height: '30px' }}
                  onClick={() => void applyTheme('light')}
                >
                  <Sun size={13} strokeWidth={1.8} />
                  浅色日间
                </button>
              </div>
            </div>

            <div class="kv-card" style={{ padding: '12px' }}>
              <div class="kv-label" style={{ marginBottom: '8px' }}>涨跌配色</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '30px' }}>
                <span class="badge badge-up">红涨</span>
                <span class="badge badge-down">绿跌</span>
                <span class="text-muted" style={{ fontSize: '11.5px' }}>A 股专业标准配色</span>
              </div>
            </div>
          </div>

          {/* Onboarding & Guide */}
          <div
            class="kv-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12.5px',
                  fontWeight: 650,
                  color: 'var(--text-bright)',
                }}
              >
                <Compass size={14} strokeWidth={1.8} class="text-muted" />
                新手引导与使用教程
              </div>
              <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                随时重播界面高亮导览，或翻看内置图文使用手册
              </div>
            </div>
            <div style={{ display: 'inline-flex', gap: '6px' }}>
              <button
                type="button"
                class="btn btn-sm"
                data-testid="settings-open-guide"
                onClick={() => {
                  onClose();
                  onOpenGuide();
                }}
              >
                <BookOpen size={12} strokeWidth={1.8} />
                打开教程
              </button>
              <button
                type="button"
                class="btn btn-sm btn-primary"
                data-testid="settings-replay-tour"
                onClick={() => {
                  onClose();
                  onReplayTour();
                }}
              >
                <Compass size={12} strokeWidth={1.8} />
                重新播放新手引导
              </button>
            </div>
          </div>

          {/* Keyboard Shortcuts */}
          <div class="kv-card" style={{ padding: '12px' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12.5px',
                fontWeight: 650,
                color: 'var(--text-bright)',
                marginBottom: '8px',
              }}
            >
              <Keyboard size={14} strokeWidth={1.8} class="text-muted" />
              键盘快捷键
            </div>
            <div class="shortcut-grid">
              {SHORTCUTS.map(([k, desc]) => (
                <div key={k} class="shortcut-row">
                  <span class="text-secondary">{desc}</span>
                  <kbd class="kbd">{k}</kbd>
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
