import { useState } from 'preact/hooks';
import { backend } from '../api/backend';
import type { MetaInfo, Settings } from '../api/types';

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
  const [pathInput, setPathInput] = useState(isMock ? '/mock/fupan-store' : '');
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validateAndEnter = async (targetDir: string) => {
    const dir = targetDir.trim();
    if (!dir) {
      setError('请先选择或输入数据仓库目录 (store)');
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
      <div class="wizard-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span class="brand-logo" style={{ width: '32px', height: '32px', fontSize: '16px' }}>
            复
          </span>
          <div>
            <h2 style={{ margin: 0, fontSize: '18px', color: 'var(--text-bright)' }}>
              欢迎使用 复盘 Fupan
            </h2>
            <div class="text-muted" style={{ fontSize: '12px' }}>
              A 股专业看盘、情绪周期与盲测盘感训练桌面端
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            padding: '12px 14px',
            fontSize: '12px',
            color: 'var(--text-secondary)',
            lineHeight: 1.6,
          }}
        >
          <div style={{ fontWeight: 600, color: 'var(--text-bright)', marginBottom: '4px' }}>
            第一步：选择本地行情数据仓库（store 目录）
          </div>
          目录需包含由 builder 构建的 Parquet 数据文件：
          <div class="mono" style={{ marginTop: '6px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
            daily/&lt;YYYY&gt;.parquet · daily_flags/ · sentiment.parquet · minute/ · names.parquet · factors.parquet
          </div>
          <div style={{ marginTop: '6px', fontSize: '11.5px' }}>
            自选、画线与判断日志均单独存放在应用本地数据库，绝不修改您的 store 目录。
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label class="kv-label" style={{ fontSize: '12px' }}>
            数据目录路径
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              class="input mono"
              style={{ flex: 1, height: '34px' }}
              placeholder={isMock ? '/mock/fupan-store' : '点击右侧选择本地 store 文件夹...'}
              value={pathInput}
              onInput={(e) => setPathInput((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void validateAndEnter(pathInput);
              }}
            />
            <button
              type="button"
              class="btn"
              style={{ height: '34px' }}
              disabled={validating}
              onClick={() => void handleBrowse()}
            >
              选择目录...
            </button>
          </div>
        </div>

        {error && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '5px',
              background: 'var(--up-soft)',
              border: '1px solid var(--up)',
              color: 'var(--up-bright)',
              fontSize: '12px',
            }}
          >
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
          {canCancel && onCancel && (
            <button type="button" class="btn" onClick={onCancel}>
              返回主界面
            </button>
          )}
          <button
            type="button"
            class="btn btn-primary"
            style={{ height: '34px', padding: '0 18px' }}
            disabled={validating}
            onClick={() => void validateAndEnter(pathInput)}
          >
            {validating ? '正在校验目录...' : '校验并进入看盘'}
          </button>
        </div>
      </div>
    </div>
  );
}
