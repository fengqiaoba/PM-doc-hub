import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { AlertTriangle, Download, KeyRound, Lock } from 'lucide-react';
import {
  formatBytes,
  formatDateTime,
  type DocumentDetailResponse,
  type DocumentFileFormat,
} from '@pm-doc-hub/shared';
import { apiGet, apiPost, withBasePath } from '../lib/api';
import { DocumentFormatBadge } from '../components/DocumentFormatBadge';
import { OfficeDocumentPreview } from '../components/OfficeDocumentPreview';
import logoImg from '../assets/logo.jpg';

interface DocShareInfo {
  status: 'active' | 'disabled' | 'expired';
  documentName?: string;
  version?: string;
  format?: DocumentFileFormat;
  requiresPassword: boolean;
  unlocked: boolean;
  shareExpiresAt: string | null;
}

export function DocumentSharePage() {
  const { shareCode } = useParams<{ shareCode: string }>();
  const [info, setInfo] = useState<DocShareInfo | null>(null);
  const [detail, setDetail] = useState<DocumentDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [verifying, setVerifying] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!shareCode) return;
    try {
      const d = await apiGet<DocumentDetailResponse>(`/api/doc-share/${shareCode}/detail`);
      setDetail(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载文档失败');
    }
  }, [shareCode]);

  useEffect(() => {
    if (!shareCode) return;
    apiGet<DocShareInfo>(`/api/doc-share/${shareCode}/info`)
      .then((res) => {
        setInfo(res);
        if (res.status === 'active' && res.unlocked) {
          void loadDetail();
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : '分享链接不存在或已失效');
      });
  }, [shareCode, loadDetail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareCode) return;
    setVerifying(true);
    setError(null);
    try {
      await apiPost(`/api/doc-share/${shareCode}/verify`, { password });
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : '密码校验失败');
    } finally {
      setVerifying(false);
    }
  };

  // Unlocked full document reader
  if (detail) {
    return (
      <div className="h-dvh w-full flex flex-col bg-[#f5f4f0] overflow-hidden">
        <header className="h-[52px] shrink-0 px-4 sm:px-6 bg-white border-b border-[#e5e2da] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={logoImg}
              alt="文档托管中心"
              className="w-7 h-7 rounded-full object-cover ring-1 ring-[#e5e2da] shrink-0"
            />
            <span className="font-semibold text-[14.5px] text-[#1c1917] truncate">
              {detail.document.name}
            </span>
            <DocumentFormatBadge format={detail.activeFormat} />
            <span className="hidden sm:inline text-[12px] text-[#9a948a] tabular-nums">
              {detail.activeVersion} · {formatBytes(detail.activeSizeBytes)}
            </span>
          </div>

          <a
            href={withBasePath(detail.downloadUrl)}
            className="btn-primary !h-[32px] !px-3 !text-[12.5px] shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载原文件</span>
          </a>
        </header>

        <main className="flex-1 min-h-0 p-2 sm:p-3">
          <div className="h-full rounded-[14px] border border-[#e5e2da] bg-white overflow-hidden">
            <OfficeDocumentPreview
              format={detail.activeFormat}
              fileName={detail.activeFileName}
              textContent={detail.textContent}
              rawFileUrl={withBasePath(detail.rawFileUrl)}
              pdfPreviewUrl={detail.pdfPreviewUrl ? withBasePath(detail.pdfPreviewUrl) : null}
              downloadUrl={withBasePath(detail.downloadUrl)}
            />
          </div>
        </main>
      </div>
    );
  }

  // Gate / Loading / Status screen
  return (
    <div className="min-h-dvh flex items-center justify-center bg-[#f5f4f0] px-4">
      <div className="w-full max-w-[430px] bg-white rounded-[20px] border border-[#e5e2da] shadow-[0_20px_44px_-18px_rgba(28,25,23,0.14)] p-7">
        <div className="flex items-center gap-3 pb-4 border-b border-[#ece9e1]">
          <img
            src={logoImg}
            alt="文档托管中心"
            className="w-9 h-9 rounded-full object-cover ring-1 ring-[#e5e2da] shrink-0"
          />
          <div className="min-w-0">
            <div className="text-[14px] font-bold text-[#1c1917]">文档托管中心 · 文档分享</div>
            <div className="text-[12px] text-[#9a948a] truncate">
              {info?.documentName || '文档访问验证'}
            </div>
          </div>
        </div>

        {!info && !error && (
          <div className="py-10 text-center text-[13.5px] text-[#9a948a]">
            正在检查文档分享状态...
          </div>
        )}

        {!info && error && (
          <div className="py-8 text-center space-y-2">
            <AlertTriangle className="w-9 h-9 text-[#b45309] mx-auto" />
            <div className="text-[14px] font-semibold text-[#1c1917]">{error}</div>
            <p className="text-[12.5px] text-[#9a948a]">请向分享者确认最新的文档访问链接。</p>
          </div>
        )}

        {info && info.status !== 'active' && (
          <div className="py-8 text-center space-y-2">
            <AlertTriangle className="w-9 h-9 text-[#b45309] mx-auto" />
            <div className="text-[14px] font-semibold text-[#1c1917]">
              {info.status === 'disabled' ? '该文档分享已被关闭' : '该文档分享链接已过期'}
            </div>
            {info.shareExpiresAt && (
              <p className="text-[12.5px] text-[#9a948a]">
                截止时间：{formatDateTime(info.shareExpiresAt)}
              </p>
            )}
          </div>
        )}

        {info && info.status === 'active' && info.requiresPassword && (
          <form onSubmit={handleSubmit} className="pt-5 space-y-4">
            <div className="flex items-center gap-2.5 text-[12.5px] text-[#57534e] bg-[#fcfbf9] p-3 rounded-[10px] border border-[#e5e2da]">
              <Lock className="w-4 h-4 text-[#0f766e] shrink-0" />
              <span>
                文档「<strong className="text-[#1c1917]">{info.documentName}</strong>
                」已启用密码保护，请输入访问密码在线预览。
              </span>
            </div>

            {error && (
              <div className="text-[12.5px] text-[#c4320a] bg-[#fee2e2]/70 border border-[#c4320a]/20 rounded-[9px] px-3 py-2">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">访问密码</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#9a948a] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入分享者提供的访问密码"
                  className="input-paper w-full !h-[38px] !pl-9"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={verifying}
              className="btn-primary w-full !h-[38px] !text-[14px]"
            >
              {verifying ? '正在验证...' : '验证并阅读文档'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
