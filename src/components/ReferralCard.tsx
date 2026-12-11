import React from 'react';
import {
  ArrowRight,
  Ban,
  CalendarClock,
  Clock,
  Edit3,
  Forward,
  Play,
  Users,
} from 'lucide-react';
import {
  calculateReferralWaitingMinutes,
  formatTarihSaatTR,
  formatTarihTR,
} from '../lib/dateUtils';
import type { Referral, UserProfile } from '../types';

interface ReferralCardProps {
  referral: Referral;
  currentUser: UserProfile;
  isAdmin: boolean;
  busyId: string | null;
  onStartInterview: (referral: Referral) => void;
  onEditReferral: (referral: Referral) => void;
  onForwardReferral: (referral: Referral) => void;
  onCancelReferral: (referral: Referral) => void;
}

export const ReferralCard: React.FC<ReferralCardProps> = ({
  referral: r,
  currentUser,
  isAdmin,
  busyId,
  onStartInterview,
  onEditReferral,
  onForwardReferral,
  onCancelReferral,
}) => {
  const targetText =
    r.hedefTipi === 'personel'
      ? r.hedefPersonelAd || 'Personel'
      : `${r.hedefProje || ''} Projesi`;

  const statusColor =
    r.durum === 'Bekliyor'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : r.durum === 'Görüşmede'
      ? 'bg-blue-50 text-blue-800 border-blue-200'
      : r.durum === 'İptal Edildi'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : 'bg-emerald-50 text-emerald-800 border-emerald-200';

  const isWaitingDirectForMe =
    r.durum === 'Bekliyor' &&
    r.hedefTipi === 'personel' &&
    r.hedefPersonelId === currentUser.uid;

  const isWaitingProjectForMe =
    r.durum === 'Bekliyor' &&
    r.hedefTipi === 'proje' &&
    r.hedefProje === currentUser.proje;

  const canStart = isWaitingDirectForMe || isWaitingProjectForMe;

  const canEdit =
    r.durum === 'Bekliyor' && (r.olusturanId === currentUser.uid || isAdmin);

  const canCancelOrForwardWaiting =
    r.durum === 'Bekliyor' &&
    (canStart || r.olusturanId === currentUser.uid || isAdmin);

  const cardSurfaceClass = isWaitingDirectForMe
    ? 'border-emerald-400 bg-emerald-50/55 ring-1 ring-emerald-500/25 hover:border-emerald-500'
    : isWaitingProjectForMe
    ? 'border-sky-300 bg-sky-50/45 ring-1 ring-sky-400/20 hover:border-sky-400'
    : r.isRandevulu
    ? 'border-indigo-200 bg-indigo-50/20 hover:border-indigo-300'
    : 'border-slate-200 bg-white hover:border-slate-300';

  const totalParticipants = (r.gorusulenKisiler || []).reduce(
    (sum, p) => sum + (p.sayi || 0),
    0
  );

  const hasActions =
    (r.durum === 'Bekliyor' && (canStart || canEdit || canCancelOrForwardWaiting)) ||
    r.durum === 'Tamamlandı';

  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border p-3.5 sm:p-4 transition-colors ${cardSurfaceClass}`}
    >
      <div className="space-y-2">
        {/* Top Meta Line — wraps cleanly on mobile */}
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-baseline gap-1 text-sm min-w-0">
              {r.memberId ? (
                <>
                  <span className="text-[11px] sm:text-xs font-semibold text-slate-500">Member ID:</span>
                  <span className="font-mono text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                    {r.memberId}
                    {r.asamNo ? (
                      <span className="text-blue-700"> - {r.asamNo}</span>
                    ) : null}
                  </span>
                </>
              ) : r.asamNo ? (
                <>
                  <span className="text-[11px] sm:text-xs font-semibold text-slate-500">ASAM No:</span>
                  <span className="font-mono text-xs sm:text-sm font-bold text-blue-700 tabular-nums">
                    {r.asamNo}
                  </span>
                </>
              ) : (
                <span className="text-xs font-bold text-slate-800">Danışan Kaydı</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {r.isRandevulu && (
                <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-bold text-indigo-800 whitespace-nowrap">
                  <CalendarClock className="h-3 w-3 shrink-0" />
                  Randevulu Danışan
                </span>
              )}
              {isWaitingDirectForMe && (
                <span className="inline-flex items-center rounded-md border border-emerald-300 bg-emerald-600 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-bold text-white whitespace-nowrap">
                  Sizi Bekliyor
                </span>
              )}
              {isWaitingProjectForMe && (
                <span className="inline-flex items-center rounded-md border border-sky-300 bg-sky-600 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-bold text-white whitespace-nowrap">
                  Projenizi Bekliyor
                </span>
              )}
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold whitespace-nowrap ${statusColor}`}
              >
                {r.durum}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500 tabular-nums leading-snug">
            <span>
              {formatTarihSaatTR(r.olusturmaTarihi, r.olusturmaSaati, r.createdAt)} · {r.neredenYon} ·{' '}
              {r.gorusmeTuru}
            </span>
            {(() => {
              const waitingMin = calculateReferralWaitingMinutes(r);
              if (waitingMin === null) return null;
              return (
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded text-[10px]">
                  <Clock className="h-3 w-3" />
                  Bekleme: {waitingMin} dk
                </span>
              );
            })()}
          </div>
        </div>

        {/* Route & Type */}
        <div className="rounded-xl bg-slate-50 px-2.5 sm:px-3 py-2 text-xs text-slate-700 leading-relaxed flex flex-wrap items-center gap-x-1 gap-y-0.5">
          <span className="font-semibold text-slate-500">Yönlendiren:</span>
          <span className="font-semibold text-slate-900">{r.olusturanAd}</span>
          <span className="font-bold text-slate-400">&gt;</span>
          <span className="font-extrabold text-[#8B0029]">{targetText}</span>
          <span className="text-slate-400">-</span>
          <span className="font-medium text-slate-700">{r.danismanlikTuru}</span>
          {r.isRandevulu && r.randevuTarihi && (
            <span className="w-full sm:w-auto sm:ml-1 text-[11px] font-medium text-indigo-700 tabular-nums">
              (Randevu: {formatTarihTR(r.randevuTarihi)} {r.randevuSaati || ''})
            </span>
          )}
        </div>

        {/* Chained History Trail if > 1 step */}
        {r.zincirGecmisi && r.zincirGecmisi.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-600">Zincir:</span>
            {r.zincirGecmisi.map((st, idx) => (
              <React.Fragment key={idx}>
                <span>{st.fromAd}</span>
                <ArrowRight className="h-3 w-3 text-slate-400" />
                <span className="font-medium text-slate-700">{st.toHedef}</span>
                {idx < r.zincirGecmisi!.length - 1 && <span className="mx-0.5">/</span>}
              </React.Fragment>
            ))}
          </div>
        )}

        {/* Active / Completed Interview Info */}
        {(r.gorusenAd || r.baslangicSaati || r.bitisSaati) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <span>
              Görüşen: <strong className="text-slate-900">{r.gorusenAd}</strong>
            </span>
            {r.baslangicSaati && <span>· Başlangıç: {r.baslangicSaati}</span>}
            {r.bitisSaati && <span>· Bitiş: {r.bitisSaati}</span>}
          </div>
        )}

        {/* Açıklama */}
        {r.aciklama && (
          <div className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
            <span className="font-semibold text-slate-500">Açıklama: </span>
            <span>{r.aciklama}</span>
          </div>
        )}

        {/* Interviewed Participants Summary */}
        {r.gorusulenKisiler && r.gorusulenKisiler.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-[11px] text-slate-700">
            <Users className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <span className="font-semibold text-slate-800 tabular-nums">
              Görüşülen ({totalParticipants} kişi):
            </span>
            {r.gorusulenKisiler.map((p, idx) => (
              <span
                key={idx}
                className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 tabular-nums"
              >
                {p.sayi} {p.yasGrubu} · {p.cinsiyet} · {p.uyruk}
              </span>
            ))}
          </div>
        )}

        {r.sonucNotu && (
          <div className="rounded-lg bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
            <span className="font-semibold">Görüşme Sonucu: </span>
            {r.sonucNotu}
          </div>
        )}

        {r.durum === 'İptal Edildi' && r.iptalGerekcesi && (
          <div className="rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-900 space-y-0.5">
            <div>
              <span className="font-semibold">İptal Gerekçesi: </span>
              {r.iptalGerekcesi}
            </div>
            {r.iptalEdenAd && (
              <div className="text-[11px] text-rose-700 tabular-nums">
                İptal Eden: {r.iptalEdenAd} ({formatTarihSaatTR(r.iptalTarihi, r.iptalSaati)})
              </div>
            )}
          </div>
        )}
      </div>

      {/* Action Row */}
      {hasActions && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:gap-2 border-t border-slate-100 pt-2.5 sm:pt-3">
          {r.durum === 'Bekliyor' && canStart && (
            <button
              type="button"
              disabled={busyId === r.id}
              onClick={() => onStartInterview(r)}
              className="inline-flex min-h-[40px] sm:min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              {busyId === r.id ? 'Alınıyor...' : 'Görüşmeyi Al'}
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => onEditReferral(r)}
              className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5 text-slate-600" />
              Düzenle
            </button>
          )}

          {canCancelOrForwardWaiting && (
            <>
              <button
                type="button"
                onClick={() => onForwardReferral(r)}
                className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
              >
                <Forward className="h-3.5 w-3.5 text-blue-700" />
                Almadan Yönlendir
              </button>
              <button
                type="button"
                onClick={() => onCancelReferral(r)}
                className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 cursor-pointer"
              >
                <Ban className="h-3.5 w-3.5" />
                İptal Et
              </button>
            </>
          )}

          {r.durum === 'Tamamlandı' && (
            <button
              type="button"
              onClick={() => onForwardReferral(r)}
              className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              <Forward className="h-3.5 w-3.5 text-blue-700" />
              Başka Birime/Kişiye Yönlendir
            </button>
          )}
        </div>
      )}
    </article>
  );
};
