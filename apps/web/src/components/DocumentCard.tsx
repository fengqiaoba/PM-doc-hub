import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  BookOpen,
  Download,
  History,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Share2,
  Trash2,
  UserRound,
} from 'lucide-react';
import { formatBytes, type DocumentItem } from '@pm-doc-hub/shared';
import { withBasePath } from '../lib/api';
import { DocumentFirstScreenPreview } from './DocumentFirstScreenPreview';
import { DocumentFormatBadge } from './DocumentFormatBadge';
import { OverflowTooltip, OverflowTooltipRegion } from './OverflowTooltip';

interface DocumentCardProps {
  document: DocumentItem;
  returnTo: string;
  canManage: boolean;
  showDepartment?: boolean;
  onEditMeta?: (doc: DocumentItem) => void;
  onUpdateFile?: (doc: DocumentItem) => void;
  onOpenRevisions?: (doc: DocumentItem) => void;
  onOpenShare?: (doc: DocumentItem) => void;
  onDelete?: (doc: DocumentItem) => void;
}

export function DocumentCard({
  document: doc,
  returnTo,
  canManage,
  showDepartment = true,
  onEditMeta,
  onUpdateFile,
  onOpenRevisions,
  onOpenShare,
  onDelete,
}: DocumentCardProps) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const previewRoute = `/documents/${doc.id}?from=${encodeURIComponent(returnTo)}`;
  const downloadHref = withBasePath(`/api/documents/${doc.id}/file?download=1`);

  const uploaderText =
    showDepartment && doc.departmentName
      ? `${doc.departmentName} · ${doc.ownerName}`
      : doc.ownerName;

  return (
    <article
      className={`group relative flex flex-col rounded-[14px] border border-[#e5e2da] bg-white transition-all duration-150 ${
        menuOpen
          ? 'z-30 shadow-[0_12px_28px_-14px_rgba(28,25,23,0.18)]'
          : 'hover:border-[#d4d0c5] hover:shadow-[0_12px_28px_-14px_rgba(28,25,23,0.14)] hover:-translate-y-[1px]'
      }`}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a, button, [data-card-menu]')) {
          navigate(previewRoute);
        }
      }}
    >
      {/* Top 16:10 First-Screen Content Miniature Preview -> navigates to Document Preview Page */}
      <Link to={previewRoute} className="block cursor-pointer">
        <DocumentFirstScreenPreview document={doc} />
      </Link>

      {/* Body */}
      <div className="flex-1 flex flex-col gap-2 px-3.5 pt-3 pb-[11px] cursor-pointer">
        <Link to={previewRoute} className="block">
          <OverflowTooltip
            as="span"
            text={doc.name}
            className="line-clamp-2 min-h-[2.6em] text-[14px] font-semibold leading-[1.38] text-[#1c1917] hover:text-[#0f766e] transition-colors break-words"
          >
            {doc.name}
          </OverflowTooltip>
        </Link>

        {/* Format, Version & File Size Tags */}
        <div
          className="flex items-center gap-1.5 flex-wrap min-w-0 text-[11px] leading-none"
          onClick={(e) => e.stopPropagation()}
        >
          <DocumentFormatBadge format={doc.format} />
          <span
            title={`当前版本：${doc.version}（共 ${doc.currentRevisionNumber} 个修订版本）`}
            className="inline-flex items-center h-[20px] px-1.5 rounded-[5px] border border-[#e5e2da] bg-[#faf9f6] text-[#57534e] font-medium tabular-nums"
          >
            {doc.version || `R${doc.currentRevisionNumber}`}
          </span>
          <span className="inline-flex items-center h-[20px] px-1.5 rounded-[5px] bg-[#f5f4f0] text-[#78716c] tabular-nums">
            {formatBytes(doc.sizeBytes)}
          </span>
        </div>

        {/* Uploader & Share Status */}
        <div className="mt-auto pt-0.5 flex items-center justify-between gap-2 text-[11.5px] text-[#78716c] min-w-0">
          <OverflowTooltipRegion text={uploaderText}>
            {({ measureRef, triggerHandlers }) => (
              <span
                className="inline-flex items-center gap-1 min-w-0 truncate"
                {...triggerHandlers}
              >
                <UserRound className="w-3.5 h-3.5 shrink-0 text-[#9a948a]" />
                <span ref={measureRef} className="truncate">
                  {uploaderText}
                </span>
              </span>
            )}
          </OverflowTooltipRegion>

          <span
            className={`shrink-0 inline-flex items-center h-[20px] px-1.5 rounded-[5px] text-[11px] font-medium ${
              doc.shareEnabled
                ? 'bg-[#e6f4f1] text-[#0f766e]'
                : 'bg-[#f5f4f0] text-[#9a948a]'
            }`}
          >
            {doc.shareEnabled ? '已分享' : '未分享'}
          </span>
        </div>
      </div>

      {/* Bottom Action Footer */}
      <div
        className="flex items-center justify-between gap-1 px-3 py-2 border-t border-[#f0eee8] bg-[#fcfbf9] rounded-b-[13px]"
        onClick={(e) => e.stopPropagation()}
      >
        <Link
          to={previewRoute}
          className="inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[8px] border border-[#e5e2da] bg-white text-[#292524] hover:border-[#0f766e]/40 hover:text-[#0f766e] hover:bg-[#f0fdfa] text-[12px] font-medium transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>预览文档</span>
        </Link>

        <div className="flex items-center gap-0.5">
          {canManage && onUpdateFile && (
            <button
              type="button"
              onClick={() => onUpdateFile(doc)}
              title="上传新版本"
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[#efede8] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          {canManage && onOpenShare && (
            <button
              type="button"
              onClick={() => onOpenShare(doc)}
              title={doc.shareEnabled ? '管理分享链接' : '开启外链分享'}
              className={`w-7 h-7 rounded-[7px] flex items-center justify-center transition-colors cursor-pointer ${
                doc.shareEnabled
                  ? 'text-[#0f766e] bg-[#e6f4f1] hover:bg-[#d1ece6]'
                  : 'text-[#57534e] hover:text-[#0f766e] hover:bg-[#efede8]'
              }`}
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          )}
          {onOpenRevisions && (
            <button
              type="button"
              onClick={() => onOpenRevisions(doc)}
              title="历史版本"
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[#efede8] transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
            </button>
          )}

          {/* More menu */}
          <div className="relative" ref={menuRef} data-card-menu>
            <button
              type="button"
              data-no-cooldown
              onClick={() => setMenuOpen((v) => !v)}
              title="更多操作"
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:text-[#1c1917] hover:bg-[#efede8] transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 bottom-8 z-40 w-[148px] rounded-[10px] border border-[#e5e2da] bg-white py-1 shadow-[0_14px_30px_-10px_rgba(28,25,23,0.22)]">
                {canManage && onEditMeta && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onEditMeta(doc);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[12.5px] text-[#292524] hover:bg-[#f5f4f0] flex items-center gap-2 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#78716c]" />
                    <span>编辑文档信息</span>
                  </button>
                )}
                <a
                  href={downloadHref}
                  onClick={() => setMenuOpen(false)}
                  className="w-full px-3 py-1.5 text-left text-[12.5px] text-[#292524] hover:bg-[#f5f4f0] flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5 text-[#78716c]" />
                  <span>下载原文件</span>
                </a>
                {canManage && onDelete && (
                  <>
                    <div className="my-1 border-t border-[#ece9e1]" />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onDelete(doc);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[12.5px] text-[#c4320a] hover:bg-[#fee2e2]/60 flex items-center gap-2 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>删除文档</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
