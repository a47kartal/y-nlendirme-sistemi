import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  FolderOpen,
  ListOrdered,
  Search,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  formatTarihTR,
  getConsentFormOrderInFolder,
  getNowTimeStr,
  getStatusStyle,
  getTodayStr,
  isWarningStatus,
  sanitizeAsamNoInput,
  sanitizeMemberIdInput,
} from '../lib/dateUtils';
import {
  buildMemberIdToAsamMap,
  getEffectiveSiraGQueue,
  getReferralFamilyKey,
  getTodayInterviewCountMap,
  pickAutoQueueTarget,
  type EffectiveQueueEntry,
} from '../lib/queueUtils';
import {
  createReferral,
  recordSiraGReferralAssignment,
  updateReferralDetails,
} from '../services/firestoreService';
import {
  DAILY_INTERVIEW_QUOTA,
  type ConsentFolder,
  type ConsentForm,
  type DanismanlikTuru,
  type GorusmeTuru,
  type NeredenYon,
  type Proje,
  type Referral,
  type SiraGItem,
  type SystemListsConfig,
  type UserProfile,
} from '../types';

interface ReferralModalProps {
  currentUser: UserProfile;
  activeStaff: UserProfile[];
  referrals: Referral[];
  consentForms: ConsentForm[];
  systemLists: SystemListsConfig;
  consentFolders: ConsentFolder[];
  siraGItems?: SiraGItem[];
  initialReferral?: Referral | null;
  editingReferral?: Referral | null;
  onClose: () => void;
  onCreated: (message: string) => void | Promise<void>;
}

