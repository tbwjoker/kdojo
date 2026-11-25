import { useEffect, useState } from 'preact/hooks';
import {
  AlertCircle,
  BookOpen,
  Bot,
  CheckCircle2,
  Compass,
  Database,
  FolderOpen,
  KeyRound,
  Keyboard,
  Loader2,
  Moon,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-preact';
import { backend } from '../api/backend';
import type { MetaInfo, Settings, ThemeMode } from '../api/types';
import { ToggleSwitch } from './UiPrimitives';

interface SettingsModalProps {
  open: boolean;
  settings: Settings;
  meta: MetaInfo | null;
  coachHasKey: boolean;
  onCoachHasKeyChange: (hasKey: boolean) => void;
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
  coachHasKey,
  onCoachHasKeyChange,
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

  // AI Coach settings state (API key input is NEVER persisted and cleared immediately upon submit)
  const [coachEnabled, setCoachEnabled] = useState(Boolean(settings.coach?.enabled));
  const [coachBaseUrl, setCoachBaseUrl] = useState(
    settings.coach?.baseUrl ?? 'https://api.openai.com/v1'
  );
  const [coachModel, setCoachModel] = useState(settings.coach?.model ?? 'gpt-4o-mini');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [coachSaving, setCoachSaving] = useState(false);
  const [keySaving, setKeySaving] = useState(false);
  const [coachMsg, setCoachMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (open) {
      setDirInput(settings.dataDir ?? '');
      setErr(null);
      setOkMsg(null);
      setCoachEnabled(Boolean(settings.coach?.enabled));
      setCoachBaseUrl(settings.coach?.baseUrl ?? 'https://api.openai.com/v1');
      setCoachModel(settings.coach?.model ?? 'gpt-4o-mini');
      setApiKeyInput('');
      setCoachMsg(null);
      backend
        .coachHasKey()
        .then((has) => onCoachHasKeyChange(has))
        .catch(() => {});
    }
  }, [open, settings.dataDir, settings.coach?.enabled, settings.coach?.baseUrl, settings.coach?.model]);

  if (!open) return null;

  const saveCoachConfig = async (overrideEnabled?: boolean) => {
    const enabledVal = overrideEnabled ?? coachEnabled;
    setCoachSaving(true);
    setCoachMsg(null);
    try {
      const next = await backend.setSettings({
        coach: {
          enabled: enabledVal,
          baseUrl: coachBaseUrl.trim() || 'https://api.openai.com/v1',
          model: coachModel.trim() || 'gpt-4o-mini',
        },
      });
      onUpdateSettings(next);
      setCoachMsg({ kind: 'ok', text: 'AI 教练参数已保存' });
    } catch (e) {
      setCoachMsg({ kind: 'err', text: e instanceof Error ? e.message : '保存 AI 教练设置失败' });
    } finally {
      setCoachSaving(false);
    }
  };

  const submitApiKey = async () => {
    const rawKey = apiKeyInput.trim();
    // SECURITY: Clear input state immediately upon submission; never retain key in frontend
    setApiKeyInput('');
    if (!rawKey) {
      setCoachMsg({ kind: 'err', text: '请输入有效的 API Key' });
      return;
    }
    setKeySaving(true);
    setCoachMsg(null);
    try {
      await backend.coachSetKey(rawKey);
      const has = await backend.coachHasKey();
      onCoachHasKeyChange(has);
      setCoachMsg({
        kind: 'ok',
        text: has ? 'API Key 已安全保存至系统钥匙串（前端不留存）' : '已更新 API Key 状态',
      });
    } catch (e) {
      setCoachMsg({ kind: 'err', text: e instanceof Error ? e.message : '保存 API Key 失败' });
    } finally {
      setKeySaving(false);
    }
  };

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
                {meta.extras && (
                  <>
                    <span class={`badge ${meta.extras.themes ? 'badge-accent' : 'badge-muted'}`}>
                      题材 {meta.extras.themes ? `${meta.extras.themes.start} ~ ${meta.extras.themes.end}` : '未导入'}
                    </span>
                    <span class={`badge ${meta.extras.news ? 'badge-accent' : 'badge-muted'}`}>
                      新闻 {meta.extras.news ? `${meta.extras.news.days} 天` : '未导入'}
                    </span>
                    {meta.extras.error && <span class="text-warn">{meta.extras.error}</span>}
                  </>
                )}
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

          {/* AI Review Coach */}
          <div
            class="kv-card"
            style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px' }}
            data-testid="settings-coach-section"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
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
                  <Bot size={14} strokeWidth={1.8} class="text-accent" />
                  AI 复盘教练
                  {coachHasKey ? (
                    <span class="badge badge-down" data-testid="coach-key-status">
                      <ShieldCheck size={10} strokeWidth={2.2} />
                      已保存
                    </span>
                  ) : (
                    <span class="badge badge-muted" data-testid="coach-key-status">
                      未设置 Key
                    </span>
                  )}
                </div>
                <div class="text-muted" style={{ fontSize: '11px', marginTop: '2px' }}>
                  兼容 OpenAI Chat Completions 协议，逐条点评推理过程；API Key 仅存于 macOS 钥匙串
                </div>
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <span class="text-secondary" style={{ fontSize: '11.5px' }}>
                  {coachEnabled ? '已启用' : '未启用'}
                </span>
                <ToggleSwitch
                  checked={coachEnabled}
                  ariaLabel="启用 AI 复盘教练"
                  onChange={(next) => {
                    setCoachEnabled(next);
                    void saveCoachConfig(next);
                  }}
                />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr auto', gap: '6px', alignItems: 'end' }}>
              <div>
                <div class="kv-label" style={{ marginBottom: '4px' }}>Base URL</div>
                <input
                  type="text"
                  class="input mono"
                  style={{ width: '100%' }}
                  data-testid="coach-baseurl-input"
                  placeholder="https://api.openai.com/v1"
                  value={coachBaseUrl}
                  onInput={(e) => setCoachBaseUrl((e.target as HTMLInputElement).value)}
                />
              </div>
              <div>
                <div class="kv-label" style={{ marginBottom: '4px' }}>模型名称</div>
                <input
                  type="text"
                  class="input mono"
                  style={{ width: '100%' }}
                  data-testid="coach-model-input"
                  placeholder="gpt-4o-mini / deepseek-chat"
                  value={coachModel}
                  onInput={(e) => setCoachModel((e.target as HTMLInputElement).value)}
                />
              </div>
              <button
                type="button"
                class="btn btn-primary"
                data-testid="coach-save-config-btn"
                disabled={coachSaving}
                onClick={() => void saveCoachConfig()}
              >
                {coachSaving && <Loader2 size={12} strokeWidth={2} class="kd-spin" />}
                <span>保存配置</span>
              </button>
            </div>

            <div>
              <div class="kv-label" style={{ marginBottom: '4px' }}>
                API Key（提交后立即清空，前端任何地方不保存）
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <div class="input-icon-wrap" style={{ flex: 1 }}>
                  <KeyRound size={12} strokeWidth={1.8} class="input-ic" />
                  <input
                    type="password"
                    class="input mono"
                    style={{ width: '100%' }}
                    data-testid="coach-apikey-input"
                    autoComplete="off"
                    placeholder={coachHasKey ? '已保存（输入新 Key 可覆盖）' : 'sk-...'}
                    value={apiKeyInput}
                    onInput={(e) => setApiKeyInput((e.target as HTMLInputElement).value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void submitApiKey();
                      }
                    }}
                  />
                </div>
                <button
                  type="button"
                  class="btn"
                  data-testid="coach-save-key-btn"
                  disabled={keySaving || !apiKeyInput.trim()}
                  onClick={() => void submitApiKey()}
                >
                  {keySaving && <Loader2 size={12} strokeWidth={2} class="kd-spin" />}
                  <span>保存 Key</span>
                </button>
              </div>
            </div>

            {coachMsg && (
              <div
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px' }}
                class={coachMsg.kind === 'ok' ? 'text-down' : 'text-up'}
              >
                {coachMsg.kind === 'ok' ? (
                  <CheckCircle2 size={13} strokeWidth={1.8} />
                ) : (
                  <AlertCircle size={13} strokeWidth={1.8} />
                )}
                <span>{coachMsg.text}</span>
              </div>
            )}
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
