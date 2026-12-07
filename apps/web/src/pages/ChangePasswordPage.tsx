import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { KeyRound, ShieldAlert } from 'lucide-react';
import type { UserSummary } from '@pm-doc-hub/shared';
import { apiPost } from '../lib/api';
import { useAuth } from '../lib/auth';
import { purgeLegacyRememberedCredentials } from '../lib/remembered-credentials';
import { AuthShell } from '../components/AuthShell';
import { useToast } from '../components/Toast';

export function ChangePasswordPage() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiPost<{ user: UserSummary }>('/api/auth/change-password', {
        currentPassword,
        newPassword,
      });
      purgeLegacyRememberedCredentials();
      setUser(res.user);
      toast.success('密码修改成功，正在进入工作台');
      navigate('/projects', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '修改密码失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[12px] bg-[#fef3c7] text-[#b45309] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-[18px] font-bold text-[#1c1917]">请先修改初始/临时密码</h2>
            <p className="text-[12.5px] text-[#57534e] mt-0.5">
              账号 <strong className="text-[#1c1917]">@{user?.username}</strong> 需设置新密码后继续使用
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label className="block text-[12.5px] font-medium text-[#1c1917]">当前临时密码</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input-paper w-full !h-[38px]"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[12.5px] font-medium text-[#1c1917]">新密码（至少 8 位）</label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input-paper w-full !h-[38px]"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[12.5px] font-medium text-[#1c1917]">确认新密码</label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input-paper w-full !h-[38px]"
            />
          </div>
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
              className="text-[12.5px] text-[#57534e] hover:text-[#1c1917] cursor-pointer"
            >
              退出并切换账号
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              <KeyRound className="w-4 h-4" />
              <span>{submitting ? '提交中...' : '确认修改'}</span>
            </button>
          </div>
        </form>
      </div>
    </AuthShell>
  );
}
