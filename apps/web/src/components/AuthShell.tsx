import React from 'react';
import { Eye, FolderKanban, Share2 } from 'lucide-react';
import logoImg from '../assets/logo.jpg';

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh w-full bg-[#f5f4f0] grid grid-cols-1 lg:grid-cols-[minmax(420px,0.92fr)_minmax(480px,1.08fr)]">
      {/* Left Warm-Paper Editorial Brand Showcase */}
      <aside className="hidden lg:flex flex-col justify-between p-10 xl:p-14 bg-[#fcfbf9] border-r border-[#e5e2da]">
        <div className="flex items-center gap-3">
          <img
            src={logoImg}
            alt="文档托管中心"
            className="w-10 h-10 rounded-full object-cover ring-1 ring-[#e5e2da] shadow-[0_6px_16px_-4px_rgba(28,25,23,0.22)] shrink-0"
          />
          <span className="text-[16px] font-bold text-[#1c1917] tracking-[-0.02em]">
            文档托管中心
          </span>
        </div>

        <div className="max-w-[440px] space-y-5">
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[12px] font-semibold bg-[rgba(15,118,110,0.09)] text-[#0f766e]">
            产品原型工作区
          </span>
          <h1 className="text-[30px] leading-[1.28] font-bold text-[#1c1917] tracking-[-0.025em]">
            集中托管、预览和分享产品原型
          </h1>
          <p className="text-[14.5px] leading-[1.7] text-[#57534e]">
            统一管理 HTML 交互原型、需求说明书（PRD）与迭代记录，让评审、演示和跨团队协作更顺畅。
          </p>

          <div
            className="mt-6 rounded-[16px] border border-[#e5e2da] bg-white p-4 shadow-[0_12px_32px_-16px_rgba(28,25,23,0.12)] space-y-2.5"
            aria-hidden="true"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#ece9e1] text-[12px]">
              <span className="font-semibold text-[#1c1917]">最近更新</span>
              <span className="text-[#9a948a]">5 个原型</span>
            </div>
            {[
              { name: '客户协作工作台', tag: '协作工具', stat: '295', icon: 'eye' },
              { name: '商品运营管理台', tag: '商业产品', stat: '已分享', icon: 'share' },
              { name: '数据分析驾驶舱', tag: '数据产品', stat: '174', icon: 'eye' },
            ].map((row) => (
              <div
                key={row.name}
                className="flex items-center gap-3 px-2.5 py-2 rounded-[10px] bg-[#faf9f6] border border-[#ece9e1]"
              >
                <span className="w-8 h-8 rounded-[8px] bg-[rgba(15,118,110,0.09)] text-[#0f766e] flex items-center justify-center shrink-0">
                  <FolderKanban className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[#1c1917] truncate">
                    {row.name}
                  </div>
                  <div className="text-[11.5px] text-[#9a948a]">{row.tag}</div>
                </div>
                <span className="inline-flex items-center gap-1 text-[12px] text-[#57534e] shrink-0">
                  {row.icon === 'share' ? (
                    <Share2 className="w-3.5 h-3.5 text-[#0f766e]" />
                  ) : (
                    <Eye className="w-3.5 h-3.5 text-[#9a948a]" />
                  )}
                  <span>{row.stat}</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-[12px] text-[#9a948a]">PM 文档托管中心 · Warm Paper Edition</p>
      </aside>

      {/* Right Clean Auth Form Card */}
      <main className="flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="lg:hidden flex items-center gap-2.5 mb-6">
          <img
            src={logoImg}
            alt="文档托管中心"
            className="w-9 h-9 rounded-full object-cover ring-1 ring-[#e5e2da] shrink-0"
          />
          <span className="text-[16px] font-bold text-[#1c1917]">文档托管中心</span>
        </div>
        <section className="w-full max-w-[430px] bg-white rounded-[20px] border border-[#e5e2da] shadow-[0_20px_44px_-18px_rgba(28,25,23,0.14)] p-7 sm:p-8">
          {children}
        </section>
      </main>
    </div>
  );
}
