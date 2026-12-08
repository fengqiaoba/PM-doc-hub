import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  ArrowLeft,
  BarChart3,
  ChevronDown,
  FileText,
  Files,
  FolderKanban,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Tags,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { ROLE_LABELS } from '@pm-doc-hub/shared';
import { useAuth } from '../lib/auth';
import { TopnavHeaderContext, type TopnavDocHeader } from '../lib/topnav-context';
import { OverflowTooltip } from './OverflowTooltip';
import logoImg from '../assets/logo.jpg';

const ROUTE_TRAILS: Record<string, Array<{ label: string; to?: string }>> = {
  '/projects': [{ label: '原型管理', to: '/projects' }, { label: '我的原型' }],
  '/department': [{ label: '原型管理', to: '/projects' }, { label: '部门原型' }],
  '/square': [{ label: '原型管理', to: '/projects' }, { label: '公开广场' }],
  '/documents': [{ label: '文档管理', to: '/documents' }, { label: '我的文档' }],
  '/department-documents': [{ label: '文档管理', to: '/documents' }, { label: '部门文档' }],
  '/admin/invitations': [{ label: '系统管理', to: '/admin/analytics' }, { label: '邀请码' }],
  '/admin/organization': [{ label: '系统管理', to: '/admin/analytics' }, { label: '部门人员' }],
  '/admin/categories': [{ label: '系统管理', to: '/admin/analytics' }, { label: '业务分类' }],
  '/admin/analytics': [{ label: '系统管理', to: '/admin/analytics' }, { label: '平台数据' }],
  '/admin/login-logs': [{ label: '系统管理', to: '/admin/analytics' }, { label: '登录日志' }],
  '/profile': [{ label: '账号', to: '/profile' }, { label: '个人资料' }],
};

interface SideNavItemProps {
  to: string;
  label: string;
  icon: React.ReactNode;
  collapsed: boolean;
  active: boolean;
  onNavigate: () => void;
}

