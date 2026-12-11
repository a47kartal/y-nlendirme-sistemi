import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  FileCheck2,
  LayoutDashboard,
  LayoutGrid,
  ListOrdered,
  Shield,
  Table2,
  X,
} from 'lucide-react';
import type { AppTab, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface NavigationProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  currentUser: UserProfile;
  pendingReferralsCount: number;
  todayAppointmentsCount: number;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  onSelectTab,
  currentUser,
  pendingReferralsCount,
  todayAppointmentsCount,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);

  const canSeeAdminPanel =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');

  type NavItem = {
    id: AppTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    visible: boolean;
  };

  const rawNavItems: NavItem[] = [
    {
      id: 'waiting_dashboard',
      label: 'Dashboard',
      shortLabel: 'Dashboard',
      icon: LayoutDashboard,
      badge: pendingReferralsCount,
      visible: true,
    },
    {
      id: 'referrals',
      label: 'İç Yönlendirme',
      shortLabel: 'Yönlendir',
      icon: ArrowLeftRight,
      badge: pendingReferralsCount,
      visible: true,
    },
    {
      id: 'appointments',
      label: 'Randevu Takip',
      shortLabel: 'Randevu',
      icon: CalendarClock,
      badge: todayAppointmentsCount,
      visible: true,
    },
    {
      id: 'sirag',
      label: 'Günlük Sıra',
      shortLabel: 'Günlük Sıra',
      icon: ListOrdered,
      visible: true,
    },
    {
      id: 'consent',
      label: 'Rıza Formları',
      shortLabel: 'Rıza',
      icon: FileCheck2,
      visible: canSeeAdminPanel,
    },
    {
      id: 'dynamic',
      label: 'Dinamik Takip',
      shortLabel: 'Takip',
      icon: Table2,
      visible: true,
    },
    {
      id: 'dashboard',
      label: 'İstatistikler',
      shortLabel: 'İstatistik',
      icon: BarChart3,
      visible: true,
    },
    {
      id: 'admin',
      label: 'Yönetim & Arşiv',
      shortLabel: 'Yönetim',
      icon: Shield,
      visible: canSeeAdminPanel,
    },
  ];

  const navItems = rawNavItems.filter((item) => item.visible);

  const hasMobileOverflow = navItems.length > 4;
  const mobilePrimaryItems = hasMobileOverflow ? navItems.slice(0, 4) : navItems;
  const mobileMoreItems = hasMobileOverflow ? navItems.slice(4) : [];
  const isMoreActive = mobileMoreItems.some((i) => i.id === activeTab);

  const mobileGridClass =
    mobilePrimaryItems.length <= 4 && !hasMobileOverflow ? 'grid-cols-4' : 'grid-cols-5';

  return (
    <>
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 border-r border-slate-200 bg-white">
        <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-5">
          <img src="/icon.svg" alt="ASAM" className="h-8 w-8 rounded-lg shrink-0" />
          <div className="min-w-0">
            <span className="block truncate text-sm font-bold text-slate-900">ASAM Vaka Takip</span>
            <span className="block truncate text-[11px] text-slate-500">Kurum İçi Yönlendirme</span>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full min-h-[42px] items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`ml-2 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-blue-50 text-blue-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <PWAInstallButton />
          <div className="text-xs text-slate-500">
            <p className="font-semibold text-slate-800 truncate">{currentUser.adSoyad}</p>
            <p className="truncate">
              {currentUser.proje} · {currentUser.roles.join(', ')}
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Fixed Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden">
        <div className={`grid ${mobileGridClass} h-16 items-center`}>
          {mobilePrimaryItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onSelectTab(item.id);
                }}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 transition-colors cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white tabular-nums">
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {hasMobileOverflow && (
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 transition-colors cursor-pointer ${
                isMoreActive || moreOpen ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="h-5 w-5" />
              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">Modüller</span>
            </button>
          )}
        </div>
      </nav>

      {/* Mobile Modules Bottom Sheet */}
      {moreOpen && hasMobileOverflow && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-900/45 backdrop-blur-xs lg:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-white p-5 pb-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">Diğer Modüller</h3>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2">
              {mobileMoreItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setMoreOpen(false);
                    }}
                    className={`flex w-full min-h-[48px] items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-700 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
              <div className="text-xs text-slate-500">
                <span className="font-semibold text-slate-800">{currentUser.adSoyad}</span> · {currentUser.proje}
              </div>
              <PWAInstallButton />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
