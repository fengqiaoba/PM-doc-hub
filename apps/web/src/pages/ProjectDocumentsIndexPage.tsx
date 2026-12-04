import React, { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import type { ProjectItem } from '@pm-doc-hub/shared';
import { apiGet } from '../lib/api';
import { useToast } from '../components/Toast';

export function ProjectDocumentsIndexPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();

  const returnTo = searchParams.get('from') || '/projects';
  const [project, setProject] = useState<ProjectItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    apiGet<{ item: ProjectItem }>(`/api/projects/${id}`)
      .then((res) => setProject(res.item))
      .catch((err) => toast.error(err instanceof Error ? err.message : '加载原型文档信息失败'))
      .finally(() => setLoading(false));
  }, [id, toast]);

  const currentHref = `${location.pathname}${location.search}`;
  const fromParam = encodeURIComponent(currentHref);

  const rows = [
    {
      kind: 'prd' as const,
      label: '需求说明书',
      available: Boolean(project?.hasPrd),
      displayName: `${project?.prdFileName || '需求说明书.md'}${project?.prdVersion ? ` (${project.prdVersion})` : ''}`,
    },
    {
      kind: 'changelog' as const,
      label: '迭代记录',
      available: Boolean(project?.hasChangelog),
      displayName: `${project?.changelogFileName || '迭代记录.md'}${project?.changelogVersion ? ` (${project.changelogVersion})` : ''}`,
    },
  ];

  return (
    <div className="h-full min-h-0 overflow-y-auto px-4 pb-10">
      <div className="w-full max-w-[1040px] mx-auto space-y-2.5">
        <header className="w-full min-w-0 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 min-h-[34px]">
          <div className="flex items-center justify-start min-w-0">
            <Link
              to={returnTo}
              className="inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full bg-white border border-[#e5e2da] shadow-[0_1px_3px_rgba(28,25,23,0.05)] text-[13px] font-medium text-[#1c1917] hover:text-[#0f766e] hover:border-[#0f766e]/35 hover:bg-[rgba(15,118,110,0.09)] transition-colors shrink-0"
            >
              <ArrowLeft className="w-[15px] h-[15px]" />
              <span>返回</span>
            </Link>
          </div>
          <h1 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[#1c1917] text-center whitespace-nowrap">
            原型文档
          </h1>
          <div className="flex items-center justify-end min-w-0">
            {project?.name && (
              <span
                className="text-[13px] text-[#57534e] text-right truncate max-w-full"
                title={project.name}
              >
                {project.name}
              </span>
            )}
          </div>
        </header>

        <div className="w-full rounded-[16px] border border-[#e5e2da] bg-white px-6 sm:px-8 py-2 shadow-[0_2px_10px_-6px_rgba(28,25,23,0.06)]">
          {loading ? (
            <div className="py-12 text-center text-[13.5px] text-[#9a948a]">正在加载原型文档...</div>
          ) : !project ? (
            <div className="py-12 text-center text-[13.5px] text-[#9a948a]">未找到对应项目</div>
          ) : (
            <div className="divide-y divide-[#ece9e1]" aria-label="原型文档">
              {rows.map((row) => (
                <div
                  key={row.kind}
                  className="flex flex-wrap items-center justify-between gap-3 py-4 text-[14px]"
                >
                  <b className="font-semibold text-[#1c1917]">{row.label}</b>
                  {row.available ? (
                    <Link
                      to={`/projects/${project.id}/documents/${row.kind}?from=${fromParam}`}
                      className="text-[#134e4a] underline underline-offset-2 hover:text-[#0f766e]"
                    >
                      {row.displayName}
                    </Link>
                  ) : (
                    <span className="text-[#9a948a]">暂未上传</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
