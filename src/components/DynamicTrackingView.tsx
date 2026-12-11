import React, { useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Plus, Search, Table2, Trash2, X } from 'lucide-react';
import {
  formatTarihSaatTR,
  formatTarihTR,
  getNowTimeStr,
  getTodayStr,
  sanitizeAsamNoInput,
  sanitizeMemberIdInput,
} from '../lib/dateUtils';
import {
  addDynamicEntry,
  createDynamicTable,
  deleteDynamicEntry,
  deleteDynamicTable,
  updateDynamicTable,
} from '../services/firestoreService';
import type {
  DynamicColumn,
  DynamicColumnType,
  DynamicEntry,
  DynamicTable,
  SystemListsConfig,
  UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface DynamicTrackingViewProps {
  currentUser: UserProfile;
  activeStaff: UserProfile[];
  systemLists: SystemListsConfig;
  tables: DynamicTable[];
  entries: DynamicEntry[];
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const PRESET_CHOICE_OPTIONS: Partial<Record<DynamicColumnType, [string, string]>> = {
  boolean: ['Evet', 'Hayır'],
  var_yok: ['Var', 'Yok'],
  aktif_pasif: ['Aktif', 'Pasif'],
  geldi_gelmedi: ['Geldi', 'Gelmedi'],
};

const POSITIVE_BADGE_VALUES = new Set(['Evet', 'Var', 'Aktif', 'Geldi']);
const NEGATIVE_BADGE_VALUES = new Set(['Hayır', 'Yok', 'Pasif', 'Gelmedi']);

export const DynamicTrackingView: React.FC<DynamicTrackingViewProps> = ({
  currentUser,
  activeStaff,
  systemLists,
  tables,
  entries,
  onToast,
}) => {
  const canManageTables =
    currentUser.roles.includes('SuperAdmin') || currentUser.roles.includes('Mudur');

  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Create Table Modal
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [newTableTitle, setNewTableTitle] = useState('');
  const [newTableDesc, setNewTableDesc] = useState('');
  const [columns, setColumns] = useState<DynamicColumn[]>([
    { id: 'member_id', ad: 'Member ID', tip: 'text', zorunlu: true },
    { id: 'asam_no', ad: 'ASAM No', tip: 'text', zorunlu: false },
    { id: 'miktar', ad: 'Miktar / Adet', tip: 'number', zorunlu: false },
  ]);

  // Edit Table Modal
  const [editTableModalOpen, setEditTableModalOpen] = useState(false);
  const [editTableTitle, setEditTableTitle] = useState('');
  const [editTableDesc, setEditTableDesc] = useState('');
  const [editColumns, setEditColumns] = useState<DynamicColumn[]>([]);

  const openEditTableModal = () => {
    if (!activeTable) return;
    setEditTableTitle(activeTable.baslik);
    setEditTableDesc(activeTable.aciklama || '');
    setEditColumns(JSON.parse(JSON.stringify(activeTable.sutunlar)));
    setEditTableModalOpen(true);
  };

  const handleUpdateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTable) return;
    const validCols = editColumns
      .filter((c) => c.ad.trim().length > 0)
      .map((c, idx) => ({
        ...c,
        id: c.id || `col_${idx}`,
        ad: c.ad.trim(),
      }));

    if (!editTableTitle.trim() || validCols.length === 0) {
      onToast('Tablo başlığı ve en az 1 sütun adı zorunludur.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await updateDynamicTable(activeTable.id, {
        baslik: editTableTitle,
        aciklama: editTableDesc,
        sutunlar: validCols,
      });
      setEditTableModalOpen(false);
      onToast(`"${editTableTitle}" tablosu güncellendi.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Tablo güncellenemedi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Add Entry Modal
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryValues, setEntryValues] = useState<Record<string, string | number | boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  // Confirm modals
  const [confirmDeleteTable, setConfirmDeleteTable] = useState<DynamicTable | null>(null);
  const [confirmDeleteEntry, setConfirmDeleteEntry] = useState<DynamicEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const sortedActiveStaff = useMemo(
    () =>
      activeStaff
        .filter((s) => s.aktif)
        .sort((a, b) => a.adSoyad.localeCompare(b.adSoyad, 'tr')),
    [activeStaff]
  );

  useEffect(() => {
    if (tables.length > 0 && !tables.some((t) => t.id === selectedTableId)) {
      setSelectedTableId(tables[0].id);
    }
  }, [tables, selectedTableId]);

  const activeTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) || null,
    [tables, selectedTableId]
  );

  const tableEntries = useMemo(() => {
    if (!activeTable) return [];
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return entries
      .filter((e) => e.tableId === activeTable.id)
      .filter((e) => {
        if (!q) return true;
        const vals = Object.values(e.veriler || {}).join(' ');
        return `${vals} ${e.kaydedenAd} ${e.tarih}`.toLocaleLowerCase('tr').includes(q);
      });
  }, [entries, activeTable, searchQuery]);

  const handleAddColumn = () => {
    setColumns((prev) => [
      ...prev,
      { id: `col_${Date.now()}`, ad: '', tip: 'text', zorunlu: false },
    ]);
  };

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    const validCols = columns
      .filter((c) => c.ad.trim().length > 0)
      .map((c, idx) => ({
        ...c,
        id: c.id || `col_${idx}`,
        ad: c.ad.trim(),
      }));

    if (!newTableTitle.trim() || validCols.length === 0) {
      onToast('Tablo başlığı ve en az 1 sütun adı zorunludur.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const id = await createDynamicTable(currentUser, {
        baslik: newTableTitle,
        aciklama: newTableDesc,
        sutunlar: validCols,
      });
      setSelectedTableId(id);
      setTableModalOpen(false);
      setNewTableTitle('');
      setNewTableDesc('');
      onToast(`${newTableTitle} takip sayfası oluşturuldu.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Tablo oluşturulamadı.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openEntryModal = () => {
    if (!activeTable) return;
    const init: Record<string, string | number | boolean> = {};
    activeTable.sutunlar.forEach((col) => {
      if (PRESET_CHOICE_OPTIONS[col.tip]) init[col.id] = '';
      else if (col.tip === 'date') init[col.id] = getTodayStr();
      else if (col.tip === 'select') init[col.id] = col.secenekler?.[0] || '';
      else if (col.tip === 'project_list') init[col.id] = systemLists.projeler[0] || '';
      else if (col.tip === 'user_list') init[col.id] = sortedActiveStaff[0]?.adSoyad || '';
      else init[col.id] = '';
    });
    setEntryValues(init);
    setEntryModalOpen(true);
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTable) return;
    setSubmitting(true);
    try {
      await addDynamicEntry(currentUser, activeTable.id, entryValues);
      setEntryModalOpen(false);
      onToast('Kayıt eklendi.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Kayıt eklenemedi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTableConfirmed = async () => {
    if (!confirmDeleteTable) return;
    setDeleting(true);
    try {
      await deleteDynamicTable(confirmDeleteTable.id);
      onToast(`"${confirmDeleteTable.baslik}" tablosu silindi.`);
      setConfirmDeleteTable(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Tablo silinemedi.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteEntryConfirmed = async () => {
    if (!confirmDeleteEntry) return;
    setDeleting(true);
    try {
      await deleteDynamicEntry(confirmDeleteEntry.id);
      onToast('Kayıt satırı silindi.');
      setConfirmDeleteEntry(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Satır silinemedi.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const exportCsv = () => {
    if (!activeTable || tableEntries.length === 0) return;
    const headers = ['Tarih / Saat', 'Kaydeden', ...activeTable.sutunlar.map((c) => c.ad)];
    const rows = tableEntries.map((entry) => [
      formatTarihSaatTR(entry.tarih, entry.saat),
      entry.kaydedenAd,
      ...activeTable.sutunlar.map((c) => {
        const val = entry.veriler[c.id];
        if (typeof val === 'boolean') return val ? 'Evet' : 'Hayır';
        if (c.tip === 'date' && val) return formatTarihTR(String(val));
        return String(val ?? '').replace(/"/g, '""');
      }),
    ]);
    const csv =
      '\uFEFF' +
      [headers, ...rows].map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTable.baslik.replace(/\s+/g, '_')}_${getTodayStr()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            Dinamik Takip Sayfaları
          </h1>
          <p className="mt-0.5 text-[11px] sm:text-sm text-slate-500">
            Aile Hijyen Kiti, Sünger Takibi veya kurum içi özel modüller için dinamik kayıt tabloları.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageTables && (
            <button
              type="button"
              onClick={() => setTableModalOpen(true)}
              className="inline-flex min-h-[40px] sm:min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4 text-blue-700" />
              Yeni Takip Tablosu Oluştur
            </button>
          )}
          {activeTable && (
            <button
              type="button"
              onClick={openEntryModal}
              className="inline-flex min-h-[40px] sm:min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Yeni Satır Ekle
            </button>
          )}
        </div>
      </div>

      {/* Table Tabs */}
      {tables.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Table2 className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-800">
            Henüz tanımlanmış dinamik takip sayfası yok
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Müdür veya Süperadmin yeni bir takip tablosu ve sütun yapısı oluşturabilir.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {tables.map((t) => {
              const active = t.id === activeTable?.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTableId(t.id)}
                  className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t.baslik}
                </button>
              );
            })}
          </div>

          {activeTable && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{activeTable.baslik}</h2>
                  {activeTable.aciklama && (
                    <p className="text-xs text-slate-500">{activeTable.aciklama}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tabloda ara..."
                      className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                    />
                  </div>
                  {tableEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={exportCsv}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV İndir
                    </button>
                  )}
                  {canManageTables && activeTable && (
                    <button
                      type="button"
                      onClick={openEditTableModal}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-blue-700" />
                      Tabloyu / Sütunları Düzenle
                    </button>
                  )}
                  {canManageTables && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTable(activeTable)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Tabloyu Sil
                    </button>
                  )}
                </div>
              </div>

              {/* Entries Table */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Tarih</th>
                        {activeTable.sutunlar.map((col) => (
                          <th key={col.id} className="px-4 py-3 whitespace-nowrap">
                            {col.ad}
                          </th>
                        ))}
                        <th className="px-4 py-3">Kaydeden</th>
                        <th className="px-4 py-3 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tableEntries.length === 0 ? (
                        <tr>
                          <td
                            colSpan={activeTable.sutunlar.length + 3}
                            className="px-4 py-8 text-center text-xs text-slate-500"
                          >
                            Bu takip tablosunda henüz kayıt yok.
                          </td>
                        </tr>
                      ) : (
                        tableEntries.map((entry) => {
                          const canDelete =
                            entry.kaydedenId === currentUser.uid || canManageTables;
                          return (
                            <tr key={entry.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 tabular-nums text-slate-600 whitespace-nowrap">
                                {formatTarihSaatTR(entry.tarih, entry.saat)}
                              </td>
                              {activeTable.sutunlar.map((col) => {
                                const val = entry.veriler[col.id];
                                const displayVal =
                                  typeof val === 'boolean'
                                    ? val
                                      ? 'Evet'
                                      : 'Hayır'
                                    : col.tip === 'date' && val
                                    ? formatTarihTR(String(val))
                                    : String(val || '-');
                                const isPositive = POSITIVE_BADGE_VALUES.has(displayVal);
                                const isNegative = NEGATIVE_BADGE_VALUES.has(displayVal);
                                return (
                                  <td key={col.id} className="px-4 py-3 text-slate-900 tabular-nums">
                                    {isPositive || isNegative ? (
                                      <span
                                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${
                                          isPositive
                                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                            : 'border-slate-200 bg-slate-100 text-slate-700'
                                        }`}
                                      >
                                        {displayVal}
                                      </span>
                                    ) : (
                                      displayVal
                                    )}
                                  </td>
                                );
                              })}
                              <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                                {entry.kaydedenAd}
                              </td>
                              <td className="px-4 py-3 text-right">
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteEntry(entry)}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create Table Schema Modal */}
      {tableModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={() => setTableModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateTable(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Yeni Dinamik Takip Tablosu</h2>
              <button
                type="button"
                onClick={() => setTableModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Tablo Başlığı *</label>
                <input
                  type="text"
                  required
                  value={newTableTitle}
                  onChange={(e) => setNewTableTitle(e.target.value)}
                  placeholder="Örn: Aile Hijyen Kiti Dağıtımı"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Açıklama</label>
                <input
                  type="text"
                  value={newTableDesc}
                  onChange={(e) => setNewTableDesc(e.target.value)}
                  placeholder="Tablonun kullanım amacı..."
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-700">Özel Sütun Başlıkları</label>
                  <button
                    type="button"
                    onClick={handleAddColumn}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Sütun Ekle
                  </button>
                </div>

                <div className="space-y-2">
                  {columns.map((col, idx) => (
                    <div
                      key={col.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="text"
                          required
                          value={col.ad}
                          onChange={(e) =>
                            setColumns((prev) =>
                              prev.map((c, i) => (i === idx ? { ...c, ad: e.target.value } : c))
                            )
                          }
                          placeholder={`Sütun ${idx + 1} adı`}
                          className="flex-1 min-w-[140px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                        />
                        <select
                          value={col.tip}
                          onChange={(e) =>
                            setColumns((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, tip: e.target.value as DynamicColumnType } : c
                              )
                            )
                          }
                          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        >
                          <option value="text">Metin</option>
                          <option value="number">Sayı</option>
                          <option value="date">Tarih</option>
                          <option value="boolean">Evet / Hayır</option>
                          <option value="var_yok">Var / Yok</option>
                          <option value="aktif_pasif">Aktif / Pasif</option>
                          <option value="geldi_gelmedi">Geldi / Gelmedi</option>
                          <option value="select">Seçim Listesi (Özel)</option>
                          <option value="project_list">Projeler Listesi</option>
                          <option value="user_list">Kullanıcılar / Personel Listesi</option>
                        </select>
                        <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={Boolean(col.zorunlu)}
                            onChange={(e) =>
                              setColumns((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, zorunlu: e.target.checked } : c
                                )
                              )
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                          />
                          Zorunlu
                        </label>
                        {columns.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setColumns((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-100 shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      {col.tip === 'select' && (
                        <input
                          type="text"
                          value={(col.secenekler || []).join(', ')}
                          onChange={(e) =>
                            setColumns((prev) =>
                              prev.map((c, i) =>
                                i === idx
                                  ? {
                                      ...c,
                                      secenekler: e.target.value
                                        .split(',')
                                        .map((s) => s.trim())
                                        .filter(Boolean),
                                    }
                                  : c
                              )
                            )
                          }
                          placeholder="Seçenekleri virgülle ayırın (Örn: Küçük Boy, Orta Boy, Büyük Boy)"
                          className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                        />
                      )}

                      {col.tip === 'project_list' && (
                        <p className="text-[11px] text-blue-700">
                          Sistemdeki güncel projeler ({systemLists.projeler.join(', ')}) otomatik seçim listesi olarak sunulur.
                        </p>
                      )}

                      {col.tip === 'user_list' && (
                        <p className="text-[11px] text-emerald-700">
                          Sistemdeki aktif personel/kullanıcı listesi ({sortedActiveStaff.length} kişi) otomatik seçim listesi olarak sunulur.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
              <button
                type="button"
                onClick={() => setTableModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Oluşturuluyor...' : 'Tabloyu Oluştur'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Entry Modal */}
      {entryModalOpen && activeTable && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={() => setEntryModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleAddEntry(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">{activeTable.baslik} · Yeni Satır</h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  Kaydeden: {currentUser.adSoyad} · {formatTarihTR(getTodayStr())} {getNowTimeStr()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
              {activeTable.sutunlar.map((col) => (
                <div key={col.id}>
                  <label className="block text-xs font-semibold text-slate-700">
                    {col.ad} {col.zorunlu && '*'}
                  </label>
                  {PRESET_CHOICE_OPTIONS[col.tip] ? (
                    <select
                      required={col.zorunlu}
                      value={
                        typeof entryValues[col.id] === 'boolean'
                          ? entryValues[col.id]
                            ? 'Evet'
                            : 'Hayır'
                          : String(entryValues[col.id] ?? '')
                      }
                      onChange={(e) =>
                        setEntryValues((prev) => ({ ...prev, [col.id]: e.target.value }))
                      }
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      <option value="">Seçiniz...</option>
                      {PRESET_CHOICE_OPTIONS[col.tip]!.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : col.tip === 'select' ? (
                    <select
                      required={col.zorunlu}
                      value={String(entryValues[col.id] || '')}
                      onChange={(e) =>
                        setEntryValues((prev) => ({ ...prev, [col.id]: e.target.value }))
                      }
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      {(col.secenekler || []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : col.tip === 'project_list' ? (
                    <select
                      required={col.zorunlu}
                      value={String(entryValues[col.id] || '')}
                      onChange={(e) =>
                        setEntryValues((prev) => ({ ...prev, [col.id]: e.target.value }))
                      }
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">Proje seçiniz...</option>
                      {systemLists.projeler.map((proj) => (
                        <option key={proj} value={proj}>
                          {proj}
                        </option>
                      ))}
                    </select>
                  ) : col.tip === 'user_list' ? (
                    <select
                      required={col.zorunlu}
                      value={String(entryValues[col.id] || '')}
                      onChange={(e) =>
                        setEntryValues((prev) => ({ ...prev, [col.id]: e.target.value }))
                      }
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">Personel / kullanıcı seçiniz...</option>
                      {sortedActiveStaff.map((staff) => (
                        <option key={staff.uid} value={staff.adSoyad}>
                          {staff.adSoyad} ({staff.proje})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={col.tip === 'number' ? 'number' : col.tip === 'date' ? 'date' : 'text'}
                      inputMode={
                        col.id === 'member_id' || col.ad.toLocaleLowerCase('tr').includes('member id')
                          ? 'numeric'
                          : undefined
                      }
                      required={col.zorunlu}
                      value={String(entryValues[col.id] ?? '')}
                      onChange={(e) => {
                        const lowerAd = col.ad.toLocaleLowerCase('tr');
                        let nextVal: string | number = e.target.value;
                        if (col.tip === 'number') {
                          nextVal = Number(e.target.value);
                        } else if (col.id === 'member_id' || lowerAd.includes('member id')) {
                          nextVal = sanitizeMemberIdInput(e.target.value);
                        } else if (col.id === 'asam_no' || lowerAd.includes('asam no')) {
                          nextVal = sanitizeAsamNoInput(e.target.value);
                        }
                        setEntryValues((prev) => ({
                          ...prev,
                          [col.id]: nextVal,
                        }));
                      }}
                      className={`mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none ${
                        col.id === 'asam_no' || col.ad.toLocaleLowerCase('tr').includes('asam no')
                          ? 'font-mono uppercase'
                          : ''
                      }`}
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Kaydediliyor...' : 'Satırı Kaydet'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Table Modal */}
      {editTableModalOpen && activeTable && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={() => setEditTableModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleUpdateTable(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Takip Tablosunu ve Sütunları Düzenle</h2>
                <p className="text-xs text-slate-500">Tablo başlığını, açıklamasını ve özel sütun yapısını güncelleyin.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditTableModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Tablo Başlığı *</label>
                <input
                  type="text"
                  required
                  value={editTableTitle}
                  onChange={(e) => setEditTableTitle(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Açıklama</label>
                <input
                  type="text"
                  value={editTableDesc}
                  onChange={(e) => setEditTableDesc(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-700">Özel Sütun Başlıkları</label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditColumns((prev) => [
                        ...prev,
                        { id: `col_${Date.now()}`, ad: '', tip: 'text', zorunlu: false },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Sütun Ekle
                  </button>
                </div>

                <div className="space-y-2">
                  {editColumns.map((col, idx) => (
                    <div key={col.id || idx} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="text"
                          required
                          value={col.ad}
                          onChange={(e) =>
                            setEditColumns((prev) =>
                              prev.map((c, i) => (i === idx ? { ...c, ad: e.target.value } : c))
                            )
                          }
                          placeholder={`Sütun ${idx + 1} adı`}
                          className="flex-1 min-w-[140px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                        />
                        <select
                          value={col.tip}
                          onChange={(e) =>
                            setEditColumns((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, tip: e.target.value as DynamicColumnType } : c
                              )
                            )
                          }
                          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        >
                          <option value="text">Metin</option>
                          <option value="number">Sayı</option>
                          <option value="date">Tarih</option>
                          <option value="boolean">Evet / Hayır</option>
                          <option value="var_yok">Var / Yok</option>
                          <option value="aktif_pasif">Aktif / Pasif</option>
                          <option value="geldi_gelmedi">Geldi / Gelmedi</option>
                          <option value="select">Seçim Listesi (Özel)</option>
                          <option value="project_list">Projeler Listesi</option>
                          <option value="user_list">Kullanıcılar / Personel Listesi</option>
                        </select>
                        <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={Boolean(col.zorunlu)}
                            onChange={(e) =>
                              setEditColumns((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, zorunlu: e.target.checked } : c
                                )
                              )
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                          />
                          Zorunlu
                        </label>
                        {editColumns.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setEditColumns((prev) => prev.filter((_, i) => i !== idx))}
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-100 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      {col.tip === 'select' && (
                        <input
                          type="text"
                          value={(col.secenekler || []).join(', ')}
                          onChange={(e) =>
                            setEditColumns((prev) =>
                              prev.map((c, i) =>
                                i === idx
                                  ? {
                                      ...c,
                                      secenekler: e.target.value
                                        .split(',')
                                        .map((s) => s.trim())
                                        .filter(Boolean),
                                    }
                                  : c
                              )
                            )
                          }
                          placeholder="Seçenekleri virgülle ayırın (Örn: A, B, C)"
                          className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setEditTableModalOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Güncelleniyor...' : 'Değişiklikleri Kaydet'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(confirmDeleteTable)}
        title="Dinamik Tabloyu Sil"
        description={
          confirmDeleteTable
            ? `"${confirmDeleteTable.baslik}" tablo tanımı silinecek. Emin misiniz?`
            : ''
        }
        confirmLabel="Evet, Tabloyu Sil"
        cancelLabel="Hayır, İptal"
        tone="danger"
        loading={deleting}
        onConfirm={handleDeleteTableConfirmed}
        onCancel={() => setConfirmDeleteTable(null)}
      />

      <ConfirmModal
        isOpen={Boolean(confirmDeleteEntry)}
        title="Kayıt Satırını Sil"
        description="Seçili veri satırı kalıcı olarak silinecek. Onaylıyor musunuz?"
        confirmLabel="Evet, Sil"
        cancelLabel="Hayır, İptal"
        tone="danger"
        loading={deleting}
        onConfirm={handleDeleteEntryConfirmed}
        onCancel={() => setConfirmDeleteEntry(null)}
      />
    </div>
  );
};
