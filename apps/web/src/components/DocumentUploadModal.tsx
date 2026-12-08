import React, { useEffect, useRef, useState } from 'react';
import { FileText, UploadCloud, X } from 'lucide-react';
import {
  DOCUMENT_ALLOWED_EXTENSIONS,
  MAX_DOCUMENT_UPLOAD_BYTES,
  formatBytes,
  resolveDocumentFormat,
  type DocumentGroupItem,
  type DocumentItem,
} from '@pm-doc-hub/shared';
import { apiPost } from '../lib/api';
import { DocumentFormatBadge } from './DocumentFormatBadge';
import { GroupPathSelect } from './GroupPathSelect';
import { Modal } from './Modal';
import { useToast } from './Toast';

interface DocumentUploadModalProps {
  open: boolean;
  mode: 'create' | 'update';
  document?: DocumentItem | null;
  defaultGroupId?: string | null;
  groups: DocumentGroupItem[];
  onClose: () => void;
  onSuccess: () => void;
}

const ACCEPT_ATTR = DOCUMENT_ALLOWED_EXTENSIONS.join(',');

function stripExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}

function suggestNextVersion(currentVersion: string, currentRevisionNumber: number): string {
  const match = currentVersion.match(/^(.*?)(\d+)$/);
  if (match && match[1] !== undefined && match[2] !== undefined) {
    return `${match[1]}${Number(match[2]) + 1}`;
  }
  return `v1.${currentRevisionNumber}`;
}

export function DocumentUploadModal({
  open,
  mode,
  document: editingDoc,
  defaultGroupId,
  groups,
  onClose,
  onSuccess,
}: DocumentUploadModalProps) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState('');
  const [version, setVersion] = useState('v1.0');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setDragging(false);
    setNote('');
    if (mode === 'update' && editingDoc) {
      setName(editingDoc.name);
      setDescription(editingDoc.description);
      setGroupId(editingDoc.groupId || '');
      setVersion(suggestNextVersion(editingDoc.version, editingDoc.currentRevisionNumber));
    } else {
      setName('');
      setDescription('');
      setGroupId(defaultGroupId && defaultGroupId !== 'all' && defaultGroupId !== 'ungrouped' ? defaultGroupId : '');
      setVersion('v1.0');
    }
  }, [open, mode, editingDoc, defaultGroupId]);

  const handlePickFile = (picked: File | null) => {
    if (!picked) return;
    const fmt = resolveDocumentFormat(picked.name);
    if (!fmt) {
      toast.error('不支持的文档格式，请选择 md / txt / doc / docx / ppt / pptx / xls / xlsx');
      return;
    }
    if (picked.size > MAX_DOCUMENT_UPLOAD_BYTES) {
      toast.error(`文件超出大小限制（最大 ${Math.round(MAX_DOCUMENT_UPLOAD_BYTES / 1024 / 1024)} MB）`);
      return;
    }
    setFile(picked);
    if (mode === 'create' && !name.trim()) {
      setName(stripExtension(picked.name));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      toast.error('请先选择要上传的文档文件');
      return;
    }
    if (!name.trim()) {
      toast.error('请输入文档名称');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', name.trim());
      fd.append('description', description.trim());
      fd.append('groupId', groupId);
      fd.append('version', version.trim() || 'v1.0');
      if (note.trim()) fd.append('note', note.trim());

      if (mode === 'create') {
        await apiPost('/api/documents', fd);
        toast.success('文档上传成功');
      } else if (editingDoc) {
        await apiPost(`/api/documents/${editingDoc.id}/update`, fd);
        toast.success('新版本发布成功');
      }
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const pickedFormat = file ? resolveDocumentFormat(file.name) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'create' ? '上传文档' : `更新文档版本 · ${editingDoc?.name || ''}`}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Drag & Drop File Zone */}
        <div>
          <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1.5">
            文档文件 <span className="text-[#c4320a]">*</span>
          </label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const dropped = e.dataTransfer.files?.[0] || null;
              handlePickFile(dropped);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-[12px] border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
              dragging
                ? 'border-[#0f766e] bg-[#f0fdfa]'
                : file
                  ? 'border-[#0f766e]/40 bg-[#fcfbf9]'
                  : 'border-[#d4d0c5] bg-[#faf9f6] hover:border-[#0f766e]/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT_ATTR}
              className="hidden"
              onChange={(e) => {
                handlePickFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />

            {file ? (
              <div className="flex items-center justify-between gap-3 text-left">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-[9px] bg-[#e6f4f1] text-[#0f766e] flex items-center justify-center shrink-0">
                    <FileText className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[13px] font-semibold text-[#1c1917] truncate">
                        {file.name}
                      </span>
                      {pickedFormat && <DocumentFormatBadge format={pickedFormat} />}
                    </div>
                    <div className="text-[11.5px] text-[#78716c] mt-0.5 tabular-nums">
                      {formatBytes(file.size)} · 点击可重新选择
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFile(null);
                  }}
                  className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#9a948a] hover:text-[#1c1917] hover:bg-[#efede8]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <UploadCloud className="w-7 h-7 text-[#0f766e] mx-auto" />
                <div className="text-[13px] font-medium text-[#1c1917]">
                  点击选择或拖拽文档到此处上传
                </div>
                <div className="text-[11.5px] text-[#9a948a]">
                  支持 MD / TXT / DOC / DOCX / PPT / PPTX / XLS / XLSX（单文件最大 50 MB）
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Name & Version */}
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
              placeholder="例如：交付文案口径字典"
              className="input-paper w-full"
            />
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">版本号</label>
            <input
              type="text"
              maxLength={32}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="如 v1.0"
              className="input-paper w-full"
            />
          </div>
        </div>

        {/* Group */}
        <div>
          <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">所属文档分组</label>
          <GroupPathSelect
            groups={groups}
            value={groupId}
            onChange={setGroupId}
            placeholder="未分组（可选择所属文档分组）"
          />
        </div>

        {/* Description or Update Note */}
        {mode === 'update' ? (
          <div>
            <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">更新说明</label>
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="简述本次修订内容（会记录在历史版本中）"
              className="input-paper w-full"
            />
          </div>
        ) : (
          <div>
            <label className="block text-[12.5px] font-medium text-[#1c1917] mb-1">文档说明</label>
            <textarea
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="可选：简述文档适用范围、维护口径等"
              className="input-paper w-full !h-auto py-2 resize-none"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ece9e1]">
          <button type="button" onClick={onClose} className="btn-paper">
            取消
          </button>
          <button type="submit" disabled={submitting || !file} className="btn-primary">
            {submitting ? '正在处理...' : mode === 'create' ? '确认上传' : '发布新版本'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
