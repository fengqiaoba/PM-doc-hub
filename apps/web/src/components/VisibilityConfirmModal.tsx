import React, { useEffect, useState } from 'react';
import type { CategoryItem, ProjectItem } from '@pm-doc-hub/shared';
import { apiPatch } from '../lib/api';
import { Modal } from './Modal';
import { useToast } from './Toast';

interface VisibilityConfirmModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectItem | null;
  categories: CategoryItem[];
  onUpdated: (updated: ProjectItem) => void;
}

export function VisibilityConfirmModal({
  open,
  onClose,
  project,
  categories,
  onUpdated,
}: VisibilityConfirmModalProps) {
  const toast = useToast();
  const [categoryId, setCategoryId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !project) return;
    setCategoryId(project.categoryId || '');
  }, [open, project]);

  if (!project) return null;

  const willBePublic = project.visibility !== 'public';

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const nextVis = willBePublic ? 'public' : 'private';
      const payload: Record<string, unknown> = { visibility: nextVis };
      if (willBePublic) {
        payload.categoryId = categoryId || null;
      }
      const res = await apiPatch<{ item: ProjectItem }>(`/api/projects/${project.id}`, payload);
      toast.success(willBePublic ? '已公开到公开广场' : '已切换为私有项目');
      onUpdated(res.item);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换可见性失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={willBePublic ? '公开到公开广场' : '取消公开（设为私有）'}
      size="sm"
      footer={
        <>
          <button type="button" data-no-cooldown onClick={onClose} className="btn-paper">
            取消
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirm}
            className="btn-primary"
          >
            {submitting
              ? '处理中...'
              : willBePublic
                ? '确认公开'
                : '确认设为私有'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5 text-[13.5px] leading-relaxed text-[#292524]">
          <p>
            确定将 <strong className="font-semibold text-[#1c1917]">「{project.name}」</strong>{' '}
            {willBePublic ? '公开到公开广场吗？' : '切换为私有项目吗？'}
          </p>
          <p className="text-[12.5px] text-[#78716c]">
            {willBePublic
              ? '公开后，团队所有已登录成员均可在「公开广场」浏览该原型与配套文档。'
              : '设为私有后将立即从「公开广场」下架，仅本人、授权部门及已开启的外部分享链接可访问。'}
          </p>
        </div>

        {willBePublic && categories.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <label className="block text-[12.5px] font-medium text-[#57534e]">
              公开广场所属业务分类（选填）
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="input-paper w-full"
            >
              <option value="">不归类</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </Modal>
  );
}
