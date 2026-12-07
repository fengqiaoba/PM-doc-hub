import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Search, Trash2, UserCheck, UserX } from 'lucide-react';
import {
  ROLE_LABELS,
  formatBytes,
  formatDateTime,
  type DepartmentItem,
  type UserRole,
  type UserSummary,
} from '@pm-doc-hub/shared';
import { apiDelete, apiGet, apiPatch, apiPost } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { DepartmentTree } from '../../components/DepartmentTree';
import { Modal } from '../../components/Modal';
import { OverflowTooltip } from '../../components/OverflowTooltip';
import { useToast } from '../../components/Toast';

export function AdminOrganizationPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const isSuperAdmin = currentUser?.role === 'super_admin';

  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [unassignedUsers, setUnassignedUsers] = useState(0);
  const [usersList, setUsersList] = useState<UserSummary[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [deptModal, setDeptModal] = useState<{
    open: boolean;
    mode: 'create' | 'rename';
    parentId: string | null;
    targetId?: string;
    name: string;
  }>({ open: false, mode: 'create', parentId: null, name: '' });

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserSummary | null>(null);
  const [uUsername, setUUsername] = useState('');
  const [uDisplayName, setUDisplayName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uRole, setURole] = useState<UserRole>('member');
  const [uDeptId, setUDeptId] = useState('');
  const [uManagedDeptIds, setUManagedDeptIds] = useState<string[]>([]);
  const [uQuotaMb, setUQuotaMb] = useState(500);
  const [uMustChangePwd, setUMustChangePwd] = useState(true);

  const [resetPwdUser, setResetPwdUser] = useState<UserSummary | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [deletingUser, setDeletingUser] = useState<UserSummary | null>(null);
  const [deletingSubmitting, setDeletingSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (selectedDeptId !== 'all') qs.set('departmentId', selectedDeptId);
      if (search.trim()) qs.set('search', search.trim());

      const [deptRes, userRes] = await Promise.all([
        apiGet<{
          items: DepartmentItem[];
          totalUsers?: number;
          unassignedUsers?: number;
        }>('/api/admin/departments'),
        apiGet<{ items: UserSummary[] }>(`/api/admin/users?${qs.toString()}`),
      ]);
      setDepartments(deptRes.items);
      setTotalUsers(deptRes.totalUsers ?? userRes.items.length);
      setUnassignedUsers(deptRes.unassignedUsers ?? 0);
      setUsersList(userRes.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载组织数据失败');
    } finally {
      setLoading(false);
    }
  }, [selectedDeptId, search, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptModal.name.trim()) return;
    try {
      if (deptModal.mode === 'create') {
        await apiPost('/api/admin/departments', {
          name: deptModal.name.trim(),
          parentId: deptModal.parentId,
        });
        toast.success('部门已创建');
      } else if (deptModal.targetId) {
        await apiPatch(`/api/admin/departments/${deptModal.targetId}`, {
          name: deptModal.name.trim(),
        });
        toast.success('部门已重命名');
      }
      setDeptModal({ open: false, mode: 'create', parentId: null, name: '' });
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setUUsername('');
    setUDisplayName('');
    setUEmail('');
    setUPassword('Temp@123456');
    setURole('member');
    setUDeptId(
      selectedDeptId === 'unassigned'
        ? ''
        : selectedDeptId !== 'all'
          ? selectedDeptId
          : departments[0]?.id || '',
    );
    setUManagedDeptIds([]);
    setUQuotaMb(500);
    setUMustChangePwd(true);
    setUserModalOpen(true);
  };

  const openEditUser = (u: UserSummary) => {
    setEditingUser(u);
    setUUsername(u.username);
    setUDisplayName(u.displayName);
    setUEmail(u.email || '');
    setURole(u.role);
    setUDeptId(u.departmentId || '');
    setUManagedDeptIds(u.managedDepartmentIds);
    setUQuotaMb(Math.round(u.quotaBytes / (1024 * 1024)));
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingUser) {
        await apiPatch(`/api/admin/users/${editingUser.id}`, {
          displayName: uDisplayName.trim(),
          email: uEmail.trim(),
          role: uRole,
          departmentId: uDeptId || null,
          managedDepartmentIds: uRole === 'dept_admin' ? uManagedDeptIds : [],
          quotaMb: uQuotaMb,
        });
        toast.success('用户信息已更新');
      } else {
        await apiPost('/api/admin/users', {
          username: uUsername.trim(),
          displayName: uDisplayName.trim(),
          email: uEmail.trim(),
          password: uPassword,
          role: uRole,
          departmentId: uDeptId || null,
          managedDepartmentIds: uRole === 'dept_admin' ? uManagedDeptIds : [],
          quotaMb: uQuotaMb,
          mustChangePassword: uMustChangePwd,
        });
        toast.success('成员账号已创建');
      }
      setUserModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    }
  };

  const activeTitle =
    selectedDeptId === 'all'
      ? '部门人员'
      : selectedDeptId === 'unassigned'
        ? '未分配部门'
        : departments.find((d) => d.id === selectedDeptId)?.name ?? '部门人员';

  return (
    <section className="h-full min-h-0 paper-card grid grid-cols-1 md:grid-cols-[232px_minmax(0,1fr)] overflow-hidden">
      <aside className="hidden md:flex flex-col min-h-0 border-r border-[#ece9e1]">
        <DepartmentTree
          departments={departments}
          selectedId={selectedDeptId}
          onSelect={setSelectedDeptId}
          countMode="users"
          totalCount={totalUsers}
          unassignedCount={unassignedUsers}
          unassignedLabel="未分配部门"
          editable={isSuperAdmin}
          onCreate={(parentId) => setDeptModal({ open: true, mode: 'create', parentId, name: '' })}
          onRename={(dept) =>
            setDeptModal({
              open: true,
              mode: 'rename',
              parentId: dept.parentId,
              targetId: dept.id,
              name: dept.name,
            })
          }
          onReorder={async (id, direction) => {
            await apiPost(`/api/admin/departments/${id}/reorder`, { direction });
            await loadData();
          }}
          onDelete={async (dept) => {
            if (!window.confirm(`确定删除部门「${dept.name}」吗？`)) return;
            await apiDelete(`/api/admin/departments/${dept.id}`);
            toast.success('部门已删除');
            if (selectedDeptId === dept.id) setSelectedDeptId('all');
            await loadData();
          }}
        />
      </aside>

      <div className="flex flex-col min-w-0 min-h-0 bg-white">
        <header className="min-h-[56px] shrink-0 px-5 border-b border-[#ece9e1] flex flex-wrap items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <OverflowTooltip as="h1" className="text-[16px] font-semibold text-[#1c1917] truncate">
              {activeTitle}
            </OverflowTooltip>
            <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-2 rounded-full bg-[#efede8] text-[#57534e] text-[12px] font-medium tabular-nums shrink-0">
              {usersList.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9a948a] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索账号或姓名"
                className="input-paper w-48 !pl-8"
              />
            </div>
            {isSuperAdmin && (
              <button type="button" onClick={openCreateUser} className="btn-primary">
                <Plus className="w-4 h-4" />
                <span>新建成员</span>
              </button>
            )}
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-5">
          <div className="overflow-x-auto rounded-[12px] border border-[#e5e2da]">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[#57534e] bg-[#faf9f6] border-b border-[#e5e2da] text-[12px]">
                  <th className="py-2.5 px-4 font-semibold">成员</th>
                  <th className="py-2.5 px-3 font-semibold">角色</th>
                  <th className="py-2.5 px-3 font-semibold">所属部门</th>
                  <th className="py-2.5 px-3 font-semibold">存储使用 / 配额</th>
                  <th className="py-2.5 px-3 font-semibold">状态</th>
                  <th className="py-2.5 px-3 font-semibold">最近登录</th>
                  {isSuperAdmin && <th className="py-2.5 px-4 text-right font-semibold">操作</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ece9e1]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-[#9a948a]">
                      正在加载人员列表...
                    </td>
                  </tr>
                ) : usersList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-[#9a948a]">
                      暂无匹配成员
                    </td>
                  </tr>
                ) : (
                  usersList.map((u) => (
                    <tr key={u.id} className="hover:bg-[#faf9f6]">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-[#1c1917]">{u.displayName}</div>
                        <div className="text-[11.5px] text-[#9a948a]">@{u.username}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`status-pill ${u.role !== 'member' ? 'status-pill-teal' : ''}`}>
                          {ROLE_LABELS[u.role]}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[#57534e]">{u.departmentName || '-'}</td>
                      <td className="py-2.5 px-3 tabular-nums text-[#57534e] text-[12.5px]">
                        {formatBytes(u.usedBytes)} / {formatBytes(u.quotaBytes)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`status-pill ${
                            u.status === 'active' ? 'status-pill-teal' : 'status-pill-danger'
                          }`}
                        >
                          {u.status === 'active' ? '正常' : '已停用'}
                        </span>
                        {u.mustChangePassword && (
                          <span className="ml-1 status-pill status-pill-amber">待改密</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[#57534e] text-[12.5px]">
                        {formatDateTime(u.lastLoginAt)}
                      </td>
                      {isSuperAdmin && (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#57534e] hover:bg-[#efede8] hover:text-[#0f766e] cursor-pointer"
                            title="编辑"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetPwdUser(u);
                              setTempPassword('Reset@123456');
                            }}
                            className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#b45309] hover:bg-[#fef3c7] cursor-pointer"
                            title="重置临时密码"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          {u.id !== currentUser?.id && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextStatus = u.status === 'active' ? 'disabled' : 'active';
                                  await apiPatch(`/api/admin/users/${u.id}`, { status: nextStatus });
                                  toast.success(nextStatus === 'active' ? '账号已启用' : '账号已停用');
                                  await loadData();
                                }}
                                className={`w-7 h-7 rounded-[7px] inline-flex items-center justify-center cursor-pointer ${
                                  u.status === 'active'
                                    ? 'text-[#b45309] hover:bg-[#fef3c7]'
                                    : 'text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)]'
                                }`}
                                title={u.status === 'active' ? '停用账号' : '启用账号'}
                              >
                                {u.status === 'active' ? (
                                  <UserX className="w-3.5 h-3.5" />
                                ) : (
                                  <UserCheck className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingUser(u)}
                                className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
                                title="删除账号"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Modal
        open={deptModal.open}
        onClose={() => setDeptModal({ open: false, mode: 'create', parentId: null, name: '' })}
        title={deptModal.mode === 'create' ? '新建部门' : '重命名部门'}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeptModal({ open: false, mode: 'create', parentId: null, name: '' })}
              className="btn-paper"
            >
              取消
            </button>
            <button type="submit" form="dept-form" className="btn-primary">
              保存
            </button>
          </>
        }
      >
        <form id="dept-form" onSubmit={handleSaveDept} className="space-y-1.5">
          <label className="block text-[12.5px] font-medium text-[#1c1917]">部门名称</label>
          <input
            type="text"
            required
            autoFocus
            value={deptModal.name}
            onChange={(e) => setDeptModal((prev) => ({ ...prev, name: e.target.value }))}
            className="input-paper w-full"
          />
        </form>
      </Modal>

      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUser ? `编辑成员：${editingUser.displayName}` : '新建成员账号'}
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setUserModalOpen(false)} className="btn-paper">
              取消
            </button>
            <button type="submit" form="user-form" className="btn-primary">
              保存
            </button>
          </>
        }
      >
        <form id="user-form" onSubmit={handleSaveUser} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">登录账号</label>
              <input
                type="text"
                required
                disabled={Boolean(editingUser)}
                value={uUsername}
                onChange={(e) => setUUsername(e.target.value)}
                className="input-paper w-full disabled:bg-[#efede8]"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">姓名 / 昵称</label>
              <input
                type="text"
                required
                value={uDisplayName}
                onChange={(e) => setUDisplayName(e.target.value)}
                className="input-paper w-full"
              />
            </div>
          </div>

          {!editingUser && (
            <div className="grid grid-cols-2 gap-3 items-end">
              <div className="space-y-1">
                <label className="block text-[12.5px] font-medium text-[#1c1917]">初始临时密码</label>
                <input
                  type="text"
                  required
                  minLength={8}
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  className="input-paper w-full font-mono"
                />
              </div>
              <label className="flex items-center gap-2 text-[12.5px] text-[#57534e] pb-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uMustChangePwd}
                  onChange={(e) => setUMustChangePwd(e.target.checked)}
                  className="accent-[#0f766e]"
                />
                <span>首次登录强制修改密码</span>
              </label>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">系统角色</label>
              <select
                value={uRole}
                onChange={(e) => setURole(e.target.value as UserRole)}
                className="input-paper w-full"
              >
                <option value="member">普通成员</option>
                <option value="dept_admin">部门管理员</option>
                <option value="super_admin">超级管理员</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">归属部门</label>
              <select
                value={uDeptId}
                onChange={(e) => setUDeptId(e.target.value)}
                className="input-paper w-full"
              >
                <option value="">未分配</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">配额 (MB)</label>
              <input
                type="number"
                min={50}
                max={102400}
                value={uQuotaMb}
                onChange={(e) => setUQuotaMb(Number(e.target.value) || 500)}
                className="input-paper w-full"
              />
            </div>
          </div>

          {uRole === 'dept_admin' && (
            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">
                管辖部门范围（多选，自动包含子部门）
              </label>
              <div className="max-h-36 overflow-y-auto border border-[#e5e2da] rounded-[10px] p-2.5 grid grid-cols-2 gap-2 bg-[#fcfbf9]">
                {departments.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-[12.5px] text-[#292524] cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={uManagedDeptIds.includes(d.id)}
                      onChange={(e) => {
                        if (e.target.checked) setUManagedDeptIds((prev) => [...prev, d.id]);
                        else setUManagedDeptIds((prev) => prev.filter((id) => id !== d.id));
                      }}
                      className="accent-[#0f766e] shrink-0"
                    />
                    <OverflowTooltip as="span" className="truncate">
                      {d.name}
                    </OverflowTooltip>
                  </label>
                ))}
              </div>
            </div>
          )}
        </form>
      </Modal>

      <Modal
        open={Boolean(resetPwdUser)}
        onClose={() => setResetPwdUser(null)}
        title={`重置临时密码 · ${resetPwdUser?.displayName ?? ''}`}
        subtitle="重置后该成员下次登录将被强制要求修改新密码"
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setResetPwdUser(null)} className="btn-paper">
              取消
            </button>
            <button type="submit" form="reset-pwd-form" className="btn-primary">
              确认重置
            </button>
          </>
        }
      >
        <form
          id="reset-pwd-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!resetPwdUser) return;
            await apiPost(`/api/admin/users/${resetPwdUser.id}/reset-password`, {
              newPassword: tempPassword,
              mustChangePassword: true,
            });
            toast.success('临时密码已重置');
            setResetPwdUser(null);
          }}
          className="space-y-1.5"
        >
          <label className="block text-[12.5px] font-medium text-[#1c1917]">新临时密码（至少 8 位）</label>
          <input
            type="text"
            required
            minLength={8}
            value={tempPassword}
            onChange={(e) => setTempPassword(e.target.value)}
            className="input-paper w-full font-mono"
          />
        </form>
      </Modal>

      <Modal
        open={Boolean(deletingUser)}
        onClose={() => {
          if (!deletingSubmitting) setDeletingUser(null);
        }}
        title="删除成员账号"
        subtitle={deletingUser ? `${deletingUser.displayName}（@${deletingUser.username}）` : ''}
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={deletingSubmitting}
              onClick={() => setDeletingUser(null)}
              className="btn-paper"
            >
              取消
            </button>
            <button
              type="button"
              disabled={deletingSubmitting}
              onClick={async () => {
                if (!deletingUser) return;
                setDeletingSubmitting(true);
                try {
                  await apiDelete(`/api/admin/users/${deletingUser.id}`);
                  toast.success('成员账号已删除');
                  setDeletingUser(null);
                  await loadData();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : '删除失败');
                } finally {
                  setDeletingSubmitting(false);
                }
              }}
              className="h-[34px] px-3.5 rounded-[9px] bg-[#c4320a] hover:bg-[#a62a08] disabled:opacity-50 text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {deletingSubmitting ? '删除中...' : '确认删除'}
            </button>
          </>
        }
      >
        <div className="space-y-2 text-[13px] text-[#57534e]">
          <p className="text-[#1c1917]">
            确定要删除成员「<span className="font-semibold">{deletingUser?.displayName}</span>」吗？
          </p>
          <p className="text-[12.5px] leading-relaxed text-[#78716c]">
            删除采用逻辑删除：该账号将从人员列表移除、无法再登录，且其同步令牌会立即失效；该成员历史上传的原型、文档及操作记录会继续保留。
          </p>
        </div>
      </Modal>
    </section>
  );
}
