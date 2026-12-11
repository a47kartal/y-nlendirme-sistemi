import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Forward,
  Minus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { formatTarihSaatTR } from '../lib/dateUtils';
import {
  cancelReferralWithReason,
  completeReferralInterview,
  startReferralInterview,
} from '../services/firestoreService';
import {
  UYRUK_SECENEKLERI,
  type CinsiyetSecenegi,
  type ConsentFolder,
  type ConsentForm,
  type GorusulenKisi,
  type Referral,
  type ReferralDurum,
  type SiraGItem,
  type SystemListsConfig,
  type UserProfile,
  type YasGrubu,
} from '../types';
import { ConfirmModal } from './ConfirmModal';
import { ReferralCard } from './ReferralCard';
import { ReferralModal } from './ReferralModal';

interface ReferralsViewProps {
  currentUser: UserProfile;
  activeStaff: UserProfile[];
  referrals: Referral[];
  consentForms: ConsentForm[];
  systemLists: SystemListsConfig;
  consentFolders: ConsentFolder[];
  siraGItems?: SiraGItem[];
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

function formatElapsed(startMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

function getInterviewStartMs(referral: Referral): number {
  const ts = referral.baslangicZamani as { toMillis?: () => number } | undefined;
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  if (referral.olusturmaTarihi && referral.baslangicSaati) {
    const parsed = Date.parse(`${referral.olusturmaTarihi}T${referral.baslangicSaati}:00`);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

function formatReferralLabel(r: Referral): string {
  if (r.memberId && r.asamNo) return `${r.memberId} (${r.asamNo})`;
  if (r.memberId) return r.memberId;
  if (r.asamNo) return r.asamNo;
  return 'Danışan';
}

export const ReferralsView: React.FC<ReferralsViewProps> = ({
  currentUser,
  activeStaff,
  referrals,
  consentForms,
  systemLists,
  consentFolders,
  siraGItems = [],
  onToast,
}) => {
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');

  const [statusFilter, setStatusFilter] = useState<'Tümü' | ReferralDurum>('Bekliyor');
  const [onlyMine, setOnlyMine] = useState(false);
  const [projectFilter, setProjectFilter] = useState<string>('Tümü');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [chainTarget, setChainTarget] = useState<Referral | null>(null);
  const [editTarget, setEditTarget] = useState<Referral | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Active Focus Interview Mode states
  const [activeNote, setActiveNote] = useState('');
  const [participants, setParticipants] = useState<GorusulenKisi[]>([]);
  const [draftYasGrubu, setDraftYasGrubu] = useState<YasGrubu>('Yetişkin');
  const [draftCinsiyet, setDraftCinsiyet] = useState<CinsiyetSecenegi>('Kadın');
  const [draftUyruk, setDraftUyruk] = useState<string>(UYRUK_SECENEKLERI[0]);
  const [draftCustomUyruk, setDraftCustomUyruk] = useState('');
  const [draftSayi, setDraftSayi] = useState<number>(1);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmStartRef, setConfirmStartRef] = useState<Referral | null>(null);
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);

  // Cancel with Reason modal states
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

  useEffect(() => {
    if (!myActiveInterview) return;
    setActiveNote('');
    setParticipants([]);
    setDraftYasGrubu('Yetişkin');
    setDraftCinsiyet('Kadın');
    setDraftUyruk(UYRUK_SECENEKLERI[0]);
    setDraftCustomUyruk('');
    setDraftSayi(1);
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [myActiveInterview?.id]);

  const counts = useMemo(() => {
    return {
      Bekliyor: referrals.filter((r) => r.durum === 'Bekliyor').length,
      Görüşmede: referrals.filter((r) => r.durum === 'Görüşmede').length,
      Tamamlandı: referrals.filter((r) => r.durum === 'Tamamlandı').length,
      'İptal Edildi': referrals.filter((r) => r.durum === 'İptal Edildi').length,
    };
  }, [referrals]);

  const filteredReferrals = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return referrals.filter((r) => {
      if (statusFilter !== 'Tümü' && r.durum !== statusFilter) return false;
      if (onlyMine) {
        const isDirectMine =
          (r.hedefTipi === 'personel' && r.hedefPersonelId === currentUser.uid) ||
          r.gorusenId === currentUser.uid;
        if (!isDirectMine) return false;
      }
      if (projectFilter !== 'Tümü') {
        if (r.hedefProje !== projectFilter) return false;
      }
      if (q) {
        const haystack = `${r.memberId} ${r.asamNo} ${r.olusturanAd} ${r.hedefPersonelAd || ''} ${r.hedefProje || ''} ${r.gorusenAd || ''} ${r.aciklama} ${r.iptalGerekcesi || ''} ${r.isRandevulu ? 'randevulu danışan' : ''}`.toLocaleLowerCase('tr');
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [referrals, statusFilter, onlyMine, projectFilter, searchQuery, currentUser.uid]);

  const handleAddParticipant = () => {
    const resolvedUyruk =
      draftUyruk === 'Diğer' ? draftCustomUyruk.trim() || 'Diğer' : draftUyruk;
    const countToAdd = Math.max(1, draftSayi);

    setParticipants((prev) => {
      const existingIdx = prev.findIndex(
        (p) =>
          p.yasGrubu === draftYasGrubu &&
          p.cinsiyet === draftCinsiyet &&
          p.uyruk.toLocaleLowerCase('tr') === resolvedUyruk.toLocaleLowerCase('tr')
      );
      if (existingIdx >= 0) {
        return prev.map((p, idx) =>
          idx === existingIdx ? { ...p, sayi: p.sayi + countToAdd } : p
        );
      }
      return [
        ...prev,
        {
          yasGrubu: draftYasGrubu,
          cinsiyet: draftCinsiyet,
          uyruk: resolvedUyruk,
          sayi: countToAdd,
        },
      ];
    });
    setDraftSayi(1);
    if (draftUyruk === 'Diğer') setDraftCustomUyruk('');
  };

  const handleStartConfirmed = async () => {
    if (!confirmStartRef) return;
    const target = confirmStartRef;
    setBusyId(target.id);
    try {
      await startReferralInterview(target.id, currentUser);
      setConfirmStartRef(null);
      onToast(`${formatReferralLabel(target)} görüşmesi başlatıldı. Odak moduna geçildi.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Danışan alınamadı.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCompleteConfirmed = async () => {
    if (!myActiveInterview) return;
    setBusyId(myActiveInterview.id);
    try {
      await completeReferralInterview(
        myActiveInterview.id,
        currentUser,
        activeNote,
        participants
      );
      setConfirmCompleteOpen(false);
      onToast(`${formatReferralLabel(myActiveInterview)} görüşmesi tamamlandı.`);
      setActiveNote('');
      setParticipants([]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'İşlem tamamlanamadı.', 'error');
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

  // FOCUS ACTIVE INTERVIEW AMBIANCE
  if (myActiveInterview) {
    const startMs = getInterviewStartMs(myActiveInterview);
    const elapsedText = formatElapsed(startMs, nowMs);
    const totalParticipantsCount = participants.reduce((sum, p) => sum + p.sayi, 0);

    return (
      <div className="space-y-4">
        <div className="overflow-hidden rounded-2xl sm:rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 p-4 sm:p-7 text-white shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-white/15 pb-4 sm:pb-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Aktif Görüşme Modu</span>
                </div>
                {myActiveInterview.isRandevulu && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500/25 border border-indigo-300/40 px-2.5 py-1 text-xs font-semibold text-indigo-200">
                    <CalendarClock className="h-3.5 w-3.5" />
                    <span>Randevulu Danışan</span>
                  </div>
                )}
              </div>
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
                {myActiveInterview.memberId ? (
                  <>
                    Member ID:{' '}
                    <span className="font-mono text-emerald-300">{myActiveInterview.memberId}</span>
                    {myActiveInterview.asamNo && (
                      <span className="ml-2 text-base font-mono font-medium text-blue-200">
                        - {myActiveInterview.asamNo}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-mono text-emerald-300">
                    {myActiveInterview.asamNo ? `ASAM No: ${myActiveInterview.asamNo}` : 'Aktif Görüşme'}
                  </span>
                )}
              </h1>
              <p className="text-xs text-slate-300 tabular-nums">
                Kayıt: {formatTarihSaatTR(myActiveInterview.olusturmaTarihi, myActiveInterview.olusturmaSaati, myActiveInterview.createdAt)} · Bekleme listesi görüşme bitene kadar gizlendi.
              </p>
            </div>

            <div className="flex sm:flex-col items-center sm:items-end justify-between rounded-2xl border border-white/15 bg-white/5 px-4 py-2.5 sm:py-3 shrink-0">
              <span className="text-[11px] font-medium text-slate-300">Görüşme Süresi</span>
              <span className="font-mono text-xl sm:text-2xl font-bold tracking-wider text-emerald-300 tabular-nums">
                {elapsedText}
              </span>
              <span className="hidden sm:inline text-[11px] text-slate-400 tabular-nums">
                Başlangıç: {myActiveInterview.baslangicSaati || '-'}
              </span>
            </div>
          </div>

          <div className="mt-4 sm:mt-5 grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-3.5 sm:space-y-4">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 sm:p-4 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  <span>
                    Yönlendiren: <strong className="text-white">{myActiveInterview.olusturanAd}</strong>
                  </span>
                  <span className="text-slate-500">·</span>
                  <span>{myActiveInterview.neredenYon}</span>
                  <span className="text-slate-500">·</span>
                  <span className="font-medium text-blue-200">{myActiveInterview.danismanlikTuru}</span>
                  <span className="text-slate-500">·</span>
                  <span>{myActiveInterview.gorusmeTuru}</span>
                </div>

                {myActiveInterview.aciklama ? (
                  <div className="rounded-xl bg-slate-950/50 border border-white/10 p-3 text-xs sm:text-sm leading-relaxed text-slate-100 whitespace-pre-line">
                    <span className="font-semibold text-slate-400">Açıklama: </span>
                    {myActiveInterview.aciklama}
                  </div>
                ) : (
                  <p className="text-xs italic text-slate-400">Ön açıklama notu eklenmemiş.</p>
                )}

                {myActiveInterview.zincirGecmisi && myActiveInterview.zincirGecmisi.length > 0 && (
                  <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                    <span className="font-semibold text-slate-400">Yönlendirme Zinciri:</span>
                    {myActiveInterview.zincirGecmisi.map((st, idx) => (
                      <React.Fragment key={idx}>
                        <span>{st.fromAd}</span>
                        <ArrowRight className="h-3 w-3 text-slate-500" />
                        <span className="font-semibold text-white">{st.toHedef}</span>
                        {idx < myActiveInterview.zincirGecmisi!.length - 1 && (
                          <span className="text-slate-500 mx-0.5">/</span>
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Participant Demographics (Multi Adult/Child, Gender, Nationality) */}
              <div className="rounded-2xl border border-white/10 bg-white p-3.5 sm:p-4 text-slate-900 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-blue-700" />
                    <span className="text-xs font-bold text-slate-900">
                      Görüşülen Kişi Bilgileri
                    </span>
                  </div>
                  {totalParticipantsCount > 0 && (
                    <span className="rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-bold text-blue-800 tabular-nums">
                      Toplam {totalParticipantsCount} kişi eklendi
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                  {/* Yaş Grubu */}
                  <div className="col-span-2 sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Yaş Grubu
                    </label>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                      {(['Yetişkin', 'Çocuk'] as const).map((grp) => (
                        <button
                          key={grp}
                          type="button"
                          onClick={() => setDraftYasGrubu(grp)}
                          className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            draftYasGrubu === grp
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {grp}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Cinsiyet */}
                  <div className="col-span-1 sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Cinsiyet
                    </label>
                    <select
                      value={draftCinsiyet}
                      onChange={(e) => setDraftCinsiyet(e.target.value as CinsiyetSecenegi)}
                      className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      <option value="Kadın">Kadın</option>
                      <option value="Erkek">Erkek</option>
                      <option value="Diğer">Diğer</option>
                    </select>
                  </div>

                  {/* Uyruk */}
                  <div className="col-span-1 sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Uyruk
                    </label>
                    <select
                      value={draftUyruk}
                      onChange={(e) => setDraftUyruk(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      {UYRUK_SECENEKLERI.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Adet + Ekle */}
                  <div className="col-span-2 sm:col-span-3 flex items-center gap-1.5">
                    <div className="flex items-center rounded-xl border border-slate-300 bg-slate-50 min-h-[40px]">
                      <button
                        type="button"
                        onClick={() => setDraftSayi((n) => Math.max(1, n - 1))}
                        className="flex h-9 w-8 items-center justify-center text-slate-600 hover:text-slate-900 cursor-pointer"
                        aria-label="Kişi sayısını azalt"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-bold text-slate-900 tabular-nums">
                        {draftSayi}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDraftSayi((n) => Math.min(30, n + 1))}
                        className="flex h-9 w-8 items-center justify-center text-slate-600 hover:text-slate-900 cursor-pointer"
                        aria-label="Kişi sayısını artır"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddParticipant}
                      className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Ekle
                    </button>
                  </div>
                </div>

                {draftUyruk === 'Diğer' && (
                  <input
                    type="text"
                    value={draftCustomUyruk}
                    onChange={(e) => setDraftCustomUyruk(e.target.value)}
                    placeholder="Uyruk adını yazın..."
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                )}

                {participants.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                    {participants.map((p, idx) => (
                      <div
                        key={`${p.yasGrubu}-${p.cinsiyet}-${p.uyruk}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-medium text-slate-800 tabular-nums"
                      >
                        <span className="font-bold text-blue-800">{p.sayi}×</span>
                        <span>
                          {p.yasGrubu} · {p.cinsiyet} · {p.uyruk}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setParticipants((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="ml-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Kaldır"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-white/10 bg-white p-3.5 sm:p-4 text-slate-900 space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  Görüşme Sonuç Notu
                </label>
                <textarea
                  rows={3}
                  value={activeNote}
                  onChange={(e) => setActiveNote(e.target.value)}
                  placeholder="Görüşme özeti, yönlendirme veya takip planını buraya yazın..."
                  className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="space-y-2">
                <h2 className="text-sm font-bold text-white">Görüşme İşlemleri</h2>
                <p className="text-xs leading-relaxed text-slate-300">
                  Görüşmeniz bittiğinde tamamlayabilir veya danışanı doğrudan başka bir personele/birime devredebilirsiniz.
                </p>
              </div>

              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  disabled={busyId === myActiveInterview.id}
                  onClick={() => setConfirmCompleteOpen(true)}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
                >
                  <CheckCircle2 className="h-5 w-5" />
                  Görüşmeyi Tamamla
                </button>

                <button
                  type="button"
                  disabled={busyId === myActiveInterview.id}
                  onClick={() => {
                    setEditTarget(null);
                    setChainTarget(myActiveInterview);
                    setModalOpen(true);
                  }}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 cursor-pointer"
                >
                  <Forward className="h-4 w-4 text-blue-300" />
                  Tamamla ve Başka Birime Yönlendir
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Chained Referral Modal from Active Interview Mode */}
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
            onClose={() => {
              setModalOpen(false);
              setChainTarget(null);
            }}
            onCreated={async (msg) => {
              if (chainTarget && chainTarget.id === myActiveInterview.id) {
                try {
                  await completeReferralInterview(
                    myActiveInterview.id,
                    currentUser,
                    activeNote.trim() || 'Başka birime/kişiye yönlendirildi.',
                    participants
                  );
                } catch {
                  // Toast below still shows referral creation
                }
              }
              onToast(msg, 'success');
            }}
          />
        )}

        <ConfirmModal
          isOpen={confirmCompleteOpen}
          title="Görüşmeyi Tamamla"
          description={`${formatReferralLabel(myActiveInterview)} danışanı ile aktif görüşmeyi tamamlayıp bekleme listesine dönmek istediğinize emin misiniz?`}
          confirmLabel="Evet, Görüşmeyi Tamamla"
          cancelLabel="Hayır, Görüşmeye Devam Et"
          tone="success"
          loading={busyId === myActiveInterview.id}
          onConfirm={handleCompleteConfirmed}
          onCancel={() => setConfirmCompleteOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Page Title & Primary CTA */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 truncate">
            İç Yönlendirme ve Vaka Akışı
          </h1>
          <p className="hidden sm:block mt-0.5 text-xs sm:text-sm text-slate-500">
            Gerçek zamanlı vaka yönlendirme, hedef kişi kilitli görüşme alma ve güvenli aktarım.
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
          <span className="sm:hidden">Yeni</span>
          <span className="hidden sm:inline">Yeni Yönlendirme Aç</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          {/* Segmented Status Tabs (horizontally scrollable on mobile) */}
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 overflow-x-auto">
            {(['Bekliyor', 'Görüşmede', 'Tamamlandı', 'İptal Edildi', 'Tümü'] as const).map((tab) => {
              const active = statusFilter === tab;
              const cnt = tab === 'Tümü' ? referrals.length : counts[tab];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`min-h-[34px] sm:min-h-[36px] rounded-lg px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOnlyMine((v) => !v)}
              className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                onlyMine
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Sadece Bana
            </button>

            <select
              aria-label="Proje Havuzu Filtresi"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="sm:hidden min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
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

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Member ID, ASAM No, personel veya açıklama ara..."
              className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </div>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="hidden sm:block min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
          >
            <option value="Tümü">Tüm Proje Havuzları</option>
            {systemLists.projeler.map((p) => (
              <option key={p} value={p}>
                Sadece {p} Havuzu
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Referral Cards List */}
      {filteredReferrals.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 text-center">
          <p className="text-sm font-semibold text-slate-800">Gösterilecek yönlendirme kaydı bulunamadı</p>
          <p className="mt-1 text-xs text-slate-500">
            Filtreleri değiştirebilir veya sağ üstten yeni bir yönlendirme oluşturabilirsiniz.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 sm:gap-3">
          {filteredReferrals.map((r) => (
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

      {/* New / Chained / Edit Referral Modal */}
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
