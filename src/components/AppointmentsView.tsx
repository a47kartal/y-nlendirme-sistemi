import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Lock,
  Play,
  Plus,
  Search,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  formatTarihSaatTR,
  formatTarihTR,
  getNowTimeStr,
  getStatusStyle,
  getTodayStr,
  isWarningStatus,
  sanitizeAsamNoInput,
  sanitizeMemberIdInput,
} from '../lib/dateUtils';
import {
  createAppointment,
  markAppointmentArrived,
  startAppointmentInterview,
  updateAppointmentDetails,
  updateAppointmentStatus,
} from '../services/firestoreService';
import type {
  Appointment,
  ConsentForm,
  Proje,
  Referral,
  SystemListsConfig,
  UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface AppointmentsViewProps {
  currentUser: UserProfile;
  activeStaff: UserProfile[];
  appointments: Appointment[];
  referrals?: Referral[];
  consentForms?: ConsentForm[];
  systemLists: SystemListsConfig;
  onGoToReferrals: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type PendingApptConfirm =
  | { type: 'arrived'; appt: Appointment }
  | { type: 'start'; appt: Appointment }
  | { type: 'status'; appt: Appointment; durum: Appointment['durum'] };

function formatApptLabel(a: Pick<Appointment, 'memberId' | 'asamNo'>): string {
  if (a.memberId && a.asamNo) return `${a.memberId} · ${a.asamNo}`;
  if (a.memberId) return `Member ID: ${a.memberId}`;
  if (a.asamNo) return `ASAM No: ${a.asamNo}`;
  return 'Randevulu Danışan';
}

function getApptTargetDisplay(a: Pick<Appointment, 'hedefTipi' | 'danismanId' | 'danismanAd' | 'proje'>): string {
  if (a.hedefTipi === 'proje' || !a.danismanId) {
    return `${a.proje} Proje Havuzu`;
  }
  return a.danismanAd || 'Personel';
}

function isAppointmentAssignedToUser(a: Appointment, user: UserProfile): boolean {
  const isProjectTarget = a.hedefTipi === 'proje' || !a.danismanId;
  return isProjectTarget ? a.proje === user.proje : a.danismanId === user.uid;
}

export const AppointmentsView: React.FC<AppointmentsViewProps> = ({
  currentUser,
  activeStaff,
  appointments,
  referrals = [],
  consentForms = [],
  systemLists,
  onGoToReferrals,
  onToast,
}) => {
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');

  const today = getTodayStr();
  const [ownerScope, setOwnerScope] = useState<'all' | 'mine' | 'others'>('all');
  const [viewMode, setViewMode] = useState<'bugun' | 'gelecek' | 'tamamlandi' | 'tumu'>('bugun');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);

  const [memberId, setMemberId] = useState('');
  const [asamNo, setAsamNo] = useState('');
  const [asamManuallyEdited, setAsamManuallyEdited] = useState(false);
  const [hedefTipi, setHedefTipi] = useState<'personel' | 'proje'>('personel');
  const [danismanId, setDanismanId] = useState<string>(currentUser.uid);
  const [proje, setProje] = useState<Proje>(currentUser.proje || systemLists.projeler[0] || '');
  const [staffSearch, setStaffSearch] = useState('');
  const [isTargetPickerOpen, setIsTargetPickerOpen] = useState(false);
  const [randevuTarihi, setRandevuTarihi] = useState(today);
  const [randevuSaati, setRandevuSaati] = useState('10:00');
  const [konu, setKonu] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingApptConfirm | null>(null);

  const myActiveInterview = useMemo(
    () =>
      referrals.find((r) => r.durum === 'Görüşmede' && r.gorusenId === currentUser.uid) || null,
    [referrals, currentUser.uid]
  );

  const referralByIdMap = useMemo(() => {
    const map = new Map<string, Referral>();
    referrals.forEach((r) => map.set(r.id, r));
    return map;
  }, [referrals]);

  const referralByApptIdMap = useMemo(() => {
    const map = new Map<string, Referral>();
    referrals.forEach((r) => {
      if (r.appointmentId) map.set(r.appointmentId, r);
    });
    return map;
  }, [referrals]);

  const activeList = useMemo(
    () =>
      activeStaff
        .filter((s) => s.aktif)
        .sort((a, b) => {
          if (a.uid === currentUser.uid) return -1;
          if (b.uid === currentUser.uid) return 1;
          return a.adSoyad.localeCompare(b.adSoyad, 'tr');
        }),
    [activeStaff, currentUser.uid]
  );

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLocaleLowerCase('tr');
    if (!q) return activeList;
    return activeList.filter(
      (s) =>
        s.adSoyad.toLocaleLowerCase('tr').includes(q) ||
        s.pozisyon.toLocaleLowerCase('tr').includes(q) ||
        s.proje.toLocaleLowerCase('tr').includes(q)
    );
  }, [activeList, staffSearch]);

  const selectedStaff = useMemo(
    () => activeList.find((s) => s.uid === danismanId) || null,
    [activeList, danismanId]
  );

  const projectOptions = useMemo(() => {
    const set = new Set(systemLists.projeler);
    if (proje) set.add(proje);
    return Array.from(set);
  }, [systemLists.projeler, proje]);

  // Automatic historical ASAM No lookup when Member ID is entered
  const historicalAsamNo = useMemo(() => {
    const clean = sanitizeMemberIdInput(memberId);
    if (!clean) return '';
    const refMatch = referrals.find((r) => r.memberId === clean && r.asamNo);
    if (refMatch?.asamNo) return refMatch.asamNo.toLocaleUpperCase('tr');
    const apptMatch = appointments.find((a) => a.memberId === clean && a.asamNo);
    if (apptMatch?.asamNo) return apptMatch.asamNo.toLocaleUpperCase('tr');
    const consentMatch = consentForms.find((c) => c.memberId === clean && c.asamNo);
    if (consentMatch?.asamNo) return consentMatch.asamNo.toLocaleUpperCase('tr');
    return '';
  }, [memberId, referrals, appointments, consentForms]);

  useEffect(() => {
    if (!modalOpen || editingAppt || asamManuallyEdited) return;
    if (historicalAsamNo) {
      setAsamNo(historicalAsamNo);
    } else if (!sanitizeMemberIdInput(memberId)) {
      setAsamNo('');
    }
  }, [modalOpen, editingAppt, asamManuallyEdited, historicalAsamNo, memberId]);

  const scopeCounts = useMemo(() => {
    let mine = 0;
    let others = 0;
    appointments.forEach((a) => {
      if (isAppointmentAssignedToUser(a, currentUser)) mine += 1;
      else others += 1;
    });
    return { mine, others, all: appointments.length };
  }, [appointments, currentUser]);

  const scopedAppointments = useMemo(() => {
    if (ownerScope === 'mine') {
      return appointments.filter((a) => isAppointmentAssignedToUser(a, currentUser));
    }
    if (ownerScope === 'others') {
      return appointments.filter((a) => !isAppointmentAssignedToUser(a, currentUser));
    }
    return appointments;
  }, [appointments, ownerScope, currentUser]);

  const tabCounts = useMemo(() => {
    const isActiveAppt = (a: Appointment) => a.durum !== 'Tamamlandı' && a.durum !== 'İptal';
    return {
      bugun: scopedAppointments.filter(
        (a) => isActiveAppt(a) && (a.randevuTarihi === today || a.gelisTarihi === today)
      ).length,
      gelecek: scopedAppointments.filter(
        (a) => isActiveAppt(a) && (a.randevuTarihi >= today || a.gelisTarihi === today)
      ).length,
      tamamlandi: scopedAppointments.filter((a) => a.durum === 'Tamamlandı').length,
      tumu: scopedAppointments.length,
    };
  }, [scopedAppointments, today]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return scopedAppointments
      .filter((a) => {
        if (viewMode === 'bugun') {
          if (a.durum === 'Tamamlandı' || a.durum === 'İptal') return false;
          if (a.randevuTarihi !== today && a.gelisTarihi !== today) return false;
        } else if (viewMode === 'gelecek') {
          if (a.durum === 'Tamamlandı' || a.durum === 'İptal') return false;
          if (a.randevuTarihi < today && a.gelisTarihi !== today) return false;
        } else if (viewMode === 'tamamlandi') {
          if (a.durum !== 'Tamamlandı') return false;
        }
        if (q) {
          const hay = `${a.memberId} ${a.asamNo} ${a.danismanAd || ''} ${a.proje} ${a.konu} ${a.olusturanAd}`.toLocaleLowerCase('tr');
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (viewMode === 'tamamlandi') {
          return `${b.randevuTarihi} ${b.randevuSaati}`.localeCompare(
            `${a.randevuTarihi} ${a.randevuSaati}`
          );
        }
        return `${a.randevuTarihi} ${a.randevuSaati}`.localeCompare(
          `${b.randevuTarihi} ${b.randevuSaati}`
        );
      });
  }, [scopedAppointments, viewMode, searchQuery, today]);

  const openCreateModal = () => {
    setEditingAppt(null);
    setMemberId('');
    setAsamNo('');
    setAsamManuallyEdited(false);
    setHedefTipi('personel');
    setDanismanId(currentUser.uid);
    setProje(currentUser.proje || systemLists.projeler[0] || '');
    setStaffSearch('');
    setIsTargetPickerOpen(false);
    setRandevuTarihi(today);
    setRandevuSaati('10:00');
    setKonu('');
    setModalOpen(true);
  };

  const openEditModal = (appt: Appointment) => {
    const isProjectTarget = appt.hedefTipi === 'proje' || !appt.danismanId;
    setEditingAppt(appt);
    setMemberId(appt.memberId || '');
    setAsamNo(sanitizeAsamNoInput(appt.asamNo || ''));
    setAsamManuallyEdited(Boolean(appt.asamNo));
    setHedefTipi(isProjectTarget ? 'proje' : 'personel');
    setDanismanId(appt.danismanId || currentUser.uid);
    setProje(appt.proje || currentUser.proje || systemLists.projeler[0] || '');
    setStaffSearch('');
    setIsTargetPickerOpen(false);
    setRandevuTarihi(appt.randevuTarihi || today);
    setRandevuSaati(appt.randevuSaati || '10:00');
    setKonu(appt.konu || '');
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingAppt(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMemberId = sanitizeMemberIdInput(memberId);
    const cleanAsamNo = sanitizeAsamNoInput(asamNo);

    if (hedefTipi === 'personel' && !selectedStaff && !editingAppt?.danismanId) {
      onToast('Lütfen görüşecek personeli seçin.', 'error');
      setIsTargetPickerOpen(true);
      return;
    }
    if (hedefTipi === 'proje' && !proje) {
      onToast('Lütfen görüşecek projeyi seçin.', 'error');
      setIsTargetPickerOpen(true);
      return;
    }

    const resolvedDanismanId =
      hedefTipi === 'personel' ? selectedStaff?.uid || editingAppt?.danismanId || currentUser.uid : null;
    const resolvedDanismanAd =
      hedefTipi === 'personel' ? selectedStaff?.adSoyad || editingAppt?.danismanAd || currentUser.adSoyad : null;
    const resolvedProje =
      hedefTipi === 'personel' ? selectedStaff?.proje || proje : proje;

    const label = formatApptLabel({ memberId: cleanMemberId, asamNo: cleanAsamNo });

    setSubmitting(true);
    try {
      if (editingAppt) {
        await updateAppointmentDetails(editingAppt, currentUser, {
          memberId: cleanMemberId,
          asamNo: cleanAsamNo,
          hedefTipi,
          danismanId: resolvedDanismanId,
          danismanAd: resolvedDanismanAd,
          proje: resolvedProje,
          randevuTarihi,
          randevuSaati,
          konu,
        });
        onToast(`${label} randevusu güncellendi.`);
      } else {
        await createAppointment(currentUser, {
          memberId: cleanMemberId,
          asamNo: cleanAsamNo,
          hedefTipi,
          danismanId: resolvedDanismanId,
          danismanAd: resolvedDanismanAd,
          proje: resolvedProje,
          randevuTarihi,
          randevuSaati,
          konu,
        });
        onToast(`${label} için randevu oluşturuldu.`);
      }
      closeModal();
      setMemberId('');
      setAsamNo('');
      setKonu('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Randevu kaydedilemedi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmAction) return;
    const target = confirmAction.appt;
    const targetLabel = getApptTargetDisplay(target);
    setBusyId(target.id);
    try {
      if (confirmAction.type === 'arrived') {
        await markAppointmentArrived(target, currentUser);
        onToast(
          `${formatApptLabel(target)} geldi olarak işaretlendi; ${targetLabel} görüşmeyi başlatabilir.`
        );
        setConfirmAction(null);
      } else if (confirmAction.type === 'start') {
        await startAppointmentInterview(target, currentUser);
        setConfirmAction(null);
        onToast(`${formatReferralLabel(target)} randevu görüşmesi başlatıldı. Odak moduna geçildi.`);
        onGoToReferrals();
      } else {
        await updateAppointmentStatus(target.id, confirmAction.durum);
        setConfirmAction(null);
        onToast(`Randevu durumu güncellendi: ${confirmAction.durum}`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'İşlem başarısız.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">Randevu Takip</h1>
          <p className="hidden sm:block mt-0.5 text-xs sm:text-sm text-slate-500">
            Danışan geldiğinde &quot;Geldi&quot; işaretleyin, ardından &quot;Görüşmeyi Başlat&quot; ile görüşme penceresine geçin.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span className="sm:hidden">Yeni Randevu</span>
          <span className="hidden sm:inline">Yeni Randevu Ekle</span>
        </button>
      </div>

      {/* Scope Bar: Kendi Randevularım vs Diğer Randevular vs Tümü */}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
        <button
          type="button"
          onClick={() => setOwnerScope('mine')}
          className={`text-left rounded-xl sm:rounded-2xl border p-2.5 sm:p-3.5 transition-colors cursor-pointer ${
            ownerScope === 'mine'
              ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500/30'
              : 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300'
          }`}
        >
          <div className="text-[11px] sm:text-xs font-semibold text-emerald-800 truncate">
            Kendi Randevularım
          </div>
          <div className="mt-0.5 text-lg sm:text-xl font-bold text-emerald-950 tabular-nums">
            {scopeCounts.mine}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOwnerScope('others')}
          className={`text-left rounded-xl sm:rounded-2xl border p-2.5 sm:p-3.5 transition-colors cursor-pointer ${
            ownerScope === 'others'
              ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500/30'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] sm:text-xs font-semibold text-slate-700 truncate">
            Diğer Randevular
          </div>
          <div className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
            {scopeCounts.others}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOwnerScope('all')}
          className={`text-left rounded-xl sm:rounded-2xl border p-2.5 sm:p-3.5 transition-colors cursor-pointer ${
            ownerScope === 'all'
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
          }`}
        >
          <div
            className={`text-[11px] sm:text-xs font-semibold truncate ${
              ownerScope === 'all' ? 'text-slate-200' : 'text-slate-600'
            }`}
          >
            Tüm Randevular
          </div>
          <div
            className={`mt-0.5 text-lg sm:text-xl font-bold tabular-nums ${
              ownerScope === 'all' ? 'text-white' : 'text-slate-900'
            }`}
          >
            {scopeCounts.all}
          </div>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-4">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 overflow-x-auto">
          {(
            [
              { id: 'bugun', label: 'Bugün', count: tabCounts.bugun },
              { id: 'gelecek', label: 'Gelecek Randevular', count: tabCounts.gelecek },
              { id: 'tamamlandi', label: 'Tamamlandı', count: tabCounts.tamamlandi },
              { id: 'tumu', label: 'Tümü', count: tabCounts.tumu },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setViewMode(t.id)}
              className={`min-h-[34px] sm:min-h-[36px] rounded-lg px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                viewMode === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>

        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Member ID, ASAM No, danışman veya proje..."
            className="w-full min-h-[38px] sm:min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
          <CalendarClock className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-800">Randevu kaydı bulunamadı</p>
          <p className="mt-1 text-xs text-slate-500">
            Seçili kişi/tarih filtresine uygun randevu yok.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
          {filtered.map((a) => {
            const statusClass =
              a.durum === 'Geldi'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : a.durum === 'Bekleniyor'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : a.durum === 'Tamamlandı'
                ? 'bg-slate-100 text-slate-700 border-slate-200'
                : 'bg-rose-50 text-rose-700 border-rose-200';

            const isProjectTarget = a.hedefTipi === 'proje' || !a.danismanId;
            const targetDisplay = getApptTargetDisplay(a);
            const isMine = isAppointmentAssignedToUser(a, currentUser);

            const linkedReferral =
              (a.referralId ? referralByIdMap.get(a.referralId) : undefined) ||
              referralByApptIdMap.get(a.id) ||
              null;

            const canMarkArrived = isMine || a.olusturanId === currentUser.uid || isAdmin;
            const canStartInterview =
              isProjectTarget ? a.proje === currentUser.proje : a.danismanId === currentUser.uid;

            const canEditAppt =
              (a.olusturanId === currentUser.uid || isAdmin) &&
              a.durum !== 'İptal' &&
              a.durum !== 'Tamamlandı';

            const isLateDayArrival = Boolean(a.gelisTarihi && a.gelisTarihi !== a.randevuTarihi);

            return (
              <div
                key={a.id}
                className={`flex flex-col justify-between rounded-2xl border p-3 sm:p-4 ${
                  isMine && a.durum !== 'Tamamlandı' && a.durum !== 'İptal'
                    ? 'border-emerald-300 bg-emerald-50/25'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  {/* Mobile-safe header row */}
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="font-mono text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                        {a.memberId ? (
                          <>
                            <span className="font-sans text-[11px] font-semibold text-slate-500 mr-1">
                              Member ID:
                            </span>
                            {a.memberId}
                            {a.asamNo && <span className="text-blue-700"> - {a.asamNo}</span>}
                          </>
                        ) : a.asamNo ? (
                          <>
                            <span className="font-sans text-[11px] font-semibold text-slate-500 mr-1">
                              ASAM No:
                            </span>
                            <span className="text-blue-700">{a.asamNo}</span>
                          </>
                        ) : (
                          <span className="font-sans text-xs font-bold text-slate-900">
                            Randevulu Danışan
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {ownerScope === 'all' && (
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                              isMine
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-600'
                            }`}
                          >
                            {isMine ? 'Sizin Randevunuz' : 'Diğer'}
                          </span>
                        )}
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${statusClass}`}
                        >
                          {a.durum}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] sm:text-xs text-slate-500 tabular-nums">
                      Randevu: {formatTarihSaatTR(a.randevuTarihi, a.randevuSaati)} · {a.proje}
                    </div>
                  </div>

                  <div className="mt-2.5 text-xs text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {isProjectTarget ? (
                      <span>
                        Görüşecek Proje: <strong className="text-[#8B0029]">{a.proje} Proje Havuzu</strong>
                      </span>
                    ) : (
                      <span>
                        Görüşecek Personel: <strong className="text-[#8B0029]">{a.danismanAd}</strong>
                      </span>
                    )}
                    {a.gelisSaati && (
                      <span className="inline-flex items-center gap-1 font-mono text-emerald-700 tabular-nums font-medium">
                        · Geliş: {formatTarihSaatTR(a.gelisTarihi || a.randevuTarihi, a.gelisSaati)}
                        {isLateDayArrival && (
                          <span className="font-sans rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Farklı gün gelişi
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {a.konu && <p className="mt-1.5 text-xs text-slate-600">{a.konu}</p>}

                  {/* Linked Interview Summary (when started or completed) */}
                  {linkedReferral && (linkedReferral.gorusenAd || linkedReferral.sonucNotu) && (
                    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-2 text-[11px] text-slate-700 space-y-1">
                      {linkedReferral.gorusenAd && (
                        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                          <Clock className="h-3 w-3 text-slate-400" />
                          <span>
                            Görüşen: <strong className="text-slate-900">{linkedReferral.gorusenAd}</strong>
                          </span>
                          {linkedReferral.baslangicSaati && (
                            <span>· {linkedReferral.baslangicSaati}</span>
                          )}
                          {linkedReferral.bitisSaati && <span>– {linkedReferral.bitisSaati}</span>}
                        </div>
                      )}
                      {linkedReferral.sonucNotu && (
                        <div className="text-emerald-900">
                          <span className="font-semibold">Görüşme Sonucu: </span>
                          {linkedReferral.sonucNotu}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
                    <span>
                      Oluşturan: {a.olusturanAd} ({formatTarihTR(a.olusturmaTarihi)})
                    </span>
                    {a.durum === 'Geldi' && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                        {linkedReferral?.durum === 'Görüşmede'
                          ? `Görüşmede (${linkedReferral.gorusenAd || ''})`
                          : 'Görüşme başlatılmayı bekliyor'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:gap-2 border-t border-slate-100 pt-2.5">
                  {a.durum === 'Bekleniyor' &&
                    (canMarkArrived ? (
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() => setConfirmAction({ type: 'arrived', appt: a })}
                        className="inline-flex min-h-[40px] sm:min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                      >
                        <UserCheck className="h-4 w-4" />
                        {busyId === a.id ? 'Bildiriliyor...' : 'Geldi İşaretle'}
                      </button>
                    ) : (
                      <div className="inline-flex min-h-[38px] flex-1 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-600">
                        <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>
                          Sadece {targetDisplay} veya {a.olusturanAd} işaretleyebilir
                        </span>
                      </div>
                    ))}

                  {a.durum === 'Geldi' && (
                    <>
                      {linkedReferral?.durum === 'Görüşmede' &&
                      linkedReferral.gorusenId === currentUser.uid ? (
                        <button
                          type="button"
                          onClick={onGoToReferrals}
                          className="inline-flex min-h-[40px] sm:min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                        >
                          <Sparkles className="h-4 w-4 text-emerald-400" />
                          Aktif Görüşmeye Git
                        </button>
                      ) : linkedReferral?.durum === 'Görüşmede' ? (
                        <div className="inline-flex min-h-[38px] flex-1 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-800">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>{linkedReferral.gorusenAd} görüşmede</span>
                        </div>
                      ) : myActiveInterview ? (
                        <button
                          type="button"
                          onClick={onGoToReferrals}
                          className="inline-flex min-h-[40px] sm:min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                        >
                          <Sparkles className="h-4 w-4 text-amber-700" />
                          Aktif Görüşmeniz Devam Ediyor — Ekrana Git
                        </button>
                      ) : canStartInterview ? (
                        <button
                          type="button"
                          disabled={busyId === a.id}
                          onClick={() => setConfirmAction({ type: 'start', appt: a })}
                          className="inline-flex min-h-[40px] sm:min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                        >
                          <Play className="h-4 w-4" />
                          {busyId === a.id ? 'Başlatılıyor...' : 'Görüşmeyi Başlat'}
                        </button>
                      ) : (
                        <div className="inline-flex min-h-[38px] flex-1 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-600">
                          <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>Sadece {targetDisplay} görüşmeyi başlatabilir</span>
                        </div>
                      )}
                    </>
                  )}

                  {canEditAppt && (
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => openEditModal(a)}
                      className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Düzenle
                    </button>
                  )}

                  {a.durum === 'Bekleniyor' && canMarkArrived && (
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => setConfirmAction({ type: 'status', appt: a, durum: 'İptal' })}
                      className="min-h-[40px] sm:min-h-[44px] rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      İptal
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={closeModal}
        >
          <form
            onSubmit={(e) => void handleSave(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xl space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingAppt ? 'Randevuyu Düzenle' : 'Yeni Randevu Oluştur'}
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  {editingAppt
                    ? `Düzenleyen: ${currentUser.adSoyad} · İlk oluşturan: ${editingAppt.olusturanAd}`
                    : `Oluşturan: ${currentUser.adSoyad} · ${formatTarihTR(today)} ${getNowTimeStr()}`}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Member ID</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={memberId}
                  onChange={(e) => setMemberId(sanitizeMemberIdInput(e.target.value))}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 font-mono text-sm tabular-nums focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">ASAM No</label>
                <input
                  type="text"
                  value={asamNo}
                  onChange={(e) => {
                    setAsamManuallyEdited(true);
                    setAsamNo(sanitizeAsamNoInput(e.target.value));
                  }}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 font-mono text-sm uppercase tabular-nums focus:border-blue-700 focus:outline-none"
                />
                {historicalAsamNo && !editingAppt && (
                  <p className="mt-1 text-[11px] font-medium text-emerald-700">
                    Önceki kayıttan getirildi ({historicalAsamNo})
                  </p>
                )}
              </div>
            </div>

            {/* Target Type Selector: Personel OR Proje (like ReferralModal) */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Görüşecek Kişi veya Proje *
              </label>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setHedefTipi('personel');
                    setIsTargetPickerOpen(!selectedStaff);
                  }}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    hedefTipi === 'personel'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Aktif Personel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHedefTipi('proje');
                    setIsTargetPickerOpen(!proje);
                  }}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    hedefTipi === 'proje'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Proje Bazlı Havuz</span>
                </button>
              </div>

              {hedefTipi === 'personel' ? (
                !isTargetPickerOpen && selectedStaff ? (
                  <button
                    type="button"
                    onClick={() => setIsTargetPickerOpen(true)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50/75 px-3.5 py-2.5 text-left transition-colors hover:bg-emerald-50 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-emerald-700">
                        Görüşecek Personel
                      </div>
                      <div className="text-sm font-bold text-[#8B0029] truncate">
                        {selectedStaff.adSoyad}
                        {selectedStaff.uid === currentUser.uid ? ' (Kendiniz)' : ''}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {selectedStaff.pozisyon} · {selectedStaff.proje}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          getStatusStyle(selectedStaff.anlikDurum).bg
                        } ${getStatusStyle(selectedStaff.anlikDurum).text} ${
                          getStatusStyle(selectedStaff.anlikDurum).border
                        }`}
                      >
                        {selectedStaff.anlikDurum}
                      </span>
                      <span className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700">
                        Değiştir
                      </span>
                    </div>
                  </button>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={staffSearch}
                        onChange={(e) => setStaffSearch(e.target.value)}
                        placeholder="Personel adı, pozisyon veya proje ara..."
                        className="w-full min-h-[38px] rounded-xl border border-slate-300 pl-9 pr-3 text-xs focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                    <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                      {filteredStaff.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-500">
                          Uygun aktif personel bulunamadı.
                        </div>
                      ) : (
                        filteredStaff.map((staff) => {
                          const st = getStatusStyle(staff.anlikDurum);
                          const warn = isWarningStatus(staff.anlikDurum);
                          const isSelected = danismanId === staff.uid;
                          return (
                            <button
                              key={staff.uid}
                              type="button"
                              onClick={() => {
                                setDanismanId(staff.uid);
                                setProje(staff.proje);
                                setIsTargetPickerOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                                isSelected ? 'bg-blue-50' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-900 truncate">
                                  {staff.adSoyad}
                                  {staff.uid === currentUser.uid ? ' (Kendiniz)' : ''}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {staff.pozisyon} · {staff.proje}
                                </div>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold shrink-0 ${st.bg} ${st.text} ${st.border}`}
                              >
                                {staff.anlikDurum}
                                {warn && ' !'}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )
              ) : !isTargetPickerOpen && proje ? (
                <button
                  type="button"
                  onClick={() => setIsTargetPickerOpen(true)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-blue-300 bg-blue-50/75 px-3.5 py-2.5 text-left transition-colors hover:bg-blue-50 cursor-pointer"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-blue-700">
                      Görüşecek Proje Havuzu
                    </div>
                    <div className="text-sm font-bold text-[#8B0029]">{proje} Projesi</div>
                    <div className="text-[11px] text-slate-600">
                      Geldi işaretlendiğinde bu projedeki tüm personeller görebilir
                    </div>
                  </div>
                  <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shrink-0">
                    Değiştir
                  </span>
                </button>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {projectOptions.map((proj) => (
                    <button
                      key={proj}
                      type="button"
                      onClick={() => {
                        setProje(proj);
                        setIsTargetPickerOpen(false);
                      }}
                      className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                        proje === proj
                          ? 'border-blue-700 bg-blue-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {proj} Havuzu
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Randevu Tarihi *</label>
                <input
                  type="date"
                  required
                  value={randevuTarihi}
                  onChange={(e) => setRandevuTarihi(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Randevu Saati *</label>
                <input
                  type="time"
                  required
                  value={randevuSaati}
                  onChange={(e) => setRandevuSaati(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Konu / Açıklama</label>
              <textarea
                rows={2}
                value={konu}
                onChange={(e) => setKonu(e.target.value)}
                placeholder="Randevu amacı..."
                className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeModal}
                className="min-h-[42px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {submitting
                  ? 'Kaydediliyor...'
                  : editingAppt
                  ? 'Değişiklikleri Kaydet'
                  : 'Randevuyu Kaydet'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'arrived'
            ? 'Danışan Geldi Bildirimi'
            : confirmAction?.type === 'start'
            ? 'Randevu Görüşmesini Başlat'
            : confirmAction?.durum === 'İptal'
            ? 'Randevuyu İptal Et'
            : 'Randevuyu Tamamla'
        }
        description={
          confirmAction?.type === 'arrived'
            ? `${formatApptLabel(confirmAction.appt)} için ${getApptTargetDisplay(confirmAction.appt)} hedefine "Geldi" bildirimi gönderilecek ve bekleme kuyruğuna eklenecektir${
                confirmAction.appt.randevuTarihi !== today
                  ? ` (geliş tarihi: ${formatTarihTR(today)})`
                  : ''
              }. Ardından "Görüşmeyi Başlat" ile görüşme ekranına geçebilirsiniz.`
            : confirmAction?.type === 'start'
            ? `${formatApptLabel(confirmAction.appt)} randevusu için görüşme başlatılacak ve aktif görüşme ekranına geçilecektir. Tamamlandığında hem Randevu Takip > Tamamlandı sekmesinde hem de Yönlendirmeler > Tamamlandı ve İstatistikler bölümünde görünecektir. Onaylıyor musunuz?`
            : confirmAction?.durum === 'İptal'
            ? `${formatApptLabel(confirmAction.appt)} randevusunu iptal etmek istediğinize emin misiniz?`
            : confirmAction
            ? `${formatApptLabel(confirmAction.appt)} randevusu "Tamamlandı" olarak işaretlenecek. Onaylıyor musunuz?`
            : ''
        }
        confirmLabel={
          confirmAction?.type === 'arrived'
            ? 'Evet, Geldi İşaretle'
            : confirmAction?.type === 'start'
            ? 'Evet, Görüşmeyi Başlat'
            : confirmAction?.durum === 'İptal'
            ? 'Evet, İptal Et'
            : 'Evet, Tamamlandı'
        }
        cancelLabel="Hayır, Vazgeç"
        tone={
          confirmAction?.type === 'arrived' || confirmAction?.type === 'start'
            ? 'success'
            : confirmAction?.durum === 'İptal'
            ? 'danger'
            : 'default'
        }
        loading={Boolean(confirmAction && busyId === confirmAction.appt.id)}
        onConfirm={handleConfirmExecute}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};

function formatReferralLabel(a: Pick<Appointment, 'memberId' | 'asamNo'>): string {
  if (a.memberId && a.asamNo) return `${a.memberId} (${a.asamNo})`;
  if (a.memberId) return a.memberId;
  if (a.asamNo) return a.asamNo;
  return 'Randevulu Danışan';
}
