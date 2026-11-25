import { useState } from 'preact/hooks';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  EyeOff,
  FolderOpen,
  Loader2,
  Rewind,
  ShieldCheck,
} from 'lucide-preact';
import logoSvg from '../assets/logo.svg';
import { backend } from '../api/backend';
import type { MetaInfo, Settings } from '../api/types';
import { TopProgressBar } from './UiPrimitives';

interface FirstRunWizardProps {
  onCompleted: (settings: Settings, meta: MetaInfo) => void;
  canCancel?: boolean;
  onCancel?: () => void;
}

export function FirstRunWizard({
  onCompleted,
  canCancel = false,
  onCancel,
}: FirstRunWizardProps) {
  const isMock = backend.isMockMode();
  const [pathInput, setPathInput] = useState(isMock ? '/mock/kdojo-store' : '');
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validateAndEnter = async (targetDir: string) => {
    const dir = targetDir.trim();
    if (!dir) {
      setError('请先选择本地行情数据仓库目录（store）');
      return;
    }
    setValidating(true);
    setError(null);
    try {
      const nextSettings = await backend.setSettings({ dataDir: dir });
      const meta = await backend.getMeta();
      onCompleted(nextSettings, meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : '数据目录校验失败，请确认目录结构完整');
    } finally {
      setValidating(false);
    }
  };

  const handleBrowse = async () => {
    setError(null);
    try {
      const picked = await backend.pickDataDirectory();
      if (picked) {
        setPathInput(picked);
        await validateAndEnter(picked);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '打开系统目录选择器失败');
    }
  };

  return (
    <div class="wizard-screen">
      <div class="wizard-drag-strip" data-tauri-drag-region />
      <div class="wizard-grid-bg" aria-hidden="true" />

      <div class="wizard-stage">
        {/* Brand Identity */}
        <div class="wizard-logo-frame">
          <img src={logoSvg} alt="KDojo" draggable={false} />
        </div>

        <div>
          <h1 class="wizard-brand-title">KDojo</h1>
          <p class="wizard-tagline">面向 A 股短线交易者的专业复盘与盘感训练桌面端</p>
        </div>

        <div class="wizard-features">
          <span class="wizard-feature-pill">
            <Rewind size={12} strokeWidth={1.8} class="text-warn" />
            多周期 K 线回放
          </span>
          <span class="wizard-feature-pill">
            <Activity size={12} strokeWidth={1.8} class="text-up" />
            市场情绪周期
          </span>
          <span class="wizard-feature-pill">
            <EyeOff size={12} strokeWidth={1.8} class="text-accent" />
            无泄密盲测训练
          </span>
        </div>

        {/* Interactive Store Selector Card */}
        <div class="wizard-action-box">
          <TopProgressBar active={validating} />

          <button
            type="button"
            class="wizard-drop-btn"
            disabled={validating}
            onClick={() => void handleBrowse()}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
              <FolderOpen size={18} strokeWidth={1.8} />
              <span>{validating ? '正在校验数据目录...' : '选择本地数据目录 (store)'}</span>
            </span>
            {validating ? (
              <Loader2 size={16} strokeWidth={2} class="kd-spin" />
            ) : (
              <ArrowRight size={16} strokeWidth={2} />
            )}
          </button>

          <div class="wizard-path-bar">
            <input
              type="text"
              class="input mono"
              style={{ flex: 1, height: '32px', fontSize: '11.5px' }}
              placeholder={isMock ? '/mock/kdojo-store' : '或直接粘贴本地 store 路径后回车...'}
              value={pathInput}
              onInput={(e) => setPathInput((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void validateAndEnter(pathInput);
              }}
            />
            <button
              type="button"
              class="btn"
              style={{ height: '32px' }}
              disabled={validating || !pathInput.trim()}
              onClick={() => void validateAndEnter(pathInput)}
            >
              进入
            </button>
          </div>

          <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.55 }}>
            需包含由数据构建器生成的 Parquet 仓库（
            <span class="mono">daily/</span> · <span class="mono">sentiment.parquet</span> ·{' '}
            <span class="mono">minute/</span> · <span class="mono">names.parquet</span>）
          </div>

          {error && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--up-soft)',
                border: '1px solid var(--up-border)',
                color: 'var(--up-text)',
                fontSize: '12px',
              }}
            >
              <AlertCircle size={14} strokeWidth={1.8} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div class="wizard-footnote">
          <ShieldCheck size={13} strokeWidth={1.7} />
          <span>只读访问本地数据仓库，自选、画线与判断日志均独立存储</span>
        </div>

        {canCancel && onCancel && (
          <button type="button" class="btn btn-ghost btn-sm" onClick={onCancel}>
            <ArrowLeft size={13} strokeWidth={1.8} />
            返回主界面
          </button>
        )}
      </div>
    </div>
  );
}
