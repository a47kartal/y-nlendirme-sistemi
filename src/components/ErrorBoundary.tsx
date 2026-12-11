import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'Beklenmeyen bir hata oluştu.' };
  }

  render() {
    if (this.state.hasError) {
      let parsedError = this.state.errorMessage;
      let pathInfo = '';
      try {
        const obj = JSON.parse(this.state.errorMessage) as { error?: string; path?: string; operationType?: string };
        if (obj.error) {
          parsedError = obj.error;
          if (obj.path) pathInfo = `${obj.operationType?.toUpperCase() || 'OP'} · ${obj.path}`;
        }
      } catch {
        // Plain error message
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 text-rose-700">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Sistem Bağlantı / Yetki Hatası</h2>
                {pathInfo && <p className="font-mono text-xs text-slate-500">{pathInfo}</p>}
              </div>
            </div>
            <p className="mt-4 rounded-xl bg-slate-50 p-3 font-mono text-xs text-slate-700 break-words">
              {parsedError}
            </p>
            <p className="mt-3 text-xs text-slate-500">
              Firestore izin hatası alıyorsanız proje yöneticisinden güvenlik kurallarını kontrol etmesini isteyin veya sayfayı yenileyin.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Sayfayı Yenile
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
