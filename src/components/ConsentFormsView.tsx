import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileCheck2,
  FolderArchive,
  FolderCheck,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Lock,
  Plus,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  formatTarihTR,
  getNowTimeStr,
  getTodayStr,
  sanitizeAsamNoInput,
  sanitizeMemberIdInput,
} from '../lib/dateUtils';
import {
  createConsentFolder,
  createConsentForm,
  deleteConsentFolder,
  deleteConsentForm,
  toggleConsentFolderStatus,
} from '../services/firestoreService';
import type { ConsentFolder, ConsentForm, UserProfile } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface ConsentFormsViewProps {
  currentUser: UserProfile;
  consentFolders: ConsentFolder[];
  consentForms: ConsentForm[];
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ConsentFormsView: React.FC<ConsentFormsViewProps> = ({
  currentUser,
  consentFolders,
  consentForms,
  onToast,
}) => {
  const today = getTodayStr();
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');

  const [selectedFolderId, setSelectedFolderId] = useState<'ALL' | string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // New Folder Modal
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderCapacity, setNewFolderCapacity] = useState('50');
  const [creatingFolder, setCreatingFolder] = useState(false);

  // New Consent Form Modal
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [asamNo, setAsamNo] = useState('');
  const [onamTarihi, setOnamTarihi] = useState(today);
  const [selectedOpenFolderId, setSelectedOpenFolderId] = useState('');
  const [aciklama, setAciklama] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Confirm dialogs
  const [confirmToggleFolder, setConfirmToggleFolder] = useState<ConsentFolder | null>(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<ConsentFolder | null>(null);
  const [confirmDeleteForm, setConfirmDeleteForm] = useState<ConsentForm | null>(null);
  const [busy, setBusy] = useState(false);

  const openFolders = useMemo(
    () => consentFolders.filter((f) => f.durum === 'Açık'),
    [consentFolders]
  );

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    consentFolders.forEach((f) => map.set(f.id, 0));
    consentForms.forEach((c) => {
      if (c.klasorId && map.has(c.klasorId)) {
        map.set(c.klasorId, (map.get(c.klasorId) || 0) + 1);
      } else {
        const matched = consentFolders.find((f) => f.ad === c.fizikselKlasor);
        if (matched) {
          map.set(matched.id, (map.get(matched.id) || 0) + 1);
        }
      }
    });
    return map;
  }, [consentFolders, consentForms]);

  const selectedFolder = useMemo(
    () => consentFolders.find((f) => f.id === selectedFolderId) || null,
    [consentFolders, selectedFolderId]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return consentForms.filter((c) => {
      if (selectedFolderId !== 'ALL' && selectedFolder) {
        const matchesFolder =
          c.klasorId === selectedFolder.id ||
          (!c.klasorId && c.fizikselKlasor === selectedFolder.ad);
        if (!matchesFolder) return false;
      }
      if (!q) return true;
      return `${c.memberId} ${c.asamNo} ${c.fizikselKlasor} ${c.kaydedenAd} ${c.aciklama}`
        .toLocaleLowerCase('tr')
        .includes(q);
    });
  }, [consentForms, selectedFolderId, selectedFolder, searchQuery]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const cap = Number(newFolderCapacity);
    setCreatingFolder(true);
    try {
      const id = await createConsentFolder(currentUser, {
        ad: newFolderName,
        kapasiteHedefi: Number.isFinite(cap) && cap > 0 ? cap : null,
      });
      onToast(`"${newFolderName.trim()}" rıza klasörü açıldı.`);
      setFolderModalOpen(false);
      setNewFolderName('');
      setSelectedFolderId(id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Klasör açılamadı.', 'error');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleOpenFormModal = () => {
    setSelectedOpenFolderId(openFolders[0]?.id || '');
    setFormModalOpen(true);
  };

  const handleCreateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMemberId = sanitizeMemberIdInput(memberId);
    const cleanAsamNo = sanitizeAsamNoInput(asamNo);
    const chosenFolder = openFolders.find((f) => f.id === selectedOpenFolderId);
    if (!chosenFolder) {
      onToast('Lütfen açık durumda bir rıza klasörü seçin.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await createConsentForm(currentUser, {
        memberId: cleanMemberId,
        asamNo: cleanAsamNo,
        onamTarihi,
        klasorId: chosenFolder.id,
        fizikselKlasor: chosenFolder.ad,
        aciklama,
      });
      const idLabel = cleanMemberId || cleanAsamNo || 'Danışan';
      onToast(`${idLabel} Rıza Formu "${chosenFolder.ad}" klasörüne kaydedildi.`);
      setFormModalOpen(false);
      setMemberId('');
      setAsamNo('');
      setAciklama('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Kayıt eklenemedi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFolderConfirmed = async () => {
    if (!confirmToggleFolder) return;
    const nextStatus = confirmToggleFolder.durum === 'Açık' ? 'Kapalı' : 'Açık';
    setBusy(true);
    try {
      await toggleConsentFolderStatus(confirmToggleFolder, currentUser, nextStatus);
      onToast(
        nextStatus === 'Kapalı'
          ? `"${confirmToggleFolder.ad}" klasörü kapatıldı (ilk kayıtta görünmeyecek, arşivi buradan incelenebilir).`
          : `"${confirmToggleFolder.ad}" klasörü yeniden açıldı.`
      );
      setConfirmToggleFolder(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Klasör durumu değiştirilemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFolderConfirmed = async () => {
    if (!confirmDeleteFolder) return;
    setBusy(true);
    try {
      await deleteConsentFolder(confirmDeleteFolder.id);
      if (selectedFolderId === confirmDeleteFolder.id) setSelectedFolderId('ALL');
      onToast(`"${confirmDeleteFolder.ad}" klasörü silindi.`);
      setConfirmDeleteFolder(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Klasör silinemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFormConfirmed = async () => {
    if (!confirmDeleteForm) return;
    setBusy(true);
    try {
      await deleteConsentForm(confirmDeleteForm.id);
      onToast('Rıza formu kaydı silindi.');
      setConfirmDeleteForm(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Silinemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">Rıza Formları</h1>
          <p className="mt-0.5 text-[11px] sm:text-sm text-slate-500">
            Açık rıza klasörlerini yönetin, ilk kayıtta atanan danışanları görüntüleyin ve dolan klasörleri kapatın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setFolderModalOpen(true)}
              className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <FolderPlus className="h-4 w-4 text-emerald-600" />
              Yeni Klasör Aç
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenFormModal}
            className="inline-flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Rıza Formu Kaydet
          </button>
        </div>
      </div>

      {/* Folders Browser */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderArchive className="h-4 w-4 text-blue-700" />
            <h2 className="text-sm font-bold text-slate-900">Rıza Formu Klasörleri</h2>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {openFolders.length} Açık · {consentFolders.length - openFolders.length} Kapalı
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {/* ALL Filter Card */}
          <button
            type="button"
            onClick={() => setSelectedFolderId('ALL')}
            className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
              selectedFolderId === 'ALL'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-slate-100/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">Tüm Klasörler</span>
              <FolderCheck
                className={`h-4 w-4 ${selectedFolderId === 'ALL' ? 'text-emerald-400' : 'text-slate-400'}`}
              />
            </div>
            <div className="mt-2 text-lg font-bold tabular-nums">{consentForms.length} danışan</div>
            <div
              className={`mt-0.5 text-[11px] ${
                selectedFolderId === 'ALL' ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              Tüm kayıtları listele
            </div>
          </button>

          {consentFolders.map((folder) => {
            const count = folderCounts.get(folder.id) || 0;
            const isSelected = selectedFolderId === folder.id;
            const isOpen = folder.durum === 'Açık';
            const reachedCapacity =
              isOpen && typeof folder.kapasiteHedefi === 'number' && count >= folder.kapasiteHedefi;

            return (
              <div
                key={folder.id}
                onClick={() => setSelectedFolderId(folder.id)}
                className={`flex flex-col justify-between rounded-xl border p-3.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-blue-700 bg-blue-50/70 ring-2 ring-blue-700/15'
                    : isOpen
                    ? 'border-slate-200 bg-white hover:border-slate-300'
                    : 'border-slate-200 bg-slate-50/80 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isOpen ? (
                        <FolderOpen className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <FolderLock className="h-4 w-4 text-slate-500 shrink-0" />
                      )}
                      <span className="truncate text-xs font-bold text-slate-900">{folder.ad}</span>
                    </div>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                        isOpen
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {folder.durum}
                    </span>
                  </div>

                  <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-lg font-bold text-slate-900">{count}</span>
                    <span className="text-xs text-slate-500">
                      {folder.kapasiteHedefi ? `/ ${folder.kapasiteHedefi} danışan` : 'danışan'}
                    </span>
                  </div>

                  {reachedCapacity && (
                    <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      Hedef sayıya ulaştı
                    </div>
                  )}
                </div>

                {isAdmin && (
                  <div
                    className="mt-3 flex items-center justify-end gap-1.5 border-t border-slate-200/70 pt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setConfirmToggleFolder(folder)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                        isOpen
                          ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      {isOpen ? (
                        <>
                          <Lock className="h-3 w-3" />
                          Klasörü Kapat
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3 w-3" />
                          Tekrar Aç
                        </>
                      )}
                    </button>
                    {count === 0 && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteFolder(folder)}
                        title="Boş Klasörü Sil"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Search Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Member ID, ASAM No, klasör adı veya personel ara..."
            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
          />
        </div>
        {selectedFolder && (
          <div className="flex items-center gap-2 rounded-xl bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-900 shrink-0">
            <span>
              Seçili Klasör: <strong>{selectedFolder.ad}</strong> ({selectedFolder.durum})
            </span>
            <button
              type="button"
              onClick={() => setSelectedFolderId('ALL')}
              className="text-blue-700 hover:text-blue-900 font-bold cursor-pointer"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <FileCheck2 className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-800">
            {selectedFolder
              ? `"${selectedFolder.ad}" klasöründe henüz kayıtlı danışan yok`
              : 'Rıza formu kaydı bulunamadı'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Member ID / ASAM No</th>
                  <th className="px-4 py-3">Onam Tarihi</th>
                  <th className="px-4 py-3">Rıza Klasörü</th>
                  <th className="px-4 py-3">Kaydeden</th>
                  <th className="px-4 py-3">Not</th>
                  {isAdmin && <th className="px-4 py-3 text-right">İşlem</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {item.memberId || <span className="font-sans text-xs text-slate-400">—</span>}
                      {item.asamNo && (
                        <>
                          {' '}
                          <span className="text-slate-300">·</span>{' '}
                          <span className="text-blue-700">{item.asamNo}</span>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700 whitespace-nowrap">
                      {formatTarihTR(item.onamTarihi)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <span className="inline-flex items-center gap-1.5">
                        <FolderArchive className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        {item.fizikselKlasor}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{item.kaydedenAd}</td>
                    <td className="px-4 py-3 text-slate-500 max-w-xs truncate">{item.aciklama || '-'}</td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteForm(item)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Folder Modal */}
      {folderModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={() => setFolderModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateFolder(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Yeni Rıza Klasörü Aç</h2>
                <p className="text-xs text-slate-500">
                  Açık klasörler ilk kayıtta rıza formu seçimi için listelenir.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Klasör Adı *</label>
              <input
                type="text"
                required
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Örn: Klasör-2026-04 / Raf-A"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Hedef Danışan Sayısı (Uyarı Limiti - Opsiyonel)
              </label>
              <input
                type="number"
                min={1}
                value={newFolderCapacity}
                onChange={(e) => setNewFolderCapacity(e.target.value)}
                placeholder="Örn: 50"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={creatingFolder}
                className="min-h-[44px] rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {creatingFolder ? 'Açılıyor...' : 'Klasörü Aç'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Consent Form Modal */}
      {formModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={() => setFormModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateForm(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Yeni Rıza Formu Kaydı</h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  Kaydeden: {currentUser.adSoyad} · {formatTarihTR(today)} {getNowTimeStr()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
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
                  onChange={(e) => setAsamNo(sanitizeAsamNoInput(e.target.value))}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 font-mono text-sm uppercase tabular-nums focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Onam Tarihi *</label>
                <input
                  type="date"
                  required
                  value={onamTarihi}
                  onChange={(e) => setOnamTarihi(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Açık Rıza Klasörü *</label>
                <select
                  required
                  value={selectedOpenFolderId}
                  onChange={(e) => setSelectedOpenFolderId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-blue-700 focus:outline-none"
                >
                  {openFolders.length === 0 ? (
                    <option value="">Açık klasör yok — önce klasör açın</option>
                  ) : (
                    openFolders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.ad}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Açıklama</label>
              <textarea
                rows={2}
                value={aciklama}
                onChange={(e) => setAciklama(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={submitting || openFolders.length === 0}
                className="min-h-[44px] rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Kaydediliyor...' : 'Kaydet'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Toggle Folder Open/Close */}
      <ConfirmModal
        isOpen={Boolean(confirmToggleFolder)}
        title={
          confirmToggleFolder?.durum === 'Açık' ? 'Klasörü Kapat' : 'Klasörü Tekrar Aç'
        }
        description={
          confirmToggleFolder?.durum === 'Açık'
            ? `"${confirmToggleFolder.ad}" klasörü kapatılacak. Kapalı klasörler ilk kayıtta seçilemez ancak Rıza Formları sayfasından içindeki danışanlar görüntülenmeye devam eder. Onaylıyor musunuz?`
            : confirmToggleFolder
            ? `"${confirmToggleFolder.ad}" klasörü tekrar "Açık" duruma alınacak ve ilk kayıtta seçilebilecek. Emin misiniz?`
            : ''
        }
        confirmLabel={confirmToggleFolder?.durum === 'Açık' ? 'Evet, Kapat' : 'Evet, Tekrar Aç'}
        cancelLabel="Hayır, İptal"
        tone={confirmToggleFolder?.durum === 'Açık' ? 'default' : 'success'}
        loading={busy}
        onConfirm={handleToggleFolderConfirmed}
        onCancel={() => setConfirmToggleFolder(null)}
      />

      {/* Confirm Delete Empty Folder */}
      <ConfirmModal
        isOpen={Boolean(confirmDeleteFolder)}
        title="Rıza Klasörünü Sil"
        description={
          confirmDeleteFolder
            ? `"${confirmDeleteFolder.ad}" klasörü kalıcı olarak silinecek. Emin misiniz?`
            : ''
        }
        confirmLabel="Evet, Klasörü Sil"
        cancelLabel="Hayır, Vazgeç"
        tone="danger"
        loading={busy}
        onConfirm={handleDeleteFolderConfirmed}
        onCancel={() => setConfirmDeleteFolder(null)}
      />

      {/* Confirm Delete Form */}
      <ConfirmModal
        isOpen={Boolean(confirmDeleteForm)}
        title="Rıza Formu Kaydını Sil"
        description={
          confirmDeleteForm
            ? `${confirmDeleteForm.memberId || confirmDeleteForm.asamNo || 'Seçili'} danışanına ait rıza formu kaydı silinecek. Onaylıyor musunuz?`
            : ''
        }
        confirmLabel="Evet, Sil"
        cancelLabel="Hayır, İptal"
        tone="danger"
        loading={busy}
        onConfirm={handleDeleteFormConfirmed}
        onCancel={() => setConfirmDeleteForm(null)}
      />
    </div>
  );
};
