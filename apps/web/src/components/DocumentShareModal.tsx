import React, { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Link2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { DocumentItem, DocumentShareDetail } from '@pm-doc-hub/shared';
import { apiGet, apiPatch } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import { Modal } from './Modal';
import { OverflowTooltip } from './OverflowTooltip';
import { useToast } from './Toast';

interface DocumentShareModalProps {
  open: boolean;
  onClose: () => void;
  document: DocumentItem | null;
  onUpdated: () => void;
}

export function DocumentShareModal({
  open,
  onClose,
  document: doc,
  onUpdated,
}: DocumentShareModalProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [savingAction, setSavingAction] = useState<'save' | 'save-and-copy' | 'reset' | null>(null);
  const [share, setShare] = useState<DocumentShareDetail | null>(null);
  const saving = savingAction !== null;

  const [enabled, setEnabled] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [expiresAtLocal, setExpiresAtLocal] = useState('');

  useEffect(() => {
    if (!open || !doc) return;
    setLoading(true);
    apiGet<{ share: DocumentShareDetail }>(`/api/documents/${doc.id}/share`)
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
  }, [open, doc, toast]);

  if (!doc) return null;

  const fullUrl = share ? `${window.location.origin}${share.sharePath}` : '';

  const buildInviteText = (target: DocumentShareDetail) => {
    const url = `${window.location.origin}${target.sharePath}`;
    const lines = [
      `【文档分享】${doc.name}${doc.version ? ` (${doc.version})` : ''}`,
      `在线阅读：${url}`,
    ];
    if (target.sharePassword) lines.push(`访问密码：${target.sharePassword}`);
    if (target.shareExpiresAt) {
      lines.push(`有效期至：${new Date(target.shareExpiresAt).toLocaleString('zh-CN')}`);
    }
    return lines.join('\n');
  };

  const handleSave = async (
    extra: { resetCode?: boolean; clearPassword?: boolean; copyAfterSave?: boolean } = {},
  ) => {
    const action = extra.resetCode ? 'reset' : extra.copyAfterSave ? 'save-and-copy' : 'save';
    setSavingAction(action);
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

      const res = await apiPatch<{ share: DocumentShareDetail }>(
        `/api/documents/${doc.id}/share`,
        payload,
      );
      setShare(res.share);
      setEnabled(res.share.shareEnabled);
      setPassword(res.share.sharePassword || '');
      onUpdated();

      if (extra.copyAfterSave && res.share.shareEnabled) {
        const copied = await copyTextToClipboard(buildInviteText(res.share));
        if (copied) {
          toast.success('分享设置已保存，并已复制分享文案到剪贴板');
          onClose();
        } else {
          toast.info('分享设置已保存，请手动复制链接');
        }
        return;
      }

      toast.success(extra.resetCode ? '分享链接已重置，旧链接立即失效' : '分享设置已保存');
      if (!extra.resetCode) {
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingAction(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="文档外链分享" size="md">
      {loading ? (
        <div className="py-10 text-center text-[13px] text-[#9a948a]">正在加载分享配置...</div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-[12px] border border-[#e5e2da] bg-[#fcfbf9] p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <OverflowTooltip as="div" className="text-[13.5px] font-semibold text-[#1c1917] truncate">
                {doc.name}
              </OverflowTooltip>
              <div className="text-[12px] text-[#78716c] mt-0.5">
                开启后，获得链接的人无需登录即可在线预览与下载该文档
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-10 h-5.5 bg-[#d4d0c5] peer-checked:bg-[#0f766e] rounded-full transition-colors after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-[18px]" />
            </label>
          </div>

          {enabled && share && (
            <>
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#1c1917]">
                  <Link2 className="w-3.5 h-3.5 text-[#0f766e]" />
                  <span>分享链接</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={fullUrl}
                    className="input-paper flex-1 font-mono text-[12px] bg-[#faf9f6]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextToClipboard(fullUrl);
                      if (ok) toast.success('已复制分享链接');
                    }}
                    className="btn-paper shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>复制</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSave({ resetCode: true })}
                    title="重置链接（旧链接立即失效）"
                    className="btn-paper shrink-0 !px-2.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${savingAction === 'reset' ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#1c1917]">
                    <KeyRound className="w-3.5 h-3.5 text-[#78716c]" />
                    <span>访问密码（可选）</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="留空则免密访问"
                      maxLength={64}
                      className="input-paper w-full !pr-9"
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

                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#1c1917]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#78716c]" />
                    <span>有效期（可选）</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={expiresAtLocal}
                    onChange={(e) => setExpiresAtLocal(e.target.value)}
                    className="input-paper w-full"
                  />
                </div>
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#ece9e1]">
            <button type="button" onClick={onClose} className="btn-paper">
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave()}
              className="btn-paper"
            >
              {savingAction === 'save' ? '保存中...' : '保存设置'}
            </button>
            {enabled && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave({ copyAfterSave: true })}
                className="btn-primary"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{savingAction === 'save-and-copy' ? '保存中...' : '保存并复制文案'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
