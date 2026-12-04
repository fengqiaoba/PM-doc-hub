import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { UserSummary } from '@pm-doc-hub/shared';
import { apiPost } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AuthShell } from '../components/AuthShell';
import { useToast } from '../components/Toast';

export function RegisterPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const toast = useToast();

  const [inviteCode, setInviteCode] = useState(searchParams.get('code') || '');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiPost<{ user: UserSummary }>('/api/auth/register', {
        inviteCode: inviteCode.trim(),
        username: username.trim(),
        displayName: displayName.trim(),
        email: email.trim(),
        password,
      });
      setUser(res.user);
      toast.success('注册成功，已自动登录');
      navigate('/projects', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '注册失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="space-y-5">
        <div className="text-center">
          <h1 className="text-[20px] font-bold text-[#1c1917] tracking-[-0.02em]">邀请码注册</h1>
          <p className="text-[12.5px] text-[#9a948a] mt-1">填写邀请码与账号信息完成注册</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="register-invite" className="block text-[12.5px] font-medium text-[#1c1917]">
              <span className="text-[#c4320a] mr-1">*</span>注册邀请码
            </label>
            <input
              id="register-invite"
              name="inviteCode"
              type="text"
              required
              autoFocus={!inviteCode}
              autoComplete="off"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="例如：PM-XXXX-XXXX"
              className="input-paper w-full !h-[38px] font-mono"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="register-username" className="block text-[12.5px] font-medium text-[#1c1917]">
                <span className="text-[#c4320a] mr-1">*</span>登录账号
              </label>
              <input
                id="register-username"
                name="username"
                type="text"
                required
                autoFocus={Boolean(inviteCode)}
                autoComplete="username"
                minLength={3}
                maxLength={32}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="字母/数字/下划线"
                className="input-paper w-full !h-[38px]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="register-display-name" className="block text-[12.5px] font-medium text-[#1c1917]">
                <span className="text-[#c4320a] mr-1">*</span>姓名 / 昵称
              </label>
              <input
                id="register-display-name"
                name="displayName"
                type="text"
                required
                autoComplete="name"
                maxLength={64}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="例如：张明"
                className="input-paper w-full !h-[38px]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="register-email" className="block text-[12.5px] font-medium text-[#1c1917]">
              邮箱（选填）
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="input-paper w-full !h-[38px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="register-password" className="block text-[12.5px] font-medium text-[#1c1917]">
                <span className="text-[#c4320a] mr-1">*</span>设置密码
              </label>
              <input
                id="register-password"
                name="password"
                type="password"
                required
                autoComplete="new-password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 8 位"
                className="input-paper w-full !h-[38px]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="register-confirm-password" className="block text-[12.5px] font-medium text-[#1c1917]">
                <span className="text-[#c4320a] mr-1">*</span>确认密码
              </label>
              <input
                id="register-confirm-password"
                name="confirmPassword"
                type="password"
                required
                autoComplete="new-password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次输入"
                className="input-paper w-full !h-[38px]"
              />
            </div>
          </div>

          {error && (
            <div className="text-[12.5px] text-[#c4320a] bg-[#fee2e2]/70 border border-[#c4320a]/20 rounded-[9px] px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full !h-[40px] !text-[14px] mt-1"
          >
            {loading ? '正在提交注册...' : '完成注册并登录'}
          </button>
        </form>

        <div className="pt-3 border-t border-[#ece9e1] text-center text-[13px] text-[#57534e]">
          已有账号？
          <Link to="/login" className="text-[#0f766e] font-medium hover:underline ml-1">
            返回登录
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
