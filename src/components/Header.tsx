import React, { useState, useRef, useEffect } from 'react';
import { signOut } from 'firebase/auth';
import {
  Bell,
  BellOff,
  ChevronDown,
  LogOut,
  Volume2,
  VolumeX,
  CheckCheck,
  BellRing,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { getStatusStyle, isOffDayStatus } from '../lib/dateUtils';
import { PERSONEL_DURUMLARI, type NotificationItem, type PersonelDurumu, type UserProfile } from '../types';
import { changeUserStatus, markNotificationRead } from '../services/firestoreService';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  currentUser: UserProfile;
  statusOptions?: string[];
  notifications: NotificationItem[];
  isMuted: boolean;
  onToggleMute: () => void;
  pushPermission: NotificationPermission | 'unsupported';
  onRequestPush: () => void;
  onNotificationSelect?: (notif: NotificationItem) => void;
  onSignOut?: () => Promise<void> | void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  statusOptions,
  notifications,
  isMuted,
  onToggleMute,
  pushPermission,
  onRequestPush,
  onNotificationSelect,
  onSignOut,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const mergedStatusOptions = React.useMemo(() => {
    const base = statusOptions && statusOptions.length > 0 ? statusOptions : [...PERSONEL_DURUMLARI];
    const set = new Set(base);
    if (!base.some((s) => s.toLocaleLowerCase('tr').includes('tam') && s.toLocaleLowerCase('tr').includes('izin'))) {
      set.add('Tam Gün İzin');
    }
    if (!base.some((s) => s.toLocaleLowerCase('tr').includes('yarım') && s.toLocaleLowerCase('tr').includes('izin'))) {
      set.add('Yarım Gün İzin');
    }
    if (!base.some((s) => isOffDayStatus(s))) {
      set.add('Off Day');
    }
    if (currentUser.anlikDurum) set.add(currentUser.anlikDurum);
    return Array.from(set);
  }, [statusOptions, currentUser.anlikDurum]);

  const unreadCount = notifications.filter((n) => !n.okuyanlar.includes(currentUser.uid)).length;
  const statusStyle = getStatusStyle(currentUser.anlikDurum);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const handleStatusChange = async (newStatus: PersonelDurumu) => {
    setStatusUpdating(true);
    try {
      await changeUserStatus(currentUser, newStatus);
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.okuyanlar.includes(currentUser.uid));
    await Promise.all(
      unread.map((n) => markNotificationRead(n.id, currentUser.uid, n.okuyanlar))
    );
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-13 sm:h-14 max-w-7xl items-center justify-between gap-1.5 px-2.5 sm:px-6">
        {/* Brand (mobile + tablet; desktop sidebar also shows full brand) */}
        <div className="flex items-center gap-2 min-w-0">
          <img src="/icon.svg" alt="ASAM" className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg shrink-0 lg:hidden" />
          <div className="min-w-0">
            <span className="hidden sm:block truncate text-sm font-bold tracking-tight text-slate-900 lg:hidden">
              ASAM Vaka
            </span>
            <span className="hidden lg:block truncate text-sm font-semibold text-slate-900">
              {currentUser.adSoyad}
              <span className="mx-1.5 text-slate-300">·</span>
              <span className="font-normal text-slate-500">
                {currentUser.pozisyon} · {currentUser.proje}
              </span>
            </span>
          </div>
        </div>

        {/* Right Controls: Quick Status Selector + Mute + Notifications + Install + Logout */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Quick Status Selector */}
          <div className="relative">
            <select
              aria-label="Anlık Personel Durumu"
              value={currentUser.anlikDurum}
              disabled={statusUpdating}
              onChange={(e) => void handleStatusChange(e.target.value as PersonelDurumu)}
              className={`min-h-[36px] sm:min-h-[38px] max-w-[106px] sm:max-w-none truncate appearance-none rounded-lg border pl-2 sm:pl-2.5 pr-6 sm:pr-7 text-[11px] sm:text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-700/20 cursor-pointer ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}
            >
              {mergedStatusOptions.map((durum) => (
                <option key={durum} value={durum} className="bg-white text-slate-900">
                  {durum}
                </option>
              ))}
            </select>
            <ChevronDown
              className={`pointer-events-none absolute right-1.5 sm:right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${statusStyle.text}`}
            />
          </div>

          {/* Mute Toggle */}
          <button
            type="button"
            onClick={onToggleMute}
            title={
              isMuted
                ? 'Bildirim sesi kapalı (Açmak için tıklayın)'
                : currentUser.anlikDurum === 'Görüşmede'
                ? 'Görüşmede olduğunuz için ses otomatik sessizde'
                : 'Bildirimleri Sessize Al'
            }
            className={`flex min-h-[36px] min-w-[36px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              isMuted || currentUser.anlikDurum === 'Görüşmede'
                ? 'border-amber-200 bg-amber-50 text-amber-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {isMuted || currentUser.anlikDurum === 'Görüşmede' ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          {/* Quick Desktop Notification Permission Button when not yet granted */}
          {pushPermission === 'default' && (
            <button
              type="button"
              onClick={onRequestPush}
              title="Masaüstü Bildirimlerini Aç"
              className="inline-flex min-h-[36px] sm:min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Bildirimleri Aç</span>
            </button>
          )}

          {/* Notification Bell */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Bildirimler"
              className="relative flex min-h-[36px] min-w-[36px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              {isMuted ? <BellOff className="h-4 w-4 text-slate-500" /> : <Bell className="h-4 w-4" />}
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-11 z-50 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <span className="text-sm font-semibold text-slate-900">
                    Bildirimler ({unreadCount} okunmamış)
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Tümünü Oku
                    </button>
                  )}
                </div>

                {pushPermission === 'default' && (
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-blue-50/70 px-4 py-2.5">
                    <span className="text-xs text-blue-900">
                      Anlık mobil/tarayıcı bildirimleri için izin verin.
                    </span>
                    <button
                      type="button"
                      onClick={onRequestPush}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <BellRing className="h-3 w-3" />
                      Aç
                    </button>
                  </div>
                )}

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-slate-500">
                      Henüz size veya projenize gelen bildirim yok.
                    </div>
                  ) : (
                    notifications.slice(0, 25).map((n) => {
                      const isUnread = !n.okuyanlar.includes(currentUser.uid);
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            void markNotificationRead(n.id, currentUser.uid, n.okuyanlar);
                            onNotificationSelect?.(n);
                            setNotifOpen(false);
                          }}
                          className={`w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 cursor-pointer ${
                            isUnread ? 'bg-blue-50/40' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">{n.baslik}</span>
                            {isUnread && (
                              <span className="text-[10px] font-semibold text-blue-700">Yeni</span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600 leading-snug">{n.mesaj}</p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <div>
            <PWAInstallButton compact />
          </div>

          <button
            type="button"
            onClick={() => void (onSignOut ? onSignOut() : signOut(auth))}
            title="Çıkış Yap"
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-rose-700 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
