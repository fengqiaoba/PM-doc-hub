import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { AlertTriangle, KeyRound, Lock } from 'lucide-react';
import { formatDateTime } from '@pm-doc-hub/shared';
import { apiGet, apiPost } from '../lib/api';
import logoImg from '../assets/logo.jpg';

interface ShareInfo {
  status: 'active' | 'disabled' | 'expired';
  projectName?: string;
  prototypeVersion?: string;
  requiresPassword: boolean;
  unlocked: boolean;
  shareExpiresAt: string | null;
  shareUrl?: string;
}

export function ShareGatePage() {
  const { shareCode } = useParams<{ shareCode: string }>();
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (!shareCode) return;
    apiGet<ShareInfo>(`/api/share/${shareCode}/info`)
      .then((res) => {
        setInfo(res);
        if (res.status === 'active' && res.unlocked && res.shareUrl) {
          window.location.replace(res.shareUrl);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : '分享链接不存在或已失效');
      });
  }, [shareCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareCode) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await apiPost<{ ok: boolean; redirectUrl: string }>(
        `/api/share/${shareCode}/verify`,
        { password },
      );
      window.location.replace(res.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : '密码校验失败');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-[#f5f4f0] px-4">
      <div className="w-full max-w-[430px] bg-white rounded-[20px] border border-[#e5e2da] shadow-[0_20px_44px_-18px_rgba(28,25,23,0.14)] p-7">
        <div className="flex items-center gap-3 pb-4 border-b border-[#ece9e1]">
          <img
            src={logoImg}
            alt="文档托管中心"
            className="w-9 h-9 rounded-full object-cover ring-1 ring-[#e5e2da] shrink-0"
          />
          <div>
            <div className="text-[14px] font-bold text-[#1c1917]">文档托管中心 · 外部分享</div>
            <div className="text-[12px] text-[#9a948a]">{info?.projectName || '原型访问验证'}</div>
          </div>
        </div>

        {!info && !error && (
          <div className="py-10 text-center text-[13.5px] text-[#9a948a]">正在检查分享链接状态...</div>
        )}

        {!info && error && (
          <div className="py-8 text-center space-y-2">
            <AlertTriangle className="w-9 h-9 text-[#b45309] mx-auto" />
            <div className="text-[14px] font-semibold text-[#1c1917]">{error}</div>
            <p className="text-[12.5px] text-[#9a948a]">请向分享者确认最新的原型访问链接。</p>
          </div>
        )}

        {info && info.status !== 'active' && (
          <div className="py-8 text-center space-y-2">
            <AlertTriangle className="w-9 h-9 text-[#b45309] mx-auto" />
            <div className="text-[14px] font-semibold text-[#1c1917]">
              {info.status === 'disabled' ? '该原型分享已被关闭' : '该原型分享链接已过期'}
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
                项目「<strong className="text-[#1c1917]">{info.projectName}</strong>」已启用密码保护，请输入访问密码查看原型。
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
              {verifying ? '正在验证...' : '验证并打开原型'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
