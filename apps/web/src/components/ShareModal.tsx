import React, { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Link2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { ProjectItem, ProjectShareDetail } from '@pm-doc-hub/shared';
import { apiGet, apiPatch } from '../lib/api';
import { Modal } from './Modal';
import { useToast } from './Toast';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectItem | null;
  onUpdated: () => void;
}

export function ShareModal({ open, onClose, project, onUpdated }: ShareModalProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [share, setShare] = useState<ProjectShareDetail | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [expiresAtLocal, setExpiresAtLocal] = useState('');

  useEffect(() => {
    if (!open || !project) return;
    setLoading(true);
    apiGet<{ share: ProjectShareDetail }>(`/api/projects/${project.id}/share`)
      .then((res) => {
        setShare(res.share);
        setEnabled(res.share.shareEnabled);
        setPassword(res.share.sharePassword || '');
        if (res.share.shareExpiresAt) {
          const d = new Date(res.share.shareExpiresAt);
          const pad = (n: number) => String(n).padStart(2, '0');
          setExpiresAtLocal(
            `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
          );
        } else {
          setExpiresAtLocal('');
        }
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : '加载分享配置失败'))
      .finally(() => setLoading(false));
  }, [open, project, toast]);

  if (!project) return null;

  const fullUrl = share ? `${window.location.origin}${share.sharePath}` : '';

  const handleSave = async (extra: { resetCode?: boolean; clearPassword?: boolean } = {}) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        shareEnabled: enabled,
        shareExpiresAt: expiresAtLocal ? new Date(expiresAtLocal).toISOString() : null,
      };
      if (extra.resetCode) payload.resetCode = true;
      if (extra.clearPassword) {
        payload.clearPassword = true;
      } else if (password.trim() !== (share?.sharePassword || '')) {
        payload.sharePassword = password.trim() || null;
      }

      const res = await apiPatch<{ share: ProjectShareDetail }>(
        `/api/projects/${project.id}/share`,
        payload,
      );
      setShare(res.share);
      setEnabled(res.share.shareEnabled);
      setPassword(res.share.sharePassword || '');
      toast.success(extra.resetCode ? '分享链接已重置，旧链接立即失效' : '分享设置已保存');
      onUpdated();
      if (!extra.resetCode) {
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInviteText = async () => {
    if (!share) return;
    const lines = [
      `【原型分享】${project.name}${project.prototypeVersion ? ` (${project.prototypeVersion})` : ''}`,
      `访问链接：${fullUrl}`,
    ];
    if (share.sharePassword) lines.push(`访问密码：${share.sharePassword}`);
    if (share.shareExpiresAt) {
      lines.push(`有效期至：${new Date(share.shareExpiresAt).toLocaleString('zh-CN')}`);
    }
    await navigator.clipboard.writeText(lines.join('\n'));
    toast.success('已复制完整分享文案到剪贴板');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="外部分享控制"
      subtitle={`项目：${project.name}`}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-paper">
            关闭
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => handleSave()}
            className="btn-primary"
          >
            {saving ? '保存中...' : '保存设置'}
          </button>
        </>
      }
    >
      {loading ? (
        <div className="py-10 text-center text-[13px] text-[#9a948a]">正在加载分享配置...</div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3.5 rounded-[12px] bg-[#fcfbf9] border border-[#e5e2da]">
            <div>
              <div className="text-[13.5px] font-semibold text-[#1c1917]">启用外部访问链接</div>
              <div className="text-[12px] text-[#9a948a] mt-0.5">
                开启后外部协作者可通过专属链接直接预览当前线上原型
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-10 h-6 bg-[#d4d0c5] peer-checked:bg-[#0f766e] rounded-full transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-4" />
            </label>
          </div>

          {enabled && (
            <>
              {share && (
                <div className="space-y-1.5">
                  <label className="block text-[12.5px] font-medium text-[#1c1917]">专属分享链接</label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center gap-2 px-3 h-[34px] rounded-[9px] bg-[#fcfbf9] border border-[#e5e2da] text-[12px] font-mono text-[#292524] truncate">
                      <Link2 className="w-3.5 h-3.5 text-[#9a948a] shrink-0" />
                      <span className="truncate">{fullUrl}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyInviteText}
                      className="btn-paper !text-[#0f766e] !border-[#0f766e]/30 !bg-[rgba(15,118,110,0.09)]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>复制文案</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        if (window.confirm('重置后原分享链接及已解锁访客凭证将立即失效，确定继续吗？')) {
                          void handleSave({ resetCode: true });
                        }
                      }}
                      className="btn-paper !px-2.5"
                      title="重置分享链接"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-[12.5px] font-medium text-[#1c1917]">
                    访问密码（留空免密）
                  </label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-[#9a948a] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="设置 4~32 位访问密码"
                      className="input-paper w-full !pl-8 !pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9a948a] hover:text-[#1c1917] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[12.5px] font-medium text-[#1c1917]">
                    截止有效期（留空永久）
                  </label>
                  <input
                    type="datetime-local"
                    value={expiresAtLocal}
                    onChange={(e) => setExpiresAtLocal(e.target.value)}
                    className="input-paper w-full"
                  />
                </div>
              </div>

              <div className="flex items-start gap-2 p-3 rounded-[10px] bg-[#fcfbf9] border border-[#e5e2da] text-[12px] text-[#57534e]">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#0f766e]" />
                <span>
                  访问密码采用 AES-256-GCM 加密存储；修改密码、重置链接或关闭分享时，系统会自动递增版本号使旧访客凭证立即失效。
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
