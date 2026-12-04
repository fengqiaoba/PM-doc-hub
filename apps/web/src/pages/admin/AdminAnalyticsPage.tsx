import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Database,
  Eye,
  FolderKanban,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  formatBytes,
  formatDateTime,
  type AnalyticsOverviewResponse,
} from '@pm-doc-hub/shared';
import { apiGet, apiPost, withBasePath } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { OverflowTooltip } from '../../components/OverflowTooltip';
import { useToast } from '../../components/Toast';

function formatNowWithSeconds(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function AdminAnalyticsPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null);
  const [refreshedAt, setRefreshedAt] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  const [backingUp, setBackingUp] = useState(false);

  const loadOverview = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await apiGet<AnalyticsOverviewResponse>('/api/admin/analytics/overview');
      setOverview(res);
      setRefreshedAt(formatNowWithSeconds());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载平台数据失败');
    } finally {
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleTriggerBackup = async () => {
    setBackingUp(true);
    try {
      await apiPost('/api/admin/analytics/backup');
      toast.success('SQLite 在线热备份已完成');
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '触发备份失败');
    } finally {
      setBackingUp(false);
    }
  };

  if (!overview) {
    return (
      <div className="h-full flex items-center justify-center text-[13.5px] text-[#9a948a]">
        正在加载平台数据看板...
      </div>
    );
  }

  const maxPv = Math.max(1, ...overview.trend14Days.map((d) => d.pv));
  const storagePercent = Math.min(
    100,
    Math.round((overview.storage.dataDirBytes / Math.max(1, overview.storage.budgetBytes)) * 100),
  );

  return (
    <div className="h-full min-h-0 flex flex-col gap-3 overflow-y-auto lg:overflow-hidden">
      {/* Row 1: Compact Header Bar */}
      <header className="paper-card h-[52px] shrink-0 px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[16px] font-semibold text-[#1c1917] shrink-0">平台数据</h1>
          <span className="text-[12px] text-[#9a948a] hidden sm:inline truncate">
            活跃趋势 · 热门访问 · 存储空间预算 · SQLite 在线热备份
          </span>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void loadOverview()}
          className="btn-paper !h-[30px]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>刷新数据</span>
        </button>
      </header>

      {/* Row 2: 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        {[
          {
            label: '托管项目总数',
            value: overview.summary.projectCount,
            sub: `公开广场 ${overview.summary.publicProjectCount} 个`,
            icon: <FolderKanban className="w-4 h-4" />,
          },
          {
            label: '团队成员总数',
            value: overview.summary.userCount,
            sub: `启用账号 ${overview.summary.activeUserCount} 人`,
            icon: <Users className="w-4 h-4" />,
          },
          {
            label: '累计访问 PV / UV',
            value: `${overview.summary.totalPv} / ${overview.summary.totalUv}`,
            sub: '含工作区与外部分享',
            icon: <Eye className="w-4 h-4" />,
          },
          {
            label: '近 30 天发布活跃',
            value: overview.summary.uploadsLast30Days + overview.summary.updatesLast30Days,
            sub: `新传 ${overview.summary.uploadsLast30Days} · 更新 ${overview.summary.updatesLast30Days}`,
            icon: <Activity className="w-4 h-4" />,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-[14px] border border-[#e5e2da] bg-white px-4 py-3.5 flex items-start justify-between gap-3 shadow-[0_2px_10px_-6px_rgba(28,25,23,0.06)]"
          >
            <div>
              <div className="text-[12px] text-[#57534e]">{kpi.label}</div>
              <div className="mt-1 text-[21px] font-bold text-[#1c1917] tabular-nums leading-tight">
                {kpi.value}
              </div>
              <div className="mt-1 text-[11.5px] text-[#9a948a]">{kpi.sub}</div>
            </div>
            <span className="w-9 h-9 rounded-[11px] bg-[rgba(15,118,110,0.09)] text-[#0f766e] flex items-center justify-center shrink-0">
              {kpi.icon}
            </span>
          </div>
        ))}
      </div>

      {/* Row 3 (Flex-1): 14-day Trend + Hot Projects Ranking */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 flex-1 min-h-[210px]">
        <div className="lg:col-span-2 paper-card p-4 flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 shrink-0 mb-2">
            <h2 className="text-[14.5px] font-semibold text-[#1c1917]">近 14 天访问与发布趋势</h2>
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[#9a948a] tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              <span>刷新时间：{refreshedAt || '-'}</span>
            </span>
          </div>

          <div className="flex-1 min-h-[120px] flex items-end gap-2 pt-3">
            {overview.trend14Days.map((d) => {
              const heightPct = Math.max(5, Math.round((d.pv / maxPv) * 100));
              const ops = d.uploads + d.updates;
              return (
                <div key={d.date} className="flex-1 h-full flex flex-col items-center justify-end gap-1 min-w-0">
                  <div className="text-[10px] tabular-nums text-[#57534e]">{d.pv || ''}</div>
                  <div className="w-full flex-1 flex items-end justify-center min-h-[56px]">
                    <div
                      title={`${d.date} · PV ${d.pv} / UV ${d.uv} · 新增 ${d.uploads} / 更新 ${d.updates}`}
                      className="w-full max-w-[24px] rounded-t-[5px] bg-[#0f766e]/85 hover:bg-[#0f766e] transition-colors"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-[#9a948a] truncate">{d.date.slice(5)}</div>
                  <div className="text-[10px] text-[#0f766e] tabular-nums leading-none">
                    {ops > 0 ? `+${ops}` : '·'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="paper-card p-4 flex flex-col min-h-0">
          <h2 className="text-[14.5px] font-semibold text-[#1c1917] mb-2.5 shrink-0">热门访问排行</h2>
          <div className="space-y-1.5 flex-1 min-h-0 overflow-y-auto pr-1">
            {overview.topProjects.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[12.5px] text-[#9a948a]">
                暂无访问数据
              </div>
            ) : (
              overview.topProjects.map((p, idx) => (
                <div key={p.id} className="flex items-center justify-between gap-2 text-[12.5px] py-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-[6px] flex items-center justify-center text-[11px] font-bold shrink-0 ${
                        idx < 3 ? 'bg-[#0f766e] text-white' : 'bg-[#efede8] text-[#57534e]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <OverflowTooltip
                      as="a"
                      href={withBasePath(`/p/${p.id}/`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[#1c1917] hover:text-[#0f766e] truncate"
                    >
                      {p.name}
                    </OverflowTooltip>
                  </div>
                  <span className="shrink-0 tabular-nums text-[#9a948a] text-[12px]">
                    {p.pv} PV
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Row 4: Compact Storage Budget + SQLite Online Hot Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 shrink-0">
        <div className="paper-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-[9px] bg-[rgba(15,118,110,0.09)] text-[#0f766e] flex items-center justify-center">
                <HardDrive className="w-4 h-4" />
              </span>
              <h2 className="text-[14px] font-semibold text-[#1c1917]">磁盘空间预算与安全预留</h2>
            </div>
            <span
              className={`status-pill ${
                overview.storage.warningLevel === 'critical'
                  ? 'status-pill-danger'
                  : overview.storage.warningLevel === 'warning'
                    ? 'status-pill-amber'
                    : 'status-pill-teal'
              }`}
            >
              {overview.storage.warningLevel === 'normal'
                ? '健康'
                : overview.storage.warningLevel === 'warning'
                  ? '空间偏紧'
                  : '容量告警'}
            </span>
          </div>

          {overview.storage.warningMessage && (
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-[#fef3c7] text-[11.5px] text-[#b45309]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{overview.storage.warningMessage}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[#57534e]">DATA_DIR 已占用 / 预算上限</span>
              <span className="font-semibold text-[#1c1917] tabular-nums">
                {formatBytes(overview.storage.dataDirBytes)} / {formatBytes(overview.storage.budgetBytes)} ({storagePercent}%)
              </span>
            </div>
            <div className="h-[7px] bg-[#efede8] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(2, storagePercent)}%`,
                  background:
                    overview.storage.warningLevel === 'critical'
                      ? '#c4320a'
                      : 'linear-gradient(90deg, #0f766e, #14b8a6)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 text-[11.5px]">
            {[
              { k: 'SQLite 主库', v: overview.storage.dbBytes },
              { k: '原型快照', v: overview.storage.prototypesBytes },
              { k: 'WebP 预览', v: overview.storage.previewsBytes },
              { k: '热备份存档', v: overview.storage.backupsBytes },
            ].map((item) => (
              <div key={item.k} className="px-2.5 py-2 rounded-[10px] bg-[#fcfbf9] border border-[#e5e2da]">
                <div className="text-[#9a948a] text-[11px] truncate">{item.k}</div>
                <div className="font-semibold text-[#1c1917] mt-0.5 tabular-nums">
                  {formatBytes(item.v)}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="paper-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-[9px] bg-[rgba(15,118,110,0.09)] text-[#0f766e] flex items-center justify-center">
                <Database className="w-4 h-4" />
              </span>
              <h2 className="text-[14px] font-semibold text-[#1c1917]">SQLite 在线热备份</h2>
            </div>
            {user?.role === 'super_admin' && (
              <button
                type="button"
                disabled={backingUp}
                onClick={handleTriggerBackup}
                className="btn-primary !h-[28px] !px-2.5 !text-[12px]"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{backingUp ? '备份中...' : '一键立即备份'}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-[11.5px]">
            <div className="px-2.5 py-2 rounded-[10px] bg-[#fcfbf9] border border-[#e5e2da]">
              <div className="text-[#9a948a] text-[11px]">最近状态</div>
              <div className="font-semibold mt-0.5 text-[#1c1917]">
                {overview.backup.lastStatus === 'success'
                  ? '成功'
                  : overview.backup.lastStatus === 'failed'
                    ? '失败'
                    : '尚未备份'}
              </div>
            </div>
            <div className="px-2.5 py-2 rounded-[10px] bg-[#fcfbf9] border border-[#e5e2da]">
              <div className="text-[#9a948a] text-[11px]">最近时间</div>
              <OverflowTooltip as="div" className="font-semibold mt-0.5 text-[#1c1917] tabular-nums truncate">
                {formatDateTime(overview.backup.lastBackupAt)}
              </OverflowTooltip>
            </div>
            <div className="px-2.5 py-2 rounded-[10px] bg-[#fcfbf9] border border-[#e5e2da]">
              <div className="text-[#9a948a] text-[11px]">保留份数</div>
              <div className="font-semibold mt-0.5 text-[#1c1917] tabular-nums">
                {overview.backup.backupCount} / {overview.backup.retentionCount}
              </div>
            </div>
          </div>

          <div className="max-h-[68px] overflow-y-auto border border-[#e5e2da] rounded-[10px] divide-y divide-[#ece9e1] text-[11.5px]">
            {overview.backup.backups.length === 0 ? (
              <div className="py-3.5 text-center text-[#9a948a]">暂无备份文件，点击右上角立即生成</div>
            ) : (
              overview.backup.backups.map((b) => (
                <div key={b.fileName} className="px-3 py-1.5 flex items-center justify-between">
                  <OverflowTooltip as="span" className="font-mono text-[#292524] truncate">
                    {b.fileName}
                  </OverflowTooltip>
                  <span className="text-[#9a948a] shrink-0 ml-2 tabular-nums">
                    {formatBytes(b.sizeBytes)} · {formatDateTime(b.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
