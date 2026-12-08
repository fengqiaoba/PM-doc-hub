import React from 'react';
import { Link } from 'react-router';
import {
  BookOpen,
  Download,
  History,
  Pencil,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { formatBytes, formatDateTime, type DocumentItem } from '@pm-doc-hub/shared';
import { withBasePath } from '../lib/api';
import { DocumentFormatBadge } from './DocumentFormatBadge';
import { OverflowTooltip } from './OverflowTooltip';

interface DocumentTableProps {
  documents: DocumentItem[];
  returnTo: string;
  canManageFn: (doc: DocumentItem) => boolean;
  showOwner?: boolean;
  onEditMeta?: (doc: DocumentItem) => void;
  onUpdateFile?: (doc: DocumentItem) => void;
  onOpenRevisions?: (doc: DocumentItem) => void;
  onOpenShare?: (doc: DocumentItem) => void;
  onDelete?: (doc: DocumentItem) => void;
}

export function DocumentTable({
  documents,
  returnTo,
  canManageFn,
  showOwner = false,
  onEditMeta,
  onUpdateFile,
  onOpenRevisions,
  onOpenShare,
  onDelete,
}: DocumentTableProps) {
  return (
    <div className="rounded-[12px] border border-[#e5e2da] bg-white overflow-x-auto">
      <table className="w-full text-left border-collapse min-w-[760px]">
        <thead>
          <tr className="border-b border-[#ece9e1] bg-[#fcfbf9] text-[12px] font-medium text-[#78716c]">
            <th className="py-2.5 px-4">文档名称</th>
            <th className="py-2.5 px-3 w-[90px]">格式</th>
            <th className="py-2.5 px-3 w-[90px]">版本</th>
            <th className="py-2.5 px-3 w-[120px]">{showOwner ? '上传人 / 部门' : '所属分组'}</th>
            <th className="py-2.5 px-3 w-[84px]">大小</th>
            <th className="py-2.5 px-3 w-[80px]">阅读量</th>
            <th className="py-2.5 px-3 w-[144px]">更新时间</th>
            <th className="py-2.5 px-4 w-[196px] text-right">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#f0eee8] text-[13px]">
          {documents.map((doc) => {
            const canManage = canManageFn(doc);
            const previewRoute = `/documents/${doc.id}?from=${encodeURIComponent(returnTo)}`;
            const downloadHref = withBasePath(`/api/documents/${doc.id}/file?download=1`);

            return (
              <tr key={doc.id} className="hover:bg-[#faf9f6] transition-colors">
                <td className="py-2.5 px-4 max-w-[300px]">
                  <Link
                    to={previewRoute}
                    className="block font-semibold text-[#1c1917] hover:text-[#0f766e] truncate"
                  >
                    {doc.name}
                  </Link>
                  <div className="text-[11.5px] text-[#9a948a] truncate mt-0.5">
                    {doc.description || doc.previewExcerpt || doc.fileName}
                  </div>
                </td>
                <td className="py-2.5 px-3">
                  <DocumentFormatBadge format={doc.format} />
                </td>
                <td className="py-2.5 px-3">
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] border border-[#e5e2da] bg-[#faf9f6] text-[11.5px] text-[#57534e] tabular-nums">
                    {doc.version || `R${doc.currentRevisionNumber}`}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-[12.5px] text-[#57534e] max-w-[140px]">
                  <OverflowTooltip as="span" className="block truncate">
                    {showOwner
                      ? doc.departmentName
                        ? `${doc.ownerName} · ${doc.departmentName}`
                        : doc.ownerName
                      : doc.groupName || '未分组'}
                  </OverflowTooltip>
                </td>
                <td className="py-2.5 px-3 text-[12px] text-[#78716c] tabular-nums">
                  {formatBytes(doc.sizeBytes)}
                </td>
                <td className="py-2.5 px-3 text-[12.5px] text-[#57534e] tabular-nums">{doc.pv}</td>
                <td className="py-2.5 px-3 text-[12px] text-[#78716c] tabular-nums">
                  {formatDateTime(doc.updatedAt)}
                </td>
                <td className="py-2.5 px-4">
                  <div className="flex items-center justify-end gap-1">
                    <Link
                      to={previewRoute}
                      title="在线预览"
                      className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#0f766e] hover:bg-[#e6f4f1]"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                    </Link>
                    <a
                      href={downloadHref}
                      title="下载原文件"
                      className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#1c1917] hover:bg-[#efede8]"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    {onOpenRevisions && (
                      <button
                        type="button"
                        onClick={() => onOpenRevisions(doc)}
                        title="历史版本"
                        className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[#efede8] cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canManage && onUpdateFile && (
                      <button
                        type="button"
                        onClick={() => onUpdateFile(doc)}
                        title="上传新版本"
                        className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[#efede8] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canManage && onOpenShare && (
                      <button
                        type="button"
                        onClick={() => onOpenShare(doc)}
                        title="外链分享"
                        className={`w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer ${
                          doc.shareEnabled
                            ? 'text-[#0f766e] bg-[#e6f4f1]'
                            : 'text-[#57534e] hover:text-[#0f766e] hover:bg-[#efede8]'
                        }`}
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canManage && onEditMeta && (
                      <button
                        type="button"
                        onClick={() => onEditMeta(doc)}
                        title="编辑文档信息"
                        className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#1c1917] hover:bg-[#efede8] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canManage && onDelete && (
                      <button
                        type="button"
                        onClick={() => onDelete(doc)}
                        title="删除文档"
                        className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#9a948a] hover:text-[#c4320a] hover:bg-[#fee2e2]/60 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
