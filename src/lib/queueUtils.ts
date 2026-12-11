import { isWarningStatus } from './dateUtils';
import {
  DAILY_INTERVIEW_QUOTA,
  type Referral,
  type SiraGItem,
  type UserProfile,
} from '../types';

export const ONLINE_THRESHOLD_MS = 120_000; // 2 minutes

export interface EffectiveQueueEntry {
  item: SiraGItem;
  staff: UserProfile | undefined;
  dailyCount: number;
  quotaReached: boolean;
  anlikDurum: string;
  isUnavailable: boolean;
  effectiveRank: number;
  isEffectiveNext: boolean;
}

/**
 * Builds a lookup map of memberId -> known ASAM No from existing referrals
 * so referrals missing ASAM No can still be grouped with their family when possible.
 */
export function buildMemberIdToAsamMap(referrals: Referral[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of referrals) {
    const member = (r.memberId || '').trim();
    const asam = (r.asamNo || '').trim().toUpperCase();
    if (member && asam && !map.has(member)) {
      map.set(member, asam);
    }
  }
  return map;
}

/**
 * Returns a consistent family identity key for a referral:
 * 1. Prioritize ASAM No if present
 * 2. Otherwise check if Member ID maps to a known ASAM No, else prioritize Member ID
 * 3. Fallback to unique referral ID
 */
export function getReferralFamilyKey(
  r: Pick<Referral, 'id' | 'asamNo' | 'memberId'>,
  memberToAsamMap?: Map<string, string>
): string {
  const asam = (r.asamNo || '').trim().toUpperCase();
  if (asam) return `ASAM:${asam}`;
  const member = (r.memberId || '').trim();
  if (member) {
    const linkedAsam = memberToAsamMap?.get(member);
    if (linkedAsam) return `ASAM:${linkedAsam}`;
    return `MEMBER:${member}`;
  }
  return `REF:${r.id}`;
}

export function getReferralPeopleCount(r: Pick<Referral, 'gorusulenKisiler'>): number {
  if (!Array.isArray(r.gorusulenKisiler) || r.gorusulenKisiler.length === 0) return 0;
  return r.gorusulenKisiler.reduce(
    (sum, p) => sum + (typeof p.sayi === 'number' && p.sayi > 0 ? Math.round(p.sayi) : 1),
    0
  );
}

/**
 * Computes today's interview / assigned FAMILY count per staff UID.
 * Deduplicates by family key (ASAM No first, Member ID fallback) so seeing
 * multiple members or chained referrals of the same family on the same day counts as 1 family.
 * Also respects manual `sira_g` increments if `siraItem.tarih === today` and `siraItem.bugunAldigi` is higher.
 */
export function getTodayInterviewCountMap(
  referrals: Referral[],
  siraGItems: SiraGItem[],
  today: string
): Record<string, number> {
  const memberToAsamMap = buildMemberIdToAsamMap(referrals);
  const familySetsByUser: Record<string, Set<string>> = {};

  for (const r of referrals) {
    if (r.olusturmaTarihi !== today) continue;
    if (r.durum !== 'Tamamlandı') continue;

    const ownerUid = r.gorusenId;
    if (!ownerUid) continue;

    if (!familySetsByUser[ownerUid]) {
      familySetsByUser[ownerUid] = new Set<string>();
    }
    familySetsByUser[ownerUid].add(getReferralFamilyKey(r, memberToAsamMap));
  }

  const counts: Record<string, number> = {};
  Object.entries(familySetsByUser).forEach(([uid, set]) => {
    counts[uid] = set.size;
  });

  for (const item of siraGItems) {
    if (item.tarih === today && item.bugunAldigi > (counts[item.userId] || 0)) {
      counts[item.userId] = item.bugunAldigi;
    }
  }

  return counts;
}

/**
 * Builds the effective Daily Queue (Günlük Sıra) priority list:
 * 1. Under daily quota (< 5) before quota-reached (>= 5)
 * 2. Lowest today's interview count first (so staff who received fewer interviews catch up)
 * 3. Base queue rotation order (`siraNo` ascending) so once counts equalize, queue resumes from where it left off
 */
export function getEffectiveSiraGQueue(
  siraGItems: SiraGItem[],
  activeStaff: UserProfile[],
  dailyCountMap: Record<string, number>,
  today: string
): EffectiveQueueEntry[] {
  const staffMap = new Map<string, UserProfile>();
  activeStaff.forEach((s) => staffMap.set(s.uid, s));

  const rawEntries = siraGItems
    .filter((item) => {
      if (item.aktif === false) return false;
      const st = staffMap.get(item.userId);
      if (st && !st.aktif) return false;
      return true;
    })
    .map((item) => {
      const staff = staffMap.get(item.userId);
      const siraCountToday = item.tarih === today ? item.bugunAldigi : 0;
      const dailyCount = Math.max(dailyCountMap[item.userId] || 0, siraCountToday);
      const quotaReached = dailyCount >= DAILY_INTERVIEW_QUOTA;
      const anlikDurum = staff?.anlikDurum || 'Müsait';
      const isUnavailable = isWarningStatus(anlikDurum);
      return {
        item,
        staff,
        dailyCount,
        quotaReached,
        anlikDurum,
        isUnavailable,
      };
    });

  rawEntries.sort((a, b) => {
    if (a.quotaReached !== b.quotaReached) return a.quotaReached ? 1 : -1;
    if (a.dailyCount !== b.dailyCount) return a.dailyCount - b.dailyCount;
    return a.item.siraNo - b.item.siraNo;
  });

  return rawEntries.map((entry, idx) => ({
    ...entry,
    effectiveRank: idx + 1,
    isEffectiveNext: idx === 0,
  }));
}

/**
 * Picks the optimal staff member from the effective queue for initial registration auto-assignment.
 * Prefers available (not İzinde / Ofis Dışında / Offday) and under-quota (< 5) staff.
 */
export function pickAutoQueueTarget(
  effectiveQueue: EffectiveQueueEntry[],
  excludeUserId?: string
): EffectiveQueueEntry | null {
  const candidates = effectiveQueue.filter((e) => e.item.userId !== excludeUserId);
  if (candidates.length === 0) return null;

  return (
    candidates.find((e) => !e.quotaReached && !e.isUnavailable) ||
    candidates.find((e) => !e.quotaReached) ||
    candidates.find((e) => !e.isUnavailable) ||
    candidates[0]
  );
}

export function isUserOnline(user: UserProfile, nowMs: number = Date.now()): boolean {
  if (user.isOnline === false) return false;
  if (typeof user.lastSeenMs !== 'number') return false;
  return nowMs - user.lastSeenMs < ONLINE_THRESHOLD_MS;
}

export function formatLastSeenRelative(
  lastSeenMs?: number,
  isOnlineFlag?: boolean,
  nowMs: number = Date.now()
): string {
  if (typeof lastSeenMs !== 'number') return 'Henüz çevrimiçi görülmedi';
  if (isOnlineFlag !== false && nowMs - lastSeenMs < ONLINE_THRESHOLD_MS) {
    return 'Şimdi çevrimiçi';
  }
  const diffMin = Math.max(1, Math.floor((nowMs - lastSeenMs) / 60_000));
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} sa önce`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} gün önce`;
}
