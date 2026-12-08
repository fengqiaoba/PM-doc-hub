import React, { useEffect, useState } from 'react';
import type { DocumentGroupItem, DocumentItem } from '@pm-doc-hub/shared';
import { apiPatch } from '../lib/api';
import { GroupPathSelect } from './GroupPathSelect';
import { Modal } from './Modal';
import { useToast } from './Toast';

interface EditDocumentModalProps {
  open: boolean;
  document: DocumentItem | null;
  groups: DocumentGroupItem[];
  onClose: () => void;
  onSuccess: () => void;
}

export function EditDocumentModal({
  open,
  document: doc,
  groups,
  onClose,
  onSuccess,
}: EditDocumentModalProps) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState('');
  const [version, setVersion] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !doc) return;
    setName(doc.name);
    setDescription(doc.description);
    setGroupId(doc.groupId || '');
    setVersion(doc.version);
  }, [open, doc]);

  if (!doc) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('请输入文档名称');
      return;
    }
    setSaving(true);
    try {
      await apiPatch(`/api/documents/${doc.id}`, {
        name: name.trim(),
        description: description.trim(),
        groupId: groupId || null,
        version: version.trim() || doc.version,
      });
      toast.success('文档信息已更新');
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="编辑文档信息" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_130px] gap-3">
          <div>
            <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">
              文档名称 <span className="text-[#c4320a]">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={160}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input-paper w-full"
            />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">版本标识</label>
            <input
              type="text"
              maxLength={32}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="input-paper w-full"
            />
          </div>
        </div>

        <div>
          <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">所属文档分组</label>
          <GroupPathSelect
            groups={groups}
            value={groupId}
            onChange={setGroupId}
            placeholder="未分组"
          />
        </div>

        <div>
          <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">文档说明</label>
          <textarea
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="可选：补充适用场景、维护口径说明"
            className="input-paper w-full !h-auto py-2 resize-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ece9e1]">
          <button type="button" onClick={onClose} className="btn-paper">
            取消
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? '保存中...' : '保存修改'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
