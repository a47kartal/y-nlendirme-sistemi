import * as XLSX from 'xlsx';
import { formatTarihTR } from './dateUtils';
import type {
  Appointment,
  ConsentForm,
  DynamicEntry,
  DynamicTable,
  Referral,
} from '../types';

export interface FullBackupDataset {
  referrals: Referral[];
  appointments: Appointment[];
  consentForms: ConsentForm[];
  dynamicTables: DynamicTable[];
  dynamicEntries: DynamicEntry[];
  startDate: string;
  endDate: string;
}

function inDateRange(dateStr: string | undefined | null, startDate: string, endDate: string): boolean {
  if (!dateStr) return false;
  return dateStr >= startDate && dateStr <= endDate;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 28) || 'Tablo';
  let candidate = cleaned;
  let counter = 2;
  while (used.has(candidate)) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

export function filterBackupDataByRange(data: FullBackupDataset) {
  const { startDate, endDate } = data;

  const referrals = data.referrals.filter((r) =>
    inDateRange(r.olusturmaTarihi, startDate, endDate)
  );

  const appointments = data.appointments.filter(
    (a) =>
      inDateRange(a.randevuTarihi, startDate, endDate) ||
      inDateRange(a.olusturmaTarihi, startDate, endDate) ||
      inDateRange(a.gelisTarihi, startDate, endDate)
  );

  const consentForms = data.consentForms.filter((c) =>
    inDateRange(c.onamTarihi, startDate, endDate)
  );

  const dynamicEntries = data.dynamicEntries.filter((e) =>
    inDateRange(e.tarih, startDate, endDate)
  );

  return { referrals, appointments, consentForms, dynamicEntries };
}

