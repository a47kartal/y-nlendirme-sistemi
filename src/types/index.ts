export const POZISYONLAR = [
  'İlk Kayıt / Intake',
  'Dosya Çalışanı',
  'Kıdemli Dosya Çalışanı',
  'PSS',
  'Psikolog',
  'Avukat',
  'Çocuk Koruma',
  'Sağlık Eğitmeni',
  'Engelli Uzmanı',
  'Mobil Ekip',
  'Resepsiyon',
] as const;

export type Pozisyon = string;

export const PROJELER = ['DRC', 'EDU', 'EU', 'UNICEF', 'UNHCR'] as const;
export type Proje = string;

export const ROLLER = ['User', 'Admin', 'Mudur', 'SuperAdmin'] as const;
export type Rol = (typeof ROLLER)[number];

export const IMMUTABLE_SUPERADMIN_EMAIL = 'abdurrahman.kartal@sgdd-asam.org';

export const DAILY_INTERVIEW_QUOTA = 5;

export function isImmutableSuperAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === IMMUTABLE_SUPERADMIN_EMAIL;
}

export function enforceSuperAdminProfile(profile: UserProfile): UserProfile {
  if (!isImmutableSuperAdminEmail(profile.email)) {
    return profile;
  }
  return {
    ...profile,
    roles: [...ROLLER],
    aktif: true,
  };
}

export const PERSONEL_DURUMLARI = [
  'Müsait',
  'Görüşmede',
  'Molada',
  'Veri Girişi',
  'Ofis Dışında',
  'Tam Gün İzin',
  'Yarım Gün İzin',
  'Off Day',
] as const;
export type PersonelDurumu = string;

export const NEREDEN_YON_SECENEKLERI = [
  'Ofisten Yön.',
  'Telefon. Yön.',
  'Case Man. Yön.',
  '3CX',
  'Ev Ziyareti',
] as const;
export type NeredenYon = string;

export const DANISMANLIK_TURLERI = [
  'Takipli Bireysel Görş.',
  'Danışmanlık - intaker',
  'Devam eden görüşme',
  'KİT TESLİMİ',
] as const;
export type DanismanlikTuru = string;

export const GORUSME_TURLERI = ['Ofis - Yüz Yüze', 'Telefon'] as const;
export type GorusmeTuru = string;

export interface SystemListsConfig {
  pozisyonlar: string[];
  projeler: string[];
  neredenYonSecenekleri: string[];
  danismanlikTurleri: string[];
  gorusmeTurleri: string[];
  personelDurumlari: string[];
  updatedByAd?: string;
  updatedAt?: unknown;
}

export const DEFAULT_SYSTEM_LISTS: SystemListsConfig = {
  pozisyonlar: [...POZISYONLAR],
  projeler: [...PROJELER],
  neredenYonSecenekleri: [...NEREDEN_YON_SECENEKLERI],
  danismanlikTurleri: [...DANISMANLIK_TURLERI],
  gorusmeTurleri: [...GORUSME_TURLERI],
  personelDurumlari: [...PERSONEL_DURUMLARI],
};

export const DEFAULT_DRIVE_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbwNtzeZPIZ0mmUicM2bbYW10SHdFJPGOQKUssQZGjWLNhmX8Ts-ZXLRnHljPaSDcyA/exec';

export const DEFAULT_DRIVE_FOLDER_ID = '1zfa92bQKthfvjt5nVe1nN81grKUHWpHp';

export type HesapDurumu = 'onay_bekliyor' | 'aktif' | 'askida';

export type YasGrubu = 'Yetişkin' | 'Çocuk';
export type CinsiyetSecenegi = 'Kadın' | 'Erkek' | 'Diğer';

export const UYRUK_SECENEKLERI = [
  'Suriye',
  'Türkiye',
  'Irak',
  'Afganistan',
  'İran',
  'Filistin',
  'Somali',
  'Sudan',
  'Yemen',
  'Diğer',
] as const;

