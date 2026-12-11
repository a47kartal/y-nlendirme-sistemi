import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  CloudUpload,
  Code2,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FolderCog,
  HardDrive,
  ListChecks,
  Lock,
  Plus,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Wifi,
  X,
} from 'lucide-react';
import { formatTarihTR, getTodayStr } from '../lib/dateUtils';
import { downloadFullExcelBackup, filterBackupDataByRange } from '../lib/excelExport';
import {
  backupReferralsToDrive,
  cleanReferralsFromDatabase,
  extractDriveFolderId,
  saveArchiveConfig,
  saveSystemListsConfig,
  testDriveWebhookConnection,
  updateUserAdminSettings,
} from '../services/firestoreService';
import {
  DEFAULT_DRIVE_FOLDER_ID,
  DEFAULT_DRIVE_WEBHOOK_URL,
  isImmutableSuperAdminEmail,
  ROLLER,
  type Appointment,
  type ArchiveConfig,
  type ArchiveSummary,
  type ConsentForm,
  type DynamicEntry,
  type DynamicTable,
  type Pozisyon,
  type Proje,
  type Referral,
  type Rol,
  type SystemListsConfig,
  type UserProfile,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface AdminArchiveViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  referrals: Referral[];
  appointments: Appointment[];
  consentForms: ConsentForm[];
  dynamicTables: DynamicTable[];
  dynamicEntries: DynamicEntry[];
  totalDocCounts: {
    referrals: number;
    appointments: number;
    consentForms: number;
    statusLogs: number;
    dynamicEntries: number;
    notifications: number;
    archiveSummaries: number;
    users: number;
  };
  estimatedBytes: number;
  archiveSummaries: ArchiveSummary[];
  archiveConfig: ArchiveConfig;
  systemLists: SystemListsConfig;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const ONE_GB_BYTES = 1024 * 1024 * 1024;
const AVG_DOC_BYTES = 1350;

const APPS_SCRIPT_TEMPLATE = `function doGet() {
  return ContentService.createTextOutput(
    JSON.stringify({ ok: true, message: 'ASAM Drive Webhook aktif' })
  ).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var data = JSON.parse((e.postData && e.postData.contents) || '{}');
    var folderId =
      (e.parameter && (e.parameter.folderId || e.parameter.klasorId)) ||
      data.folderId ||
      data.targetFolderId ||
      data.folder_id ||
      data.driveFolderId ||
      data.klasorId;

    if (!folderId) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: 'folderId parametresi eksik.' })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var folder = DriveApp.getFolderById(folderId);

    if (data.action === 'ping') {
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          folderId: folder.getId(),
          message: 'Bağlantı başarılı! Hedef klasör: ' + folder.getName()
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    // Doğrudan klasör içine çok sekmeli .xlsx dosyası kaydet
    if (data.xlsxBase64) {
      var bytes = Utilities.base64Decode(data.xlsxBase64);
      var mimeType = data.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      var xlsxName = data.xlsxFileName || ((data.fileName || 'ASAM_Tam_Yedek') + '.xlsx');
      var blob = Utilities.newBlob(bytes, mimeType, xlsxName);
      var created = folder.createFile(blob);

      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          folderId: folder.getId(),
          fileUrl: created.getUrl(),
          message: folder.getName() + ' klasörüne Excel (.xlsx) kaydedildi'
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    // Yedek: Google Sheets olarak oluşturup hedef klasöre taşı
    var ss = SpreadsheetApp.create(data.fileName || 'ASAM_Tam_Yedek');
    var sheetsPayload = data.sheets || {};
    var writeTab = function(sheetObj, rows) {
      if (!rows || !rows.length) return;
      var headers = Object.keys(rows[0]);
      sheetObj.appendRow(headers);
      for (var i = 0; i < rows.length; i++) {
        var line = [];
        for (var h = 0; h < headers.length; h++) line.push(rows[i][headers[h]]);
        sheetObj.appendRow(line);
      }
    };

    var s1 = ss.getSheets()[0];
    s1.setName('Yönlendirmeler');
    writeTab(s1, sheetsPayload.referrals || data.rows || []);

    if (sheetsPayload.appointments && sheetsPayload.appointments.length) {
      writeTab(ss.insertSheet('Randevular'), sheetsPayload.appointments);
    }
    if (sheetsPayload.consentForms && sheetsPayload.consentForms.length) {
      writeTab(ss.insertSheet('Rıza Formları'), sheetsPayload.consentForms);
    }
    if (sheetsPayload.dynamicEntries && sheetsPayload.dynamicEntries.length) {
      writeTab(ss.insertSheet('Dinamik Takipler'), sheetsPayload.dynamicEntries);
    }

    var file = DriveApp.getFileById(ss.getId());
    file.moveTo(folder);

    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        folderId: folder.getId(),
        fileUrl: ss.getUrl(),
        message: folder.getName() + ' klasörüne kaydedildi'
      })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}`;

type ListKey = keyof Pick<
  SystemListsConfig,
  | 'pozisyonlar'
  | 'projeler'
  | 'neredenYonSecenekleri'
  | 'danismanlikTurleri'
  | 'gorusmeTurleri'
  | 'personelDurumlari'
>;

const PROTECTED_CORE_STATUSES = new Set(['Müsait', 'Görüşmede']);

const LIST_SECTIONS: {
  key: ListKey;
  title: string;
  placeholder: string;
  superAdminOnly?: boolean;
}[] = [
  { key: 'pozisyonlar', title: 'Pozisyonlar', placeholder: 'Yeni pozisyon adı...' },
  { key: 'projeler', title: 'Projeler', placeholder: 'Yeni proje kodu / adı...' },
  {
    key: 'neredenYonSecenekleri',
    title: 'Nereden Yönlendirildi',
    placeholder: 'Yeni yönlendirme kaynağı...',
  },
  {
    key: 'danismanlikTurleri',
    title: 'Danışmanlık Türleri',
    placeholder: 'Yeni danışmanlık türü...',
  },
  {
    key: 'gorusmeTurleri',
    title: 'Görüşme Türleri',
    placeholder: 'Yeni görüşme türü...',
  },
  {
    key: 'personelDurumlari',
    title: 'Personel Durumları (Sadece Süperadmin)',
    placeholder: 'Yeni durum (örn: Toplantıda)...',
    superAdminOnly: true,
  },
];

function generateDeleteVerificationCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `SIL-${suffix}`;
}