export function buildFullExcelWorkbook(data: FullBackupDataset) {
  const filtered = filterBackupDataByRange(data);
  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();

  // 1. Yönlendirmeler
  const referralRows = filtered.referrals.map((r) => {
    const kisiOzeti = (r.gorusulenKisiler || [])
      .map((k) => `${k.sayi} ${k.yasGrubu} (${k.cinsiyet} · ${k.uyruk})`)
      .join(' | ');
    return {
      'Kayıt ID': r.id,
      Tarih: formatTarihTR(r.olusturmaTarihi),
      Saat: r.olusturmaSaati,
      'Member ID': r.memberId,
      'ASAM No': r.asamNo || '',
      'Kayıt Türü': r.isRandevulu ? 'Randevulu Danışan' : 'İç Yönlendirme',
      Oluşturan: r.olusturanAd,
      'Hedef Tipi': r.hedefTipi === 'personel' ? 'Personel' : 'Proje Havuzu',
      Hedef: r.hedefTipi === 'personel' ? r.hedefPersonelAd || '' : r.hedefProje || '',
      'Nereden Yönlendirildi': r.neredenYon,
      'Danışmanlık Türü': r.danismanlikTuru,
      'Görüşme Türü': r.gorusmeTuru,
      Durum: r.durum,
      Görüşen: r.gorusenAd || '',
      'Başlangıç Saati': r.baslangicSaati || '',
      'Bitiş Saati': r.bitisSaati || '',
      'Görüşülen Kişiler': kisiOzeti,
      Açıklama: r.aciklama || '',
      'Sonuç Notu': r.sonucNotu || '',
      'İptal Gerekçesi': r.iptalGerekcesi || '',
    };
  });
  const wsReferrals = XLSX.utils.json_to_sheet(
    referralRows.length > 0 ? referralRows : [{ Bilgi: 'Seçilen tarih aralığında yönlendirme yok.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsReferrals, sanitizeSheetName('Yönlendirmeler', usedSheetNames));

  // 2. Randevular
  const appointmentRows = filtered.appointments.map((a) => ({
    'Kayıt ID': a.id,
    'Randevu Tarihi': formatTarihTR(a.randevuTarihi),
    'Randevu Saati': a.randevuSaati,
    'Member ID': a.memberId,
    'ASAM No': a.asamNo || '',
    'İlgili Personel / Hedef':
      a.hedefTipi === 'proje' || !a.danismanId
        ? `${a.proje} Proje Havuzu`
        : a.danismanAd || '',
    Proje: a.proje,
    Durum: a.durum,
    'Geliş Tarihi': a.gelisTarihi ? formatTarihTR(a.gelisTarihi) : '',
    'Geliş Saati': a.gelisSaati || '',
    'Konu / Açıklama': a.konu || '',
    Oluşturan: a.olusturanAd,
    'Oluşturma Tarihi': formatTarihTR(a.olusturmaTarihi),
  }));
  const wsAppointments = XLSX.utils.json_to_sheet(
    appointmentRows.length > 0 ? appointmentRows : [{ Bilgi: 'Seçilen tarih aralığında randevu yok.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsAppointments, sanitizeSheetName('Randevular', usedSheetNames));

  // 3. Rıza Formları
  const consentRows = filtered.consentForms.map((c) => ({
    'Kayıt ID': c.id,
    'Onam Tarihi': formatTarihTR(c.onamTarihi),
    'Member ID': c.memberId,
    'ASAM No': c.asamNo || '',
    'Rıza Klasörü': c.fizikselKlasor,
    Kaydeden: c.kaydedenAd,
    Açıklama: c.aciklama || '',
  }));
  const wsConsents = XLSX.utils.json_to_sheet(
    consentRows.length > 0 ? consentRows : [{ Bilgi: 'Seçilen tarih aralığında rıza formu yok.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsConsents, sanitizeSheetName('Rıza Formları', usedSheetNames));

  // 4. Dinamik Takipler (Birleşik özet + her tablo ayrı sayfa)
  const tableMap = new Map(data.dynamicTables.map((t) => [t.id, t]));
  const combinedDynamicRows = filtered.dynamicEntries.map((e) => {
    const tbl = tableMap.get(e.tableId);
    const formattedValues = Object.entries(e.veriler || {})
      .map(([colId, val]) => {
        const col = tbl?.sutunlar.find((s) => s.id === colId);
        return `${col?.ad || colId}: ${typeof val === 'boolean' ? (val ? 'Evet' : 'Hayır') : String(val)}`;
      })
      .join(' | ');
    return {
      'Kayıt ID': e.id,
      Tarih: formatTarihTR(e.tarih),
      Saat: e.saat || '',
      Tablo: tbl?.baslik || e.tableId,
      Kaydeden: e.kaydedenAd,
      Veriler: formattedValues,
    };
  });

  const wsDynamicCombined = XLSX.utils.json_to_sheet(
    combinedDynamicRows.length > 0
      ? combinedDynamicRows
      : [{ Bilgi: 'Seçilen tarih aralığında dinamik takip kaydı yok.' }]
  );
  XLSX.utils.book_append_sheet(
    wb,
    wsDynamicCombined,
    sanitizeSheetName('Dinamik Takipler', usedSheetNames)
  );

  // Per-dynamic-table structured sheets
  data.dynamicTables.forEach((tbl) => {
    const entriesForTable = filtered.dynamicEntries.filter((e) => e.tableId === tbl.id);
    if (entriesForTable.length === 0) return;
    const rowsForTable = entriesForTable.map((e) => {
      const row: Record<string, string | number> = {
        Tarih: formatTarihTR(e.tarih),
        Saat: e.saat || '',
        Kaydeden: e.kaydedenAd,
      };
      tbl.sutunlar.forEach((col) => {
        const rawVal = e.veriler?.[col.id];
        if (typeof rawVal === 'boolean') {
          row[col.ad] = rawVal ? 'Evet' : 'Hayır';
        } else if (rawVal !== undefined && rawVal !== null) {
          row[col.ad] = rawVal;
        } else {
          row[col.ad] = '';
        }
      });
      return row;
    });
    const wsTable = XLSX.utils.json_to_sheet(rowsForTable);
    XLSX.utils.book_append_sheet(wb, wsTable, sanitizeSheetName(`DT_${tbl.baslik}`, usedSheetNames));
  });

  const fileName = `ASAM_Tam_Yedek_${data.startDate}_${data.endDate}.xlsx`;

  return {
    workbook: wb,
    fileName,
    filtered,
    referralRows,
    appointmentRows,
    consentRows,
    combinedDynamicRows,
  };
}

export function downloadFullExcelBackup(data: FullBackupDataset): {
  fileName: string;
  totalRecords: number;
} {
  const { workbook, fileName, filtered } = buildFullExcelWorkbook(data);
  XLSX.writeFile(workbook, fileName);
  const totalRecords =
    filtered.referrals.length +
    filtered.appointments.length +
    filtered.consentForms.length +
    filtered.dynamicEntries.length;
  return { fileName, totalRecords };
}

export function buildExcelBase64ForDrive(data: FullBackupDataset) {
  const built = buildFullExcelWorkbook(data);
  const base64 = XLSX.write(built.workbook, { type: 'base64', bookType: 'xlsx' }) as string;
  return {
    ...built,
    xlsxBase64: base64,
  };
}
