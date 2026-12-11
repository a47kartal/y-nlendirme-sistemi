import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Info,
  ListOrdered,
  Lock,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { getStatusStyle, getTodayStr } from '../lib/dateUtils';
import {
  getEffectiveSiraGQueue,
  getTodayInterviewCountMap,
  type EffectiveQueueEntry,
} from '../lib/queueUtils';
import {
  addStaffToSiraG,
  removeStaffFromSiraG,
  rotateSiraGNext,
  swapSiraGOrder,
  syncSiraGForNewDay,
} from '../services/firestoreService';
import {
  DAILY_INTERVIEW_QUOTA,
  type Referral,
  type SiraGItem,
  type UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface SiraGViewProps {
  currentUser: UserProfile;
  activeStaff: UserProfile[];
  siraGItems: SiraGItem[];
  referrals: Referral[];
  siraGPermissionError?: boolean;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SiraGView: React.FC<SiraGViewProps> = ({
  currentUser,
  activeStaff,
  siraGItems,
  referrals,
  siraGPermissionError = false,
  onToast,
}) => {
  const today = getTodayStr();
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');

  const [selectedAddUid, setSelectedAddUid] = useState('');
  const [busy, setBusy] = useState(false);

  const [confirmAssignEntry, setConfirmAssignEntry] = useState<EffectiveQueueEntry | null>(null);
  const [confirmRemoveItem, setConfirmRemoveItem] = useState<SiraGItem | null>(null);
  const syncedDateRef = useRef<string>('');

  // Auto-reset stale daily counts when a new day starts
  useEffect(() => {
    if (!isAdmin || siraGItems.length === 0) return;
    const hasStale = siraGItems.some((item) => item.tarih !== today);
    if (hasStale && syncedDateRef.current !== today) {
      syncedDateRef.current = today;
      void syncSiraGForNewDay(siraGItems);
    }
  }, [isAdmin, siraGItems, today]);

  const orderedQueue = useMemo(
    () => [...siraGItems].sort((a, b) => a.siraNo - b.siraNo),
    [siraGItems]
  );

  const dailyCountMap = useMemo(
    () => getTodayInterviewCountMap(referrals, siraGItems, today),
    [referrals, siraGItems, today]
  );

  const effectiveQueue = useMemo(
    () => getEffectiveSiraGQueue(siraGItems, activeStaff, dailyCountMap, today),
    [siraGItems, activeStaff, dailyCountMap, today]
  );

  const effectiveById = useMemo(() => {
    const map = new Map<string, EffectiveQueueEntry>();
    effectiveQueue.forEach((e) => map.set(e.item.id, e));
    return map;
  }, [effectiveQueue]);

  const effectiveNext = effectiveQueue[0] || null;
  const quotaReachedMembers = useMemo(
    () => effectiveQueue.filter((e) => e.quotaReached),
    [effectiveQueue]
  );
  const allQuotaReached =
    effectiveQueue.length > 0 && quotaReachedMembers.length === effectiveQueue.length;

  const hasSkippedFront = useMemo(() => {
    if (!effectiveNext || orderedQueue.length === 0) return false;
    return orderedQueue[0].id !== effectiveNext.item.id;
  }, [effectiveNext, orderedQueue]);

  const availableToAdd = useMemo(() => {
    const existingIds = new Set(orderedQueue.map((i) => i.userId));
    return activeStaff
      .filter((s) => s.aktif && !existingIds.has(s.uid))
      .sort((a, b) => a.adSoyad.localeCompare(b.adSoyad, 'tr'));
  }, [activeStaff, orderedQueue]);

  const staffById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    activeStaff.forEach((s) => map.set(s.uid, s));
    return map;
  }, [activeStaff]);

  const handleAdd = async () => {
    if (!isAdmin) return;
    const staff = availableToAdd.find((s) => s.uid === selectedAddUid);
    if (!staff) return;
    setBusy(true);
    try {
      await addStaffToSiraG(staff, orderedQueue.length);
      setSelectedAddUid('');
      onToast(`${staff.adSoyad} Günlük Sıra listesine eklendi.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Eklenemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    if (!isAdmin) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= orderedQueue.length) return;
    setBusy(true);
    try {
      await swapSiraGOrder(orderedQueue[index], orderedQueue[targetIdx]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Sıra güncellenemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveConfirmed = async () => {
    if (!isAdmin || !confirmRemoveItem) return;
    setBusy(true);
    try {
      await removeStaffFromSiraG(confirmRemoveItem.id, orderedQueue);
      onToast(`${confirmRemoveItem.userAd} sıradan çıkarıldı.`);
      setConfirmRemoveItem(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Çıkarılamadı.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignNextConfirmed = async () => {
    if (!isAdmin || !confirmAssignEntry) return;
    setBusy(true);
    try {
      await rotateSiraGNext(
        orderedQueue,
        confirmAssignEntry.item,
        confirmAssignEntry.dailyCount + 1
      );
      onToast(
        `İlk görüşme ${confirmAssignEntry.item.userAd} personeline atandı ve sıra güncellendi.`
      );
      setConfirmAssignEntry(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Sıra ilerletilemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            Günlük Sıra {isAdmin ? 'Yönetimi' : 'Takibi'}
          </h1>
          <p className="mt-0.5 text-[11px] sm:text-sm text-slate-500">
            İlk kayıt görüşmelerini hangi personelin alacağını, günlük {DAILY_INTERVIEW_QUOTA} görüşme
            kotasını ve canlı sırayı takip edin.
          </p>
        </div>

        {isAdmin && effectiveNext && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmAssignEntry(effectiveNext)}
            className={`inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-2 rounded-xl px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer ${
              effectiveNext.quotaReached
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <RotateCw className="h-4 w-4" />
            Sıradakine Ata ({effectiveNext.item.userAd})
          </button>
        )}
      </div>

      {/* Read-only notice for non-admin users */}
      {!isAdmin && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700">
          <Lock className="h-4 w-4 text-slate-500 shrink-0" />
          <span>
            Günlük sırayı canlı olarak takip edebilirsiniz. Sıralama yalnızca{' '}
            <strong>Admin / Süperadmin</strong> tarafından düzenlenebilir ve yeni ilk kayıt
            açıldığında sistem tarafından otomatik ilerletilir.
          </span>
        </div>
      )}

      {/* Firestore rules permission warning if rules haven't been updated for User read */}
      {siraGPermissionError && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Günlük Sıra Okuma Yetkisi Güncellenmeli</p>
            <p className="mt-0.5 leading-relaxed">
              Firestore Güvenlik Kuralları şu anda standart kullanıcıların <code className="font-mono">sira_g</code>{' '}
              koleksiyonunu okumasına izin vermiyor. Güncel <code className="font-mono">firestore.rules</code>{' '}
              dosyasını Firebase Console&apos;da yayınladığınızda sıra canlı olarak görünecektir.
            </p>
          </div>
        </div>
      )}

      {/* Active Queue Priority Summary + Quota Alerts */}
      {effectiveNext && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 sm:gap-3">
          <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-3.5 sm:p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-900">
                <Sparkles className="h-4 w-4 text-blue-700 shrink-0" />
                Otomatik İlk Kayıt Sıradaki Personel
              </span>
              <span className="rounded-md bg-blue-700 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                {effectiveNext.dailyCount} / {DAILY_INTERVIEW_QUOTA} Aile
              </span>
            </div>
            <div className="text-sm font-bold text-slate-900">
              {effectiveNext.item.userAd}
              <span className="ml-2 text-xs font-medium text-slate-600">
                ({effectiveNext.item.pozisyon} · {effectiveNext.item.proje})
              </span>
            </div>
            <p className="text-[11px] text-blue-900/85 leading-relaxed">
              {hasSkippedFront
                ? `Temel sıradaki bazı personeller bugün daha fazla aile görüşmesi aldığı için öncelik düşük aile sayısına (${effectiveNext.dailyCount}) sahip bu üyeye verildi. Sayılar eşitlendiğinde sıra kaldığı yerden devam eder.`
                : 'Yeni ilk kayıt yönlendirmesi oluşturulduğunda sistem sırayı otomatik olarak bu personele atar ve bir sonrakine geçirir.'}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-3.5 sm:p-4 space-y-1.5 ${
              allQuotaReached
                ? 'border-rose-300 bg-rose-50/75'
                : quotaReachedMembers.length > 0
                ? 'border-amber-200 bg-amber-50/70'
                : 'border-emerald-200 bg-emerald-50/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                  allQuotaReached
                    ? 'text-rose-900'
                    : quotaReachedMembers.length > 0
                    ? 'text-amber-900'
                    : 'text-emerald-900'
                }`}
              >
                {quotaReachedMembers.length > 0 ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                ) : (
                  <Info className="h-4 w-4 shrink-0" />
                )}
                Günlük Görüşme Kotası ({DAILY_INTERVIEW_QUOTA} Aile / Gün)
              </span>
              <span className="text-[11px] font-bold tabular-nums text-slate-700">
                {quotaReachedMembers.length}/{effectiveQueue.length} kota dolu
              </span>
            </div>
            <p
              className={`text-xs leading-relaxed ${
                allQuotaReached
                  ? 'text-rose-900'
                  : quotaReachedMembers.length > 0
                  ? 'text-amber-900'
                  : 'text-emerald-900/90'
              }`}
            >
              {allQuotaReached
                ? `Listedeki tüm personeller bugün ${DAILY_INTERVIEW_QUOTA} aile görüşme kotasına ulaştı! Yine de yönlendirme yapılabilir.`
                : quotaReachedMembers.length > 0
                ? `Kota dolanlar: ${quotaReachedMembers
                    .map((e) => `${e.item.userAd} (${e.dailyCount}/${DAILY_INTERVIEW_QUOTA} Aile)`)
                    .join(', ')}. Öncelik kotası dolmayan üyelere verilir; istenirse yine yönlendirme yapılabilir.`
                : `Tüm üyeler günlük ${DAILY_INTERVIEW_QUOTA} aile görüşme kotasının altında. Yeni gün başladığında sayaçlar otomatik sıfırlanır.`}
            </p>
          </div>
        </div>
      )}

      {/* Admin Add to Queue */}
      {isAdmin && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
          <div className="text-xs font-semibold text-slate-700 mb-2">
            Admin Sıra Yönetimi · Listeye Personel Ekle
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={selectedAddUid}
              onChange={(e) => setSelectedAddUid(e.target.value)}
              className="flex-1 min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            >
              <option value="">Sıraya eklenecek aktif personel seçin...</option>
              {availableToAdd.map((s) => (
                <option key={s.uid} value={s.uid}>
                  {s.adSoyad} · {s.pozisyon} ({s.proje})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedAddUid || busy}
              onClick={() => void handleAdd()}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Sıraya Ekle
            </button>
          </div>
        </div>
      )}

      {/* Queue List */}
      {orderedQueue.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
          <ListOrdered className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-800">Günlük sıra listesi henüz boş</p>
          <p className="mt-1 text-xs text-slate-500">
            Admin rolüne sahip kullanıcılar aktif personelleri sıraya ekleyebilir.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
          {orderedQueue.map((item, idx) => {
            const liveProfile = staffById.get(item.userId);
            const liveStatus = liveProfile?.anlikDurum || 'Müsait';
            const st = getStatusStyle(liveStatus);
            const eff = effectiveById.get(item.id);
            const todayCount = eff
              ? eff.dailyCount
              : Math.max(dailyCountMap[item.userId] || 0, item.tarih === today ? item.bugunAldigi : 0);
            const quotaReached = todayCount >= DAILY_INTERVIEW_QUOTA;
            const isEffectiveNext = Boolean(eff?.isEffectiveNext);
            const effectiveRank = eff?.effectiveRank ?? idx + 1;
            const isSkippedInRound =
              effectiveNext && !isEffectiveNext && todayCount > effectiveNext.dailyCount;

            return (
              <div
                key={item.id}
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-3 ${
                  isEffectiveNext
                    ? 'bg-blue-50/55'
                    : quotaReached
                    ? 'bg-rose-50/35'
                    : 'bg-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl font-mono text-sm font-bold tabular-nums shrink-0 ${
                      isEffectiveNext
                        ? 'bg-blue-700 text-white'
                        : quotaReached
                        ? 'border border-rose-300 bg-rose-50 text-rose-700'
                        : 'border border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                    title={`Temel Sıra #${idx + 1} · İlk Kayıt Önceliği #${effectiveRank}`}
                  >
                    {idx + 1}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="truncate text-sm font-bold text-slate-900">
                        {item.userAd}
                      </span>
                      {item.userId === currentUser.uid && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          Siz
                        </span>
                      )}
                      {isEffectiveNext && (
                        <span className="rounded-md bg-blue-700 px-2 py-0.5 text-[10px] font-bold text-white">
                          SIRADAKİ
                        </span>
                      )}
                      {!isEffectiveNext && effectiveRank > 1 && (
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                          Öncelik #{effectiveRank}
                        </span>
                      )}
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${st.bg} ${st.text} ${st.border}`}
                      >
                        {liveStatus}
                      </span>
                      {quotaReached && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                          <AlertTriangle className="h-3 w-3" />
                          Kota Dolu ({todayCount}/{DAILY_INTERVIEW_QUOTA})
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>
                        {item.pozisyon} · {item.proje}
                      </span>
                      <span>·</span>
                      <span>
                        Bugün Aldığı:{' '}
                        <strong className={quotaReached ? 'text-rose-700' : 'text-slate-900'}>
                          {todayCount} / {DAILY_INTERVIEW_QUOTA}
                        </strong>
                      </span>
                      {isSkippedInRound && !quotaReached && (
                        <span className="text-[11px] font-medium text-amber-700">
                          (Diğerleri eşitlenene kadar sıra bekliyor)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0 || busy}
                      onClick={() => void handleMove(idx, -1)}
                      title="Yukarı Taşı"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === orderedQueue.length - 1 || busy}
                      onClick={() => void handleMove(idx, 1)}
                      title="Aşağı Taşı"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmRemoveItem(item)}
                      title="Sıradan Çıkar"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(confirmAssignEntry)}
        title="Sıradaki Personele Ata"
        description={
          confirmAssignEntry
            ? confirmAssignEntry.quotaReached
              ? `⚠️ Uyarı: ${confirmAssignEntry.item.userAd} bugün ${DAILY_INTERVIEW_QUOTA} aile görüşme kotasına ulaşmıştır (${confirmAssignEntry.dailyCount}/${DAILY_INTERVIEW_QUOTA} Aile). Yine de atama yapıp kişiyi sıranın sonuna geçirmek istiyor musunuz?`
              : `İlk görüşme (1 Aile) ${confirmAssignEntry.item.userAd} personeline atanacak (${confirmAssignEntry.dailyCount}/${DAILY_INTERVIEW_QUOTA} → ${confirmAssignEntry.dailyCount + 1}/${DAILY_INTERVIEW_QUOTA} Aile) ve kişi sıranın sonuna geçirilecek. Onaylıyor musunuz?`
            : ''
        }
        confirmLabel="Evet, Ata ve Sırayı Güncelle"
        cancelLabel="Hayır, İptal"
        tone={confirmAssignEntry?.quotaReached ? 'danger' : 'success'}
        loading={busy}
        onConfirm={handleAssignNextConfirmed}
        onCancel={() => setConfirmAssignEntry(null)}
      />

      <ConfirmModal
        isOpen={Boolean(confirmRemoveItem)}
        title="Personeli Sıradan Çıkar"
        description={
          confirmRemoveItem
            ? `${confirmRemoveItem.userAd} günlük sıra listesinden çıkarılacak. Emin misiniz?`
            : ''
        }
        confirmLabel="Evet, Çıkar"
        cancelLabel="Hayır, Vazgeç"
        tone="danger"
        loading={busy}
        onConfirm={handleRemoveConfirmed}
        onCancel={() => setConfirmRemoveItem(null)}
      />
    </div>
  );
};
