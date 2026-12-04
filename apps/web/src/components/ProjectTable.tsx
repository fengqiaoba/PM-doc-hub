import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  Copy,
  Download,
  Eye,
  History,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { formatBytes, formatDateTime, type ProjectItem } from '@pm-doc-hub/shared';
import { withBasePath } from '../lib/api';
import { OverflowTooltip } from './OverflowTooltip';

interface ProjectTableProps {
  projects: ProjectItem[];
  page: number;
  pageSize: number;
  returnTo: string;
  canManageFn: (project: ProjectItem) => boolean;
  onEditProject?: (project: ProjectItem) => void;
  onUpdateProject: (project: ProjectItem) => void;
  onOpenRevisions: (project: ProjectItem) => void;
  onOpenShare: (project: ProjectItem) => void;
  onCopyShareLink: (project: ProjectItem) => void;
  onToggleVisibility: (project: ProjectItem) => void;
  onRefreshPreview: (project: ProjectItem) => void;
  onDelete: (project: ProjectItem) => void;
}

function splitDateParts(iso: string): { day: string; time: string; full: string } {
  const full = formatDateTime(iso);
  const [day = '-', time = ''] = full.split(' ');
  return { day, time, full };
}

export function ProjectTable({
  projects,
  page,
  pageSize,
  returnTo,
  canManageFn,
  onEditProject,
  onUpdateProject,
  onOpenRevisions,
  onOpenShare,
  onCopyShareLink,
  onToggleVisibility,
  onRefreshPreview,
  onDelete,
}: ProjectTableProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [openMenuId]);

  const fromParam = encodeURIComponent(returnTo);

  return (
    <div className="w-full overflow-x-auto rounded-[12px] border border-[#e5e2da] bg-white">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="h-[38px] bg-[#faf9f6] border-b border-[#e5e2da] text-[#57534e] text-[12px] font-semibold">
            <th className="py-2 pl-4 pr-2 text-left w-12">序号</th>
            <th className="py-2 px-3 text-left min-w-[210px]">原型名称</th>
            <th className="py-2 px-3 text-left min-w-[96px]">分组</th>
            <th className="py-2 px-3 text-left min-w-[116px]">部门 / 上传人</th>
            <th className="py-2 px-2.5 text-center whitespace-nowrap">需求说明书</th>
            <th className="py-2 px-2.5 text-center whitespace-nowrap">迭代记录</th>
            <th className="py-2 px-2.5 text-center whitespace-nowrap">公开</th>
            <th className="py-2 px-2.5 text-center whitespace-nowrap">分享</th>
            <th className="py-2 px-2.5 text-center whitespace-nowrap">访问量</th>
            <th className="py-2 px-3 text-left whitespace-nowrap">更新时间</th>
            <th className="py-2 pl-2 pr-4 text-center whitespace-nowrap">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#ece9e1]">
          {projects.map((project, index) => {
            const canManage = canManageFn(project);
            const updated = splitDateParts(project.updatedAt);
            const protoUrl = withBasePath(`/p/${project.id}/`);
            const shareUrl = withBasePath(`/s/${project.shareCode}/`);
            const prdUrl = `/projects/${project.id}/documents/prd?from=${fromParam}`;
            const changelogUrl = `/projects/${project.id}/documents/changelog?from=${fromParam}`;

            return (
              <tr key={project.id} className="hover:bg-[#faf9f6] transition-colors">
                <td className="py-2.5 pl-4 pr-2 text-[#9a948a] tabular-nums">
                  {(page - 1) * pageSize + index + 1}
                </td>
                <td className="py-2.5 px-3">
                  <a
                    href={protoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group block max-w-[260px]"
                  >
                    <OverflowTooltip
                      as="div"
                      className="font-semibold text-[#1c1917] group-hover:text-[#0f766e] truncate"
                    >
                      {project.name}
                    </OverflowTooltip>
                    <div className="text-[11.5px] text-[#9a948a] mt-0.5 flex items-center gap-1.5">
                      <span>{formatBytes(project.sizeBytes)}</span>
                      <span>·</span>
                      <span>v.{project.currentRevisionNumber}</span>
                    </div>
                  </a>
                </td>
                <OverflowTooltip
                  as="td"
                  className="py-2.5 px-3 text-[#57534e] max-w-[120px] truncate"
                >
                  {project.groupName || '未分组'}
                </OverflowTooltip>
                <td className="py-2.5 px-3">
                  <OverflowTooltip
                    as="div"
                    className="text-[#292524] text-[12.5px] truncate max-w-[130px]"
                  >
                    {project.departmentName || '-'}
                  </OverflowTooltip>
                  <OverflowTooltip
                    as="div"
                    className="text-[11.5px] text-[#9a948a] truncate max-w-[130px]"
                  >
                    {project.ownerName}
                  </OverflowTooltip>
                </td>
                <td className="py-2.5 px-2.5 text-center">
                  {project.hasPrd ? (
                    <Link
                      to={prdUrl}
                      className="inline-flex items-center justify-center h-[24px] px-2.5 rounded-full border border-[#0f766e]/28 bg-[rgba(15,118,110,0.09)] text-[#0f766e] text-[12px] font-medium hover:bg-[#0f766e] hover:text-white transition-colors whitespace-nowrap"
                    >
                      已收录
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() => onUpdateProject(project)}
                      title={canManage ? '点击上传收录需求说明书' : '暂未收录'}
                      className="inline-flex items-center justify-center h-[24px] px-2.5 rounded-full border border-dashed border-[#d4d0c5] bg-[#fcfbf9] text-[#57534e] text-[12px] font-medium hover:border-solid hover:border-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] hover:text-[#0f766e] disabled:opacity-60 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap"
                    >
                      未收录
                    </button>
                  )}
                </td>
                <td className="py-2.5 px-2.5 text-center">
                  {project.hasChangelog ? (
                    <Link
                      to={changelogUrl}
                      className="inline-flex items-center justify-center h-[24px] px-2.5 rounded-full border border-[#0f766e]/28 bg-[rgba(15,118,110,0.09)] text-[#0f766e] text-[12px] font-medium hover:bg-[#0f766e] hover:text-white transition-colors whitespace-nowrap"
                    >
                      已收录
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() => onUpdateProject(project)}
                      title={canManage ? '点击上传收录迭代记录' : '暂未收录'}
                      className="inline-flex items-center justify-center h-[24px] px-2.5 rounded-full border border-dashed border-[#d4d0c5] bg-[#fcfbf9] text-[#57534e] text-[12px] font-medium hover:border-solid hover:border-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] hover:text-[#0f766e] disabled:opacity-60 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap"
                    >
                      未收录
                    </button>
                  )}
                </td>
                <td className="py-2.5 px-2.5 text-center">
                  <span
                    className={`status-pill ${project.visibility === 'public' ? 'status-pill-teal' : ''}`}
                  >
                    {project.visibility === 'public'
                      ? project.categoryName || '已公开'
                      : '未公开'}
                  </span>
                </td>
                <td className="py-2.5 px-2.5 text-center">
                  {project.shareEnabled ? (
                    <span className="inline-flex items-center gap-1">
                      <a
                        href={shareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="status-pill status-pill-teal hover:underline"
                      >
                        已分享
                      </a>
                      <button
                        type="button"
                        onClick={() => onCopyShareLink(project)}
                        title="复制分享链接"
                        className="w-6 h-6 rounded-[6px] inline-flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </span>
                  ) : (
                    <span className="status-pill">未分享</span>
                  )}
                </td>
                <td className="py-2.5 px-2.5 text-center text-[#57534e] tabular-nums">
                  {project.pv}
                </td>
                <td className="py-2.5 px-3 whitespace-nowrap" title={updated.full}>
                  <div className="text-[12.5px] text-[#57534e] tabular-nums leading-tight">
                    {updated.day}
                  </div>
                  <div className="text-[11px] text-[#9a948a] tabular-nums">{updated.time}</div>
                </td>
                <td className="py-2.5 pl-2 pr-4 text-center">
                  <div className="inline-flex items-center justify-center gap-0.5">
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenShare(project)}
                          title="分享链接"
                          className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] cursor-pointer"
                        >
                          <Share2 className="w-[15px] h-[15px]" />
                        </button>
                        <button
                          type="button"
                          data-cooldown-key={`vis:${project.id}`}
                          onClick={() => onToggleVisibility(project)}
                          title={project.visibility === 'public' ? '切换为私有' : '公开到广场'}
                          className={`w-7 h-7 rounded-[7px] inline-flex items-center justify-center cursor-pointer ${
                            project.visibility === 'public'
                              ? 'text-[#0f766e] bg-[rgba(15,118,110,0.09)]'
                              : 'text-[#57534e] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)]'
                          }`}
                        >
                          <Eye className="w-[15px] h-[15px]" />
                        </button>
                      </>
                    )}

                    <div className="relative" ref={openMenuId === project.id ? menuRef : undefined}>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenMenuId(openMenuId === project.id ? null : project.id)
                        }
                        title="更多操作"
                        className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] cursor-pointer"
                      >
                        <MoreHorizontal className="w-[15px] h-[15px]" />
                      </button>

                      {openMenuId === project.id && (
                        <div className="absolute right-0 top-[calc(100%+4px)] z-40 min-w-[136px] p-1.5 rounded-[12px] border border-[#e5e2da] bg-white shadow-[0_18px_40px_-14px_rgba(28,25,23,0.18)] flex flex-col gap-0.5 text-[12.5px] text-left">
                          {canManage && onEditProject && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onEditProject(project);
                              }}
                              className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] cursor-pointer whitespace-nowrap"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#57534e]" />
                              <span>编辑原型</span>
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onUpdateProject(project);
                              }}
                              className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] cursor-pointer whitespace-nowrap"
                            >
                              <RefreshCw className="w-3.5 h-3.5 text-[#57534e]" />
                              <span>更新原型</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              onOpenRevisions(project);
                            }}
                            className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] cursor-pointer whitespace-nowrap"
                          >
                            <History className="w-3.5 h-3.5 text-[#57534e]" />
                            <span>历史版本</span>
                          </button>
                          <a
                            href={withBasePath(`/api/projects/${project.id}/download`)}
                            onClick={() => setOpenMenuId(null)}
                            className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5 text-[#57534e]" />
                            <span>下载原型</span>
                          </a>
                          {canManage &&
                            (project.previewStatus === 'failed' ||
                              project.previewStatus === 'idle') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onRefreshPreview(project);
                                }}
                                className="h-8 px-2.5 rounded-[8px] flex items-center gap-2 text-[#292524] hover:bg-[#efede8] cursor-pointer whitespace-nowrap"
                              >
                                <RefreshCw className="w-3.5 h-3.5 text-[#57534e]" />
                                <span>重截预览图</span>
                              </button>
                            )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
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
