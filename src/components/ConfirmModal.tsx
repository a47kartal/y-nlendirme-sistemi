import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, X } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger' | 'success';
  requireCode?: string;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  description,
  confirmLabel = 'Evet, Onayla',
  cancelLabel = 'Hayır, İptal',
  tone = 'default',
  requireCode,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const [typedCode, setTypedCode] = useState('');

  useEffect(() => {
    if (isOpen) {
      setTypedCode('');
    }
  }, [isOpen, requireCode]);

  if (!isOpen) return null;

  const codeValid = !requireCode || typedCode.trim() === requireCode;

  const iconBox =
    tone === 'danger'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : tone === 'success'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-blue-50 text-blue-700 border-blue-200';

  const confirmBtn =
    tone === 'danger'
      ? 'bg-rose-700 hover:bg-rose-800 text-white'
      : tone === 'success'
      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
      : 'bg-slate-900 hover:bg-slate-800 text-white';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      onClick={() => !loading && onCancel()}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl border shrink-0 ${iconBox}`}>
              {tone === 'danger' ? (
                <AlertTriangle className="h-5 w-5" />
              ) : tone === 'success' ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <HelpCircle className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">{title}</h3>
              <p className="mt-1 text-xs sm:text-sm leading-relaxed text-slate-600">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {requireCode && (
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2">
            <p className="text-xs font-semibold text-rose-900">
              Silme işlemini doğrulamak için aşağıdaki onay kodunu yazın:
            </p>
            <div className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-center font-mono text-sm font-bold tracking-widest text-rose-800 select-all">
              {requireCode}
            </div>
            <input
              type="text"
              value={typedCode}
              onChange={(e) => setTypedCode(e.target.value)}
              placeholder="Onay kodunu buraya yazın..."
              autoFocus
              className="w-full min-h-[42px] rounded-xl border border-rose-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-rose-700 focus:outline-none"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading || !codeValid}
            onClick={() => void onConfirm()}
            className={`min-h-[42px] rounded-xl px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${confirmBtn}`}
          >
            {loading ? 'İşleniyor...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
