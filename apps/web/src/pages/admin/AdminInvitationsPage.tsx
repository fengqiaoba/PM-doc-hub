import React, { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Plus, Power, Trash2 } from 'lucide-react';
import {
  ROLE_LABELS,
  formatDateTime,
  type DepartmentItem,
  type InvitationItem,
  type UserRole,
} from '@pm-doc-hub/shared';
import { apiDelete, apiGet, apiPatch, apiPost, withBasePath } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Modal } from '../../components/Modal';
import { OverflowTooltip } from '../../components/OverflowTooltip';
import { useToast } from '../../components/Toast';

export function AdminInvitationsPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [items, setItems] = useState<InvitationItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [departmentId, setDepartmentId] = useState('');
  const [role, setRole] = useState<UserRole>('member');
  const [maxUses, setMaxUses] = useState(10);
  const [expiresAtLocal, setExpiresAtLocal] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, deptRes] = await Promise.all([
        apiGet<{ items: InvitationItem[] }>('/api/admin/invitations'),
        apiGet<{ items: DepartmentItem[] }>('/api/admin/departments'),
      ]);
      setItems(invRes.items);
      setDepartments(deptRes.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载邀请码失败');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiPost('/api/admin/invitations', {
        departmentId: departmentId || null,
        role,
        maxUses,
        expiresAt: expiresAtLocal ? new Date(expiresAtLocal).toISOString() : null,
        note: note.trim(),
      });
      toast.success('邀请码已生成');
      setOpen(false);
      setNote('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '创建失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="h-full min-h-0 paper-card flex flex-col overflow-hidden">
      <header className="h-[56px] shrink-0 px-5 border-b border-[#ece9e1] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h1 className="text-[16px] font-semibold text-[#1c1917]">邀请码</h1>
          <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-2 rounded-full bg-[#efede8] text-[#57534e] text-[12px] font-medium tabular-nums">
            {items.length}
          </span>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="btn-primary">
          <Plus className="w-4 h-4" />
          <span>生成邀请码</span>
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-5">
        <div className="overflow-x-auto rounded-[12px] border border-[#e5e2da]">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[#57534e] bg-[#faf9f6] border-b border-[#e5e2da] text-[12px]">
                <th className="py-2.5 px-4 font-semibold">邀请码</th>
                <th className="py-2.5 px-3 font-semibold">默认部门 / 角色</th>
                <th className="py-2.5 px-3 font-semibold">使用次数</th>
                <th className="py-2.5 px-3 font-semibold">有效期</th>
                <th className="py-2.5 px-3 font-semibold">备注</th>
                <th className="py-2.5 px-3 font-semibold">状态</th>
                <th className="py-2.5 px-4 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ece9e1]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#9a948a]">
                    正在加载邀请码...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#9a948a]">
                    暂无邀请码，点击右上角创建
                  </td>
                </tr>
              ) : (
                items.map((inv) => {
                  const expired = inv.expiresAt
                    ? new Date(inv.expiresAt).getTime() < Date.now()
                    : false;
                  const exhausted = inv.usedCount >= inv.maxUses;
                  return (
                    <tr key={inv.id} className="hover:bg-[#faf9f6]">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#1c1917]">
                        <span className="inline-flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-[#0f766e]" />
                          {inv.code}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[#57534e]">
                        {inv.departmentName || '未指定部门'} · {ROLE_LABELS[inv.role]}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-[#292524]">
                        {inv.usedCount} / {inv.maxUses}
                      </td>
                      <td className="py-2.5 px-3 text-[#57534e] text-[12.5px]">
                        {inv.expiresAt ? formatDateTime(inv.expiresAt) : '永久有效'}
                      </td>
                      <OverflowTooltip as="td" className="py-2.5 px-3 text-[#57534e] max-w-[180px] truncate">
                        {inv.note || '-'}
                      </OverflowTooltip>
                      <td className="py-2.5 px-3">
                        {!inv.isActive ? (
                          <span className="status-pill">已停用</span>
                        ) : expired ? (
                          <span className="status-pill status-pill-amber">已过期</span>
                        ) : exhausted ? (
                          <span className="status-pill">已用完</span>
                        ) : (
                          <span className="status-pill status-pill-teal">有效</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={async () => {
                            const link = `${window.location.origin}${withBasePath(`/register?code=${encodeURIComponent(inv.code)}`)}`;
                            await navigator.clipboard.writeText(`邀请码：${inv.code}\n注册地址：${link}`);
                            toast.success('已复制邀请码与注册链接');
                          }}
                          className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] cursor-pointer"
                          title="复制邀请码与注册链接"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiPatch(`/api/admin/invitations/${inv.id}`, {
                              isActive: !inv.isActive,
                            });
                            toast.success(inv.isActive ? '已停用' : '已启用');
                            await load();
                          }}
                          className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#57534e] hover:bg-[#efede8] cursor-pointer"
                          title={inv.isActive ? '停用' : '启用'}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`确定删除邀请码 ${inv.code} 吗？`)) return;
                            await apiDelete(`/api/admin/invitations/${inv.id}`);
                            toast.success('邀请码已删除');
                            await load();
                          }}
                          className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="生成注册邀请码"
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} className="btn-paper">
              取消
            </button>
            <button type="submit" form="invite-form" disabled={submitting} className="btn-primary">
              生成
            </button>
          </>
        }
      >
        <form id="invite-form" onSubmit={handleCreate} className="space-y-3.5">
          <div className="space-y-1">
            <label className="block text-[12.5px] font-medium text-[#1c1917]">归属部门</label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="input-paper w-full"
            >
              <option value="">不指定部门</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">赋予角色</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="input-paper w-full"
              >
                <option value="member">普通成员</option>
                {user?.role === 'super_admin' && <option value="dept_admin">部门管理员</option>}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[12.5px] font-medium text-[#1c1917]">最大使用次数</label>
              <input
                type="number"
                min={1}
                max={10000}
                value={maxUses}
                onChange={(e) => setMaxUses(Number(e.target.value) || 1)}
                className="input-paper w-full"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="block text-[12.5px] font-medium text-[#1c1917]">截止时间（留空永久）</label>
            <input
              type="datetime-local"
              value={expiresAtLocal}
              onChange={(e) => setExpiresAtLocal(e.target.value)}
              className="input-paper w-full"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[12.5px] font-medium text-[#1c1917]">备注</label>
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：Q2 新入职产品经理专用"
              className="input-paper w-full"
            />
          </div>
        </form>
      </Modal>
    </section>
  );
}
