import type { ConsentForm, Referral, StatusLog } from '../types';

export function getTodayStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getNowTimeStr(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function getMonthPrefix(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getYearPrefix(date: Date = new Date()): string {
  return String(date.getFullYear());
}

export function getWeekStartStr(date: Date = new Date()): string {
  const copy = new Date(date);
  const day = copy.getDay();
  const diff = copy.getDate() - day + (day === 0 ? -6 : 1); // Monday start
  copy.setDate(diff);
  return getTodayStr(copy);
}

export function formatTarihTR(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatTarihSaatTR(
  isoDate?: string | null,
  timeStr?: string | null,
  fallbackTimestamp?: unknown
): string {
  if (isoDate) {
    const datePart = formatTarihTR(isoDate);
    return timeStr ? `${datePart} ${timeStr}` : datePart;
  }
  const ts = fallbackTimestamp as { toDate?: () => Date; seconds?: number } | undefined;
  let d: Date | null = null;
  if (ts && typeof ts.toDate === 'function') {
    d = ts.toDate();
  } else if (ts && typeof ts.seconds === 'number') {
    d = new Date(ts.seconds * 1000);
  }
  if (d && !Number.isNaN(d.getTime())) {
    return `${formatTarihTR(getTodayStr(d))} ${getNowTimeStr(d)}`;
  }
  return '-';
}

export function sanitizeMemberIdInput(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function sanitizeAsamNoInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function formatDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  if (mins < 60) return `${mins} dk`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} sa` : `${h} sa ${m} dk`;
}

export function getReferralDurationMinutes(r: Referral): number | null {
  if (r.durum !== 'Tamamlandı' || !r.gorusenId) return null;

  let mins: number | null = null;
  const startTs = r.baslangicZamani as { toMillis?: () => number } | undefined;
  const endTs = r.bitisZamani as { toMillis?: () => number } | undefined;
  if (
    startTs &&
    endTs &&
    typeof startTs.toMillis === 'function' &&
    typeof endTs.toMillis === 'function'
  ) {
    const diffMs = endTs.toMillis() - startTs.toMillis();
    if (diffMs >= 0) {
      mins = Math.max(1, Math.round(diffMs / 60000));
    }
  }

  if (mins === null && r.baslangicSaati && r.bitisSaati) {
    const [sh, sm] = r.baslangicSaati.split(':').map(Number);
    const [eh, em] = r.bitisSaati.split(':').map(Number);
    if (
      Number.isFinite(sh) &&
      Number.isFinite(sm) &&
      Number.isFinite(eh) &&
      Number.isFinite(em)
    ) {
      const startTotal = sh * 60 + sm;
      const endTotal = eh * 60 + em;
      if (endTotal >= startTotal) {
        mins = Math.max(1, endTotal - startTotal);
      }
    }
  }

  if (mins !== null && (mins <= 0 || mins > 300)) {
    return null;
  }

  return mins;
}

function getConsentCreatedMs(c: ConsentForm, fallbackIdx: number): number {
  const ts = c.createdAt as { toMillis?: () => number; seconds?: number } | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts && typeof ts.seconds === 'number') return ts.seconds * 1000;
  if (c.onamTarihi) {
    const parsed = Date.parse(c.onamTarihi);
    if (!Number.isNaN(parsed)) return parsed - fallbackIdx;
  }
  return -fallbackIdx;
}

export function getConsentFormOrderInFolder(
  target: ConsentForm,
  allForms: ConsentForm[]
): number {
  const sameFolder = allForms.filter((f) => {
    if (target.klasorId && f.klasorId) return f.klasorId === target.klasorId;
    return f.fizikselKlasor === target.fizikselKlasor;
  });
  const sortedAsc = [...sameFolder].sort((a, b) => {
    const idxA = allForms.indexOf(a);
    const idxB = allForms.indexOf(b);
    return getConsentCreatedMs(a, idxA) - getConsentCreatedMs(b, idxB);
  });
  const pos = sortedAsc.findIndex((f) => f.id === target.id);
  return pos >= 0 ? pos + 1 : 1;
}

function normalizeStatusCompact(status: string): string {
  return (status || '').trim().replace(/\s+/g, '').toLocaleLowerCase('tr');
}

export function isOffDayStatus(status: string): boolean {
  return normalizeStatusCompact(status) === 'offday';
}

export function isHalfDayLeaveStatus(status: string): boolean {
  const norm = (status || '').trim().toLocaleLowerCase('tr');
  return norm.includes('izin') && (norm.includes('yarım') || norm.includes('yarim'));
}

export function isExplicitFullDayLeaveStatus(status: string): boolean {
  const norm = (status || '').trim().toLocaleLowerCase('tr');
  return norm.includes('izin') && norm.includes('tam');
}

export function isLeaveStatus(status: string): boolean {
  const norm = (status || '').trim().toLocaleLowerCase('tr');
  return norm.includes('izin');
}

export function formatDayCount(days: number): string {
  const rounded = Math.round(days * 10) / 10;
  return `${String(rounded).replace('.', ',')} gün`;
}

export interface OffDayAndLeaveMetrics {
  offDayDays: number;
  fullLeaveDays: number;
  halfLeaveDays: number;
  totalLeaveDays: number;
}

const HALF_DAY_MAX_MINUTES = 270; // 4.5 hours threshold for legacy generic "İzinde" logs

export function computeOffDayAndLeaveMetrics(
  logs: StatusLog[],
  currentStatus: string | undefined,
  today: string,
  nowMs: number = Date.now(),
  includeCurrentStatusFallback: boolean = false
): OffDayAndLeaveMetrics {
  const offDayDates = new Set<string>();
  const leaveByDate: Record<
    string,
    { hasExplicitFull: boolean; hasExplicitHalf: boolean; totalMins: number }
  > = {};

  for (const l of logs) {
    if (isOffDayStatus(l.durum)) {
      offDayDates.add(l.tarih);
      continue;
    }
    if (isLeaveStatus(l.durum)) {
      if (!leaveByDate[l.tarih]) {
        leaveByDate[l.tarih] = {
          hasExplicitFull: false,
          hasExplicitHalf: false,
          totalMins: 0,
        };
      }
      const mins =
        l.bitisMs === null
          ? Math.max(0, Math.round((nowMs - l.baslangicMs) / 60000))
          : l.sureDakika || 0;
      leaveByDate[l.tarih].totalMins += mins;

      if (isExplicitFullDayLeaveStatus(l.durum)) {
        leaveByDate[l.tarih].hasExplicitFull = true;
      } else if (isHalfDayLeaveStatus(l.durum)) {
        leaveByDate[l.tarih].hasExplicitHalf = true;
      }
    }
  }

  if (includeCurrentStatusFallback && currentStatus) {
    if (isOffDayStatus(currentStatus) && !offDayDates.has(today)) {
      offDayDates.add(today);
    } else if (isLeaveStatus(currentStatus) && !leaveByDate[today]) {
      leaveByDate[today] = {
        hasExplicitFull: isExplicitFullDayLeaveStatus(currentStatus),
        hasExplicitHalf: isHalfDayLeaveStatus(currentStatus),
        totalMins: 0,
      };
    }
  }

  let fullLeaveDays = 0;
  let halfLeaveDays = 0;

  Object.values(leaveByDate).forEach((bucket) => {
    if (bucket.hasExplicitFull) {
      fullLeaveDays += 1;
    } else if (bucket.hasExplicitHalf) {
      if (bucket.totalMins > HALF_DAY_MAX_MINUTES * 1.4) {
        fullLeaveDays += 1;
      } else {
        halfLeaveDays += 1;
      }
    } else {
      // Legacy generic "İzinde" status: > 4.5 hours = Tam Gün, <= 4.5 hours = Yarım Gün
      if (bucket.totalMins > HALF_DAY_MAX_MINUTES) {
        fullLeaveDays += 1;
      } else {
        halfLeaveDays += 1;
      }
    }
  });

  return {
    offDayDays: offDayDates.size,
    fullLeaveDays,
    halfLeaveDays,
    totalLeaveDays: fullLeaveDays + halfLeaveDays * 0.5,
  };
}

export function isWarningStatus(status: string): boolean {
  return status === 'Ofis Dışında' || isOffDayStatus(status) || isLeaveStatus(status);
}

export function getStatusStyle(status: string): {
  bg: string;
  text: string;
  border: string;
  dot: string;
} {
  if (isOffDayStatus(status)) {
    return {
      bg: 'bg-violet-50',
      text: 'text-violet-700',
      border: 'border-violet-200',
      dot: 'bg-violet-600',
    };
  }
  if (isLeaveStatus(status) || status === 'Ofis Dışında') {
    return {
      bg: 'bg-rose-50',
      text: 'text-rose-700',
      border: 'border-rose-200',
      dot: 'bg-rose-600',
    };
  }

  switch (status) {
    case 'Müsait':
      return {
        bg: 'bg-emerald-50',
        text: 'text-emerald-700',
        border: 'border-emerald-200',
        dot: 'bg-emerald-600',
      };
    case 'Görüşmede':
      return {
        bg: 'bg-blue-50',
        text: 'text-blue-700',
        border: 'border-blue-200',
        dot: 'bg-blue-600',
      };
    case 'Molada':
      return {
        bg: 'bg-amber-50',
        text: 'text-amber-700',
        border: 'border-amber-200',
        dot: 'bg-amber-600',
      };
    case 'Veri Girişi':
      return {
        bg: 'bg-slate-100',
        text: 'text-slate-700',
        border: 'border-slate-300',
        dot: 'bg-slate-600',
      };
    default:
      return {
        bg: 'bg-indigo-50',
        text: 'text-indigo-700',
        border: 'border-indigo-200',
        dot: 'bg-indigo-600',
      };
  }
}

function extractTimestampMs(ts: unknown): number | null {
  const obj = ts as { toMillis?: () => number; seconds?: number } | undefined;
  if (!obj) return null;
  if (typeof obj.toMillis === 'function') {
    const ms = obj.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
    return obj.seconds * 1000;
  }
  return null;
}

export function calculateReferralWaitingMinutes(
  r: Referral,
  nowMs: number = Date.now()
): number | null {
  if (r.durum === 'İptal Edildi') return null;

  if (r.durum !== 'Bekliyor') {
    const createdTsMs = extractTimestampMs(r.createdAt);
    const startTsMs = extractTimestampMs(r.baslangicZamani);
    if (createdTsMs !== null && startTsMs !== null && startTsMs >= createdTsMs) {
      return Math.max(0, Math.round((startTsMs - createdTsMs) / 60000));
    }
  }

  if (!r.olusturmaTarihi || !r.olusturmaSaati) return null;
  const [y, m, d] = r.olusturmaTarihi.split('-').map(Number);
  const [sh, sm] = r.olusturmaSaati.split(':').map(Number);
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(d) ||
    !Number.isFinite(sh) ||
    !Number.isFinite(sm)
  ) {
    return null;
  }
  const createdDate = new Date(y, m - 1, d, sh, sm, 0, 0);
  const createdMs = createdDate.getTime();
  if (Number.isNaN(createdMs)) return null;

  if (r.durum === 'Bekliyor') {
    const diffMin = Math.round((nowMs - createdMs) / 60000);
    return diffMin >= 0 ? diffMin : 0;
  }

  if (r.baslangicSaati) {
    const [bh, bm] = r.baslangicSaati.split(':').map(Number);
    if (Number.isFinite(bh) && Number.isFinite(bm)) {
      const startDate = new Date(y, m - 1, d, bh, bm, 0, 0);
      const diffMin = Math.round((startDate.getTime() - createdMs) / 60000);
      return diffMin >= 0 ? diffMin : 0;
    }
  }

  return null;
}

/**
 * Returns waiting time in minutes suitable for reception waiting-time averages:
 * - Excludes cancelled referrals and multi-day stale waiting records
 * - Caps outliers (> 480 min / 8 hours)
 */
export function getReferralWaitingStatMinutes(
  r: Referral,
  today: string = getTodayStr(),
  nowMs: number = Date.now()
): number | null {
  if (r.durum === 'İptal Edildi') return null;
  if (r.durum === 'Bekliyor' && r.olusturmaTarihi !== today) return null;
  const mins = calculateReferralWaitingMinutes(r, nowMs);
  if (mins === null || mins < 0 || mins > 480) return null;
  return mins;
}


