import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  Clock,
  Download,
  Eye,
  FileText,
  History,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Share2,
  Trash2,
  UserRound,
} from 'lucide-react';
import { formatDateTime, type ProjectItem } from '@pm-doc-hub/shared';
import { apiGet, withBasePath } from '../lib/api';
import { OverflowTooltip, OverflowTooltipRegion } from './OverflowTooltip';

interface ProjectCardProps {
  project: ProjectItem;
  returnTo: string;
  canManage: boolean;
  showDepartment?: boolean;
  onEditProject?: (project: ProjectItem) => void;
  onUpdateProject?: (project: ProjectItem) => void;
  onOpenRevisions?: (project: ProjectItem) => void;
  onOpenShare?: (project: ProjectItem) => void;
  onToggleVisibility?: (project: ProjectItem) => void;
  onRefreshPreview?: (project: ProjectItem) => void;
  onDelete?: (project: ProjectItem) => void;
  onProjectPatched?: (updated: ProjectItem) => void;
}

export function ProjectCard({
  project,
  returnTo,
  canManage,
  showDepartment = true,
  onEditProject,
  onUpdateProject,
  onOpenRevisions,
  onOpenShare,
  onToggleVisibility,
  onRefreshPreview,
  onDelete,
  onProjectPatched,
}: ProjectCardProps) {
  const [imgError, setImgError] = useState(false);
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

  useEffect(() => {
    if (project.previewStatus !== 'queued' && project.previewStatus !== 'capturing') {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const res = await apiGet<{ item: ProjectItem }>(`/api/projects/${project.id}`);
        if (
          res.item.previewStatus !== project.previewStatus ||
          res.item.previewUpdatedAt !== project.previewUpdatedAt
        ) {
          setImgError(false);
          onProjectPatched?.(res.item);
        }
      } catch {
        // ignore transient poll failure
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [project.id, project.previewStatus, project.previewUpdatedAt, onProjectPatched]);

  const prototypeUrl = withBasePath(`/p/${project.id}/`);
  const previewUrl = withBasePath(
    `/previews/${project.id}.webp?t=${encodeURIComponent(project.previewUpdatedAt || project.updatedAt)}`,
  );
  const fromParam = encodeURIComponent(returnTo);
  const docUrl = `/projects/${project.id}/documents?from=${fromParam}`;
  const prdUrl = `/projects/${project.id}/documents/prd?from=${fromParam}`;
  const changelogUrl = `/projects/${project.id}/documents/changelog?from=${fromParam}`;

  const isCapturing = project.previewStatus === 'queued' || project.previewStatus === 'capturing';
  const showPreviewImg = project.previewStatus === 'ready' && !imgError;

  const uploaderText = showDepartment && project.departmentName
    ? `${project.departmentName} · ${project.ownerName}`
    : project.ownerName;

  return (
    <article
      className={`group relative flex flex-col rounded-[14px] border border-[#e5e2da] bg-white transition-all duration-150 ${
        menuOpen
          ? 'z-30 shadow-[0_12px_28px_-14px_rgba(28,25,23,0.18)]'
          : 'hover:border-[#d4d0c5] hover:shadow-[0_12px_28px_-14px_rgba(28,25,23,0.14)] hover:-translate-y-[1px]'
      }`}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a, button, [data-card-menu]')) {
          window.open(prototypeUrl, '_blank', 'noopener,noreferrer');
        }
      }}
    >
      {/* Fixed 16:10 Preview Container with Frosted Dark Time & PV Pills */}
      <a
        href={prototypeUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="relative block w-full aspect-[16/10] rounded-t-[13px] overflow-hidden bg-[#f5f4f0] border-b border-[#ece9e1]"
      >
        {showPreviewImg ? (
          <img
            src={previewUrl}
            alt={`${project.name}首页预览`}
            loading="lazy"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <span className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#9a948a] bg-[#faf9f6]">
            <LoaderCircle
              className={`w-7 h-7 ${
                isCapturing ? 'animate-spin text-[#0f766e]' : 'text-[#d4d0c5]'
              }`}
            />
            <span className="text-[12px]">
              {isCapturing
                ? '预览图生成中'
                : project.previewStatus === 'failed'
                  ? '预览图生成失败'
                  : '暂无首页预览'}
            </span>
          </span>
        )}

        {/* Bottom-Left Frosted Update Time Pill */}
        <span
          className="absolute left-2 bottom-2 z-10 inline-flex items-center gap-1 h-[22px] max-w-[calc(100%-74px)] px-2 rounded-full bg-[#1c1917]/72 backdrop-blur-xs text-white text-[11px] font-medium tabular-nums truncate"
          title={`更新时间：${formatDateTime(project.updatedAt)}`}
        >
          <Clock className="w-[11px] h-[11px] shrink-0 opacity-90" />
          <span className="truncate">{formatDateTime(project.updatedAt)}</span>
        </span>

        {/* Bottom-Right Frosted Visit Count Pill */}
        <span
          className="absolute right-2 bottom-2 z-10 inline-flex items-center gap-1 h-[22px] px-2 rounded-full bg-[#1c1917]/72 backdrop-blur-xs text-white text-[11px] font-medium tabular-nums"
          title={`累计访问 ${project.pv} 次`}
        >
          <Eye className="w-3 h-3 shrink-0 opacity-90" />
          <span>{project.pv}</span>
        </span>
      </a>

      {/* Body: 2-Line Title + Asset Collection Status (Prototype/PRD/Changelog) + Uploader & Tags */}
      <div className="flex-1 flex flex-col gap-2 px-3.5 pt-3 pb-[11px] cursor-pointer">
        <OverflowTooltip
          as="a"
          href={prototypeUrl}
          target="_blank"
          rel="noopener noreferrer"
          text={project.name}
          className="line-clamp-2 min-h-[2.6em] text-[14px] font-semibold leading-[1.38] text-[#1c1917] hover:text-[#0f766e] transition-colors break-words"
        >
          {project.name}
        </OverflowTooltip>

        {/* Single-Row Color-Coded Asset Version Tags: 原型 / PRD / 迭代 */}
        <div
          className="flex items-center gap-1 flex-nowrap min-w-0 text-[11px] leading-none"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Prototype Tag (Teal) */}
          <a
            href={prototypeUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`原型已收录：${project.prototypeFileName || project.entryFile}`}
            className="inline-flex items-center gap-1 h-[22px] px-1.5 min-w-0 rounded-[6px] border border-[#0f766e]/25 bg-[#e6f4f1] text-[#0f766e] hover:bg-[#0f766e] hover:text-white transition-colors font-medium whitespace-nowrap"
          >
            <span className="shrink-0">原型</span>
            <span className="font-semibold tabular-nums truncate">
              {project.prototypeVersion || `v.${project.currentRevisionNumber}`}
            </span>
          </a>

          {/* PRD Tag (Indigo when collected, dashed warm gray with "-" when missing) */}
          {project.hasPrd ? (
            <Link
              to={prdUrl}
              title={`PRD 已收录：${project.prdFileName || '需求说明书.md'}`}
              className="inline-flex items-center gap-1 h-[22px] px-1.5 min-w-0 rounded-[6px] border border-[#4f46e5]/25 bg-[#eef2ff] text-[#4338ca] hover:bg-[#4338ca] hover:text-white transition-colors font-medium whitespace-nowrap"
            >
              <span className="shrink-0">PRD</span>
              <span className="font-semibold tabular-nums truncate">
                {project.prdVersion || 'v1.0'}
              </span>
            </Link>
          ) : canManage && onUpdateProject ? (
            <button
              type="button"
              onClick={() => onUpdateProject(project)}
              title="PRD 暂未收录，点击上传"
              className="inline-flex items-center gap-1 h-[22px] px-1.5 shrink-0 rounded-[6px] border border-dashed border-[#d4d0c5] bg-[#f5f4f0] text-[#9a948a] hover:border-solid hover:border-[#4338ca] hover:bg-[#eef2ff] hover:text-[#4338ca] transition-colors font-medium whitespace-nowrap cursor-pointer"
            >
              <span>PRD</span>
              <span>-</span>
            </button>
          ) : (
            <span
              title="PRD 暂未收录"
              className="inline-flex items-center gap-1 h-[22px] px-1.5 shrink-0 rounded-[6px] border border-dashed border-[#d4d0c5] bg-[#f5f4f0] text-[#9a948a] font-medium whitespace-nowrap"
            >
              <span>PRD</span>
              <span>-</span>
            </span>
          )}

          {/* Changelog Tag (Amber when collected, dashed warm gray with "-" when missing) */}
          {project.hasChangelog ? (
            <Link
              to={changelogUrl}
              title={`迭代记录已收录：${project.changelogFileName || '迭代记录.md'}`}
              className="inline-flex items-center gap-1 h-[22px] px-1.5 min-w-0 rounded-[6px] border border-[#d97706]/28 bg-[#fff7ed] text-[#b45309] hover:bg-[#b45309] hover:text-white transition-colors font-medium whitespace-nowrap"
            >
              <span className="shrink-0">迭代</span>
              <span className="font-semibold tabular-nums truncate">
                {project.changelogVersion || 'v1.0'}
              </span>
            </Link>
          ) : canManage && onUpdateProject ? (
            <button
              type="button"
              onClick={() => onUpdateProject(project)}
              title="迭代记录暂未收录，点击上传"
              className="inline-flex items-center gap-1 h-[22px] px-1.5 shrink-0 rounded-[6px] border border-dashed border-[#d4d0c5] bg-[#f5f4f0] text-[#9a948a] hover:border-solid hover:border-[#b45309] hover:bg-[#fff7ed] hover:text-[#b45309] transition-colors font-medium whitespace-nowrap cursor-pointer"
            >
              <span>迭代</span>
              <span>-</span>
            </button>
          ) : (
            <span
              title="迭代记录暂未收录"
              className="inline-flex items-center gap-1 h-[22px] px-1.5 shrink-0 rounded-[6px] border border-dashed border-[#d4d0c5] bg-[#f5f4f0] text-[#9a948a] font-medium whitespace-nowrap"
            >
              <span>迭代</span>
              <span>-</span>
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 min-w-0 mt-auto">
          <OverflowTooltipRegion text={uploaderText}>
            {({ measureRef, triggerHandlers }) => (
              <span
                className="inline-flex items-center gap-1.5 min-w-0 text-[12px] text-[#57534e]"
                {...triggerHandlers}
              >
                <UserRound className="w-3 h-3 text-[#9a948a] shrink-0" />
                <span ref={measureRef} className="truncate">
                  {uploaderText}
                </span>
              </span>
            )}
          </OverflowTooltipRegion>

          <span className="inline-flex items-center gap-1 shrink-0">
            <span className={`status-pill ${project.shareEnabled ? 'status-pill-teal' : ''}`}>
              {project.shareEnabled ? '已分享' : '未分享'}
            </span>
            <span
              className={`status-pill ${project.visibility === 'public' ? 'status-pill-teal' : ''}`}
            >
              {project.visibility === 'public' ? '已公开' : '未公开'}
            </span>
          </span>
        </div>
      </div>

      {/* Plan B Warm Footer: Left "查看文档" + Right Compact Icon Actions & More Menu */}
      <div className="min-h-[42px] px-3 py-1.5 border-t border-[#ece9e1] rounded-b-[13px] bg-[#faf9f6] flex items-center justify-between gap-2">
        <Link
          to={docUrl}
          className="inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[7px] border border-[#e5e2da] bg-white text-[#1c1917] text-[12px] font-medium whitespace-nowrap hover:border-[#0f766e]/45 hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] transition-colors"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>查看文档</span>
        </Link>

        <div className="inline-flex items-center gap-0.5 shrink-0">
          {canManage && onUpdateProject && (
            <button
              type="button"
              title="更新原型"
              onClick={() => onUpdateProject(project)}
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:bg-[rgba(15,118,110,0.09)] hover:text-[#0f766e] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-[15px] h-[15px]" />
            </button>
          )}
          {canManage && onOpenShare && (
            <button
              type="button"
              title="分享链接"
              onClick={() => onOpenShare(project)}
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:bg-[rgba(15,118,110,0.09)] hover:text-[#0f766e] transition-colors cursor-pointer"
            >
              <Share2 className="w-[15px] h-[15px]" />
            </button>
          )}
          {canManage && onToggleVisibility && (
            <button
              type="button"
              data-cooldown-key={`vis:${project.id}`}
              title={project.visibility === 'public' ? '当前已公开（点击切换为私有）' : '当前私有（点击公开到广场）'}
              onClick={() => onToggleVisibility(project)}
              className={`w-7 h-7 rounded-[7px] flex items-center justify-center transition-colors cursor-pointer ${
                project.visibility === 'public'
                  ? 'text-[#0f766e] bg-[rgba(15,118,110,0.09)]'
                  : 'text-[#57534e] hover:bg-[rgba(15,118,110,0.09)] hover:text-[#0f766e]'
              }`}
            >
              <Eye className="w-[15px] h-[15px]" />
            </button>
          )}

          {!canManage && onOpenRevisions && (
            <button
              type="button"
              title="历史版本"
              onClick={() => onOpenRevisions(project)}
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:bg-[rgba(15,118,110,0.09)] hover:text-[#0f766e] transition-colors cursor-pointer"
            >
              <History className="w-[15px] h-[15px]" />
            </button>
          )}

          {canManage && (
            <div className="relative" ref={menuRef} data-card-menu>
              <button
                type="button"
                title="更多操作"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen((v) => !v);
                }}
                className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#57534e] hover:bg-[rgba(15,118,110,0.09)] hover:text-[#0f766e] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-[15px] h-[15px]" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 bottom-[calc(100%+6px)] z-40 min-w-[136px] p-1.5 rounded-[12px] border border-[#e5e2da] bg-white shadow-[0_18px_40px_-14px_rgba(28,25,23,0.18),0_2px_8px_rgba(28,25,23,0.06)] flex flex-col gap-0.5 text-[12.5px]">
                  {onEditProject && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onEditProject(project);
                      }}
                      className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[#57534e]" />
                      <span>编辑原型</span>
                    </button>
                  )}
                  {onOpenRevisions && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenRevisions(project);
                      }}
                      className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] cursor-pointer whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5 text-[#57534e]" />
                      <span>历史版本</span>
                    </button>
                  )}
                  <a
                    href={withBasePath(`/api/projects/${project.id}/download`)}
                    onClick={() => setMenuOpen(false)}
                    className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-[#57534e]" />
                    <span>下载原型</span>
                  </a>
                  {onRefreshPreview &&
                    (project.previewStatus === 'failed' || project.previewStatus === 'idle') && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setImgError(false);
                          onRefreshPreview(project);
                        }}
                        className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-[#57534e]" />
                        <span>重截预览图</span>
                      </button>
                    )}
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onDelete(project);
                      }}
                      className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>删除原型</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