export const AdminArchiveView: React.FC<AdminArchiveViewProps> = ({
  currentUser,
  allUsers,
  referrals,
  appointments,
  consentForms,
  dynamicTables,
  dynamicEntries,
  totalDocCounts,
  estimatedBytes,
  archiveSummaries,
  archiveConfig,
  systemLists,
  onToast,
}) => {
  const isSuperAdmin = currentUser.roles.includes('SuperAdmin');
  const [subTab, setSubTab] = useState<'users' | 'lists' | 'archive'>('users');
  const [userListTab, setUserListTab] = useState<'active_pending' | 'suspended'>('active_pending');

  // User Edit state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editPozisyon, setEditPozisyon] = useState<Pozisyon>('İlk Kayıt / Intake');
  const [editProje, setEditProje] = useState<Proje>('UNHCR');
  const [editRoles, setEditRoles] = useState<Rol[]>(['User']);
  const [editAktif, setEditAktif] = useState(true);
  const [savingUser, setSavingUser] = useState(false);
  const [confirmUserToggle, setConfirmUserToggle] = useState<{
    user: UserProfile;
    action: 'approve' | 'suspend' | 'reactivate';
  } | null>(null);
  const [userActionBusy, setUserActionBusy] = useState(false);

  // System Lists state
  const [newItemText, setNewItemText] = useState<Record<ListKey, string>>({
    pozisyonlar: '',
    projeler: '',
    neredenYonSecenekleri: '',
    danismanlikTurleri: '',
    gorusmeTurleri: '',
    personelDurumlari: '',
  });
  const [editingItem, setEditingItem] = useState<{
    key: ListKey;
    index: number;
    value: string;
  } | null>(null);
  const [confirmDeleteListItem, setConfirmDeleteListItem] = useState<{
    key: ListKey;
    index: number;
    label: string;
  } | null>(null);
  const [savingLists, setSavingLists] = useState(false);

  // Archive & Drive Config state
  const [webhookUrl, setWebhookUrl] = useState(
    archiveConfig.webhookUrl || DEFAULT_DRIVE_WEBHOOK_URL
  );
  const [folderId, setFolderId] = useState(
    archiveConfig.folderId || DEFAULT_DRIVE_FOLDER_ID
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestResult, setWebhookTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return getTodayStr(d);
  });
  const [endDate, setEndDate] = useState(getTodayStr());

  const [confirmBackupOpen, setConfirmBackupOpen] = useState(false);
  const [confirmCleanCode, setConfirmCleanCode] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [cleaningDb, setCleaningDb] = useState(false);
  const [lastBackupResult, setLastBackupResult] = useState<{
    message: string;
    fileUrl?: string;
    verifiedByWebhook: boolean;
  } | null>(null);
  const [showAppsScriptHelp, setShowAppsScriptHelp] = useState(false);

  React.useEffect(() => {
    if (archiveConfig.webhookUrl) setWebhookUrl(archiveConfig.webhookUrl);
    if (archiveConfig.folderId) setFolderId(archiveConfig.folderId);
  }, [archiveConfig]);

  const normalizedFolderId = useMemo(() => extractDriveFolderId(folderId), [folderId]);

  const activeAndPendingUsers = useMemo(() => {
    return allUsers
      .filter((u) => u.aktif || u.hesapDurumu !== 'askida')
      .sort((a, b) => {
        if (a.aktif !== b.aktif) return a.aktif ? 1 : -1;
        return a.adSoyad.localeCompare(b.adSoyad, 'tr');
      });
  }, [allUsers]);

  const suspendedUsers = useMemo(() => {
    return allUsers
      .filter((u) => !u.aktif && u.hesapDurumu === 'askida')
      .sort((a, b) => a.adSoyad.localeCompare(b.adSoyad, 'tr'));
  }, [allUsers]);

  const pendingApprovalCount = useMemo(
    () => activeAndPendingUsers.filter((u) => !u.aktif).length,
    [activeAndPendingUsers]
  );

  const displayedUsers = userListTab === 'suspended' ? suspendedUsers : activeAndPendingUsers;

  const totalDocs =
    totalDocCounts.referrals +
    totalDocCounts.appointments +
    totalDocCounts.consentForms +
    totalDocCounts.statusLogs +
    totalDocCounts.dynamicEntries +
    totalDocCounts.notifications +
    totalDocCounts.archiveSummaries +
    totalDocCounts.users;

  const totalUsedBytes = Math.max(estimatedBytes, totalDocs * AVG_DOC_BYTES);
  const usedPercent = Math.min(100, (totalUsedBytes / ONE_GB_BYTES) * 100);
  const remainingRows = Math.max(
    0,
    Math.floor((ONE_GB_BYTES - totalUsedBytes) / AVG_DOC_BYTES)
  );
  const usedMB = (totalUsedBytes / (1024 * 1024)).toFixed(2);

  const filteredBackup = useMemo(
    () =>
      filterBackupDataByRange({
        referrals,
        appointments,
        consentForms,
        dynamicTables,
        dynamicEntries,
        startDate,
        endDate,
      }),
    [referrals, appointments, consentForms, dynamicTables, dynamicEntries, startDate, endDate]
  );

  const matchingArchiveCount = filteredBackup.referrals.length;
  const totalBackupRecords =
    filteredBackup.referrals.length +
    filteredBackup.appointments.length +
    filteredBackup.consentForms.length +
    filteredBackup.dynamicEntries.length;

  const editPositionOptions = useMemo(() => {
    const set = new Set(systemLists.pozisyonlar);
    if (editPozisyon) set.add(editPozisyon);
    return Array.from(set);
  }, [systemLists.pozisyonlar, editPozisyon]);

  const editProjectOptions = useMemo(() => {
    const set = new Set(systemLists.projeler);
    if (editProje) set.add(editProje);
    return Array.from(set);
  }, [systemLists.projeler, editProje]);

  const startEditing = (u: UserProfile) => {
    const isProtected = isImmutableSuperAdminEmail(u.email);
    setEditingUserId(u.uid);
    setEditPozisyon(u.pozisyon);
    setEditProje(u.proje);
    setEditRoles(isProtected ? [...ROLLER] : u.roles.length > 0 ? u.roles : ['User']);
    setEditAktif(isProtected ? true : u.aktif);
  };

  const toggleRole = (role: Rol, targetEmail?: string) => {
    if (isImmutableSuperAdminEmail(targetEmail)) return;
    setEditRoles((prev) => {
      if (prev.includes(role)) {
        if (prev.length === 1) return prev;
        return prev.filter((r) => r !== role);
      }
      return [...prev, role];
    });
  };

  const handleSaveUser = async (u: UserProfile) => {
    const isProtected = isImmutableSuperAdminEmail(u.email);
    setSavingUser(true);
    try {
      const nextAktif = isProtected ? true : editAktif;
      await updateUserAdminSettings(u.uid, {
        pozisyon: editPozisyon,
        proje: editProje,
        roles: isProtected ? [...ROLLER] : editRoles,
        aktif: nextAktif,
        hesapDurumu: nextAktif ? 'aktif' : 'askida',
      });
      setEditingUserId(null);
      onToast('Personel yetki ve bilgileri güncellendi.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Güncellenemedi.', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const handleConfirmUserToggle = async () => {
    if (!confirmUserToggle) return;
    const { user, action } = confirmUserToggle;
    const isActivating = action === 'approve' || action === 'reactivate';
    if (isImmutableSuperAdminEmail(user.email) && !isActivating) {
      onToast('Kalıcı Süperadmin hesabı askıya alınamaz.', 'error');
      setConfirmUserToggle(null);
      return;
    }
    setUserActionBusy(true);
    try {
      await updateUserAdminSettings(user.uid, {
        pozisyon: user.pozisyon,
        proje: user.proje,
        roles: user.roles.length > 0 ? user.roles : ['User'],
        aktif: isActivating,
        hesapDurumu: isActivating ? 'aktif' : 'askida',
      });
      onToast(
        action === 'approve'
          ? `${user.adSoyad} onaylandı.`
          : action === 'reactivate'
          ? `${user.adSoyad} tekrar aktif edildi.`
          : `${user.adSoyad} askıya alındı.`
      );
      setConfirmUserToggle(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'İşlem başarısız.', 'error');
    } finally {
      setUserActionBusy(false);
    }
  };

  // System Lists CRUD
  const handleAddListItem = async (key: ListKey) => {
    if (key === 'personelDurumlari' && !isSuperAdmin) return;
    const value = newItemText[key].trim();
    if (!value) return;
    if (systemLists[key].some((item) => item.toLocaleLowerCase('tr') === value.toLocaleLowerCase('tr'))) {
      onToast(`"${value}" zaten listede mevcut.`, 'error');
      return;
    }
    setSavingLists(true);
    try {
      const updated: SystemListsConfig = {
        ...systemLists,
        [key]: [...systemLists[key], value],
      };
      await saveSystemListsConfig(currentUser, updated);
      setNewItemText((prev) => ({ ...prev, [key]: '' }));
      onToast(`"${value}" eklendi.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Eklenemedi.', 'error');
    } finally {
      setSavingLists(false);
    }
  };

  const handleSaveEditedListItem = async () => {
    if (!editingItem) return;
    if (editingItem.key === 'personelDurumlari' && !isSuperAdmin) return;
    const nextVal = editingItem.value.trim();
    if (!nextVal) {
      onToast('Değer boş bırakılamaz.', 'error');
      return;
    }
    setSavingLists(true);
    try {
      const nextArr = systemLists[editingItem.key].map((item, idx) =>
        idx === editingItem.index ? nextVal : item
      );
      await saveSystemListsConfig(currentUser, {
        ...systemLists,
        [editingItem.key]: nextArr,
      });
      setEditingItem(null);
      onToast('Liste öğesi güncellendi.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Güncellenemedi.', 'error');
    } finally {
      setSavingLists(false);
    }
  };

  const handleDeleteListItemConfirmed = async () => {
    if (!confirmDeleteListItem) return;
    if (confirmDeleteListItem.key === 'personelDurumlari' && !isSuperAdmin) return;
    const currentArr = systemLists[confirmDeleteListItem.key];
    if (currentArr.length <= 1) {
      onToast('Her listede en az 1 öğe kalmalıdır.', 'error');
      setConfirmDeleteListItem(null);
      return;
    }
    if (
      confirmDeleteListItem.key === 'personelDurumlari' &&
      PROTECTED_CORE_STATUSES.has(confirmDeleteListItem.label)
    ) {
      onToast(`"${confirmDeleteListItem.label}" temel sistem durumudur, silinemez.`, 'error');
      setConfirmDeleteListItem(null);
      return;
    }
    setSavingLists(true);
    try {
      const nextArr = currentArr.filter((_, idx) => idx !== confirmDeleteListItem.index);
      await saveSystemListsConfig(currentUser, {
        ...systemLists,
        [confirmDeleteListItem.key]: nextArr,
      });
      onToast(`"${confirmDeleteListItem.label}" listeden çıkarıldı.`);
      setConfirmDeleteListItem(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Silinemedi.', 'error');
    } finally {
      setSavingLists(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const cleanId = extractDriveFolderId(folderId);
      setFolderId(cleanId);
      await saveArchiveConfig(currentUser, { webhookUrl, folderId: cleanId });
      onToast(`Google Drive ayarları kaydedildi (Klasör ID: ${cleanId}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ayarlar kaydedilemedi.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setWebhookTestResult(null);
    try {
      const result = await testDriveWebhookConnection({
        webhookUrl,
        folderId: normalizedFolderId,
      });
      setWebhookTestResult(result);
      onToast(result.message, result.ok ? 'success' : 'error');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleBackupOnlyConfirmed = async () => {
    setBackingUp(true);
    setLastBackupResult(null);
    try {
      const res = await backupReferralsToDrive({
        currentUser,
        referrals,
        appointments,
        consentForms,
        dynamicTables,
        dynamicEntries,
        startDate,
        endDate,
        config: { webhookUrl, folderId: normalizedFolderId },
      });
      setConfirmBackupOpen(false);
      setLastBackupResult({
        message: res.driveMessage,
        fileUrl: res.fileUrl,
        verifiedByWebhook: res.verifiedByWebhook,
      });
      onToast(res.driveMessage, res.verifiedByWebhook ? 'success' : 'error');
    } catch (err) {
      setConfirmBackupOpen(false);
      onToast(err instanceof Error ? err.message : 'Yedekleme başarısız.', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownloadExcel = () => {
    if (totalBackupRecords === 0) {
      onToast('Seçili tarih aralığında indirilecek hiçbir kayıt yok.', 'error');
      return;
    }
    const result = downloadFullExcelBackup({
      referrals,
      appointments,
      consentForms,
      dynamicTables,
      dynamicEntries,
      startDate,
      endDate,
    });
    onToast(`${result.totalRecords} kayıt (4 modül) Excel (.xlsx) olarak indirildi.`);
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      onToast('Apps Script kodu panoya kopyalandı.');
    } catch {
      onToast('Panoya kopyalanamadı, lütfen metni manuel seçin.', 'error');
    }
  };

  const handleCleanDatabaseConfirmed = async () => {
    setCleaningDb(true);
    try {
      const { cleanMessage } = await cleanReferralsFromDatabase({
        currentUser,
        referrals,
        startDate,
        endDate,
        config: { webhookUrl, folderId: normalizedFolderId },
      });
      setConfirmCleanCode(null);
      onToast(cleanMessage);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Temizleme başarısız.', 'error');
    } finally {
      setCleaningDb(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            Admin Onay, Rol Yönetimi ve Sistem Ayarları
          </h1>
          <p className="mt-0.5 text-[11px] sm:text-sm text-slate-500">
            Personel yetkilendirme, dinamik sistem listeleri, ayrı Drive yedekleme ve kod onaylı veritabanı temizliği.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 w-full sm:w-auto sm:self-start">
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`flex-1 sm:flex-initial inline-flex min-h-[34px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'users' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Shield className="h-3.5 w-3.5 shrink-0" />
            Personel &amp; Roller
          </button>
          <button
            type="button"
            onClick={() => setSubTab('lists')}
            className={`flex-1 sm:flex-initial inline-flex min-h-[34px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'lists' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5 shrink-0" />
            Sistem Listeleri
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('archive')}
              className={`flex-1 sm:flex-initial inline-flex min-h-[34px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'archive' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Database className="h-3.5 w-3.5 shrink-0" />
              Kota &amp; Drive Arşivi
            </button>
          )}
        </div>
      </div>

      {subTab === 'users' && (
        <div className="space-y-3">
          {/* Sub-filter: Aktif ve Onay Bekleyenler vs Askıya Alınanlar */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-200/70 p-1 w-full sm:w-fit">
            <button
              type="button"
              onClick={() => setUserListTab('active_pending')}
              className={`flex-1 sm:flex-initial inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                userListTab === 'active_pending'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Aktif &amp; Onay Bekleyenler ({activeAndPendingUsers.length})</span>
              {pendingApprovalCount > 0 && (
                <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                  {pendingApprovalCount} onay
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setUserListTab('suspended')}
              className={`flex-1 sm:flex-initial inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                userListTab === 'suspended'
                  ? 'bg-white text-rose-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserX className="h-3.5 w-3.5 text-rose-600" />
              <span>Askıya Alınanlar ({suspendedUsers.length})</span>
            </button>
          </div>

          {displayedUsers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              {userListTab === 'suspended'
                ? 'Askıya alınmış kullanıcı bulunmuyor.'
                : 'Aktif veya onay bekleyen kullanıcı bulunmuyor.'}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
              {displayedUsers.map((u) => {
                const isEditing = editingUserId === u.uid;
                const isProtectedUser = isImmutableSuperAdminEmail(u.email);
                const isSuspended = !u.aktif && u.hesapDurumu === 'askida';
                return (
                  <div key={u.uid} className="p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          <span className="text-sm font-bold text-slate-900">{u.adSoyad}</span>
                          {isProtectedUser && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                              <Shield className="h-3 w-3" />
                              Kalıcı Süperadmin
                            </span>
                          )}
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              u.aktif
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : isSuspended
                                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {u.aktif ? 'Aktif' : isSuspended ? 'Askıya Alındı' : 'Onay Bekliyor'}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {u.proje}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 break-words">
                          {u.pozisyon} · {u.email} · Roller:{' '}
                          <strong className="text-slate-700">{u.roles.join(', ')}</strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!u.aktif ? (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmUserToggle({
                                user: u,
                                action: isSuspended ? 'reactivate' : 'approve',
                              })
                            }
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            {isSuspended ? 'Tekrar Aktif Et' : 'Onayla'}
                          </button>
                        ) : (
                          u.uid !== currentUser.uid &&
                          !isProtectedUser && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmUserToggle({ user: u, action: 'suspend' })
                              }
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                            >
                              <UserX className="h-3.5 w-3.5" />
                              Askıya Al
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingUserId(null) : startEditing(u))}
                          className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {isEditing ? 'Kapat' : 'Düzenle'}
                        </button>
                      </div>
                    </div>

                {isEditing && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">Pozisyon</label>
                        <select
                          value={editPozisyon}
                          onChange={(e) => setEditPozisyon(e.target.value as Pozisyon)}
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                        >
                          {editPositionOptions.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">Proje</label>
                        <select
                          value={editProje}
                          onChange={(e) => setEditProje(e.target.value as Proje)}
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                        >
                          {editProjectOptions.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Çoklu Rol Yetkileri {isProtectedUser && '(Kalıcı Süperadmin — değiştirilemez)'}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {ROLLER.map((rol) => {
                          const checked = isProtectedUser ? true : editRoles.includes(rol);
                          return (
                            <button
                              key={rol}
                              type="button"
                              disabled={isProtectedUser}
                              onClick={() => toggleRole(rol, u.email)}
                              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                                isProtectedUser ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer'
                              } ${
                                checked
                                  ? 'border-blue-700 bg-blue-700 text-white'
                                  : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {checked && <Check className="h-3.5 w-3.5" />}
                              {rol}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                      <label
                        className={`inline-flex items-center gap-2 text-xs font-semibold text-slate-800 ${
                          isProtectedUser ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={isProtectedUser}
                          checked={isProtectedUser ? true : editAktif}
                          onChange={(e) => {
                            if (!isProtectedUser) setEditAktif(e.target.checked);
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700"
                        />
                        Hesap Aktif (İşaret kaldırılırsa kullanıcı askıya alınır)
                      </label>

                      <button
                        type="button"
                        disabled={savingUser}
                        onClick={() => void handleSaveUser(u)}
                        className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                      >
                        {savingUser ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
            </div>
          )}
        </div>
      )}

      {subTab === 'lists' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {LIST_SECTIONS.filter((sec) => !sec.superAdminOnly || isSuperAdmin).map((section) => {
            const items = systemLists[section.key] || [];
            return (
              <div
                key={section.key}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <h2 className="text-sm font-bold text-slate-900">{section.title}</h2>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                      {items.length} seçenek
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {items.map((item, idx) => {
                      const isRowEditing =
                        editingItem?.key === section.key && editingItem?.index === idx;
                      const isLockedCore =
                        section.key === 'personelDurumlari' && PROTECTED_CORE_STATUSES.has(item);
                      return (
                        <div
                          key={`${section.key}-${idx}-${item}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                        >
                          {isRowEditing ? (
                            <div className="flex flex-1 items-center gap-1.5">
                              <input
                                type="text"
                                value={editingItem.value}
                                onChange={(e) =>
                                  setEditingItem({
                                    ...editingItem,
                                    value: e.target.value,
                                  })
                                }
                                autoFocus
                                className="flex-1 min-h-[34px] rounded-lg border border-blue-400 bg-white px-2.5 text-xs text-slate-900 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={savingLists}
                                onClick={() => void handleSaveEditedListItem()}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                title="Kaydet"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingItem(null)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
                                title="İptal"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-semibold text-slate-800 truncate">
                                  {item}
                                </span>
                                {isLockedCore && (
                                  <span
                                    title="Çekirdek sistem durumu — düzenlenemez/silinemez"
                                    className="inline-flex items-center gap-0.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 shrink-0"
                                  >
                                    <Lock className="h-2.5 w-2.5" />
                                    Temel
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={savingLists || isLockedCore}
                                  onClick={() =>
                                    setEditingItem({ key: section.key, index: idx, value: item })
                                  }
                                  title={isLockedCore ? 'Temel durum düzenlenemez' : 'Düzenle'}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-white disabled:opacity-35 cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={savingLists || items.length <= 1 || isLockedCore}
                                  onClick={() =>
                                    setConfirmDeleteListItem({
                                      key: section.key,
                                      index: idx,
                                      label: item,
                                    })
                                  }
                                  title={isLockedCore ? 'Temel durum silinemez' : 'Sil'}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-35 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAddListItem(section.key);
                  }}
                  className="flex items-center gap-2 pt-2 border-t border-slate-100"
                >
                  <input
                    type="text"
                    value={newItemText[section.key]}
                    onChange={(e) =>
                      setNewItemText((prev) => ({ ...prev, [section.key]: e.target.value }))
                    }
                    placeholder={section.placeholder}
                    className="flex-1 min-h-[38px] rounded-xl border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingLists || !newItemText[section.key].trim()}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ekle
                  </button>
                </form>
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'archive' && isSuperAdmin && (
        <div className="space-y-4">
          {/* 1 GB Quota Progress Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Firestore 1 GB Ücretsiz Depolama Kotası
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums">
                    Toplam {totalDocs.toLocaleString('tr-TR')} canlı belge · Tahmini {usedMB} MB / 1024 MB
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                %{usedPercent.toFixed(3)} Dolu
              </span>
            </div>

            <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all ${
                  usedPercent > 80
                    ? 'bg-rose-600'
                    : usedPercent > 50
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
                }`}
                style={{ width: `${Math.max(1.5, usedPercent)}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
              <span>
                Kalan Tahmini Kapasite:{' '}
                <strong className="text-slate-900">
                  ~{remainingRows.toLocaleString('tr-TR')} satır
                </strong>
              </span>
              <span>
                Yönlendirmeler: {totalDocCounts.referrals} · Randevular: {totalDocCounts.appointments} · Loglar: {totalDocCounts.statusLogs}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Separate Backup & Clean Actions */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Archive className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Drive Yedekleme ve Veritabanı Temizliği (Ayrı İşlemler)
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Veritabanından kayıt silmeden istediğiniz zaman <strong>Yönlendirmeler, Randevular, Rıza Formları ve Dinamik Takipler</strong> tablolarını çok sekmeli <strong>Excel (.xlsx)</strong> olarak indirebilir veya Google Drive klasörüne yedekleyebilirsiniz. Temizleme işlemi ayrıdır ve kod onayıyla çalışır.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Başlangıç Tarihi</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Bitiş Tarihi</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 tabular-nums space-y-1">
                <div>
                  Seçili aralıktaki toplam yedeklenecek kayıt:{' '}
                  <strong className="text-slate-900">{totalBackupRecords}</strong>
                </div>
                <div className="text-[11px] text-slate-500">
                  Yönlendirme: {filteredBackup.referrals.length} · Randevu: {filteredBackup.appointments.length} · Rıza Formu: {filteredBackup.consentForms.length} · Dinamik Takip: {filteredBackup.dynamicEntries.length}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={totalBackupRecords === 0 || backingUp || cleaningDb}
                  onClick={() => setConfirmBackupOpen(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <CloudUpload className="h-4 w-4 shrink-0" />
                  Drive&apos;a Yedekle
                </button>

                <button
                  type="button"
                  disabled={totalBackupRecords === 0 || backingUp || cleaningDb}
                  onClick={handleDownloadExcel}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="h-4 w-4 shrink-0" />
                  Excel (.xlsx) İndir
                </button>

                <button
                  type="button"
                  disabled={matchingArchiveCount === 0 || backingUp || cleaningDb}
                  onClick={() => setConfirmCleanCode(generateDeleteVerificationCode())}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  Temizle (Sil)
                </button>
              </div>

              {lastBackupResult && (
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    lastBackupResult.verifiedByWebhook
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  <p className="font-medium">{lastBackupResult.message}</p>
                  {lastBackupResult.fileUrl && (
                    <a
                      href={lastBackupResult.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline"
                    >
                      <span>Oluşturulan Drive Dosyasını Aç</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Editable Drive Config */}
            <form
              onSubmit={(e) => void handleSaveConfig(e)}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderCog className="h-4 w-4 text-blue-700" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Google Drive Klasör ve Webhook Ayarları
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAppsScriptHelp((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showAppsScriptHelp ? 'Script Kodunu Gizle' : 'Apps Script Kodu'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Google Drive Klasör ID (veya Klasör Linki)
                </label>
                <input
                  type="text"
                  required
                  value={folderId}
                  onChange={(e) => setFolderId(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
                {normalizedFolderId && normalizedFolderId !== folderId.trim() && (
                  <p className="mt-1 text-[11px] text-blue-700 font-mono">
                    Çözümlenen Klasör ID: {normalizedFolderId}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Google Drive Apps Script Webhook URL
                </label>
                <input
                  type="url"
                  required
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
                {webhookUrl.includes('/a/macros/') && (
                  <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900">
                    <strong>Kurumsal Workspace URL&apos;si algılandı:</strong>{' '}
                    Kurumsal hesaplar (<code className="font-mono">/a/macros/...</code>) genellikle tarayıcıdan anonim CORS isteklerini engeller. Dağıtımda{' '}
                    <strong>Erişimi olan kullanıcılar: Herkes</strong> seçilemiyorsa veya hata devam ediyorsa, aynı scripti standart bir{' '}
                    <strong>@gmail.com</strong> hesabıyla yayınlayıp Drive klasörünü o hesaba <strong>Düzenleyen</strong> olarak paylaşın.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingConfig || testingWebhook}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                >
                  {savingConfig ? 'Kaydediliyor...' : 'Drive Ayarlarını Güncelle'}
                </button>

                <button
                  type="button"
                  disabled={testingWebhook || savingConfig}
                  onClick={() => void handleTestWebhook()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60 cursor-pointer"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  {testingWebhook ? 'Test Ediliyor...' : 'Bağlantıyı Test Et'}
                </button>
              </div>

              {webhookTestResult && (
                <div
                  className={`rounded-xl border p-3 text-xs font-medium ${
                    webhookTestResult.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-rose-200 bg-rose-50 text-rose-900'
                  }`}
                >
                  {webhookTestResult.message}
                </div>
              )}

              {showAppsScriptHelp && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800">
                      Hedef Klasöre Çok Sekmeli Excel (.xlsx) Yazan Apps Script Şablonu
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyAppsScript()}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      Kodu Kopyala
                    </button>
                  </div>
                  <ol className="list-decimal pl-4 space-y-1 text-[11px] text-slate-700 leading-relaxed">
                    <li>
                      Google Drive&apos;da hedef klasöre sağ tıklayıp{' '}
                      <strong>Paylaş</strong> penceresinden scripti çalıştıracak hesaba{' '}
                      <strong>Düzenleyen (Editor)</strong> yetkisi verin.
                    </li>
                    <li>
                      Apps Script&apos;te kodu kaydedip{' '}
                      <strong>Dağıt → Dağıtımları yönet → Düzenle (Kalem ikonu)</strong> veya{' '}
                      <strong>Yeni dağıtım</strong> seçin.
                    </li>
                    <li>
                      <strong>Sürüm:</strong> Yeni sürüm ·{' '}
                      <strong>Şu kullanıcı olarak yürüt:</strong> Ben ·{' '}
                      <strong>Erişimi olan kullanıcılar:</strong> <strong>Herkes</strong> seçip{' '}
                      <strong>Dağıt</strong>&apos;a basın ve çıkan izin ekranını onaylayın.
                    </li>
                    <li>
                      Oluşan Web uygulaması URL&apos;sini yukarıya yapıştırıp{' '}
                      <strong>Drive Ayarlarını Güncelle</strong> butonuna basın.
                    </li>
                  </ol>
                  <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-2.5 text-[10px] text-slate-100 font-mono">
                    {APPS_SCRIPT_TEMPLATE}
                  </pre>
                </div>
              )}
            </form>
          </div>

          {/* Archive History */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">Temizlenen Dönem Arşiv Özetleri</h3>
            </div>
            {archiveSummaries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Henüz gerçekleştirilmiş veritabanı temizleme işlemi yok.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Tarih Aralığı</th>
                      <th className="px-4 py-3">Dosya Adı / Klasör</th>
                      <th className="px-4 py-3 text-right">Kayıt</th>
                      <th className="px-4 py-3 text-right">Tekil Aile</th>
                      <th className="px-4 py-3">Durum</th>
                      <th className="px-4 py-3">İşlemi Yapan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {archiveSummaries.map((arch) => (
                      <tr key={arch.id}>
                        <td className="px-4 py-3 tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatTarihTR(arch.startDate)} – {formatTarihTR(arch.endDate)}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                          <div>{arch.driveFileName}</div>
                          <div className="text-slate-400">Klasör: {arch.driveFolderId}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                          {arch.recordCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {arch.uniqueAsamCount}
                        </td>
                        <td className="px-4 py-3 text-emerald-700 font-medium">
                          {arch.driveStatus}
                        </td>
                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                          {arch.archivedByAd}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirm User Approve / Suspend / Reactivate */}
      <ConfirmModal
        isOpen={Boolean(confirmUserToggle)}
        title={
          confirmUserToggle?.action === 'approve'
            ? 'Kullanıcıyı Onayla'
            : confirmUserToggle?.action === 'reactivate'
            ? 'Kullanıcıyı Tekrar Aktif Et'
            : 'Kullanıcıyı Askıya Al'
        }
        description={
          confirmUserToggle?.action === 'approve'
            ? `${confirmUserToggle.user.adSoyad} hesabını onaylayıp aktif etmek istediğinize emin misiniz?`
            : confirmUserToggle?.action === 'reactivate'
            ? `${confirmUserToggle.user.adSoyad} hesabı tekrar aktif edilecek ve sisteme giriş yapabilecek. Onaylıyor musunuz?`
            : confirmUserToggle
            ? `${confirmUserToggle.user.adSoyad} hesabı askıya alınacak ve siz tekrar aktif edene kadar sisteme giriş yapamayacak. Emin misiniz?`
            : ''
        }
        confirmLabel={
          confirmUserToggle?.action === 'approve'
            ? 'Evet, Onayla'
            : confirmUserToggle?.action === 'reactivate'
            ? 'Evet, Tekrar Aktif Et'
            : 'Evet, Askıya Al'
        }
        cancelLabel="Hayır, İptal"
        tone={confirmUserToggle?.action === 'suspend' ? 'danger' : 'success'}
        loading={userActionBusy}
        onConfirm={handleConfirmUserToggle}
        onCancel={() => setConfirmUserToggle(null)}
      />

      {/* Confirm Delete List Item */}
      <ConfirmModal
        isOpen={Boolean(confirmDeleteListItem)}
        title="Sistem Listesi Öğesini Sil"
        description={
          confirmDeleteListItem
            ? `"${confirmDeleteListItem.label}" seçeneğini listeden kaldırmak istediğinize emin misiniz?`
            : ''
        }
        confirmLabel="Evet, Kaldır"
        cancelLabel="Hayır, İptal"
        tone="danger"
        loading={savingLists}
        onConfirm={handleDeleteListItemConfirmed}
        onCancel={() => setConfirmDeleteListItem(null)}
      />

      {/* Confirm Backup Only (No Delete) */}
      <ConfirmModal
        isOpen={confirmBackupOpen}
        title="Google Drive'a Yedekle (Silmeden)"
        description={`${formatTarihTR(startDate)} – ${formatTarihTR(endDate)} aralığındaki ${totalBackupRecords} kayıt (Yönlendirme, Randevu, Rıza ve Dinamik Takip) veritabanından SİLİNMEDEN "${normalizedFolderId}" klasörüne Excel (.xlsx) olarak yedeklenecek. Onaylıyor musunuz?`}
        confirmLabel="Evet, Yedekle"
        cancelLabel="Hayır, İptal"
        tone="success"
        loading={backingUp}
        onConfirm={handleBackupOnlyConfirmed}
        onCancel={() => setConfirmBackupOpen(false)}
      />

      {/* Confirm Clean DB with Verification Code */}
      <ConfirmModal
        isOpen={Boolean(confirmCleanCode)}
        title="Veritabanını Temizle (Kalıcı Silme)"
        description={`${formatTarihTR(startDate)} – ${formatTarihTR(endDate)} aralığındaki ${matchingArchiveCount} ham vaka kaydı Firestore veritabanından silinecek (kurum istatistik özeti korunur). Yanlışlıkla silmeyi önlemek için kodu girin.`}
        confirmLabel="Evet, Veritabanından Sil"
        cancelLabel="Hayır, İptal"
        tone="danger"
        requireCode={confirmCleanCode || undefined}
        loading={cleaningDb}
        onConfirm={handleCleanDatabaseConfirmed}
        onCancel={() => setConfirmCleanCode(null)}
      />
    </div>
  );
};