function SideNavItem({ to, label, icon, collapsed, active, onNavigate }: SideNavItemProps) {
  return (
    <Link
      to={to}
      title={collapsed ? label : undefined}
      onClick={onNavigate}
      className={`group relative flex items-center rounded-[10px] text-[13.5px] transition-colors ${
        collapsed
          ? 'w-[42px] h-[40px] justify-center mx-auto'
          : 'w-full h-[36px] px-2.5 gap-2.5'
      } ${
        active
          ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold hover:bg-[rgba(15,118,110,0.13)]'
          : 'text-[#57534e] font-medium hover:bg-[#efede8] hover:text-[#1c1917]'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      {!collapsed && (
        <OverflowTooltip as="span" className="truncate">
          {label}
        </OverflowTooltip>
      )}
    </Link>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [docHeader, setDocHeader] = useState<TopnavDocHeader | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const isAdmin = user?.role === 'super_admin' || user?.role === 'dept_admin';
  const isSuperAdmin = user?.role === 'super_admin';
  const trail = useMemo(() => {
    if (ROUTE_TRAILS[location.pathname]) return ROUTE_TRAILS[location.pathname]!;
    if (/^\/projects\/[^/]+\/documents\/prd$/.test(location.pathname)) {
      return [{ label: '原型管理', to: '/projects' }, { label: '需求说明书' }];
    }
    if (/^\/projects\/[^/]+\/documents\/changelog$/.test(location.pathname)) {
      return [{ label: '原型管理', to: '/projects' }, { label: '迭代记录' }];
    }
    if (/^\/projects\/[^/]+\/documents$/.test(location.pathname)) {
      return [{ label: '原型管理', to: '/projects' }, { label: '原型文档' }];
    }
    if (/^\/documents\/[^/]+$/.test(location.pathname)) {
      return [{ label: '文档管理', to: '/documents' }, { label: '文档预览' }];
    }
    return [{ label: '工作区' }];
  }, [location.pathname]);
  const headerCtx = useMemo(() => ({ setDocHeader }), []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const renderNavSections = (isCollapsed: boolean) => (
    <nav
      className={`flex-1 min-h-0 overflow-y-auto py-0.5 ${
        isCollapsed ? 'w-full space-y-2.5' : 'space-y-4'
      }`}
    >
      <section className="space-y-0.5">
        {isCollapsed ? (
          <div className="h-5 mb-0.5 flex items-center justify-center text-[10.5px] font-medium tracking-[0.04em] text-[#9a948a] select-none">
            原型
          </div>
        ) : (
          <div className="h-6 px-2.5 flex items-center text-[12px] font-medium text-[#9a948a]">
            原型管理
          </div>
        )}
        <SideNavItem
          to="/projects"
          label="我的原型"
          icon={<FolderKanban className="w-[17px] h-[17px]" />}
          collapsed={isCollapsed}
          active={location.pathname === '/projects'}
          onNavigate={() => setMobileNavOpen(false)}
        />
        <SideNavItem
          to="/department"
          label="部门原型"
          icon={<UsersRound className="w-[17px] h-[17px]" />}
          collapsed={isCollapsed}
          active={location.pathname === '/department'}
          onNavigate={() => setMobileNavOpen(false)}
        />
        <SideNavItem
          to="/square"
          label="公开广场"
          icon={<LayoutGrid className="w-[17px] h-[17px]" />}
          collapsed={isCollapsed}
          active={location.pathname === '/square'}
          onNavigate={() => setMobileNavOpen(false)}
        />
      </section>

      <section
        className={`space-y-0.5 ${isCollapsed ? 'pt-2.5 border-t border-[#ece9e1]' : ''}`}
      >
        {isCollapsed ? (
          <div className="h-5 mb-0.5 flex items-center justify-center text-[10.5px] font-medium tracking-[0.04em] text-[#9a948a] select-none">
            文档
          </div>
        ) : (
          <div className="h-6 px-2.5 flex items-center text-[12px] font-medium text-[#9a948a]">
            文档管理
          </div>
        )}
        <SideNavItem
          to="/documents"
          label="我的文档"
          icon={<FileText className="w-[17px] h-[17px]" />}
          collapsed={isCollapsed}
          active={
            location.pathname === '/documents' || /^\/documents\/[^/]+$/.test(location.pathname)
          }
          onNavigate={() => setMobileNavOpen(false)}
        />
        <SideNavItem
          to="/department-documents"
          label="部门文档"
          icon={<Files className="w-[17px] h-[17px]" />}
          collapsed={isCollapsed}
          active={location.pathname === '/department-documents'}
          onNavigate={() => setMobileNavOpen(false)}
        />
      </section>

      {isAdmin && (
        <section
          className={`space-y-0.5 ${isCollapsed ? 'pt-2.5 border-t border-[#ece9e1]' : ''}`}
        >
          {isCollapsed ? (
            <div className="h-5 mb-0.5 flex items-center justify-center text-[10.5px] font-medium tracking-[0.04em] text-[#9a948a] select-none">
              系统
            </div>
          ) : (
            <div className="h-6 px-2.5 flex items-center text-[12px] font-medium text-[#9a948a]">
              系统管理
            </div>
          )}
          <SideNavItem
            to="/admin/invitations"
            label="邀请码"
            icon={<KeyRound className="w-[17px] h-[17px]" />}
            collapsed={isCollapsed}
            active={location.pathname === '/admin/invitations'}
            onNavigate={() => setMobileNavOpen(false)}
          />
          <SideNavItem
            to="/admin/organization"
            label="部门人员"
            icon={<UsersRound className="w-[17px] h-[17px]" />}
            collapsed={isCollapsed}
            active={location.pathname === '/admin/organization'}
            onNavigate={() => setMobileNavOpen(false)}
          />
          {isSuperAdmin && (
            <SideNavItem
              to="/admin/categories"
              label="业务分类"
              icon={<Tags className="w-[17px] h-[17px]" />}
              collapsed={isCollapsed}
              active={location.pathname === '/admin/categories'}
              onNavigate={() => setMobileNavOpen(false)}
            />
          )}
          <SideNavItem
            to="/admin/analytics"
            label="平台数据"
            icon={<BarChart3 className="w-[17px] h-[17px]" />}
            collapsed={isCollapsed}
            active={location.pathname === '/admin/analytics'}
            onNavigate={() => setMobileNavOpen(false)}
          />
          <SideNavItem
            to="/admin/login-logs"
            label="登录日志"
            icon={<ScrollText className="w-[17px] h-[17px]" />}
            collapsed={isCollapsed}
            active={location.pathname === '/admin/login-logs'}
            onNavigate={() => setMobileNavOpen(false)}
          />
        </section>
      )}
    </nav>
  );

  return (
    <TopnavHeaderContext.Provider value={headerCtx}>
      <div
        className={`h-dvh w-full overflow-hidden bg-[#f5f4f0] text-[#292524] grid grid-rows-[46px_minmax(0,1fr)] gap-y-2 gap-x-3 p-[8px_14px_14px] transition-[grid-template-columns] duration-200 ${
          collapsed
            ? 'grid-cols-1 lg:grid-cols-[64px_minmax(0,1fr)]'
            : 'grid-cols-1 lg:grid-cols-[204px_minmax(0,1fr)]'
        }`}
      >
        {/* Row 1: Single-line Sticky Global Topbar aligned 1:1 with the 2-column Shell Grid */}
        <div
          className={`col-span-full relative z-30 h-[46px] grid items-center gap-x-3 min-w-0 ${
            collapsed
              ? 'grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[64px_minmax(0,1fr)]'
              : 'grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[204px_minmax(0,1fr)]'
          }`}
        >
          {/* Row 1 Col 1: Brand Slot (exact same width as Left Sidebar) */}
          <div
            className={`flex items-center gap-2 min-w-0 ${
              collapsed ? 'lg:justify-center' : 'px-0.5'
            }`}
          >
            <button
              type="button"
              data-no-cooldown
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center text-[#57534e] hover:bg-[#efede8] cursor-pointer"
              aria-label="打开主导航"
            >
              <Menu className="w-[18px] h-[18px]" />
            </button>

            <Link
              to="/projects"
              title="文档托管中心"
              className={`flex items-center gap-2.5 ${collapsed ? 'lg:px-0' : 'px-1'}`}
            >
              <img
                src={logoImg}
                alt="文档托管中心"
                className="w-[30px] h-[30px] rounded-full object-cover ring-1 ring-[#e5e2da] shadow-[0_3px_8px_-2px_rgba(28,25,23,0.18)] shrink-0"
              />
              <span
                className={`text-[15px] font-bold text-[#1c1917] tracking-[-0.02em] truncate ${
                  collapsed ? 'lg:hidden' : ''
                }`}
              >
                文档托管中心
              </span>
            </Link>
          </div>

          {/* Row 1 Col 2: Exact Same X & Width as <main> below */}
          <div className="relative h-full min-w-0 flex items-center">
            {docHeader ? (
              <div className="w-full h-full flex items-center px-3 pr-[56px] sm:pr-[152px] xl:pr-3 min-w-0">
                <div className="w-full grid grid-cols-1 xl:grid-cols-[196px_minmax(0,980px)_minmax(144px,196px)] xl:justify-center xl:gap-4 items-center">
                  <div className="hidden xl:block" aria-hidden="true" />
                  <div className="w-full max-w-[980px] mx-auto xl:max-w-none min-w-0 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4">
                    <div className="flex items-center justify-start min-w-0">
                      <Link
                        to={docHeader.backHref}
                        className="inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full bg-white border border-[#e5e2da] shadow-[0_1px_3px_rgba(28,25,23,0.05)] text-[13px] font-medium text-[#1c1917] hover:text-[#0f766e] hover:border-[#0f766e]/35 hover:bg-[rgba(15,118,110,0.09)] transition-colors shrink-0"
                      >
                        <ArrowLeft className="w-[15px] h-[15px]" />
                        <span>{docHeader.backLabel || '返回'}</span>
                      </Link>
                    </div>
                    <h1 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[#1c1917] text-center whitespace-nowrap">
                      {docHeader.title}
                    </h1>
                    <div className="flex items-center justify-end gap-2 min-w-0">
                      {docHeader.meta && (
                        <OverflowTooltip
                          as="span"
                          className="text-[13px] text-[#57534e] text-right truncate max-w-full"
                        >
                          {docHeader.meta}
                        </OverflowTooltip>
                      )}
                      {docHeader.rightSlot}
                    </div>
                  </div>
                  <div className="hidden xl:block" aria-hidden="true" />
                </div>
              </div>
            ) : (
              <nav className="flex-1 flex items-center gap-2 text-[13.5px] text-[#57534e] min-w-0 pr-[56px] sm:pr-[152px] truncate">
                {trail.map((item, idx) => {
                  const isLast = idx === trail.length - 1;
                  return (
                    <React.Fragment key={`${item.label}-${idx}`}>
                      {idx > 0 && <span className="text-[#c2bcb0] text-[13px] shrink-0">/</span>}
                      {item.to && !isLast ? (
                        <Link to={item.to} className="hover:text-[#1c1917] transition-colors shrink-0">
                          {item.label}
                        </Link>
                      ) : (
                        <OverflowTooltip
                          as="span"
                          className={
                            isLast
                              ? 'text-[#1c1917] text-[14px] font-semibold tracking-[-0.01em] truncate'
                              : 'truncate'
                          }
                        >
                          {item.label}
                        </OverflowTooltip>
                      )}
                    </React.Fragment>
                  );
                })}
              </nav>
            )}

            {/* Right User Menu pinned flush-right */}
            {user && (
              <div className="absolute right-0 top-1/2 -translate-y-1/2 z-20 shrink-0" ref={userMenuRef}>
                <button
                  type="button"
                  data-no-cooldown
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="h-[36px] flex items-center gap-2 pl-1.5 pr-2.5 rounded-[10px] hover:bg-[#efede8] transition-colors cursor-pointer"
                >
                  <span className="w-7 h-7 rounded-full bg-[#0f766e] text-white text-[12px] font-semibold flex items-center justify-center shrink-0">
                    {user.displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden sm:grid text-left leading-tight">
                    <OverflowTooltip
                      as="span"
                      disabled={userMenuOpen}
                      className="text-[13px] font-medium text-[#1c1917] max-w-[110px] truncate"
                    >
                      {user.displayName}
                    </OverflowTooltip>
                    <OverflowTooltip
                      as="span"
                      disabled={userMenuOpen}
                      className="text-[11px] text-[#9a948a] max-w-[110px] truncate"
                    >
                      {user.departmentName || ROLE_LABELS[user.role]}
                    </OverflowTooltip>
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#9a948a]" />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-52 bg-white border border-[#e5e2da] rounded-[12px] shadow-[0_18px_40px_-14px_rgba(28,25,23,0.16),0_2px_8px_rgba(28,25,23,0.05)] p-1.5 z-50">
                    <div className="px-2.5 py-2 border-b border-[#ece9e1] mb-1">
                      <OverflowTooltip
                        as="div"
                        className="text-[13px] font-semibold text-[#1c1917] truncate"
                      >
                        {user.displayName}
                      </OverflowTooltip>
                      <OverflowTooltip
                        as="div"
                        className="text-[11.5px] text-[#9a948a] truncate"
                      >
                        @{user.username} · {ROLE_LABELS[user.role]}
                      </OverflowTooltip>
                    </div>
                    <Link
                      to="/profile"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-2.5 h-[34px] rounded-[8px] text-[13px] text-[#292524] hover:bg-[#efede8]"
                    >
                      <UserRound className="w-4 h-4 text-[#57534e]" />
                      <span>个人资料与同步令牌</span>
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-2.5 h-[34px] rounded-[8px] text-[13px] text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>退出登录</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Left Flush Floating Sidebar Paper Card */}
        <aside
          className={`hidden lg:flex flex-col min-h-0 paper-card ${
            collapsed ? 'px-2 pt-3 pb-2.5 items-center' : 'px-2.5 pt-3 pb-2.5'
          }`}
        >
          {renderNavSections(collapsed)}

          <div className="pt-2.5 border-t border-[#ece9e1] w-full">
            <button
              type="button"
              data-no-cooldown
              onClick={() => setCollapsed((v) => !v)}
              title={collapsed ? '展开导航' : '收起导航'}
              className={`flex items-center text-[12.5px] text-[#57534e] hover:bg-[#efede8] hover:text-[#1c1917] transition-colors cursor-pointer ${
                collapsed
                  ? 'w-[42px] h-[38px] justify-center rounded-[10px] mx-auto'
                  : 'w-full h-[34px] px-2.5 gap-2.5 rounded-[9px]'
              }`}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-[17px] h-[17px]" />
              ) : (
                <PanelLeftClose className="w-[17px] h-[17px]" />
              )}
              {!collapsed && <span>收起导航</span>}
            </button>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-[#1c1917]/35 backdrop-blur-[3px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative z-10 w-[264px] max-w-[82vw] h-full bg-white rounded-r-[20px] shadow-2xl p-3 flex flex-col">
              <div className="flex items-center justify-between pb-3 mb-2 border-b border-[#ece9e1]">
                <div className="flex items-center gap-2">
                  <img
                    src={logoImg}
                    alt="文档托管中心"
                    className="w-7 h-7 rounded-full object-cover ring-1 ring-[#e5e2da] shrink-0"
                  />
                  <span className="text-sm font-bold text-[#1c1917]">文档托管中心</span>
                </div>
                <button
                  type="button"
                  data-no-cooldown
                  onClick={() => setMobileNavOpen(false)}
                  className="p-1.5 rounded-lg text-[#57534e] hover:bg-[#efede8] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderNavSections(false)}
            </aside>
          </div>
        )}

        {/* Right Main Content Viewport */}
        <main className="min-h-0 min-w-0 flex flex-col overflow-hidden">{children}</main>
      </div>
    </TopnavHeaderContext.Provider>
  );
}
