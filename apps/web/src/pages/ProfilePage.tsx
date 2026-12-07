import React, { useCallback, useEffect, useState } from 'react';
import { Copy, HardDrive, KeyRound, Plus, Terminal, Trash2, UserRound } from 'lucide-react';
import {
  ROLE_LABELS,
  formatBytes,
  formatDateTime,
  type SyncTokenItem,
  type UserSummary,
} from '@pm-doc-hub/shared';
import { apiDelete, apiGet, apiPatch, apiPost, withBasePath } from '../lib/api';
import { useAuth } from '../lib/auth';
import { purgeLegacyRememberedCredentials } from '../lib/remembered-credentials';
import { useToast } from '../components/Toast';

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const toast = useToast();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [tokens, setTokens] = useState<SyncTokenItem[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [creatingToken, setCreatingToken] = useState(false);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    try {
      const res = await apiGet<{ items: SyncTokenItem[] }>('/api/profile/sync-tokens');
      setTokens(res.items);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  if (!user) return null;

  const usagePercent = Math.min(
    100,
    Math.round((user.usedBytes / Math.max(1, user.quotaBytes)) * 100),
  );
  const serverOrigin = `${window.location.origin}${withBasePath('')}`;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiPatch<{ user: UserSummary }>('/api/profile', {
        displayName: displayName.trim(),
        email: email.trim(),
      });
      setUser(res.user);
      toast.success('个人资料已更新');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新失败');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPwd(true);
    try {
      await apiPost('/api/auth/change-password', { currentPassword, newPassword });
      purgeLegacyRememberedCredentials();
      setCurrentPassword('');
      setNewPassword('');
      toast.success('密码修改成功');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '修改密码失败');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenName.trim()) return;
    setCreatingToken(true);
    try {
      const res = await apiPost<{ token: string; item: SyncTokenItem }>(
        '/api/profile/sync-tokens',
        { name: tokenName.trim() },
      );
      setNewlyCreatedToken(res.token);
      setTokenName('');
      toast.success('同步令牌已创建，请立即复制保存');
      await loadTokens();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '创建同步令牌失败');
    } finally {
      setCreatingToken(false);
    }
  };

  const handleRevokeToken = async (id: string) => {
    if (!window.confirm('吊销后使用该令牌的 CLI 同步将立即失效，确定吊销吗？')) return;
    try {
      await apiDelete(`/api/profile/sync-tokens/${id}`);
      toast.success('同步令牌已吊销');
      await loadTokens();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '吊销失败');
    }
  };

  return (
    <div className="h-full min-h-0 overflow-y-auto pr-0.5 space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="paper-card p-5 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#ece9e1]">
            <span className="w-8 h-8 rounded-[10px] bg-[rgba(15,118,110,0.09)] text-[#0f766e] flex items-center justify-center">
              <UserRound className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-[14.5px] font-semibold text-[#1c1917]">个人资料</h2>
              <p className="text-[12px] text-[#9a948a]">
                @{user.username} · {ROLE_LABELS[user.role]}
                {user.departmentName ? ` · ${user.departmentName}` : ''}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-3.5">
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">姓名 / 昵称</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="input-paper w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">联系邮箱</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="input-paper w-full"
              />
            </div>
            <button type="submit" disabled={savingProfile} className="btn-primary">
              {savingProfile ? '保存中...' : '保存资料'}
            </button>
          </form>

          <div className="pt-3 border-t border-[#ece9e1] space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#57534e]">
                <HardDrive className="w-3.5 h-3.5 text-[#0f766e]" />
                个人存储配额
              </span>
              <span className="text-[#1c1917] font-semibold tabular-nums">
                {formatBytes(user.usedBytes)} / {formatBytes(user.quotaBytes)} ({usagePercent}%)
              </span>
            </div>
            <div className="h-[8px] bg-[#efede8] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(2, usagePercent)}%`,
                  background:
                    usagePercent >= 90
                      ? '#c4320a'
                      : 'linear-gradient(90deg, #0f766e 0%, #14b8a6 100%)',
                }}
              />
            </div>
          </div>
        </div>

        <div className="paper-card p-5 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#ece9e1]">
            <span className="w-8 h-8 rounded-[10px] bg-[#fef3c7] text-[#b45309] flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-[14.5px] font-semibold text-[#1c1917]">修改登录密码</h2>
              <p className="text-[12px] text-[#9a948a]">建议使用至少 8 位包含字母与数字的强密码</p>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3.5">
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">当前密码</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="input-paper w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">新密码</label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="至少 8 位字符"
                className="input-paper w-full"
              />
            </div>
            <button type="submit" disabled={savingPwd} className="btn-primary">
              {savingPwd ? '更新中...' : '更新密码'}
            </button>
          </form>
        </div>
      </div>

      <div className="paper-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#ece9e1]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-[10px] bg-[rgba(15,118,110,0.09)] text-[#0f766e] flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-[14.5px] font-semibold text-[#1c1917]">个人同步令牌与 pm-sync CLI</h2>
              <p className="text-[12px] text-[#9a948a]">
                数据库仅存储 SHA-256 哈希与前缀，供本地 pm-sync 自动同步原型与文档
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateToken} className="flex items-center gap-2">
            <input
              type="text"
              required
              maxLength={64}
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="令牌名称（如 MacBook）"
              className="input-paper w-48"
            />
            <button type="submit" disabled={creatingToken} className="btn-primary">
              <Plus className="w-4 h-4" />
              <span>生成令牌</span>
            </button>
          </form>
        </div>

        {newlyCreatedToken && (
          <div className="p-3.5 rounded-[12px] bg-[rgba(15,118,110,0.08)] border border-[#0f766e]/25 space-y-2">
            <div className="text-[12.5px] font-semibold text-[#134e4a]">
              新令牌已生成（仅展示这一次，请立即复制保存）：
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-1.5 bg-white border border-[#e5e2da] rounded-[8px] text-[12px] font-mono text-[#1c1917] select-all">
                {newlyCreatedToken}
              </code>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(newlyCreatedToken);
                  toast.success('已复制同步令牌');
                }}
                className="btn-primary !h-[32px]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>复制</span>
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-[10px] border border-[#e5e2da]">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[#57534e] bg-[#faf9f6] border-b border-[#e5e2da]">
                <th className="py-2.5 px-3.5 font-semibold">令牌名称</th>
                <th className="py-2.5 px-3 font-semibold">前缀</th>
                <th className="py-2.5 px-3 font-semibold">状态</th>
                <th className="py-2.5 px-3 font-semibold">最近使用</th>
                <th className="py-2.5 px-3 font-semibold">创建时间</th>
                <th className="py-2.5 px-3.5 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ece9e1]">
              {tokens.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#9a948a]">
                    尚未创建个人同步令牌
                  </td>
                </tr>
              ) : (
                tokens.map((t) => (
                  <tr key={t.id} className="hover:bg-[#faf9f6]">
                    <td className="py-2.5 px-3.5 font-medium text-[#1c1917]">{t.name}</td>
                    <td className="py-2.5 px-3 font-mono text-[#57534e]">{t.tokenPrefix}••••</td>
                    <td className="py-2.5 px-3">
                      <span className={`status-pill ${t.revokedAt ? '' : 'status-pill-teal'}`}>
                        {t.revokedAt ? '已吊销' : '有效'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#57534e]">{formatDateTime(t.lastUsedAt)}</td>
                    <td className="py-2.5 px-3 text-[#57534e]">{formatDateTime(t.createdAt)}</td>
                    <td className="py-2.5 px-3.5 text-right">
                      {!t.revokedAt && (
                        <button
                          type="button"
                          onClick={() => handleRevokeToken(t.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>吊销</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-[12px] bg-[#1c1917] text-[#fafaf9] p-4 text-[12px] font-mono space-y-1.5">
          <div className="text-[#9a948a] font-sans text-[11.5px] mb-1">
            pm-sync 多目标增量同步快速命令：
          </div>
          <div className="text-[#5eead4]">
            pm-sync target set default --url {serverOrigin} --token pmh_你的令牌
          </div>
          <div>pm-sync workspace set ./你的原型根目录 &amp;&amp; pm-sync push --all</div>
          <div className="text-[#a8a29e]">pm-sync status --all &nbsp;# 查看差异状态 · pm-sync watch --all 实时监听同步</div>
        </div>
      </div>
    </div>
  );
}
