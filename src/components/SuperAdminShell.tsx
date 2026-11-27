import React, { useState } from 'react';
import {
  BookOpen,
  Building2,
  CreditCard,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Shield,
  ShieldCheck,
  UserCog,
  X,
} from 'lucide-react';
import type { SessionInfo } from '../lib/api';
import { APP_LABELS } from '../config/labels';

interface SuperAdminShellProps {
  session: SessionInfo;
  activePath: string;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onGoToLanding: () => void;
  children: React.ReactNode;
}

const SUPER_ADMIN_NAV = [
  {
    group: 'SaaS Control Plane',
    items: [
      { label: 'Tenants', path: '/super-admin/tenants', icon: Building2 },
      { label: 'Subscription Packages', path: '/super-admin/packages', icon: Layers },
      { label: 'Coupons & Billing', path: '/super-admin/coupons', icon: CreditCard },
      { label: 'Platform Accounting', path: '/super-admin/accounting', icon: BookOpen },
    ],
  },
  {
    group: 'Internal Platform RBAC',
    items: [
      { label: 'Platform Users', path: '/super-admin/users', icon: UserCog },
      { label: 'Platform Roles', path: '/super-admin/roles', icon: ShieldCheck },
      { label: 'Assign Platform Role', path: '/super-admin/roles/assign', icon: KeyRound },
    ],
  },
];

export function SuperAdminShell({
  session,
  activePath,
  onNavigate,
  onLogout,
  onGoToLanding,
  children,
}: SuperAdminShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentLabel =
    SUPER_ADMIN_NAV.flatMap((g) => g.items).find((i) => i.path === activePath)?.label || 'Tenants';

  const sidebar = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-200">
      <div className="border-b border-slate-800 px-5 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-lg bg-teal-600 flex items-center justify-center text-white">
            <Shield className="h-4 w-4" />
          </div>
          <div>
            <div className="font-display text-sm font-bold text-white leading-tight">
              {APP_LABELS.brandName}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-teal-400">
              Super Admin Plane
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav aria-label="Super Admin Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {SUPER_ADMIN_NAV.map((group) => (
          <div key={group.group}>
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {group.group}
            </div>
            <div className="mt-2 space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activePath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => {
                      onNavigate(item.path);
                      setMobileOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white font-semibold'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-800 p-4 space-y-2">
        <div className="text-xs font-semibold text-white truncate">{session.user.name}</div>
        <div className="text-[11px] text-teal-400 truncate">{session.user.roleName}</div>
        <div className="pt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={onGoToLanding}
            className="flex-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            Public Site
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3 w-3" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="hidden lg:block w-[256px] shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {sidebar}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[264px] max-w-[85vw] h-full shadow-xl">{sidebar}</div>
          <button
            type="button"
            aria-label="Dismiss backdrop"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-slate-900/50 cursor-pointer"
          />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-5 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open Super Admin menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-semibold text-teal-700">Platform Control Plane</span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentLabel}</span>
            </div>
          </div>
          <div className="text-xs text-slate-500 font-mono hidden sm:block">{activePath}</div>
        </header>

        <main className="flex-1 p-5 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>

        <footer className="border-t border-slate-200 bg-white px-6 py-3 text-[11px] text-slate-500 flex items-center justify-between">
          <span>&copy; 2026 {APP_LABELS.brandName} · Isolated Super Admin Control Plane</span>
          <span className="font-mono text-slate-400">Multi-Tenant Isolation Active</span>
        </footer>
      </div>
    </div>
  );
}
