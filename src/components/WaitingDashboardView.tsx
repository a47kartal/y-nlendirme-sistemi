import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  cancelReferralWithReason,
  startReferralInterview,
} from '../services/firestoreService';
import type {
  ConsentFolder,
  ConsentForm,
  Referral,
  SiraGItem,
  SystemListsConfig,
  UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';
import { ReferralCard } from './ReferralCard';
import { ReferralModal } from './ReferralModal';

interface WaitingDashboardViewProps {
  currentUser: UserProfile;
  activeStaff: UserProfile[];
  referrals: Referral[];
  consentForms: ConsentForm[];
  systemLists: SystemListsConfig;
  consentFolders: ConsentFolder[];
  siraGItems?: SiraGItem[];
  onGoToReferrals: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

function formatReferralLabel(r: Referral): string {
  if (r.memberId && r.asamNo) return `${r.memberId} (${r.asamNo})`;
  if (r.memberId) return r.memberId;
  if (r.asamNo) return r.asamNo;
  return 'Danışan';
}

export const WaitingDashboardView: React.FC<WaitingDashboardViewProps> = ({
  currentUser,
  activeStaff,
  referrals,
  consentForms,
  systemLists,
  consentFolders,
  siraGItems = [],
  onGoToReferrals,
  onToast,
}) => {
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');

  // Default filter: "Doğrudan Bana Yönlendirilen" selected by default
  const [filterMode, setFilterMode] = useState<'mine' | 'all' | 'other'>('mine');
  const [projectFilter, setProjectFilter] = useState<string>('Tümü');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [chainTarget, setChainTarget] = useState<Referral | null>(null);
  const [editTarget, setEditTarget] = useState<Referral | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [confirmStartRef, setConfirmStartRef] = useState<Referral | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Referral | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  const myActiveInterview = useMemo(
    () =>
      referrals.find(
        (r) => r.durum === 'Görüşmede' && r.gorusenId === currentUser.uid
      ) || null,
    [referrals, currentUser.uid]
  );

  const waitingReferrals = useMemo(
    () => referrals.filter((r) => r.durum === 'Bekliyor'),
    [referrals]
  );

  const waitingDirectForMeCount = useMemo(
    () =>
      waitingReferrals.filter(
        (r) => r.hedefTipi === 'personel' && r.hedefPersonelId === currentUser.uid
      ).length,
    [waitingReferrals, currentUser.uid]
  );

  const waitingProjectForMeCount = useMemo(
    () =>
      waitingReferrals.filter(
        (r) => r.hedefTipi === 'proje' && r.hedefProje === currentUser.proje
      ).length,
    [waitingReferrals, currentUser.proje]
  );

  const otherWaitingCount = Math.max(0, waitingReferrals.length - waitingDirectForMeCount);

  const filteredWaiting = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return waitingReferrals.filter((r) => {
      const isDirectForMe =
        r.hedefTipi === 'personel' && r.hedefPersonelId === currentUser.uid;
      if (filterMode === 'mine' && !isDirectForMe) return false;
      if (filterMode === 'other' && isDirectForMe) return false;

      if (projectFilter !== 'Tümü' && r.hedefProje !== projectFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.memberId} ${r.asamNo} ${r.olusturanAd} ${r.hedefPersonelAd || ''} ${r.hedefProje || ''} ${r.danismanlikTuru} ${r.aciklama} ${r.isRandevulu ? 'randevulu danışan' : ''}`.toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [waitingReferrals, filterMode, projectFilter, searchQuery, currentUser.uid]);

  const handleStartConfirmed = async () => {
    if (!confirmStartRef) return;
    const target = confirmStartRef;
    setBusyId(target.id);
    try {
      await startReferralInterview(target.id, currentUser);
      setConfirmStartRef(null);
      onToast(`${formatReferralLabel(target)} görüşmesi başlatıldı. Odak moduna geçildi.`);
      onGoToReferrals();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Danışan alınamadı.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelConfirmed = async () => {
    if (!cancelTarget) return;
    setBusyId(cancelTarget.id);
    try {
      await cancelReferralWithReason(cancelTarget, currentUser, cancelReason);
      onToast(`${formatReferralLabel(cancelTarget)} yönlendirmesi iptal edildi.`);
      setConfirmCancelOpen(false);
      setCancelTarget(null);
      setCancelReason('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Yönlendirme iptal edilemedi.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 truncate">
            Dashboard · Bekleyen Danışanlar
          </h1>
          <p className="hidden sm:block mt-0.5 text-xs sm:text-sm text-slate-500">
            İç yönlendirme ve gelen randevulu danışanlar anlık olarak listelenir.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setChainTarget(null);
            setEditTarget(null);
            setModalOpen(true);
          }}
          className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span className="sm:hidden">Yeni Yönlendirme</span>
          <span className="hidden sm:inline">Yeni Yönlendirme Aç</span>
        </button>
      </div>

      {/* Compact 3-Column KPI Strip (all clickable to switch filter) */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setFilterMode('mine')}
          className={`text-left rounded-xl sm:rounded-2xl border p-2.5 sm:p-4 transition-colors cursor-pointer ${
            filterMode === 'mine'
              ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500/30'
              : 'border-emerald-200 bg-emerald-50/50 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs font-semibold text-emerald-800">
            <span className="truncate">
              <span className="sm:hidden">Bana Gelen</span>
              <span className="hidden sm:inline">Doğrudan Bana Yönlendirilen</span>
            </span>
            <Users className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
          </div>
          <div className="mt-0.5 sm:mt-1 text-xl sm:text-2xl font-bold text-emerald-950 tabular-nums">
            {waitingDirectForMeCount}
          </div>
          <div className="hidden sm:block mt-0.5 text-[11px] text-emerald-800/85">
            {filterMode === 'mine' ? 'Seçili filtre' : 'Sadece size yapılanlar'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('all')}
          className={`text-left rounded-xl sm:rounded-2xl border p-2.5 sm:p-4 transition-colors cursor-pointer ${
            filterMode === 'all'
              ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-500/30'
              : 'border-amber-200 bg-amber-50/50 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs font-semibold text-amber-800">
            <span className="truncate">
              <span className="sm:hidden">Toplam</span>
              <span className="hidden sm:inline">Toplam Bekleyen Danışan</span>
            </span>
            <Clock className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
          </div>
          <div className="mt-0.5 sm:mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {waitingReferrals.length}
          </div>
          <div className="hidden sm:block mt-0.5 text-[11px] text-amber-800/80">
            {filterMode === 'all' ? 'Seçili filtre' : 'Tüm bekleme kuyruğu'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('other')}
          className={`text-left rounded-xl sm:rounded-2xl border p-2.5 sm:p-4 transition-colors cursor-pointer ${
            filterMode === 'other'
              ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/30'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] sm:text-xs font-semibold text-slate-600 truncate">
            <span className="sm:hidden">Havuz &amp; Diğer</span>
            <span className="hidden sm:inline">Proje Havuzu &amp; Diğer</span>
          </div>
          <div className="mt-0.5 sm:mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {otherWaitingCount}
          </div>
          <div className="hidden sm:block mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {currentUser.proje} havuzunda: {waitingProjectForMeCount}
          </div>
        </button>
      </div>

      {/* Focus Guard when user already has an active interview */}
      {myActiveInterview ? (
        <div className="rounded-2xl sm:rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 p-4 sm:p-6 text-white shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 rounded-lg bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Aktif Görüşmeniz Devam Ediyor</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold">
                {myActiveInterview.memberId ? (
                  <>
                    Member ID:{' '}
                    <span className="font-mono text-emerald-300">{myActiveInterview.memberId}</span>
                    {myActiveInterview.asamNo ? ` - ${myActiveInterview.asamNo}` : ''}
                  </>
                ) : (
                  <span className="font-mono text-emerald-300">
                    {myActiveInterview.asamNo || 'Aktif Görüşme'}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-300">
                Yanlışlıkla başka bir danışanı görüşmeye almamanız için bekleyen danışan kartları aktif görüşmeniz bitene kadar gizlenmiştir.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToReferrals}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 shrink-0 cursor-pointer"
            >
              <span>Aktif Görüşme Ekranına Git</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Compact Filter Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-3.5 space-y-2">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Member ID, ASAM No, kişi veya açıklama ara..."
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2">
                <select
                  aria-label="Görünüm Filtresi"
                  value={filterMode}
                  onChange={(e) => setFilterMode(e.target.value as 'mine' | 'all' | 'other')}
                  className="min-h-[40px] rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 sm:px-3 text-xs font-semibold text-emerald-900 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="mine">Bana Yönlendirilen ({waitingDirectForMeCount})</option>
                  <option value="all">Tüm Bekleyenler ({waitingReferrals.length})</option>
                  <option value="other">Proje Havuzu &amp; Diğer ({otherWaitingCount})</option>
                </select>

                <select
                  aria-label="Proje Havuzu Filtresi"
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
                >
                  <option value="Tümü">Tüm Projeler</option>
                  {systemLists.projeler.map((p) => (
                    <option key={p} value={p}>
                      {p} Havuzu
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Waiting Cards Grid */}
          {filteredWaiting.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 text-center space-y-2.5">
              <p className="text-sm font-semibold text-slate-800">
                {filterMode === 'mine'
                  ? 'Doğrudan sizi bekleyen danışan kaydı bulunmuyor'
                  : 'Seçili filtrede bekleyen danışan kaydı bulunmuyor'}
              </p>
              <p className="text-xs text-slate-500">
                {filterMode === 'mine' && waitingReferrals.length > 0
                  ? `Kurum genelinde bekleyen ${waitingReferrals.length} danışan var.`
                  : 'Yeni bir yönlendirme açabilir veya arama/filtre seçimini değiştirebilirsiniz.'}
              </p>
              {filterMode === 'mine' && waitingReferrals.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  Tüm Bekleyenleri Göster ({waitingReferrals.length})
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 sm:gap-3">
              {filteredWaiting.map((r) => (
                <ReferralCard
                  key={r.id}
                  referral={r}
                  currentUser={currentUser}
                  isAdmin={isAdmin}
                  busyId={busyId}
                  onStartInterview={(ref) => setConfirmStartRef(ref)}
                  onEditReferral={(ref) => {
                    setChainTarget(null);
                    setEditTarget(ref);
                    setModalOpen(true);
                  }}
                  onForwardReferral={(ref) => {
                    setEditTarget(null);
                    setChainTarget(ref);
                    setModalOpen(true);
                  }}
                  onCancelReferral={(ref) => {
                    setCancelTarget(ref);
                    setCancelReason('');
                  }}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* New / Edit / Forward Modal */}
      {modalOpen && (
        <ReferralModal
          currentUser={currentUser}
          activeStaff={activeStaff}
          referrals={referrals}
          consentForms={consentForms}
          systemLists={systemLists}
          consentFolders={consentFolders}
          siraGItems={siraGItems}
          initialReferral={chainTarget}
          editingReferral={editTarget}
          onClose={() => {
            setModalOpen(false);
            setChainTarget(null);
            setEditTarget(null);
          }}
          onCreated={(msg) => onToast(msg, 'success')}
        />
      )}

      {/* Confirm Start Interview */}
      <ConfirmModal
        isOpen={Boolean(confirmStartRef)}
        title="Görüşmeyi Al ve Başlat"
        description={
          confirmStartRef
            ? `${formatReferralLabel(confirmStartRef)} danışanı için görüşme başlatılacak ve diğer bekleyen kayıtların yanlışlıkla alınmasını önlemek için odak moduna geçilecek. Onaylıyor musunuz?`
            : ''
        }
        confirmLabel="Evet, Görüşmeyi Al"
        cancelLabel="Hayır, İptal"
        tone="success"
        loading={Boolean(confirmStartRef && busyId === confirmStartRef.id)}
        onConfirm={handleStartConfirmed}
        onCancel={() => setConfirmStartRef(null)}
      />

      {/* Cancel Reason Modal */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          onClick={() => setCancelTarget(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (cancelReason.trim().length < 2) {
                onToast('Lütfen geçerli bir iptal gerekçesi giriniz.', 'error');
                return;
              }
              setConfirmCancelOpen(true);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-700">
                <AlertCircle className="h-5 w-5 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">Yönlendirmeyi İptal Et</h3>
                  <p className="font-mono text-xs text-slate-500">
                    {formatReferralLabel(cancelTarget)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                İptal Gerekçesi *
              </label>
              <textarea
                rows={3}
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Örn: Yanlış personele yönlendirildi / Danışan ayrıldı..."
                className="mt-1.5 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 focus:border-rose-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="min-h-[42px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                className="min-h-[42px] rounded-xl bg-rose-700 px-4 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
              >
                İptal İşlemine Geç
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Cancel Referral */}
      <ConfirmModal
        isOpen={confirmCancelOpen}
        title="İptali Onayla"
        description={
          cancelTarget
            ? `${formatReferralLabel(cancelTarget)} yönlendirmesi "${cancelReason.trim()}" gerekçesiyle iptal edilecek ve yönlendirene bildirim gidecek. Emin misiniz?`
            : ''
        }
        confirmLabel="Evet, Yönlendirmeyi İptal Et"
        cancelLabel="Hayır, Vazgeç"
        tone="danger"
        loading={Boolean(cancelTarget && busyId === cancelTarget.id)}
        onConfirm={handleCancelConfirmed}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </div>
  );
};
