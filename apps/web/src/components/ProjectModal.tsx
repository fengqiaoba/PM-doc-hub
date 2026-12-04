import React, { useEffect, useRef, useState } from 'react';
import {
  FileCode2,
  FileText,
  FolderUp,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  MAX_MARKDOWN_BYTES,
  type CategoryItem,
  type ProjectItem,
  type ProjectVisibility,
  type PrototypeGroupItem,
} from '@pm-doc-hub/shared';
import { apiPost } from '../lib/api';
import { GroupPathSelect } from './GroupPathSelect';
import { Modal } from './Modal';
import { OverflowTooltip } from './OverflowTooltip';
import { useToast } from './Toast';

interface FolderFileEntry {
  file: File;
  relativePath: string;
}

async function traverseEntry(entry: FileSystemEntry, prefix = ''): Promise<FolderFileEntry[]> {
  if (entry.isFile) {
    return new Promise((resolve) => {
      (entry as FileSystemFileEntry).file(
        (file) => resolve([{ file, relativePath: prefix ? `${prefix}/${file.name}` : file.name }]),
        () => resolve([]),
      );
    });
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const allEntries: FileSystemEntry[] = [];
    const readBatch = (): Promise<void> =>
      new Promise((resolve) => {
        reader.readEntries(
          (batch) => {
            if (batch.length === 0) resolve();
            else {
              allEntries.push(...batch);
              void readBatch().then(resolve);
            }
          },
          () => resolve(),
        );
      });
    await readBatch();
    const results: FolderFileEntry[] = [];
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    for (const child of allEntries) {
      results.push(...(await traverseEntry(child, nextPrefix)));
    }
    return results;
  }
  return [];
}

interface ProjectModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'create' | 'update';
  project?: ProjectItem | null;
  groups: PrototypeGroupItem[];
  categories: CategoryItem[];
  defaultGroupId?: string | null;
  onSuccess: (item: ProjectItem) => void;
}

