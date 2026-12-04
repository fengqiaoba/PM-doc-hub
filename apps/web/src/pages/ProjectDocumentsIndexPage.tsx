import React, { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import type { ProjectItem } from '@pm-doc-hub/shared';
import { apiGet } from '../lib/api';
import { useTopnavHeader } from '../lib/topnav-context';
import { useToast } from '../components/Toast';

export function ProjectDocumentsIndexPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();
  const { setDocHeader } = useTopnavHeader();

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

  useEffect(() => {
    setDocHeader({
      backHref: returnTo,
      backLabel: '返回',
      title: '原型文档',
      meta: project?.name,
      hasToc: false,
    });
    return () => setDocHeader(null);
  }, [returnTo, project?.name, setDocHeader]);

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
    <div className="h-full min-h-0 overflow-y-auto px-3 pr-[56px] sm:pr-[152px] xl:pr-3 pb-10">
      <div className="w-full grid grid-cols-1 xl:grid-cols-[196px_minmax(0,980px)_minmax(144px,196px)] xl:justify-center xl:gap-4 items-start">
        <div className="hidden xl:block" aria-hidden="true" />
        <div className="w-full max-w-[980px] mx-auto xl:max-w-none rounded-[16px] border border-[#e5e2da] bg-white px-6 sm:px-8 py-2 shadow-[0_2px_10px_-6px_rgba(28,25,23,0.06)]">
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
        <div className="hidden xl:block" aria-hidden="true" />
      </div>
    </div>
  );
}