export interface GorusulenKisi {
  yasGrubu: YasGrubu;
  cinsiyet: CinsiyetSecenegi;
  uyruk: string;
  sayi: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  adSoyad: string;
  pozisyon: Pozisyon;
  proje: Proje;
  roles: Rol[];
  aktif: boolean;
  hesapDurumu?: HesapDurumu;
  anlikDurum: PersonelDurumu;
  fcmToken?: string;
  lastSeenMs?: number;
  isOnline?: boolean;
  durumGuncelleme?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QuickAuthSession {
  uid: string;
  email: string;
  displayName?: string;
}

export interface AuthSessionUser {
  uid: string;
  email: string;
  displayName: string;
  isQuickSession: boolean;
}

export interface ZincirAdim {
  fromAd: string;
  toHedef: string;
  tarih: string;
  saat: string;
  not: string;
}

export type ReferralDurum = 'Bekliyor' | 'Görüşmede' | 'Tamamlandı' | 'İptal Edildi';

export interface Referral {
  id: string;
  memberId: string;
  asamNo: string;
  hedefTipi: 'personel' | 'proje';
  hedefPersonelId: string | null;
  hedefPersonelAd: string | null;
  hedefProje: Proje | null;
  neredenYon: NeredenYon;
  danismanlikTuru: DanismanlikTuru;
  gorusmeTuru: GorusmeTuru;
  aciklama: string;
  durum: ReferralDurum;
  isRandevulu?: boolean;
  siraAtamasi?: boolean;
  appointmentId?: string | null;
  randevuTarihi?: string | null;
  randevuSaati?: string | null;
  olusturanId: string;
  olusturanAd: string;
  olusturmaTarihi: string; // YYYY-MM-DD
  olusturmaSaati: string; // HH:mm
  gorusenId: string | null;
  gorusenAd: string | null;
  baslangicSaati: string | null;
  bitisSaati: string | null;
  sonucNotu?: string | null;
  gorusulenKisiler?: GorusulenKisi[];
  iptalGerekcesi?: string | null;
  iptalEdenId?: string | null;
  iptalEdenAd?: string | null;
  iptalTarihi?: string | null;
  iptalSaati?: string | null;
  zincirGecmisi?: ZincirAdim[];
  createdAt?: unknown;
  updatedAt?: unknown;
  baslangicZamani?: unknown;
  bitisZamani?: unknown;
  iptalZamani?: unknown;
}

export interface StatusLog {
  id: string;
  userId: string;
  userAd: string;
  proje: Proje;
  durum: PersonelDurumu;
  tarih: string; // YYYY-MM-DD
  baslangicMs: number;
  bitisMs: number | null;
  sureDakika: number;
}

export type AppointmentDurum = 'Bekleniyor' | 'Geldi' | 'Tamamlandı' | 'İptal';

export interface Appointment {
  id: string;
  memberId: string;
  asamNo: string;
  hedefTipi?: 'personel' | 'proje';
  danismanId: string | null;
  danismanAd: string | null;
  proje: Proje;
  randevuTarihi: string; // YYYY-MM-DD
  randevuSaati: string; // HH:mm
  konu: string;
  durum: AppointmentDurum;
  referralId?: string | null;
  olusturanId: string;
  olusturanAd: string;
  olusturmaTarihi: string;
  gelisTarihi?: string | null;
  gelisSaati?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ConsentFolderDurum = 'Açık' | 'Kapalı';

export interface ConsentFolder {
  id: string;
  ad: string;
  kapasiteHedefi?: number | null;
  durum: ConsentFolderDurum;
  olusturanId: string;
  olusturanAd: string;
  olusturmaTarihi: string;
  closedByAd?: string | null;
  closedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConsentForm {
  id: string;
  memberId: string;
  asamNo: string;
  onamTarihi: string;
  klasorId?: string | null;
  fizikselKlasor: string;
  aciklama: string;
  kaydedenId: string;
  kaydedenAd: string;
  createdAt?: unknown;
}

export interface SiraGItem {
  id: string;
  userId: string;
  userAd: string;
  pozisyon: string;
  proje: Proje;
  siraNo: number;
  bugunAldigi: number;
  aktif: boolean;
  tarih: string;
  updatedAt?: unknown;
}

export type DynamicColumnType =
  | 'text'
  | 'number'
  | 'date'
  | 'select'
  | 'boolean'
  | 'var_yok'
  | 'aktif_pasif'
  | 'geldi_gelmedi'
  | 'project_list'
  | 'user_list';

export interface DynamicColumn {
  id: string;
  ad: string;
  tip: DynamicColumnType;
  secenekler?: string[];
  zorunlu?: boolean;
}

export interface DynamicTable {
  id: string;
  baslik: string;
  aciklama: string;
  sutunlar: DynamicColumn[];
  olusturanId: string;
  olusturanAd: string;
  createdAt?: unknown;
}

export interface DynamicEntry {
  id: string;
  tableId: string;
  veriler: Record<string, string | number | boolean>;
  kaydedenId: string;
  kaydedenAd: string;
  tarih: string;
  saat?: string;
  createdAt?: unknown;
}

export interface NotificationItem {
  id: string;
  hedefTipi: 'personel' | 'proje';
  hedefUserId: string | null;
  hedefProje: Proje | null;
  baslik: string;
  mesaj: string;
  tip: 'yonlendirme' | 'randevu_geldi' | 'sistem';
  ilgiliId?: string | null;
  okuyanlar: string[];
  olusturanAd: string;
  createdAt?: unknown;
}

export interface YearlyStatBucket {
  totalCount: number;
  completedCount: number;
  uniqueMemberCount: number;
  uniqueAsamCount: number;
  byProject: Record<string, number>;
}

export interface ArchiveSummary {
  id: string;
  startDate: string;
  endDate: string;
  recordCount: number;
  totalCount: number;
  completedCount: number;
  uniqueMemberCount: number;
  uniqueAsamCount: number;
  projectBreakdown: Record<string, number>;
  personnelBreakdown: Record<string, { adSoyad: string; count: number }>;
  yearlyBreakdown: Record<string, YearlyStatBucket>;
  driveFolderId: string;
  driveFileName: string;
  driveStatus: string;
  archivedById: string;
  archivedByAd: string;
  createdAt?: unknown;
}

export interface ArchiveConfig {
  webhookUrl: string;
  folderId: string;
  updatedByAd?: string;
  updatedAt?: unknown;
}

export type AppTab =
  | 'waiting_dashboard'
  | 'referrals'
  | 'appointments'
  | 'sirag'
  | 'consent'
  | 'dynamic'
  | 'dashboard'
  | 'admin';
