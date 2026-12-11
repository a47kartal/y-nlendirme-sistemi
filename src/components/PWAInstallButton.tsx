import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <>
      {isInstallable ? (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="inline-flex min-h-[36px] sm:min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-700 px-2 sm:px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          title="Uygulamayı Telefona / Tablete Uygulama (WebAPK) Olarak Kur"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span className={compact ? 'hidden sm:inline' : ''}>
            {compact ? 'Kur' : 'Telefona Kur'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="inline-flex min-h-[36px] sm:min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          title="Mobil Cihaza / Tablete Uygulama Olarak Kur"
        >
          <Smartphone className="h-4 w-4 text-blue-700 shrink-0" />
          <span className={compact ? 'hidden sm:inline' : ''}>
            {compact ? 'Kur' : isIOS ? 'Ana Ekrana Ekle' : 'Telefona Kur'}
          </span>
        </button>
      )}

      {showGuideModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs sm:p-4"
            onClick={() => setShowGuideModal(false)}
          >
            <div
              className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 pb-7 sm:p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-blue-700 shrink-0" />
                  <h3 className="text-base font-bold text-slate-900">
                    Telefon / Tablete Uygulama Olarak Kur
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {isInIframe && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
                  <p className="font-semibold">
                    Önizleme çerçevesi içinde kurulum penceresi tarayıcı tarafından engellenir.
                  </p>
                  <p className="leading-relaxed text-amber-900">
                    Android telefon veya tabletinize doğrudan uygulama (WebAPK) olarak kurmak için uygulamayı doğrudan Chrome tarayıcısında tam sekmede açıp &quot;Kur&quot; butonuna basın:
                  </p>
                  <a
                    href={currentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Tarayıcıda Tam Ekran Aç
                  </a>
                </div>
              )}

              {isIOS ? (
                <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-3.5 text-xs text-slate-700 space-y-1.5">
                  <p className="font-semibold text-blue-950">iPhone / iPad (Safari)</p>
                  <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                    <li>
                      Safari alt menüsündeki <strong>Paylaş</strong> simgesine dokunun.
                    </li>
                    <li>
                      Aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seçeneğine basın.
                    </li>
                    <li>
                      Sağ üstten <strong>Ekle</strong> diyerek tam ekran uygulama olarak kullanın.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-2.5 text-xs text-slate-700">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-1.5">
                    <p className="font-semibold text-emerald-950">
                      Android Telefon / Tablet (Google Chrome — WebAPK)
                    </p>
                    <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                      <li>
                        Uygulamayı Android Chrome&apos;da açtığınızda sağ üstte mavi{' '}
                        <strong>Kur</strong> butonu görünüyorsa tek dokunuşla cihazınıza uygulama (WebAPK) olarak kurulur.
                      </li>
                      <li>
                        Buton yerine bu pencere açıldıysa Chrome&apos;un sağ üst{' '}
                        <strong>⋮ (Üç Nokta)</strong> menüsünden{' '}
                        <strong>Uygulamayı yükle</strong> seçeneğine dokunun.
                      </li>
                    </ol>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                    <p className="font-semibold text-slate-900">iPhone / iPad (Safari)</p>
                    <p className="leading-relaxed">
                      Safari&apos;de <strong>Paylaş</strong> → <strong>Ana Ekrana Ekle</strong> adımlarını izleyin.
                    </p>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Tamam
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-lg">
      <WifiOff className="h-4 w-4 text-amber-700 shrink-0" />
      <span>Çevrimdışı Mod — Önbellek verileri gösteriliyor</span>
    </div>
  );
};
