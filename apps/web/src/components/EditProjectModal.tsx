import React, { useEffect, useState } from 'react';
import type { ProjectItem, PrototypeGroupItem } from '@pm-doc-hub/shared';
import { apiPatch } from '../lib/api';
import { GroupPathSelect } from './GroupPathSelect';
import { Modal } from './Modal';
import { useToast } from './Toast';

interface EditProjectModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectItem | null;
  groups: PrototypeGroupItem[];
  onSuccess: (updated: ProjectItem) => void;
}

export function EditProjectModal({
  open,
  onClose,
  project,
  groups,
  onSuccess,
}: EditProjectModalProps) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !project) return;
    setName(project.name);
    setGroupId(project.groupId || '');
  }, [open, project]);

  if (!project) return null;

  const hasChanges =
    name.trim() !== project.name.trim() || (groupId || '') !== (project.groupId || '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasChanges) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('请输入原型名称');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiPatch<{ item: ProjectItem }>(`/api/projects/${project.id}`, {
        name: trimmed,
        groupId: groupId || null,
      });
      toast.success('原型信息已保存');
      onSuccess(res.item);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="编辑原型"
      size="sm"
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <span className="text-[12px] text-[#9a948a]">
            {hasChanges ? '' : '暂无数据变更'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-paper">
              取消
            </button>
            <button
              type="submit"
              form="edit-project-form"
              disabled={submitting || !name.trim() || !hasChanges}
              className="btn-primary"
            >
              {submitting ? '保存中...' : '保存'}
            </button>
          </div>
        </div>
      }
    >
      <form id="edit-project-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#292524]">
            <span className="text-[#c4320a] mr-1">*</span>
            原型名称
          </label>
          <input
            type="text"
            maxLength={120}
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="请输入原型名称"
            className="w-full h-[38px] px-3 rounded-[10px] border border-[#e5e2da] bg-white text-[13.5px] text-[#1c1917] placeholder:text-[#9a948a] outline-none focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/15"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#292524]">所属分组</label>
          <GroupPathSelect groups={groups} value={groupId} onChange={setGroupId} />
        </div>
      </form>
    </Modal>
  );
}