export const ReferralModal: React.FC<ReferralModalProps> = ({
  currentUser,
  activeStaff,
  referrals,
  consentForms,
  systemLists,
  consentFolders,
  siraGItems = [],
  initialReferral,
  editingReferral,
  onClose,
  onCreated,
}) => {
  const isEditing = Boolean(editingReferral);
  const isChained = !isEditing && Boolean(initialReferral);
  const seed = editingReferral || initialReferral || null;
  const today = getTodayStr();

  const dailyCountMap = useMemo(
    () => getTodayInterviewCountMap(referrals, siraGItems, today),
    [referrals, siraGItems, today]
  );

  const effectiveQueue = useMemo(
    () => getEffectiveSiraGQueue(siraGItems, activeStaff, dailyCountMap, today),
    [siraGItems, activeStaff, dailyCountMap, today]
  );

  const effectiveByUserId = useMemo(() => {
    const map = new Map<string, EffectiveQueueEntry>();
    effectiveQueue.forEach((entry) => map.set(entry.item.userId, entry));
    return map;
  }, [effectiveQueue]);

  const autoQueueTarget = useMemo(
    () =>
      !isEditing && !isChained
        ? pickAutoQueueTarget(effectiveQueue, currentUser.uid)
        : null,
    [isEditing, isChained, effectiveQueue, currentUser.uid]
  );

  const openFolders = useMemo(
    () => consentFolders.filter((f) => f.durum === 'Açık'),
    [consentFolders]
  );

  const projectOptions = useMemo(() => {
    const set = new Set(systemLists.projeler);
    if (currentUser.proje) set.add(currentUser.proje);
    if (editingReferral?.hedefProje) set.add(editingReferral.hedefProje);
    return Array.from(set);
  }, [systemLists.projeler, currentUser.proje, editingReferral]);

  const neredenOptions = useMemo(() => {
    const set = new Set(systemLists.neredenYonSecenekleri);
    if (seed?.neredenYon) set.add(seed.neredenYon);
    return Array.from(set);
  }, [systemLists.neredenYonSecenekleri, seed]);

  const danismanlikOptions = useMemo(() => {
    const set = new Set(systemLists.danismanlikTurleri);
    if (seed?.danismanlikTuru) set.add(seed.danismanlikTuru);
    return Array.from(set);
  }, [systemLists.danismanlikTurleri, seed]);

  const gorusmeOptions = useMemo(() => {
    const set = new Set(systemLists.gorusmeTurleri);
    if (seed?.gorusmeTuru) set.add(seed.gorusmeTuru);
    return Array.from(set);
  }, [systemLists.gorusmeTurleri, seed]);

  const [memberId, setMemberId] = useState(() => sanitizeMemberIdInput(seed?.memberId || ''));
  const [asamNo, setAsamNo] = useState(() => sanitizeAsamNoInput(seed?.asamNo || ''));
  const [asamManuallyEdited, setAsamManuallyEdited] = useState(false);
  const [hedefTipi, setHedefTipi] = useState<'personel' | 'proje'>(
    editingReferral ? editingReferral.hedefTipi : 'personel'
  );
  const [hedefPersonelId, setHedefPersonelId] = useState(
    () => editingReferral?.hedefPersonelId || autoQueueTarget?.item.userId || ''
  );
  const [hedefProje, setHedefProje] = useState<Proje>(
    editingReferral?.hedefProje || currentUser.proje || projectOptions[0] || ''
  );
  const [staffSearch, setStaffSearch] = useState('');
  const targetManuallyTouchedRef = useRef(Boolean(editingReferral));

  // Collapse picker when editing an existing referral with a target, or when auto-selected from Günlük Sıra
  const [isTargetPickerOpen, setIsTargetPickerOpen] = useState(() => {
    if (editingReferral) {
      if (editingReferral.hedefTipi === 'personel' && editingReferral.hedefPersonelId) return false;
      if (editingReferral.hedefTipi === 'proje' && editingReferral.hedefProje) return false;
    }
    if (!isChained && autoQueueTarget?.item.userId) {
      return false;
    }
    return true;
  });

  // If sira_g arrives slightly after modal mounts and user hasn't touched target yet, auto-assign next in queue
  useEffect(() => {
    if (
      isEditing ||
      isChained ||
      targetManuallyTouchedRef.current ||
      hedefTipi !== 'personel' ||
      hedefPersonelId ||
      !autoQueueTarget
    ) {
      return;
    }
    setHedefPersonelId(autoQueueTarget.item.userId);
    setIsTargetPickerOpen(false);
  }, [isEditing, isChained, hedefTipi, hedefPersonelId, autoQueueTarget]);

  const [neredenYon, setNeredenYon] = useState<NeredenYon>(
    editingReferral
      ? editingReferral.neredenYon
      : isChained
      ? neredenOptions.find((o) => o.toLowerCase().includes('case')) || neredenOptions[0] || ''
      : neredenOptions[0] || ''
  );
  const [danismanlikTuru, setDanismanlikTuru] = useState<DanismanlikTuru>(
    seed?.danismanlikTuru || danismanlikOptions[0] || ''
  );
  const [gorusmeTuru, setGorusmeTuru] = useState<GorusmeTuru>(
    seed?.gorusmeTuru || gorusmeOptions[0] || ''
  );

  // Default to first active open consent folder on new initial intake
  const [selectedFolderId, setSelectedFolderId] = useState<string>(() =>
    !isChained && !isEditing ? openFolders[0]?.id || '' : ''
  );
  const [folderTouched, setFolderTouched] = useState(false);

  const normalizedMemberLookup = memberId.trim();

  const existingConsentInfo = useMemo(() => {
    if (!normalizedMemberLookup) return null;
    const found = consentForms.find(
      (f) => f.memberId.trim() === normalizedMemberLookup
    );
    if (!found) return null;
    const order = getConsentFormOrderInFolder(found, consentForms);
    return { form: found, order };
  }, [consentForms, normalizedMemberLookup]);

  const historicalAsamNo = useMemo(() => {
    if (!normalizedMemberLookup) return '';
    const fromRef = referrals.find(
      (r) =>
        r.memberId.trim() === normalizedMemberLookup &&
        Boolean(r.asamNo && r.asamNo.trim())
    );
    if (fromRef?.asamNo) return sanitizeAsamNoInput(fromRef.asamNo);
    const fromConsent = consentForms.find(
      (f) =>
        f.memberId.trim() === normalizedMemberLookup &&
        Boolean(f.asamNo && f.asamNo.trim())
    );
    return fromConsent?.asamNo ? sanitizeAsamNoInput(fromConsent.asamNo) : '';
  }, [referrals, consentForms, normalizedMemberLookup]);

  useEffect(() => {
    if (isEditing || isChained || asamManuallyEdited) return;
    setAsamNo(historicalAsamNo);
  }, [historicalAsamNo, isEditing, isChained, asamManuallyEdited]);

  useEffect(() => {
    if (isChained || isEditing || folderTouched) return;
    if (openFolders.length > 0 && !selectedFolderId) {
      setSelectedFolderId(openFolders[0].id);
    }
  }, [openFolders, isChained, isEditing, folderTouched, selectedFolderId]);

  const defaultChainedNote = useMemo(() => {
    if (!initialReferral || isEditing) return '';
    const prevParts: string[] = [];
    if (initialReferral.aciklama)
      prevParts.push(`Önceki Not (${initialReferral.olusturanAd}): ${initialReferral.aciklama}`);
    if (initialReferral.sonucNotu)
      prevParts.push(`Görüşme Notu (${initialReferral.gorusenAd || ''}): ${initialReferral.sonucNotu}`);
    return prevParts.join('\n');
  }, [initialReferral, isEditing]);

  const [aciklama, setAciklama] = useState(
    editingReferral ? editingReferral.aciklama || '' : defaultChainedNote
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Exclude logged-in user (self-referral forbidden)
  // On initial intake, prioritize Günlük Sıra (effective queue order: under quota -> lowest daily count -> siraNo)
  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLocaleLowerCase('tr');
    return activeStaff
      .filter((s) => s.aktif && s.uid !== currentUser.uid)
      .filter(
        (s) =>
          !q ||
          s.adSoyad.toLocaleLowerCase('tr').includes(q) ||
          s.pozisyon.toLocaleLowerCase('tr').includes(q) ||
          s.proje.toLocaleLowerCase('tr').includes(q)
      )
      .sort((a, b) => {
        const aQueue = effectiveByUserId.get(a.uid);
        const bQueue = effectiveByUserId.get(b.uid);
        const aCount = dailyCountMap[a.uid] || 0;
        const bCount = dailyCountMap[b.uid] || 0;
        const aQuota = aCount >= DAILY_INTERVIEW_QUOTA;
        const bQuota = bCount >= DAILY_INTERVIEW_QUOTA;

        if (!isEditing && !isChained) {
          if (Boolean(aQueue) !== Boolean(bQueue)) return aQueue ? -1 : 1;
          if (aQueue && bQueue) return aQueue.effectiveRank - bQueue.effectiveRank;
          if (aQuota !== bQuota) return aQuota ? 1 : -1;
          if (a.anlikDurum === 'Müsait' && b.anlikDurum !== 'Müsait') return -1;
          if (b.anlikDurum === 'Müsait' && a.anlikDurum !== 'Müsait') return 1;
          if (aCount !== bCount) return aCount - bCount;
          return a.adSoyad.localeCompare(b.adSoyad, 'tr');
        }

        if (aQuota !== bQuota) return aQuota ? 1 : -1;
        if (a.anlikDurum === 'Müsait' && b.anlikDurum !== 'Müsait') return -1;
        if (b.anlikDurum === 'Müsait' && a.anlikDurum !== 'Müsait') return 1;
        return a.adSoyad.localeCompare(b.adSoyad, 'tr');
      });
  }, [activeStaff, staffSearch, currentUser.uid, effectiveByUserId, dailyCountMap, isEditing, isChained]);

  const selectedStaff = useMemo(
    () =>
      activeStaff.find((s) => s.uid === hedefPersonelId && s.uid !== currentUser.uid) ||
      null,
    [activeStaff, hedefPersonelId, currentUser.uid]
  );

  const selectedStaffDailyCount = selectedStaff ? dailyCountMap[selectedStaff.uid] || 0 : 0;
  const selectedStaffQuotaReached = selectedStaffDailyCount >= DAILY_INTERVIEW_QUOTA;
  const selectedStaffQueueEntry = selectedStaff
    ? effectiveByUserId.get(selectedStaff.uid) || null
    : null;

  const selectedFolder = useMemo(
    () => openFolders.find((f) => f.id === selectedFolderId) || null,
    [openFolders, selectedFolderId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMemberId = sanitizeMemberIdInput(memberId);
    const cleanAsamNo = sanitizeAsamNoInput(asamNo);

    if (hedefTipi === 'personel' && !selectedStaff) {
      setErrorMsg('Lütfen yönlendirilecek aktif bir personel seçin.');
      setIsTargetPickerOpen(true);
      return;
    }
    if (hedefTipi === 'personel' && selectedStaff?.uid === currentUser.uid) {
      setErrorMsg('Kendi adınıza yönlendirme açamazsınız.');
      return;
    }
    if (hedefTipi === 'proje' && !hedefProje) {
      setErrorMsg('Lütfen yönlendirilecek projeyi seçin.');
      setIsTargetPickerOpen(true);
      return;
    }

    setErrorMsg('');
    setSubmitting(true);
    try {
      if (isEditing && editingReferral) {
        await updateReferralDetails(editingReferral, currentUser, {
          memberId: cleanMemberId,
          asamNo: cleanAsamNo,
          hedefTipi,
          hedefPersonelId: hedefTipi === 'personel' ? selectedStaff!.uid : null,
          hedefPersonelAd: hedefTipi === 'personel' ? selectedStaff!.adSoyad : null,
          hedefProje: hedefTipi === 'proje' ? hedefProje : null,
          neredenYon,
          danismanlikTuru,
          gorusmeTuru,
          aciklama,
        });
        await onCreated(`${cleanMemberId || cleanAsamNo || 'Yönlendirme'} kaydı güncellendi.`);
        onClose();
        return;
      }

      const isQueueAutoMatched = Boolean(
        !isChained &&
          hedefTipi === 'personel' &&
          selectedStaff &&
          (autoQueueTarget?.item.userId === selectedStaff.uid ||
            effectiveQueue[0]?.item.userId === selectedStaff.uid)
      );

      await createReferral(currentUser, {
        memberId: cleanMemberId,
        asamNo: cleanAsamNo,
        hedefTipi,
        hedefPersonelId: hedefTipi === 'personel' ? selectedStaff!.uid : null,
        hedefPersonelAd: hedefTipi === 'personel' ? selectedStaff!.adSoyad : null,
        hedefProje: hedefTipi === 'proje' ? hedefProje : null,
        neredenYon,
        danismanlikTuru,
        gorusmeTuru,
        aciklama,
        siraAtamasi: isQueueAutoMatched,
        zincirGecmisi: initialReferral?.zincirGecmisi,
        consentFolder:
          !isChained && !existingConsentInfo && selectedFolder
            ? { id: selectedFolder.id, ad: selectedFolder.ad }
            : null,
        forwardedFromReferralId:
          initialReferral && initialReferral.durum === 'Bekliyor' ? initialReferral.id : null,
      });

      if (hedefTipi === 'personel' && selectedStaff && siraGItems.some((i) => i.userId === selectedStaff.uid)) {
        const memberToAsamMap = buildMemberIdToAsamMap(referrals);
        const newFamilyKey = getReferralFamilyKey(
          { id: 'pending_new', asamNo: cleanAsamNo, memberId: cleanMemberId },
          memberToAsamMap
        );
        const alreadyCountedFamilyToday = referrals.some((r) => {
          if (r.olusturmaTarihi !== today || r.durum === 'İptal Edildi') return false;
          const ownerUid =
            r.gorusenId ||
            (r.durum === 'Bekliyor' && r.hedefTipi === 'personel' ? r.hedefPersonelId : null);
          if (ownerUid !== selectedStaff.uid) return false;
          return getReferralFamilyKey(r, memberToAsamMap) === newFamilyKey;
        });
        const currentFamilyCount = dailyCountMap[selectedStaff.uid] || 0;
        const nextDailyFamilyCount = alreadyCountedFamilyToday
          ? currentFamilyCount
          : currentFamilyCount + 1;

        await recordSiraGReferralAssignment({
          siraGItems,
          assignedUserId: selectedStaff.uid,
          newDailyCount: nextDailyFamilyCount,
          shouldRotate: isQueueAutoMatched,
        });
      }

      await onCreated(
        hedefTipi === 'personel'
          ? `${selectedStaff!.adSoyad} için yeni yönlendirme açıldı.`
          : `${hedefProje} projesi için yeni yönlendirme açıldı.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'İşlem tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 sm:px-5 py-3.5 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {isEditing
                ? 'Yönlendirme Kaydını Düzenle'
                : isChained
                ? 'Başka Birime / Kişiye Yönlendir'
                : 'Yeni İç Yönlendirme Aç'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {isEditing ? (
                <>
                  Düzenleyen: <strong className="text-slate-700">{currentUser.adSoyad}</strong> · İlk açılış:{' '}
                  {formatTarihTR(editingReferral?.olusturmaTarihi || '')} {editingReferral?.olusturmaSaati}
                </>
              ) : (
                <>
                  Yönlendiren: <strong className="text-slate-700">{currentUser.adSoyad}</strong> ·{' '}
                  {formatTarihTR(getTodayStr())} {getNowTimeStr()}
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 overflow-y-auto px-4 sm:px-5 py-3.5 sm:py-4 space-y-3.5 sm:space-y-4">
          {isChained && initialReferral?.zincirGecmisi && initialReferral.zincirGecmisi.length > 0 && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
              <div className="text-[11px] font-semibold text-blue-900 mb-1">Zincirleme Yönlendirme Geçmişi</div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-blue-800">
                {initialReferral.zincirGecmisi.map((step, i) => (
                  <React.Fragment key={i}>
                    <span className="font-medium">{step.fromAd}</span>
                    <ArrowRight className="h-3 w-3 text-blue-500" />
                    <span className="font-semibold">{step.toHedef}</span>
                    {i < initialReferral.zincirGecmisi!.length - 1 && (
                      <span className="text-blue-400 mx-0.5">|</span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}

          {/* IDs: Member ID (digits only, optional) & ASAM No (uppercase) */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Member ID</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={memberId}
                onChange={(e) => setMemberId(sanitizeMemberIdInput(e.target.value))}
                className="mt-1 w-full min-h-[42px] sm:min-h-[44px] rounded-xl border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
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
                className="mt-1 w-full min-h-[42px] sm:min-h-[44px] rounded-xl border border-slate-300 px-3 font-mono text-sm uppercase text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
              {!isEditing && !isChained && historicalAsamNo && asamNo === historicalAsamNo && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700">
                  Önceki kayıttan getirildi ({historicalAsamNo})
                </p>
              )}
            </div>
          </div>

          {/* Target Type Toggle + Collapsible Selection */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Yönlendirme Yeri *
            </label>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setHedefTipi('personel');
                  if (!selectedStaff) setIsTargetPickerOpen(true);
                }}
                className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  hedefTipi === 'personel'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="h-4 w-4" />
                Aktif Personel
              </button>
              <button
                type="button"
                onClick={() => {
                  setHedefTipi('proje');
                  if (!hedefProje) setIsTargetPickerOpen(true);
                }}
                className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  hedefTipi === 'proje'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="h-4 w-4" />
                Proje Bazlı Havuz
              </button>
            </div>

            {hedefTipi === 'personel' ? (
              <div className="mt-2.5 space-y-2">
                {!isTargetPickerOpen && selectedStaff ? (
                  <button
                    type="button"
                    onClick={() => {
                      targetManuallyTouchedRef.current = true;
                      setIsTargetPickerOpen(true);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                      selectedStaffQuotaReached
                        ? 'border-amber-500 bg-amber-50/70 hover:bg-amber-50'
                        : 'border-blue-600 bg-blue-50/70 hover:bg-blue-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-blue-700">
                          {!isChained &&
                          !isEditing &&
                          autoQueueTarget?.item.userId === selectedStaff.uid
                            ? 'Günlük Sıradan Otomatik Seçildi'
                            : 'Seçilen Hedef Personel'}
                        </span>
                        {!isChained &&
                          !isEditing &&
                          autoQueueTarget?.item.userId === selectedStaff.uid && (
                            <span className="inline-flex items-center gap-1 rounded bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              <Sparkles className="h-2.5 w-2.5" />
                              Sıradaki
                            </span>
                          )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                            selectedStaffQuotaReached
                              ? 'bg-rose-100 text-rose-800'
                              : selectedStaffDailyCount === DAILY_INTERVIEW_QUOTA - 1
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          Bugün: {selectedStaffDailyCount}/{DAILY_INTERVIEW_QUOTA} Aile
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {selectedStaff.adSoyad}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${getStatusStyle(selectedStaff.anlikDurum).bg} ${getStatusStyle(selectedStaff.anlikDurum).text} ${getStatusStyle(selectedStaff.anlikDurum).border}`}
                        >
                          {selectedStaff.anlikDurum}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 truncate">
                        {selectedStaff.pozisyon} · {selectedStaff.proje}
                        {selectedStaffQueueEntry ? ` · Öncelik Sırası #${selectedStaffQueueEntry.effectiveRank}` : ''}
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 shrink-0">
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Değiştir</span>
                    </div>
                  </button>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={staffSearch}
                          onChange={(e) => setStaffSearch(e.target.value)}
                          placeholder="Personel adı, pozisyon veya proje ara..."
                          className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                        />
                      </div>
                      {!isEditing && !isChained && autoQueueTarget && (
                        <button
                          type="button"
                          onClick={() => {
                            targetManuallyTouchedRef.current = true;
                            setHedefPersonelId(autoQueueTarget.item.userId);
                            setIsTargetPickerOpen(false);
                          }}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ListOrdered className="h-3.5 w-3.5" />
                          Sıradakini Seç ({autoQueueTarget.item.userAd})
                        </button>
                      )}
                    </div>

                    <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                      {filteredStaff.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500">
                          Yönlendirilebilecek başka aktif personel bulunamadı.
                        </div>
                      ) : (
                        filteredStaff.map((staff) => {
                          const selected = staff.uid === hedefPersonelId;
                          const st = getStatusStyle(staff.anlikDurum);
                          const warn = isWarningStatus(staff.anlikDurum);
                          const todayCnt = dailyCountMap[staff.uid] || 0;
                          const quotaFull = todayCnt >= DAILY_INTERVIEW_QUOTA;
                          const qEntry = effectiveByUserId.get(staff.uid);
                          const isQueueTop = !isEditing && !isChained && autoQueueTarget?.item.userId === staff.uid;
                          return (
                            <button
                              key={staff.uid}
                              type="button"
                              onClick={() => {
                                targetManuallyTouchedRef.current = true;
                                setHedefPersonelId(staff.uid);
                                setIsTargetPickerOpen(false);
                              }}
                              className={`flex w-full min-h-[48px] items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-blue-50'
                                  : isQueueTop
                                  ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                                  : quotaFull
                                  ? 'bg-rose-50/30 hover:bg-rose-50/50'
                                  : 'bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm font-semibold text-slate-900">
                                    {staff.adSoyad}
                                  </span>
                                  {qEntry && !isEditing && !isChained && (
                                    <span
                                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                                        isQueueTop
                                          ? 'bg-blue-700 text-white'
                                          : 'bg-blue-50 text-blue-800 border border-blue-200'
                                      }`}
                                    >
                                      {isQueueTop ? 'Sıradaki' : `Sıra #${qEntry.effectiveRank}`}
                                    </span>
                                  )}
                                  {quotaFull && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800 shrink-0">
                                      <AlertTriangle className="h-3 w-3" />
                                      Kota Dolu ({todayCnt}/{DAILY_INTERVIEW_QUOTA} Aile)
                                    </span>
                                  )}
                                  {warn && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800 shrink-0">
                                      <AlertTriangle className="h-3 w-3" />
                                      Uyarı
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 truncate tabular-nums">
                                  {staff.pozisyon} · {staff.proje} · Bugün: {todayCnt}/{DAILY_INTERVIEW_QUOTA} Aile
                                </div>
                              </div>

                              <span
                                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${st.bg} ${st.text} ${st.border}`}
                              >
                                {staff.anlikDurum}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                )}

                {selectedStaff && selectedStaffQuotaReached && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      <strong>Günlük Kota Uyarısı:</strong> <strong>{selectedStaff.adSoyad}</strong>{' '}
                      bugün <strong>{DAILY_INTERVIEW_QUOTA} aile görüşme kotasına</strong> ulaşmıştır (
                      {selectedStaffDailyCount}/{DAILY_INTERVIEW_QUOTA} Aile). İsterseniz yine de yönlendirme yapabilirsiniz.
                    </span>
                  </div>
                )}

                {selectedStaff && isWarningStatus(selectedStaff.anlikDurum) && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>{selectedStaff.adSoyad}</strong> şu an{' '}
                      <strong>{selectedStaff.anlikDurum}</strong> durumunda görünüyor. Yine de yönlendirebilirsiniz.
                    </span>
                  </div>
                )}
              </div>
            ) : !isTargetPickerOpen && hedefProje ? (
              <button
                type="button"
                onClick={() => setIsTargetPickerOpen(true)}
                className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl border-2 border-blue-600 bg-blue-50/70 px-3.5 py-2.5 text-left transition-colors hover:bg-blue-50 cursor-pointer"
              >
                <div>
                  <div className="text-[11px] font-semibold text-blue-700">
                    Seçilen Proje Havuzu
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900">
                    {hedefProje} Projesi
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 shrink-0">
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Değiştir</span>
                </div>
              </button>
            ) : (
              <div className="mt-2.5 grid grid-cols-3 sm:grid-cols-5 gap-2">
                {projectOptions.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setHedefProje(p);
                      setIsTargetPickerOpen(false);
                    }}
                    className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                      hedefProje === p
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Routing Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Nereden Yön.</label>
              <select
                value={neredenYon}
                onChange={(e) => setNeredenYon(e.target.value as NeredenYon)}
                className="mt-1 w-full min-h-[42px] sm:min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                {neredenOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Danışmanlık Türü</label>
              <select
                value={danismanlikTuru}
                onChange={(e) => setDanismanlikTuru(e.target.value as DanismanlikTuru)}
                className="mt-1 w-full min-h-[42px] sm:min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                {danismanlikOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Görüşme Türü</label>
              <select
                value={gorusmeTuru}
                onChange={(e) => setGorusmeTuru(e.target.value as GorusmeTuru)}
                className="mt-1 w-full min-h-[42px] sm:min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                {gorusmeOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-700">Açıklama / Ön Not</label>
            <textarea
              rows={2}
              value={aciklama}
              onChange={(e) => setAciklama(e.target.value)}
              placeholder="Danışanın talebi, aciliyet veya vaka notunu yazın..."
              className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          {/* Open Consent Folder Selection OR Existing Consent Info AFTER Description */}
          {!isChained && !isEditing && (
            existingConsentInfo ? (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-950">
                    <CheckCircle2 className="h-4 w-4 text-blue-700 shrink-0" />
                    Bu Danışanın Rıza Formu Daha Önce Alınmış
                  </span>
                  <span className="rounded-md bg-blue-100 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-900">
                    {existingConsentInfo.order}. Sıra
                  </span>
                </div>
                <div className="rounded-lg border border-blue-200/80 bg-white px-3 py-2 text-xs text-slate-800 space-y-0.5">
                  <div>
                    <strong>Klasör Adı:</strong>{' '}
                    <span className="font-semibold text-blue-900">
                      {existingConsentInfo.form.fizikselKlasor || '-'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    Klasör İçi Sıra: <strong>{existingConsentInfo.order}. kayıt</strong> · Onam Tarihi:{' '}
                    {formatTarihTR(existingConsentInfo.form.onamTarihi)}
                  </div>
                </div>
                <p className="text-[11px] text-blue-900/80">
                  Mevcut rıza formu bulunduğu için yeniden klasör ataması yapılmayacaktır.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <FolderOpen className="h-4 w-4 text-emerald-600" />
                    <span>Rıza Formu Klasörü</span>
                  </label>
                  {openFolders.length > 0 && selectedFolder && (
                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      Tanımlı: {selectedFolder.ad}
                    </span>
                  )}
                </div>
                <select
                  value={selectedFolderId}
                  onChange={(e) => {
                    setFolderTouched(true);
                    setSelectedFolderId(e.target.value);
                  }}
                  className="mt-1.5 w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  <option value="">Seçilmedi (Rıza klasörüne ekleme)</option>
                  {openFolders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.ad} (Açık
                      {folder.kapasiteHedefi ? ` · Hedef: ${folder.kapasiteHedefi}` : ''})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-600">
                  {openFolders.length === 0
                    ? 'Şu an açık rıza klasörü bulunmuyor. Admin/Süperadmin Rıza Formları sayfasından klasör açabilir.'
                    : 'Danışanın daha önce rıza formu bulunmadığından açık klasöre atanacaktır.'}
                </p>
              </div>
            )
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          {/* Footer CTA */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? 'Kaydediliyor...'
                : isEditing
                ? 'Değişiklikleri Kaydet'
                : isChained
                ? 'Yönlendirmeyi İlet'
                : 'Yönlendirmeyi Aç'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