export function ProjectModal({
  open,
  onClose,
  mode,
  project,
  groups,
  categories,
  defaultGroupId,
  onSuccess,
}: ProjectModalProps) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ProjectVisibility>('private');
  const [groupId, setGroupId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [prototypeVersion, setPrototypeVersion] = useState('');
  const [prdVersion, setPrdVersion] = useState('');
  const [changelogVersion, setChangelogVersion] = useState('');
  const [note, setNote] = useState('');

  const [archiveFile, setArchiveFile] = useState<File | null>(null);
  const [folderFiles, setFolderFiles] = useState<FolderFileEntry[]>([]);
  const [prdFile, setPrdFile] = useState<File | null>(null);
  const [changelogFile, setChangelogFile] = useState<File | null>(null);
  const [removePrd, setRemovePrd] = useState(false);
  const [removeChangelog, setRemoveChangelog] = useState(false);

  const [draggingZone, setDraggingZone] = useState<'proto' | 'prd' | 'changelog' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const prdInputRef = useRef<HTMLInputElement>(null);
  const changelogInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (mode === 'update' && project) {
      setName(project.name);
      setDescription(project.description);
      setVisibility(project.visibility);
      setGroupId(project.groupId || '');
      setCategoryId(project.categoryId || '');
      setPrototypeVersion(project.prototypeVersion || '');
      setPrdVersion(project.prdVersion || '');
      setChangelogVersion(project.changelogVersion || '');
      setNote('');
    } else {
      setName('');
      setDescription('');
      setVisibility('private');
      setGroupId(
        defaultGroupId && defaultGroupId !== 'all' && defaultGroupId !== 'ungrouped'
          ? defaultGroupId
          : '',
      );
      setCategoryId('');
      setPrototypeVersion('');
      setPrdVersion('');
      setChangelogVersion('');
      setNote('');
    }
    setArchiveFile(null);
    setFolderFiles([]);
    setPrdFile(null);
    setChangelogFile(null);
    setRemovePrd(false);
    setRemoveChangelog(false);
    setDraggingZone(null);
  }, [open, mode, project, defaultGroupId]);

  const handlePrototypeDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingZone(null);

    const items = Array.from(e.dataTransfer.items || []);
    const entries = items
      .map((item) => item.webkitGetAsEntry?.())
      .filter((entry): entry is FileSystemEntry => Boolean(entry));

    if (entries.some((entry) => entry.isDirectory)) {
      const collected: FolderFileEntry[] = [];
      for (const entry of entries) {
        collected.push(...(await traverseEntry(entry)));
      }
      if (collected.length > 0) {
        setArchiveFile(null);
        setFolderFiles(collected);
      }
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (file) {
      setFolderFiles([]);
      setArchiveFile(file);
    }
  };

  const handleFolderSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    if (list.length === 0) return;
    const mapped = list.map((file) => ({
      file,
      relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    }));
    setArchiveFile(null);
    setFolderFiles(mapped);
  };

  const handleMarkdownFile = (file: File | null, target: 'prd' | 'changelog') => {
    if (!file) return;
    if (!/\.(md|markdown)$/i.test(file.name)) {
      toast.error('仅支持 UTF-8 格式的 .md 或 .markdown 文件');
      return;
    }
    if (file.size > MAX_MARKDOWN_BYTES) {
      toast.error('Markdown 文档不能超过 5 MB');
      return;
    }
    if (target === 'prd') {
      setPrdFile(file);
      setRemovePrd(false);
    } else {
      setChangelogFile(file);
      setRemoveChangelog(false);
    }
  };

  const isUpdate = mode === 'update' && Boolean(project);
  const hasProtoSelected = Boolean(archiveFile) || folderFiles.length > 0;
  const derivedProtoName = archiveFile
    ? archiveFile.name.replace(/\.(html?|zip|rar)$/i, '')
    : folderFiles[0]?.relativePath.includes('/')
      ? folderFiles[0].relativePath.split('/')[0]!
      : folderFiles[0]?.relativePath.replace(/\.html?$/i, '') || '';

  const prdVersionEditable =
    !removePrd && (Boolean(prdFile) || (isUpdate && Boolean(project?.hasPrd)));
  const changelogVersionEditable =
    !removeChangelog && (Boolean(changelogFile) || (isUpdate && Boolean(project?.hasChangelog)));

  const protoVersionRequired = mode === 'create' || hasProtoSelected;
  const prdVersionRequired = Boolean(prdFile);
  const changelogVersionRequired = Boolean(changelogFile);

  const hasUpdateChanges = (() => {
    if (!isUpdate || !project) return true;
    if (hasProtoSelected || Boolean(prdFile) || Boolean(changelogFile)) return true;
    if (removePrd && project.hasPrd) return true;
    if (removeChangelog && project.hasChangelog) return true;
    if (name.trim() !== (project.name || '').trim()) return true;
    if (description.trim() !== (project.description || '').trim()) return true;
    if (visibility !== project.visibility) return true;
    if ((groupId || '') !== (project.groupId || '')) return true;
    if ((categoryId || '') !== (project.categoryId || '')) return true;
    if (prototypeVersion.trim() !== (project.prototypeVersion || '').trim()) return true;
    if (!removePrd && prdVersion.trim() !== (project.prdVersion || '').trim()) return true;
    if (!removeChangelog && changelogVersion.trim() !== (project.changelogVersion || '').trim()) {
      return true;
    }
    return false;
  })();

  const canSubmit =
    !submitting &&
    (mode === 'update' ? hasUpdateChanges : hasProtoSelected) &&
    (!protoVersionRequired || prototypeVersion.trim().length > 0) &&
    (!prdVersionRequired || prdVersion.trim().length > 0) &&
    (!changelogVersionRequired || changelogVersion.trim().length > 0);

  const readinessText = (() => {
    if (mode === 'create' && !hasProtoSelected) return '拖入原型后即可上传';
    if (isUpdate && !hasUpdateChanges) return '暂无数据变更';
    if (protoVersionRequired && !prototypeVersion.trim()) return '请填写原型版本号（如 V1.0）';
    if (prdVersionRequired && !prdVersion.trim()) return '已选择需求说明书，请填写对应版本号';
    if (changelogVersionRequired && !changelogVersion.trim()) return '已选择迭代记录，请填写对应版本号';
    return mode === 'create' ? '已就绪，点击右侧确认上传' : '已就绪，点击右侧确认更新';
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUpdate && !hasUpdateChanges) {
      return;
    }
    const finalName = name.trim() || derivedProtoName;
    if (!finalName) {
      toast.error('请输入原型名称或先选择原型文件');
      return;
    }
    if (mode === 'create' && !hasProtoSelected) {
      toast.error('请上传 HTML、ZIP、RAR 或完整原型文件夹');
      return;
    }
    if (protoVersionRequired && !prototypeVersion.trim()) {
      toast.error('请填写原型版本号');
      return;
    }
    if (prdVersionRequired && !prdVersion.trim()) {
      toast.error('请填写需求说明书版本号');
      return;
    }
    if (changelogVersionRequired && !changelogVersion.trim()) {
      toast.error('请填写迭代记录版本号');
      return;
    }

    const form = new FormData();
    form.append('name', finalName);
    form.append('description', description.trim());
    form.append('visibility', visibility);
    form.append('groupId', groupId);
    form.append('categoryId', categoryId);
    form.append('prototypeVersion', prototypeVersion.trim());
    form.append('prdVersion', removePrd ? '' : prdVersion.trim());
    form.append('changelogVersion', removeChangelog ? '' : changelogVersion.trim());
    form.append('note', note.trim() || (mode === 'create' ? '首次上传创建' : '更新发布'));

    if (archiveFile) {
      form.append('prototype', archiveFile);
    } else if (folderFiles.length > 0) {
      form.append('prototypePaths', JSON.stringify(folderFiles.map((f) => f.relativePath)));
      for (const entry of folderFiles) {
        form.append('prototypeFiles', entry.file, entry.file.name);
      }
    }

    if (prdFile) {
      form.append('prdFile', prdFile);
    } else if (isUpdate && removePrd) {
      form.append('removePrd', 'true');
    }

    if (changelogFile) {
      form.append('changelogFile', changelogFile);
    } else if (isUpdate && removeChangelog) {
      form.append('removeChangelog', 'true');
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'create' ? '/api/projects' : `/api/projects/${project!.id}/update`;
      const res = await apiPost<{ item: ProjectItem }>(endpoint, form);
      toast.success(mode === 'create' ? '原型上传成功，正在后台生成预览图' : '新版本发布成功');
      onSuccess(res.item);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      setSubmitting(false);
    }
  };

  const currentProtoVer = project
    ? project.prototypeVersion || `v.${project.currentRevisionNumber}`
    : '';
  const currentPrdVer = project?.hasPrd ? project.prdVersion || 'v1.0' : '';
  const currentChangelogVer = project?.hasChangelog ? project.changelogVersion || 'v1.0' : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'create' ? '上传原型' : `更新原型 · ${project?.name ?? ''}`}
      size="lg"
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <span
            className={`text-[12px] truncate ${
              canSubmit ? 'text-[#0f766e] font-medium' : 'text-[#9a948a]'
            }`}
          >
            {readinessText}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={onClose} className="btn-paper">
              取消
            </button>
            <button
              type="submit"
              form="project-upload-form"
              disabled={!canSubmit}
              className="btn-primary"
            >
              <UploadCloud className="w-4 h-4" />
              <span>
                {submitting ? '上传处理中...' : mode === 'create' ? '确认上传' : '确认更新'}
              </span>
            </button>
          </div>
        </div>
      }
    >
      <form id="project-upload-form" onSubmit={handleSubmit} className="space-y-4">
        {/* Row 1: Prototype Dropzone + Version Input (Side-by-Side) */}
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_168px] gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#1c1917] shrink-0">
                <span>原型</span>
                {mode === 'create' && (
                  <span className="px-1.5 py-0.5 rounded-full text-[11px] font-medium bg-[#fee2e2] text-[#c4320a]">
                    必填
                  </span>
                )}
              </div>
              {isUpdate && project && (
                <div className="inline-flex items-center gap-1.5 min-w-0 text-[11.5px] text-[#78716c]">
                  <OverflowTooltip
                    as="span"
                    text={project.prototypeFileName}
                    className="truncate max-w-[230px]"
                  >
                    当前：{project.prototypeFileName}
                  </OverflowTooltip>
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[#e6f4f1] text-[#0f766e] font-semibold tabular-nums shrink-0">
                    {currentProtoVer}
                  </span>
                </div>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingZone('proto');
              }}
              onDragLeave={() => setDraggingZone(null)}
              onDrop={handlePrototypeDrop}
              className={`min-h-[72px] px-3.5 py-2.5 rounded-[12px] border-[1.5px] border-dashed flex items-center justify-between gap-3 transition-colors ${
                draggingZone === 'proto' || hasProtoSelected
                  ? 'border-[#0f766e] bg-[rgba(15,118,110,0.06)]'
                  : 'border-[#0f766e]/40 bg-[rgba(15,118,110,0.025)] hover:border-[#0f766e]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 border ${
                    hasProtoSelected
                      ? 'bg-[#0f766e] border-[#0f766e] text-white'
                      : 'bg-white border-[#0f766e]/25 text-[#0f766e]'
                  }`}
                >
                  {folderFiles.length > 0 ? (
                    <FolderUp className="w-[18px] h-[18px]" />
                  ) : archiveFile ? (
                    <FileCode2 className="w-[18px] h-[18px]" />
                  ) : (
                    <UploadCloud className="w-[18px] h-[18px]" />
                  )}
                </span>
                <div className="min-w-0">
                  <OverflowTooltip
                    as="div"
                    className="text-[13px] font-semibold text-[#1c1917] truncate"
                  >
                    {archiveFile
                      ? archiveFile.name
                      : folderFiles.length > 0
                        ? `已选文件夹（${folderFiles.length} 个文件）`
                        : isUpdate
                          ? '拖入新原型以替换（不选则保留当前）'
                          : '拖入原型'}
                  </OverflowTooltip>
                  <OverflowTooltip
                    as="div"
                    className={`text-[11.5px] truncate ${
                      hasProtoSelected ? 'text-[#0f766e]' : 'text-[#9a948a]'
                    }`}
                  >
                    {archiveFile
                      ? `${(archiveFile.size / 1024).toFixed(1)} KB · 已就绪`
                      : folderFiles.length > 0
                        ? folderFiles[0]?.relativePath
                        : 'HTML、ZIP、RAR 或项目文件夹'}
                  </OverflowTooltip>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hasProtoSelected ? (
                  <button
                    type="button"
                    onClick={() => {
                      setArchiveFile(null);
                      setFolderFiles([]);
                    }}
                    className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#c4320a] hover:bg-white cursor-pointer"
                    title="移除已选原型"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="btn-paper !h-[28px] !px-2.5 !text-[12px] !rounded-[7px]"
                    >
                      选择文件
                    </button>
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="btn-paper !h-[28px] !px-2.5 !text-[12px] !rounded-[7px]"
                    >
                      选择文件夹
                    </button>
                  </>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".html,.htm,.zip,.rar"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (file) {
                    setFolderFiles([]);
                    setArchiveFile(file);
                  }
                  e.target.value = '';
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                webkitdirectory=""
                className="hidden"
                onChange={(e) => {
                  handleFolderSelect(e);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="flex flex-col space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <label className="text-[13px] font-semibold text-[#1c1917]">
                版本号 {protoVersionRequired && <span className="text-[#c4320a]">*</span>}
              </label>
              {isUpdate && currentProtoVer && (
                <OverflowTooltip as="span" className="text-[11px] text-[#9a948a] tabular-nums truncate">
                  当前 {currentProtoVer}
                </OverflowTooltip>
              )}
            </div>
            <input
              type="text"
              maxLength={32}
              value={prototypeVersion}
              onChange={(e) => setPrototypeVersion(e.target.value)}
              placeholder={isUpdate && currentProtoVer ? `如 ${currentProtoVer}` : '如 V1.0'}
              className="flex-1 min-h-[72px] w-full px-3.5 rounded-[12px] border border-[#0f766e]/45 bg-white text-[14px] font-medium text-[#1c1917] placeholder:text-[#9a948a] outline-none focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/15"
            />
          </div>
        </div>

        {/* Row 2: PRD Dropzone + Version Input (Side-by-Side) */}
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_168px] gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-[13px] font-semibold text-[#57534e] shrink-0">需求说明书</span>
              {isUpdate && project && (
                project.hasPrd ? (
                  <div className="inline-flex items-center gap-1.5 min-w-0 text-[11.5px] text-[#78716c]">
                    <OverflowTooltip
                      as="span"
                      text={project.prdFileName}
                      className={`truncate max-w-[215px] ${
                        removePrd ? 'line-through text-[#c4320a]' : ''
                      }`}
                    >
                      当前：{project.prdFileName}
                    </OverflowTooltip>
                    <span
                      className={`px-1.5 py-0.5 rounded-[5px] font-semibold tabular-nums shrink-0 ${
                        removePrd
                          ? 'bg-[#fee2e2] text-[#c4320a] line-through'
                          : 'bg-[#eef2ff] text-[#4338ca]'
                      }`}
                    >
                      {currentPrdVer}
                    </span>
                  </div>
                ) : (
                  <span className="text-[11.5px] text-[#9a948a]">当前：未收录</span>
                )
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingZone('prd');
              }}
              onDragLeave={() => setDraggingZone(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingZone(null);
                handleMarkdownFile(e.dataTransfer.files?.[0] || null, 'prd');
              }}
              className={`min-h-[70px] px-3.5 py-2.5 rounded-[12px] border-[1.5px] border-dashed flex items-center justify-between gap-3 transition-colors ${
                removePrd
                  ? 'border-[#dc2626]/45 bg-[#fef2f2]/70'
                  : draggingZone === 'prd' || prdFile
                    ? 'border-[#0f766e] bg-[rgba(15,118,110,0.06)]'
                    : 'border-[#d4d0c5] bg-[#fcfbf9] hover:border-[#0f766e]/60'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 border ${
                    removePrd
                      ? 'bg-[#fee2e2] border-[#dc2626]/30 text-[#c4320a]'
                      : prdFile
                        ? 'bg-[#0f766e] border-[#0f766e] text-white'
                        : 'bg-[#efede8] border-[#e5e2da] text-[#57534e]'
                  }`}
                >
                  {removePrd ? (
                    <Trash2 className="w-[17px] h-[17px]" />
                  ) : (
                    <FileText className="w-[17px] h-[17px]" />
                  )}
                </span>
                <div className="min-w-0">
                  <OverflowTooltip
                    as="div"
                    className={`text-[13px] font-semibold truncate ${
                      removePrd ? 'text-[#c4320a]' : 'text-[#1c1917]'
                    }`}
                  >
                    {removePrd
                      ? '将删除当前需求说明书'
                      : prdFile
                        ? prdFile.name
                        : '拖入需求说明书'}
                  </OverflowTooltip>
                  <OverflowTooltip
                    as="div"
                    className={`text-[11.5px] truncate ${
                      removePrd
                        ? 'text-[#b91c1c]/80'
                        : prdFile
                          ? 'text-[#0f766e]'
                          : 'text-[#9a948a]'
                    }`}
                  >
                    {removePrd
                      ? '确认更新后移除（历史版本中仍可查看与恢复）'
                      : prdFile
                        ? `${(prdFile.size / 1024).toFixed(1)} KB · 已选择`
                        : 'Markdown · 单个文件，不超过 5 MB'}
                  </OverflowTooltip>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {prdFile && (
                  <button
                    type="button"
                    onClick={() => setPrdFile(null)}
                    className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#c4320a] hover:bg-white cursor-pointer"
                    title="取消本次选择"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                {isUpdate && project?.hasPrd && !prdFile && (
                  removePrd ? (
                    <button
                      type="button"
                      onClick={() => setRemovePrd(false)}
                      className="btn-paper !h-[28px] !px-2.5 !text-[12px] !rounded-[7px]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>撤销</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRemovePrd(true)}
                      title="在本次更新中删除当前需求说明书"
                      className="h-[28px] px-2.5 rounded-[7px] border border-[#e5e2da] bg-white text-[#78716c] hover:border-[#dc2626]/40 hover:bg-[#fee2e2]/65 hover:text-[#c4320a] text-[12px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>删除</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => prdInputRef.current?.click()}
                  className="btn-paper !h-[28px] !px-2.5 !text-[12px] !rounded-[7px]"
                >
                  {prdFile ? '重选' : '选择文件'}
                </button>
              </div>
              <input
                ref={prdInputRef}
                type="file"
                accept=".md,.markdown"
                className="hidden"
                onChange={(e) => {
                  handleMarkdownFile(e.target.files?.[0] || null, 'prd');
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="flex flex-col space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <label className="text-[13px] font-semibold text-[#57534e]">
                版本号 {prdVersionRequired && <span className="text-[#c4320a]">*</span>}
              </label>
              {isUpdate && currentPrdVer && !removePrd && (
                <OverflowTooltip as="span" className="text-[11px] text-[#9a948a] tabular-nums truncate">
                  当前 {currentPrdVer}
                </OverflowTooltip>
              )}
            </div>
            <input
              type="text"
              maxLength={32}
              disabled={!prdVersionEditable}
              value={removePrd ? '' : prdVersion}
              onChange={(e) => setPrdVersion(e.target.value)}
              placeholder={
                removePrd
                  ? '已标记删除'
                  : prdVersionEditable
                    ? currentPrdVer
                      ? `如 ${currentPrdVer}`
                      : '如 V1.0'
                    : '上传后必填'
              }
              className={`flex-1 min-h-[70px] w-full px-3.5 rounded-[12px] border text-[13.5px] font-medium outline-none transition-colors ${
                prdVersionEditable
                  ? 'border-[#0f766e]/45 bg-white text-[#1c1917] placeholder:text-[#9a948a] focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/15'
                  : 'border-[#e5e2da] bg-[#efede8]/80 text-[#9a948a] placeholder:text-[#9a948a] cursor-not-allowed'
              }`}
            />
          </div>
        </div>

        {/* Row 3: Changelog Dropzone + Version Input (Side-by-Side) */}
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_168px] gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-[13px] font-semibold text-[#57534e] shrink-0">迭代记录</span>
              {isUpdate && project && (
                project.hasChangelog ? (
                  <div className="inline-flex items-center gap-1.5 min-w-0 text-[11.5px] text-[#78716c]">
                    <OverflowTooltip
                      as="span"
                      text={project.changelogFileName}
                      className={`truncate max-w-[215px] ${
                        removeChangelog ? 'line-through text-[#c4320a]' : ''
                      }`}
                    >
                      当前：{project.changelogFileName}
                    </OverflowTooltip>
                    <span
                      className={`px-1.5 py-0.5 rounded-[5px] font-semibold tabular-nums shrink-0 ${
                        removeChangelog
                          ? 'bg-[#fee2e2] text-[#c4320a] line-through'
                          : 'bg-[#fff7ed] text-[#b45309]'
                      }`}
                    >
                      {currentChangelogVer}
                    </span>
                  </div>
                ) : (
                  <span className="text-[11.5px] text-[#9a948a]">当前：未收录</span>
                )
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingZone('changelog');
              }}
              onDragLeave={() => setDraggingZone(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingZone(null);
                handleMarkdownFile(e.dataTransfer.files?.[0] || null, 'changelog');
              }}
              className={`min-h-[70px] px-3.5 py-2.5 rounded-[12px] border-[1.5px] border-dashed flex items-center justify-between gap-3 transition-colors ${
                removeChangelog
                  ? 'border-[#dc2626]/45 bg-[#fef2f2]/70'
                  : draggingZone === 'changelog' || changelogFile
                    ? 'border-[#0f766e] bg-[rgba(15,118,110,0.06)]'
                    : 'border-[#d4d0c5] bg-[#fcfbf9] hover:border-[#0f766e]/60'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 border ${
                    removeChangelog
                      ? 'bg-[#fee2e2] border-[#dc2626]/30 text-[#c4320a]'
                      : changelogFile
                        ? 'bg-[#0f766e] border-[#0f766e] text-white'
                        : 'bg-[#efede8] border-[#e5e2da] text-[#57534e]'
                  }`}
                >
                  {removeChangelog ? (
                    <Trash2 className="w-[17px] h-[17px]" />
                  ) : (
                    <FileText className="w-[17px] h-[17px]" />
                  )}
                </span>
                <div className="min-w-0">
                  <OverflowTooltip
                    as="div"
                    className={`text-[13px] font-semibold truncate ${
                      removeChangelog ? 'text-[#c4320a]' : 'text-[#1c1917]'
                    }`}
                  >
                    {removeChangelog
                      ? '将删除当前迭代记录'
                      : changelogFile
                        ? changelogFile.name
                        : '拖入迭代记录'}
                  </OverflowTooltip>
                  <OverflowTooltip
                    as="div"
                    className={`text-[11.5px] truncate ${
                      removeChangelog
                        ? 'text-[#b91c1c]/80'
                        : changelogFile
                          ? 'text-[#0f766e]'
                          : 'text-[#9a948a]'
                    }`}
                  >
                    {removeChangelog
                      ? '确认更新后移除（历史版本中仍可查看与恢复）'
                      : changelogFile
                        ? `${(changelogFile.size / 1024).toFixed(1)} KB · 已选择`
                        : 'Markdown · 单个文件，不超过 5 MB'}
                  </OverflowTooltip>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {changelogFile && (
                  <button
                    type="button"
                    onClick={() => setChangelogFile(null)}
                    className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#c4320a] hover:bg-white cursor-pointer"
                    title="取消本次选择"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                {isUpdate && project?.hasChangelog && !changelogFile && (
                  removeChangelog ? (
                    <button
                      type="button"
                      onClick={() => setRemoveChangelog(false)}
                      className="btn-paper !h-[28px] !px-2.5 !text-[12px] !rounded-[7px]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>撤销</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRemoveChangelog(true)}
                      title="在本次更新中删除当前迭代记录"
                      className="h-[28px] px-2.5 rounded-[7px] border border-[#e5e2da] bg-white text-[#78716c] hover:border-[#dc2626]/40 hover:bg-[#fee2e2]/65 hover:text-[#c4320a] text-[12px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>删除</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => changelogInputRef.current?.click()}
                  className="btn-paper !h-[28px] !px-2.5 !text-[12px] !rounded-[7px]"
                >
                  {changelogFile ? '重选' : '选择文件'}
                </button>
              </div>
              <input
                ref={changelogInputRef}
                type="file"
                accept=".md,.markdown"
                className="hidden"
                onChange={(e) => {
                  handleMarkdownFile(e.target.files?.[0] || null, 'changelog');
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="flex flex-col space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <label className="text-[13px] font-semibold text-[#57534e]">
                版本号 {changelogVersionRequired && <span className="text-[#c4320a]">*</span>}
              </label>
              {isUpdate && currentChangelogVer && !removeChangelog && (
                <OverflowTooltip as="span" className="text-[11px] text-[#9a948a] tabular-nums truncate">
                  当前 {currentChangelogVer}
                </OverflowTooltip>
              )}
            </div>
            <input
              type="text"
              maxLength={32}
              disabled={!changelogVersionEditable}
              value={removeChangelog ? '' : changelogVersion}
              onChange={(e) => setChangelogVersion(e.target.value)}
              placeholder={
                removeChangelog
                  ? '已标记删除'
                  : changelogVersionEditable
                    ? currentChangelogVer
                      ? `如 ${currentChangelogVer}`
                      : '如 V1.0'
                    : '上传后必填'
              }
              className={`flex-1 min-h-[70px] w-full px-3.5 rounded-[12px] border text-[13.5px] font-medium outline-none transition-colors ${
                changelogVersionEditable
                  ? 'border-[#0f766e]/45 bg-white text-[#1c1917] placeholder:text-[#9a948a] focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/15'
                  : 'border-[#e5e2da] bg-[#efede8]/80 text-[#9a948a] placeholder:text-[#9a948a] cursor-not-allowed'
              }`}
            />
          </div>
        </div>

        {/* Remaining Metadata Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
          <div className="space-y-1">
            <label className="block text-[12.5px] font-semibold text-[#57534e]">原型名称</label>
            <input
              type="text"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="留空则使用文件名"
              className="input-paper w-full"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[12.5px] font-semibold text-[#57534e]">所属分组</label>
            <GroupPathSelect groups={groups} value={groupId} onChange={setGroupId} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1">
            <label className="block text-[12.5px] font-semibold text-[#57534e]">可见范围</label>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as ProjectVisibility)}
              className="input-paper w-full"
            >
              <option value="private">未公开（仅本人、部门可见或通过分享访问）</option>
              <option value="public">已公开（展示在公开广场）</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[12.5px] font-semibold text-[#57534e]">业务分类</label>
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1">
            <label className="block text-[12.5px] font-semibold text-[#57534e]">本次发布备注</label>
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={mode === 'create' ? '首次上传创建' : '简述本次变更要点'}
              className="input-paper w-full"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[12.5px] font-semibold text-[#57534e]">项目简介</label>
            <input
              type="text"
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="补充需求背景或评审重点"
              className="input-paper w-full"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
