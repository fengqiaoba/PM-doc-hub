import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Eye, EyeOff, LogIn, RefreshCw } from 'lucide-react';
import type { UserSummary } from '@pm-doc-hub/shared';
import { apiGet, apiPost } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  clearRememberedCredentials,
  loadRememberedCredentials,
  saveRememberedCredentials,
} from '../lib/remembered-credentials';
import { AuthShell } from '../components/AuthShell';
import { useToast } from '../components/Toast';

export function LoginPage() {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const toast = useToast();

  const [initialCredentials] = useState(() => loadRememberedCredentials());
  const [username, setUsername] = useState(initialCredentials.username);
  const [password, setPassword] = useState(initialCredentials.password);
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(initialCredentials.remembered);
  const [captchaCode, setCaptchaCode] = useState('');
  const [captchaSvg, setCaptchaSvg] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const loadCaptcha = useCallback(async () => {
    try {
      const res = await apiGet<{ svg: string; token: string }>('/api/auth/captcha');
      setCaptchaSvg(res.svg);
      setCaptchaToken(res.token);
      setCaptchaCode('');
    } catch {
      setError('获取验证码失败，请确认服务已启动');
    }
  }, []);

  useEffect(() => {
    void loadCaptcha();
  }, [loadCaptcha]);

  const handleRememberChange = (checked: boolean) => {
    setRemember(checked);
    if (!checked) {
      clearRememberedCredentials();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const trimmedUsername = username.trim();
      const res = await apiPost<{ user: UserSummary }>('/api/auth/login', {
        username: trimmedUsername,
        password,
        captchaCode: captchaCode.trim(),
        captchaToken,
      });
      if (remember) {
        saveRememberedCredentials(trimmedUsername, password);
      } else {
        clearRememberedCredentials();
      }
      setUser(res.user);
      toast.success(`欢迎回来，${res.user.displayName}`);
      if (res.user.mustChangePassword) {
        navigate('/change-password', { replace: true });
      } else {
        navigate('/projects', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
      void loadCaptcha();
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="space-y-5">
        <div className="text-center">
          <h1 className="text-[20px] font-bold text-[#1c1917] tracking-[-0.02em]">账号登录</h1>
          <p className="text-[12.5px] text-[#9a948a] mt-1">请输入账号和密码进入工作台</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-username" className="block text-[13px] font-medium text-[#1c1917]">
              <span className="text-[#c4320a] mr-1">*</span>账号
            </label>
            <input
              id="login-username"
              name="username"
              type="text"
              required
              autoFocus={!initialCredentials.username}
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="请输入账号"
              className="input-paper w-full !h-[38px]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-[13px] font-medium text-[#1c1917]">
              <span className="text-[#c4320a] mr-1">*</span>密码
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoFocus={Boolean(initialCredentials.username && !initialCredentials.password)}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入密码"
                className="input-paper w-full !h-[38px] !pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-[7px] flex items-center justify-center text-[#9a948a] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] cursor-pointer"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-captcha" className="block text-[13px] font-medium text-[#1c1917]">
              <span className="text-[#c4320a] mr-1">*</span>验证码
            </label>
            <div className="flex items-center gap-2.5">
              <input
                id="login-captcha"
                name="captcha"
                type="text"
                required
                autoFocus={Boolean(initialCredentials.username && initialCredentials.password)}
                autoComplete="off"
                maxLength={8}
                value={captchaCode}
                onChange={(e) => setCaptchaCode(e.target.value)}
                placeholder="输入右侧 4 位字符"
                className="input-paper flex-1 !h-[42px] uppercase tracking-wider"
              />
              <button
                type="button"
                onClick={loadCaptcha}
                title="点击刷新验证码"
                className="relative h-[42px] w-[128px] rounded-[9px] border border-[#e5e2da] overflow-hidden bg-[#faf9f6] shrink-0 hover:border-[#0f766e] transition-colors cursor-pointer group"
              >
                {captchaSvg ? (
                  <span
                    className="block w-full h-full"
                    dangerouslySetInnerHTML={{ __html: captchaSvg }}
                  />
                ) : (
                  <span className="text-[12px] text-[#9a948a]">加载中</span>
                )}
                <span className="absolute right-1 bottom-1 p-0.5 rounded bg-white/85 text-[#57534e] opacity-0 group-hover:opacity-100">
                  <RefreshCw className="w-3 h-3" />
                </span>
              </button>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-[13px] text-[#57534e] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => handleRememberChange(e.target.checked)}
              className="accent-[#0f766e] rounded"
            />
            <span>在此设备上记住账号和密码</span>
          </label>

          {error && (
            <div className="text-[12.5px] text-[#c4320a] bg-[#fee2e2]/70 border border-[#c4320a]/20 rounded-[9px] px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full !h-[40px] !text-[14px]"
          >
            <LogIn className="w-4 h-4" />
            <span>{loading ? '正在登录...' : '登录'}</span>
          </button>
        </form>

        <div className="pt-3 border-t border-[#ece9e1] text-center text-[13px] text-[#57534e]">
          还没有账号？
          <Link to="/register" className="text-[#0f766e] font-medium hover:underline ml-1">
            使用邀请码注册
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
