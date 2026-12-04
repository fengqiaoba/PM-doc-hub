import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { formatDateTime, type LoginLogItem, type PaginatedResult } from '@pm-doc-hub/shared';
import { apiGet } from '../../lib/api';
import { OverflowTooltip } from '../../components/OverflowTooltip';
import { useToast } from '../../components/Toast';

export function AdminLoginLogsPage() {
  const toast = useToast();
  const [logs, setLogs] = useState<PaginatedResult<LoginLogItem>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 15,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<'all' | 'success' | 'failed'>('all');
  const [usernameInput, setUsernameInput] = useState('');
  const [usernameQuery, setUsernameQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '15' });
      if (status !== 'all') qs.set('status', status);
      if (usernameQuery) qs.set('username', usernameQuery);
      const res = await apiGet<PaginatedResult<LoginLogItem>>(
        `/api/admin/analytics/login-logs?${qs.toString()}`,
      );
      setLogs(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载登录日志失败');
    } finally {
      setLoading(false);
    }
  }, [page, status, usernameQuery, toast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <section className="h-full min-h-0 paper-card flex flex-col overflow-hidden">
      <header className="min-h-[56px] shrink-0 px-5 py-2 border-b border-[#ece9e1] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-[16px] font-semibold text-[#1c1917]">登录日志</h1>
          <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-2 rounded-full bg-[#efede8] text-[#57534e] text-[12px] font-medium tabular-nums">
            {logs.total}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setUsernameQuery(usernameInput.trim());
              setPage(1);
            }}
            className="relative"
          >
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="按账号筛选"
              className="input-paper w-[170px] !pr-8"
            />
            <button
              type="submit"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9a948a] hover:text-[#0f766e] cursor-pointer"
              aria-label="筛选账号"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          </form>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as 'all' | 'success' | 'failed');
              setPage(1);
            }}
            className="input-paper !px-2.5"
          >
            <option value="all">全部结果</option>
            <option value="success">仅成功</option>
            <option value="failed">仅失败</option>
          </select>

          <button type="button" onClick={() => void loadLogs()} className="btn-paper">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>刷新</span>
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-5">
        <div className="overflow-x-auto rounded-[12px] border border-[#e5e2da]">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[#57534e] bg-[#faf9f6] border-b border-[#e5e2da] text-[12px]">
                <th className="py-2.5 px-4 font-semibold">登录时间</th>
                <th className="py-2.5 px-3 font-semibold">账号</th>
                <th className="py-2.5 px-3 font-semibold">状态</th>
                <th className="py-2.5 px-3 font-semibold">原因说明</th>
                <th className="py-2.5 px-3 font-semibold">IP 地址</th>
                <th className="py-2.5 px-4 font-semibold">客户端信息</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ece9e1]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[#9a948a]">
                    正在加载登录审计日志...
                  </td>
                </tr>
              ) : logs.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[#9a948a]">
                    暂无符合条件的登录日志
                  </td>
                </tr>
              ) : (
                logs.items.map((l) => (
                  <tr key={l.id} className="hover:bg-[#faf9f6]">
                    <td className="py-2.5 px-4 text-[#57534e] whitespace-nowrap tabular-nums">
                      {formatDateTime(l.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#1c1917]">{l.username}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`status-pill ${l.success ? 'status-pill-teal' : 'status-pill-danger'}`}
                      >
                        {l.success ? '成功' : '失败'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#57534e]">{l.reason || '-'}</td>
                    <td className="py-2.5 px-3 font-mono text-[12px] text-[#57534e]">
                      {l.ip || '-'}
                    </td>
                    <OverflowTooltip
                      as="td"
                      text={l.userAgent || ''}
                      className="py-2.5 px-4 text-[12px] text-[#9a948a] max-w-[260px] truncate"
                    >
                      {l.userAgent || '-'}
                    </OverflowTooltip>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {logs.total > 0 && (
        <footer className="h-[46px] shrink-0 px-5 border-t border-[#ece9e1] bg-[#faf9f6] flex items-center justify-between text-[12.5px] text-[#57534e]">
          <span>共 {logs.total} 条登录日志</span>
          {logs.totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={logs.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="btn-paper !h-[28px] !px-2 !text-[12px]"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>上一页</span>
              </button>
              <span className="px-2 tabular-nums">
                {logs.page} / {logs.totalPages}
              </span>
              <button
                type="button"
                disabled={logs.page >= logs.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="btn-paper !h-[28px] !px-2 !text-[12px]"
              >
                <span>下一页</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </footer>
      )}
    </section>
  );
}
