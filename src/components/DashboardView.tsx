import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coffee,
  Compass,
  Layers,
  MessageSquare,
  Radio,
  Search,
  Timer,
  User,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  computeOffDayAndLeaveMetrics,
  formatDayCount,
  formatDuration,
  getMonthPrefix,
  getReferralDurationMinutes,
  getReferralWaitingStatMinutes,
  getStatusStyle,
  getTodayStr,
  getWeekStartStr,
  getYearPrefix,
  isHalfDayLeaveStatus,
  isLeaveStatus,
  isOffDayStatus,
} from '../lib/dateUtils';
import {
  buildMemberIdToAsamMap,
  formatLastSeenRelative,
  getReferralFamilyKey,
  getReferralPeopleCount,
  getTodayInterviewCountMap,
  isUserOnline,
} from '../lib/queueUtils';
import {
  DAILY_INTERVIEW_QUOTA,
  type ArchiveSummary,
  type Referral,
  type SiraGItem,
  type StatusLog,
  type SystemListsConfig,
  type UserProfile,
} from '../types';

interface DashboardViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  referrals: Referral[];
  statusLogs: StatusLog[];
  archiveSummaries: ArchiveSummary[];
  systemLists: SystemListsConfig;
  siraGItems?: SiraGItem[];
}

interface DemographicSummary {
  totalPeople: number;
  adultCount: number;
  childCount: number;
  genderCounts: {
    Kadın: number;
    Erkek: number;
    Diğer: number;
  };
  nationalityList: [string, number][];
  recordedInterviews: number;
}

function aggregateDemographics(refs: Referral[]): DemographicSummary {
  let totalPeople = 0;
  let adultCount = 0;
  let childCount = 0;
  const genderCounts = { Kadın: 0, Erkek: 0, Diğer: 0 };
  const nationalityMap: Record<string, number> = {};
  let recordedInterviews = 0;

  refs.forEach((r) => {
    const list = r.gorusulenKisiler;
    if (!Array.isArray(list) || list.length === 0) return;
    recordedInterviews += 1;
    list.forEach((p) => {
      const count = typeof p.sayi === 'number' && p.sayi > 0 ? Math.round(p.sayi) : 1;
      totalPeople += count;
      if (p.yasGrubu === 'Çocuk') childCount += count;
      else adultCount += count;

      if (p.cinsiyet === 'Kadın') genderCounts.Kadın += count;
      else if (p.cinsiyet === 'Erkek') genderCounts.Erkek += count;
      else genderCounts.Diğer += count;

      const uyruk = (p.uyruk || 'Diğer').trim() || 'Diğer';
      nationalityMap[uyruk] = (nationalityMap[uyruk] || 0) + count;
    });
  });

  const nationalityList = Object.entries(nationalityMap).sort(([, a], [, b]) => b - a);

  return {
    totalPeople,
    adultCount,
    childCount,
    genderCounts,
    nationalityList,
    recordedInterviews,
  };
}

interface BreakdownRow {
  label: string;
  count: number;
  subText?: string;
}

function getTargetPositionLabel(r: Referral, userLookup: Map<string, UserProfile>): string {
  if (r.hedefTipi === 'personel' && r.hedefPersonelId) {
    return userLookup.get(r.hedefPersonelId)?.pozisyon || 'Belirtilmemiş Pozisyon';
  }
  if (r.hedefTipi === 'proje') {
    return r.hedefProje ? `Proje Havuzu (${r.hedefProje})` : 'Proje Havuzu';
  }
  return 'Diğer';
}

function resolveReferralProject(
  r: Referral,
  userLookup: Map<string, UserProfile>,
  fallbackProje?: string
): string {
  if (r.hedefProje) return r.hedefProje;
  if (r.hedefTipi === 'personel' && r.hedefPersonelId) {
    const targetProje = userLookup.get(r.hedefPersonelId)?.proje;
    if (targetProje) return targetProje;
  }
  if (r.olusturanId) {
    const creatorProje = userLookup.get(r.olusturanId)?.proje;
    if (creatorProje) return creatorProje;
  }
  return fallbackProje || 'Personel Yön.';
}

const RankedBreakdownCard: React.FC<{
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  rows: BreakdownRow[];
  emptyText: string;
  barColorClass?: string;
  highlightTopLabel?: string;
}> = ({
  title,
  subtitle,
  icon,
  rows,
  emptyText,
  barColorClass = 'bg-blue-700',
  highlightTopLabel,
}) => {
  const totalCount = rows.reduce((sum, item) => sum + item.count, 0);
  const maxCount = Math.max(1, ...rows.map((item) => item.count));
  const topRow = rows[0];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 flex flex-col justify-between space-y-3">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {icon}
            <div>
              <h2 className="text-sm font-bold text-slate-900">{title}</h2>
              {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
            </div>
          </div>
          {highlightTopLabel && topRow && topRow.count > 0 && (
            <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
              {highlightTopLabel}: {topRow.label} ({topRow.count})
            </span>
          )}
        </div>

        {rows.length === 0 || totalCount === 0 ? (
          <p className="text-xs text-slate-500 py-5 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70">
            {emptyText}
          </p>
        ) : (
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {rows.map((row) => {
              const barPct = Math.round((row.count / maxCount) * 100);
              const sharePct = totalCount > 0 ? Math.round((row.count / totalCount) * 100) : 0;
              return (
                <div key={row.label}>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800 truncate block">
                        {row.label}
                      </span>
                      {row.subText && (
                        <span className="text-[10px] text-slate-500 tabular-nums">
                          {row.subText}
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                      {row.count}{' '}
                      <span className="text-[10px] font-medium text-slate-500">(%{sharePct})</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${barColorClass}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const DemographicCard: React.FC<{
  title: string;
  summary: DemographicSummary;
  completedCount?: number;
}> = ({ title, summary, completedCount }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <Users className="h-4 w-4 text-blue-700" />
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      </div>
      <span className="text-[11px] font-medium text-slate-500 tabular-nums">
        {completedCount !== undefined && completedCount > 0
          ? `${summary.recordedInterviews} / ${completedCount} tamamlanan görüşmede kişi bilgisi girildi`
          : `${summary.recordedInterviews} görüşmede kişi bilgisi girildi`}
      </span>
    </div>

    {summary.totalPeople === 0 ? (
      <p className="text-xs text-slate-500 py-3 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70">
        Henüz görüşülen kişi demografik bilgisi girilmedi.
      </p>
    ) : (
      <div className="space-y-3">
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-2.5">
            <div className="text-[11px] font-semibold text-blue-800">Toplam Kişi</div>
            <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalPeople}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[11px] font-medium text-slate-600">Yetişkin</div>
            <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
              {summary.adultCount}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
            <div className="text-[11px] font-semibold text-amber-800">Çocuk</div>
            <div className="mt-0.5 text-lg font-bold text-amber-900 tabular-nums">
              {summary.childCount}
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-2.5">
            <div className="text-[11px] font-semibold text-rose-800">Kadın</div>
            <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
              {summary.genderCounts.Kadın}
            </div>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-2.5">
            <div className="text-[11px] font-semibold text-sky-800">Erkek</div>
            <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
              {summary.genderCounts.Erkek}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-2.5">
            <div className="text-[11px] font-medium text-slate-500">Diğer</div>
            <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
              {summary.genderCounts.Diğer}
            </div>
          </div>
        </div>

        {summary.nationalityList.length > 0 && (
          <div className="pt-1">
            <div className="text-[11px] font-semibold text-slate-600 mb-2">Uyruk Dağılımı</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {summary.nationalityList.map(([uyruk, count]) => {
                const pct = Math.round((count / summary.totalPeople) * 100);
                return (
                  <div
                    key={uyruk}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-slate-800 truncate">{uyruk}</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                        {count}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-blue-700"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    )}
  </div>
);

export const DashboardView: React.FC<DashboardViewProps> = ({
  currentUser,
  allUsers,
  referrals,
  statusLogs,
  archiveSummaries,
  systemLists,
  siraGItems = [],
}) => {
  const canViewInstitution =
    currentUser.roles.includes('Mudur') || currentUser.roles.includes('SuperAdmin');

  const [scopeTab, setScopeTab] = useState<'personal' | 'institution' | 'live_staff'>(
    canViewInstitution ? 'institution' : 'personal'
  );
  const [selectedUserId, setSelectedUserId] = useState<string>(currentUser.uid);
  const [personalPeriod, setPersonalPeriod] = useState<'bugun' | 'ay' | 'yil' | 'tumu'>('tumu');
  const [durationPeriod, setDurationPeriod] = useState<'gunluk' | 'haftalik' | 'aylik'>('gunluk');
  const [instPeriod, setInstPeriod] = useState<'bugun' | 'ay' | 'yil' | 'tumu'>('tumu');
  const [selectedYear, setSelectedYear] = useState<string>(getYearPrefix());

  // Canlı Personel Takip filters & live timer
  const [liveSearch, setLiveSearch] = useState('');
  const [liveStatusFilter, setLiveStatusFilter] = useState<
    'all' | 'online' | 'offline' | 'Görüşmede' | 'Molada' | 'Müsait' | 'quota_full'
  >('all');
  const [liveProjectFilter, setLiveProjectFilter] = useState<string>('Tümü');
  const [liveSortBy, setLiveSortBy] = useState<'online' | 'interviews' | 'break' | 'name'>('online');
  const [liveNowMs, setLiveNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!canViewInstitution || scopeTab !== 'live_staff') return;
    setLiveNowMs(Date.now());
    const timer = window.setInterval(() => setLiveNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [canViewInstitution, scopeTab]);

  const today = getTodayStr();
  const weekStart = getWeekStartStr();
  const monthPrefix = getMonthPrefix();

  const sortedUsers = useMemo(() => {
    const map = new Map<string, UserProfile>();
    map.set(currentUser.uid, currentUser);
    allUsers.forEach((u) => map.set(u.uid, u));
    return Array.from(map.values()).sort((a, b) => a.adSoyad.localeCompare(b.adSoyad, 'tr'));
  }, [allUsers, currentUser]);

  const effectiveUserId = canViewInstitution ? selectedUserId : currentUser.uid;
  const inspectedUser = useMemo(
    () => sortedUsers.find((u) => u.uid === effectiveUserId) || currentUser,
    [sortedUsers, effectiveUserId, currentUser]
  );

  // Available years from both live referrals & archive summaries
  const availableYears = useMemo(() => {
    const yrs = new Set<string>([getYearPrefix()]);
    referrals.forEach((r) => {
      if (r.olusturmaTarihi) yrs.add(r.olusturmaTarihi.slice(0, 4));
    });
    archiveSummaries.forEach((a) => {
      Object.keys(a.yearlyBreakdown || {}).forEach((y) => yrs.add(y));
    });
    return Array.from(yrs).sort().reverse();
  }, [referrals, archiveSummaries]);

  const memberToAsamMap = useMemo(() => buildMemberIdToAsamMap(referrals), [referrals]);

  // Personal Stats (separated Taken vs Created/Referred + Waiting Time + Position/Project/Counseling/Channel breakdowns + Demographics)
  const personalStats = useMemo(() => {
    const userLookup = new Map(sortedUsers.map((u) => [u.uid, u]));

    const personalFiltered = referrals.filter((r) => {
      if (personalPeriod === 'bugun') return r.olusturmaTarihi === today;
      if (personalPeriod === 'ay') return r.olusturmaTarihi.startsWith(monthPrefix);
      if (personalPeriod === 'yil') return r.olusturmaTarihi.startsWith(selectedYear);
      return true;
    });

    const takenReferrals = personalFiltered.filter(
      (r) => r.gorusenId === effectiveUserId && r.durum !== 'İptal Edildi'
    );
    const completedReferrals = takenReferrals.filter((r) => r.durum === 'Tamamlandı');
    const randevuluTakenCount = takenReferrals.filter((r) => r.isRandevulu).length;
    const createdReferrals = personalFiltered.filter(
      (r) => r.olusturanId === effectiveUserId && r.durum !== 'İptal Edildi'
    );
    const cancelledCount = personalFiltered.filter(
      (r) =>
        r.durum === 'İptal Edildi' &&
        (r.gorusenId === effectiveUserId || r.olusturanId === effectiveUserId)
    ).length;

    const waitingDirectCount = referrals.filter(
      (r) =>
        r.durum === 'Bekliyor' &&
        r.hedefTipi === 'personel' &&
        r.hedefPersonelId === effectiveUserId
    ).length;

    const todayTakenCount = referrals.filter(
      (r) =>
        r.olusturmaTarihi === today &&
        r.gorusenId === effectiveUserId &&
        r.durum !== 'İptal Edildi'
    ).length;
    const todayCreatedCount = referrals.filter(
      (r) =>
        r.olusturmaTarihi === today &&
        r.olusturanId === effectiveUserId &&
        r.durum !== 'İptal Edildi'
    ).length;

    const durationSamples = takenReferrals
      .map((r) => getReferralDurationMinutes(r))
      .filter((m): m is number => m !== null);
    const avgInterviewMinutes =
      durationSamples.length > 0
        ? Math.round(durationSamples.reduce((sum, m) => sum + m, 0) / durationSamples.length)
        : 0;

    const waitingSamples = takenReferrals
      .map((r) => getReferralWaitingStatMinutes(r, today))
      .filter((m): m is number => m !== null);
    const avgWaitingMinutes =
      waitingSamples.length > 0
        ? Math.round(waitingSamples.reduce((sum, m) => sum + m, 0) / waitingSamples.length)
        : 0;

    const createdWaitingSamples = createdReferrals
      .map((r) => getReferralWaitingStatMinutes(r, today))
      .filter((m): m is number => m !== null);
    const avgCreatedWaitingMinutes =
      createdWaitingSamples.length > 0
        ? Math.round(
            createdWaitingSamples.reduce((sum, m) => sum + m, 0) / createdWaitingSamples.length
          )
        : 0;

    const interviewedFamilySet = new Set(
      takenReferrals.map((r) => getReferralFamilyKey(r, memberToAsamMap))
    );
    const relatedForUnique = [...takenReferrals, ...createdReferrals];
    const uniqueFamilySet = new Set(
      relatedForUnique.map((r) => getReferralFamilyKey(r, memberToAsamMap))
    );
    const uniqueMember = new Set(relatedForUnique.map((r) => r.memberId).filter(Boolean));
    const demographics = aggregateDemographics(takenReferrals);

    // 1. Most Referred Positions (from createdReferrals)
    const positionMap: Record<string, number> = {};
    createdReferrals.forEach((r) => {
      const pos = getTargetPositionLabel(r, userLookup);
      positionMap[pos] = (positionMap[pos] || 0) + 1;
    });
    const referredPositionRows: BreakdownRow[] = Object.entries(positionMap)
      .sort(([, a], [, b]) => b - a)
      .map(([label, count]) => ({ label, count }));

    // 2. Project Statistics (taken + created across projects)
    const projActivity: Record<string, { taken: number; created: number }> = {};
    systemLists.projeler.forEach((p) => {
      projActivity[p] = { taken: 0, created: 0 };
    });
    createdReferrals.forEach((r) => {
      const proj = resolveReferralProject(r, userLookup, inspectedUser.proje);
      if (!projActivity[proj]) projActivity[proj] = { taken: 0, created: 0 };
      projActivity[proj].created += 1;
    });
    takenReferrals.forEach((r) => {
      const proj = resolveReferralProject(r, userLookup, inspectedUser.proje);
      if (!projActivity[proj]) projActivity[proj] = { taken: 0, created: 0 };
      projActivity[proj].taken += 1;
    });
    const projectRows: BreakdownRow[] = Object.entries(projActivity)
      .map(([proj, counts]) => ({
        label: proj,
        count: counts.taken + counts.created,
        subText: `Aldığı: ${counts.taken} · Yönlendirdiği: ${counts.created}`,
      }))
      .sort((a, b) => b.count - a.count);

    // 3. Counseling Type Distribution (distinct referrals touched by user)
    const touchedMap = new Map<string, Referral>();
    [...takenReferrals, ...createdReferrals].forEach((r) => touchedMap.set(r.id, r));
    const touchedReferrals = Array.from(touchedMap.values());

    const counselingCounts: Record<string, { taken: number; created: number; total: number }> = {};
    const meetingTypeCounts: Record<string, number> = {};
    const sourceCounts: Record<string, number> = {};

    touchedReferrals.forEach((r) => {
      const cType = r.danismanlikTuru || 'Diğer';
      if (!counselingCounts[cType]) counselingCounts[cType] = { taken: 0, created: 0, total: 0 };
      counselingCounts[cType].total += 1;
      if (r.gorusenId === effectiveUserId) counselingCounts[cType].taken += 1;
      if (r.olusturanId === effectiveUserId) counselingCounts[cType].created += 1;

      const mType = r.gorusmeTuru || 'Belirsiz';
      meetingTypeCounts[mType] = (meetingTypeCounts[mType] || 0) + 1;

      const src = r.neredenYon || 'Belirsiz';
      sourceCounts[src] = (sourceCounts[src] || 0) + 1;
    });

    const counselingRows: BreakdownRow[] = Object.entries(counselingCounts)
      .map(([label, v]) => ({
        label,
        count: v.total,
        subText: `Aldığı: ${v.taken} · Yönlendirdiği: ${v.created}`,
      }))
      .sort((a, b) => b.count - a.count);

    const meetingTypeRows: BreakdownRow[] = Object.entries(meetingTypeCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);

    const sourceRows: BreakdownRow[] = Object.entries(sourceCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);

    const nowMs = Date.now();
    const userLogs = statusLogs.filter((l) => {
      if (l.userId !== effectiveUserId) return false;
      if (durationPeriod === 'gunluk') return l.tarih === today;
      if (durationPeriod === 'haftalik') return l.tarih >= weekStart;
      return l.tarih.startsWith(monthPrefix);
    });

    const statusSet = new Set<string>(systemLists.personelDurumlari || []);
    const durations: Record<string, number> = {};
    statusSet.forEach((st) => {
      durations[st] = 0;
    });

    userLogs.forEach((l) => {
      const mins =
        l.bitisMs === null
          ? Math.max(0, Math.round((nowMs - l.baslangicMs) / 60000))
          : l.sureDakika || 0;
      const key = l.durum || 'Diğer';
      statusSet.add(key);
      durations[key] = (durations[key] || 0) + mins;
    });

    const leaveAndOffDay = computeOffDayAndLeaveMetrics(
      userLogs,
      durationPeriod === 'gunluk' ? inspectedUser.anlikDurum : undefined,
      today,
      nowMs,
      durationPeriod === 'gunluk'
    );

    const totalSystemMinutes = Object.entries(durations).reduce((sum, [st, m]) => {
      if (isOffDayStatus(st) || isLeaveStatus(st)) return sum;
      return sum + m;
    }, 0);
    const totalBreakMinutes = durations['Molada'] || 0;

    return {
      takenCount: takenReferrals.length,
      completedCount: completedReferrals.length,
      randevuluTakenCount,
      createdCount: createdReferrals.length,
      cancelledCount,
      waitingDirectCount,
      todayTakenCount,
      todayCreatedCount,
      avgInterviewMinutes,
      timedInterviewCount: durationSamples.length,
      avgWaitingMinutes,
      waitingSampleCount: waitingSamples.length,
      avgCreatedWaitingMinutes,
      createdWaitingSampleCount: createdWaitingSamples.length,
      interviewedFamilyCount: interviewedFamilySet.size,
      uniqueAsamCount: uniqueFamilySet.size,
      uniqueMemberCount: uniqueMember.size,
      demographics,
      referredPositionRows,
      projectRows,
      counselingRows,
      meetingTypeRows,
      sourceRows,
      durations,
      totalSystemMinutes,
      totalBreakMinutes,
      leaveAndOffDay,
      statusKeys: Array.from(statusSet),
    };
  }, [
    referrals,
    sortedUsers,
    memberToAsamMap,
    statusLogs,
    systemLists.personelDurumlari,
    systemLists.projeler,
    effectiveUserId,
    inspectedUser.anlikDurum,
    inspectedUser.proje,
    personalPeriod,
    selectedYear,
    durationPeriod,
    today,
    weekStart,
    monthPrefix,
  ]);

  // Institutional Stats = Live Firestore + Archive Summaries
  const institutionStats = useMemo(() => {
    const liveFiltered = referrals.filter((r) => {
      if (instPeriod === 'bugun') return r.olusturmaTarihi === today;
      if (instPeriod === 'ay') return r.olusturmaTarihi.startsWith(monthPrefix);
      if (instPeriod === 'yil') return r.olusturmaTarihi.startsWith(selectedYear);
      return true;
    });

    const liveMembers = new Set(liveFiltered.map((r) => r.memberId).filter(Boolean));
    const liveFamilies = new Set(
      liveFiltered
        .filter((r) => r.durum !== 'İptal Edildi')
        .map((r) => getReferralFamilyKey(r, memberToAsamMap))
    );
    const interviewedLiveFamilies = new Set(
      liveFiltered
        .filter((r) => r.durum !== 'İptal Edildi' && (Boolean(r.gorusenId) || r.durum === 'Tamamlandı'))
        .map((r) => getReferralFamilyKey(r, memberToAsamMap))
    );
    const liveCompleted = liveFiltered.filter((r) => r.durum === 'Tamamlandı').length;
    const livePending = liveFiltered.filter((r) => r.durum === 'Bekliyor').length;
    const liveCancelled = liveFiltered.filter((r) => r.durum === 'İptal Edildi').length;
    const randevuluCount = liveFiltered.filter((r) => r.isRandevulu).length;
    const randevuluCompleted = liveFiltered.filter(
      (r) => r.isRandevulu && r.durum === 'Tamamlandı'
    ).length;

    const liveDurations = liveFiltered
      .map((r) => getReferralDurationMinutes(r))
      .filter((m): m is number => m !== null);
    const avgInterviewMinutes =
      liveDurations.length > 0
        ? Math.round(liveDurations.reduce((sum, m) => sum + m, 0) / liveDurations.length)
        : 0;

    const periodWaitingSamples = liveFiltered
      .map((r) => getReferralWaitingStatMinutes(r, today))
      .filter((m): m is number => m !== null);
    const avgWaitingMinutes =
      periodWaitingSamples.length > 0
        ? Math.round(
            periodWaitingSamples.reduce((sum, m) => sum + m, 0) / periodWaitingSamples.length
          )
        : 0;

    const todayWaitingSamples = referrals
      .filter((r) => r.olusturmaTarihi === today)
      .map((r) => getReferralWaitingStatMinutes(r, today))
      .filter((m): m is number => m !== null);
    const todayAvgWaitingMinutes =
      todayWaitingSamples.length > 0
        ? Math.round(
            todayWaitingSamples.reduce((sum, m) => sum + m, 0) / todayWaitingSamples.length
          )
        : 0;

    const demographics = aggregateDemographics(liveFiltered);

    const projectTotals: Record<string, number> = {};
    systemLists.projeler.forEach((p) => {
      projectTotals[p] = 0;
    });
    projectTotals['Personel Yön.'] = 0;

    const positionCounts: Record<string, number> = {};
    const counselingCounts: Record<string, number> = {};
    const meetingTypeCounts: Record<string, number> = {};
    const sourceCounts: Record<string, number> = {};

    const personnelTotals: Record<
      string,
      {
        adSoyad: string;
        proje: string;
        takenCount: number;
        createdCount: number;
        archivedCount: number;
        completedCount: number;
        pendingCount: number;
        interviewTotalMinutes: number;
        timedInterviewCount: number;
        waitingTotalMinutes: number;
        waitingSampleCount: number;
        gorusmeDakika: number;
        interviewedAsamSet: Set<string>;
      }
    > = {};

    const userLookup = new Map(sortedUsers.map((u) => [u.uid, u]));

    const ensurePerson = (pId: string, fallbackAd?: string) => {
      if (!personnelTotals[pId]) {
        const u = userLookup.get(pId);
        personnelTotals[pId] = {
          adSoyad: u?.adSoyad || fallbackAd || 'Personel',
          proje: u?.proje || '',
          takenCount: 0,
          createdCount: 0,
          archivedCount: 0,
          completedCount: 0,
          pendingCount: 0,
          interviewTotalMinutes: 0,
          timedInterviewCount: 0,
          waitingTotalMinutes: 0,
          waitingSampleCount: 0,
          gorusmeDakika: 0,
          interviewedAsamSet: new Set<string>(),
        };
      }
      return personnelTotals[pId];
    };

    liveFiltered.forEach((r) => {
      const finalProj = resolveReferralProject(r, userLookup);
      if (projectTotals[finalProj] !== undefined) {
        projectTotals[finalProj] += 1;
      } else {
        projectTotals[finalProj] = 1;
      }

      if (r.durum !== 'İptal Edildi') {
        const posLabel = getTargetPositionLabel(r, userLookup);
        positionCounts[posLabel] = (positionCounts[posLabel] || 0) + 1;

        const cType = r.danismanlikTuru || 'Diğer';
        counselingCounts[cType] = (counselingCounts[cType] || 0) + 1;

        const mType = r.gorusmeTuru || 'Belirsiz';
        meetingTypeCounts[mType] = (meetingTypeCounts[mType] || 0) + 1;

        const src = r.neredenYon || 'Belirsiz';
        sourceCounts[src] = (sourceCounts[src] || 0) + 1;
      }

      if (r.gorusenId && r.durum !== 'İptal Edildi') {
        const takenEntry = ensurePerson(r.gorusenId, r.gorusenAd || undefined);
        takenEntry.takenCount += 1;
        takenEntry.interviewedAsamSet.add(getReferralFamilyKey(r, memberToAsamMap));
        const waitMins = getReferralWaitingStatMinutes(r, today);
        if (waitMins !== null) {
          takenEntry.waitingTotalMinutes += waitMins;
          takenEntry.waitingSampleCount += 1;
        }
        if (r.durum === 'Tamamlandı') {
          takenEntry.completedCount += 1;
          const durMins = getReferralDurationMinutes(r);
          if (durMins !== null) {
            takenEntry.interviewTotalMinutes += durMins;
            takenEntry.timedInterviewCount += 1;
          }
        }
      }

      if (r.olusturanId) {
        const creatorEntry = ensurePerson(r.olusturanId, r.olusturanAd);
        creatorEntry.createdCount += 1;
      }

      if (r.durum === 'Bekliyor' && r.hedefTipi === 'personel' && r.hedefPersonelId) {
        const targetEntry = ensurePerson(r.hedefPersonelId, r.hedefPersonelAd || undefined);
        targetEntry.pendingCount += 1;
      }
    });

    // Aggregate Görüşmede minutes per user for matching period
    const nowMs = Date.now();
    statusLogs.forEach((l) => {
      if (l.durum !== 'Görüşmede') return;
      if (instPeriod === 'bugun' && l.tarih !== today) return;
      if (instPeriod === 'ay' && !l.tarih.startsWith(monthPrefix)) return;
      if (instPeriod === 'yil' && !l.tarih.startsWith(selectedYear)) return;
      const mins =
        l.bitisMs === null
          ? Math.max(0, Math.round((nowMs - l.baslangicMs) / 60000))
          : l.sureDakika || 0;
      const entry = ensurePerson(l.userId, l.userAd);
      entry.gorusmeDakika += mins;
    });

    // Add Archive Summaries (preserved across DB cleanups!)
    let archivedTotal = 0;
    let archivedCompleted = 0;
    let archivedUniqueMembers = 0;
    let archivedUniqueAsams = 0;

    if (instPeriod === 'tumu') {
      archiveSummaries.forEach((arch) => {
        archivedTotal += arch.totalCount || 0;
        archivedCompleted += arch.completedCount || 0;
        archivedUniqueMembers += arch.uniqueMemberCount || 0;
        archivedUniqueAsams += arch.uniqueAsamCount || 0;

        Object.entries(arch.projectBreakdown || {}).forEach(([proj, cnt]) => {
          projectTotals[proj] = (projectTotals[proj] || 0) + (cnt || 0);
        });
        Object.entries(arch.personnelBreakdown || {}).forEach(([pId, info]) => {
          const entry = ensurePerson(pId, info.adSoyad);
          entry.archivedCount += info.count || 0;
        });
      });
    } else if (instPeriod === 'yil') {
      archiveSummaries.forEach((arch) => {
        const yBucket = arch.yearlyBreakdown?.[selectedYear];
        if (yBucket) {
          archivedTotal += yBucket.totalCount || 0;
          archivedCompleted += yBucket.completedCount || 0;
          archivedUniqueMembers += yBucket.uniqueMemberCount || 0;
          archivedUniqueAsams += yBucket.uniqueAsamCount || 0;
          Object.entries(yBucket.byProject || {}).forEach(([proj, cnt]) => {
            projectTotals[proj] = (projectTotals[proj] || 0) + (cnt || 0);
          });
        }
      });
    } else {
      archiveSummaries.forEach((arch) => {
        const matchesMonth =
          instPeriod === 'ay' &&
          (arch.startDate.startsWith(monthPrefix) || arch.endDate.startsWith(monthPrefix));
        const matchesToday =
          instPeriod === 'bugun' && arch.startDate <= today && arch.endDate >= today;
        if (matchesMonth || matchesToday) {
          archivedTotal += arch.totalCount || 0;
          archivedCompleted += arch.completedCount || 0;
          archivedUniqueMembers += arch.uniqueMemberCount || 0;
          archivedUniqueAsams += arch.uniqueAsamCount || 0;
          Object.entries(arch.projectBreakdown || {}).forEach(([proj, cnt]) => {
            projectTotals[proj] = (projectTotals[proj] || 0) + (cnt || 0);
          });
        }
      });
    }

    const totalCount = liveFiltered.length + archivedTotal;
    const completedCount = liveCompleted + archivedCompleted;
    const uniqueMemberCount = liveMembers.size + archivedUniqueMembers;
    const uniqueAsamCount = liveFamilies.size + archivedUniqueAsams;
    const interviewedFamilyCount = interviewedLiveFamilies.size + archivedUniqueAsams;

    const maxProjCount = Math.max(1, ...Object.values(projectTotals));
    const positionRows: BreakdownRow[] = Object.entries(positionCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
    const counselingRows: BreakdownRow[] = Object.entries(counselingCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
    const meetingTypeRows: BreakdownRow[] = Object.entries(meetingTypeCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
    const sourceRows: BreakdownRow[] = Object.entries(sourceCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);

    const personnelList = Object.entries(personnelTotals)
      .map(([id, v]) => ({
        id,
        adSoyad: v.adSoyad,
        proje: v.proje,
        takenCount: v.takenCount,
        createdCount: v.createdCount,
        archivedCount: v.archivedCount,
        completedCount: v.completedCount,
        pendingCount: v.pendingCount,
        interviewTotalMinutes: v.interviewTotalMinutes,
        timedInterviewCount: v.timedInterviewCount,
        gorusmeDakika: v.gorusmeDakika,
        interviewedFamilyCount: v.interviewedAsamSet.size,
        avgInterviewMinutes:
          v.timedInterviewCount > 0
            ? Math.round(v.interviewTotalMinutes / v.timedInterviewCount)
            : 0,
        avgWaitingMinutes:
          v.waitingSampleCount > 0
            ? Math.round(v.waitingTotalMinutes / v.waitingSampleCount)
            : 0,
        waitingSampleCount: v.waitingSampleCount,
      }))
      .filter(
        (p) =>
          p.takenCount > 0 ||
          p.createdCount > 0 ||
          p.pendingCount > 0 ||
          p.archivedCount > 0 ||
          p.gorusmeDakika > 0
      )
      .sort(
        (a, b) =>
          b.takenCount +
          b.createdCount +
          b.archivedCount -
          (a.takenCount + a.createdCount + a.archivedCount)
      );

    return {
      liveCount: liveFiltered.length,
      archivedTotal,
      totalCount,
      completedCount,
      livePending,
      liveCancelled,
      randevuluCount,
      randevuluCompleted,
      avgInterviewMinutes,
      timedInterviewCount: liveDurations.length,
      avgWaitingMinutes,
      waitingSampleCount: periodWaitingSamples.length,
      todayAvgWaitingMinutes,
      todayWaitingSampleCount: todayWaitingSamples.length,
      uniqueMemberCount,
      uniqueAsamCount,
      interviewedFamilyCount,
      demographics,
      projectTotals,
      maxProjCount,
      positionRows,
      counselingRows,
      meetingTypeRows,
      sourceRows,
      personnelList,
    };
  }, [
    referrals,
    memberToAsamMap,
    statusLogs,
    archiveSummaries,
    systemLists.projeler,
    sortedUsers,
    instPeriod,
    selectedYear,
    today,
    monthPrefix,
  ]);

  // Live Staff Tracking metrics (for Müdür & Süperadmin)
  const liveStaffData = useMemo(() => {
    if (!canViewInstitution) {
      return {
        rows: [],
        summary: {
          totalStaff: 0,
          onlineCount: 0,
          offlineCount: 0,
          inInterviewCount: 0,
          onBreakCount: 0,
          quotaFullCount: 0,
          totalDailyFamilies: 0,
          totalTodayFamilies: 0,
          totalTodayPeople: 0,
          totalAllFamilies: 0,
          totalAllPeople: 0,
        },
      };
    }

    const dailyFamilyCountMap = getTodayInterviewCountMap(referrals, siraGItems, today);

    // Index logs for today + open current status logs + current month logs (for Off Day & Leave)
    const openLogByUser: Record<string, StatusLog> = {};
    const monthLogsByUser: Record<string, StatusLog[]> = {};
    const todayLogAggByUser: Record<
      string,
      { breakMinutes: number; interviewMinutes: number; totalMinutes: number }
    > = {};

    statusLogs.forEach((l) => {
      if (l.bitisMs === null) {
        const prevOpen = openLogByUser[l.userId];
        if (!prevOpen || l.baslangicMs > prevOpen.baslangicMs) {
          openLogByUser[l.userId] = l;
        }
      }
      if (l.tarih.startsWith(monthPrefix)) {
        if (!monthLogsByUser[l.userId]) monthLogsByUser[l.userId] = [];
        monthLogsByUser[l.userId].push(l);
      }
      if (l.tarih === today) {
        if (!todayLogAggByUser[l.userId]) {
          todayLogAggByUser[l.userId] = {
            breakMinutes: 0,
            interviewMinutes: 0,
            totalMinutes: 0,
          };
        }
        const mins =
          l.bitisMs === null
            ? Math.max(0, Math.round((liveNowMs - l.baslangicMs) / 60000))
            : l.sureDakika || 0;
        if (!isOffDayStatus(l.durum) && !isLeaveStatus(l.durum)) {
          todayLogAggByUser[l.userId].totalMinutes += mins;
        }
        if (l.durum === 'Molada') {
          todayLogAggByUser[l.userId].breakMinutes += mins;
        } else if (l.durum === 'Görüşmede') {
          todayLogAggByUser[l.userId].interviewMinutes += mins;
        }
      }
    });

    // Index referrals for family/people counts & active interview info
    const activeInterviewByUser: Record<string, Referral> = {};
    const peopleStatsByUser: Record<
      string,
      {
        todayCompleted: number;
        todayPeopleCount: number;
        todayFamilySet: Set<string>;
        totalPeopleCount: number;
        totalFamilySet: Set<string>;
      }
    > = {};

    const ensurePeopleBucket = (uid: string) => {
      if (!peopleStatsByUser[uid]) {
        peopleStatsByUser[uid] = {
          todayCompleted: 0,
          todayPeopleCount: 0,
          todayFamilySet: new Set<string>(),
          totalPeopleCount: 0,
          totalFamilySet: new Set<string>(),
        };
      }
      return peopleStatsByUser[uid];
    };

    referrals.forEach((r) => {
      if (r.durum === 'Görüşmede' && r.gorusenId) {
        activeInterviewByUser[r.gorusenId] = r;
      }
      if (!r.gorusenId || r.durum === 'İptal Edildi') return;
      const bucket = ensurePeopleBucket(r.gorusenId);

      const refPeopleSum = getReferralPeopleCount(r);
      const familyKey = getReferralFamilyKey(r, memberToAsamMap);

      bucket.totalPeopleCount += refPeopleSum;
      bucket.totalFamilySet.add(familyKey);

      if (r.olusturmaTarihi === today) {
        if (r.durum === 'Tamamlandı') {
          bucket.todayCompleted += 1;
        }
        bucket.todayPeopleCount += refPeopleSum;
        bucket.todayFamilySet.add(familyKey);
      }
    });

    const activeUsers = sortedUsers.filter((u) => u.aktif);

    const rows = activeUsers.map((u) => {
      const online = isUserOnline(u, liveNowMs);
      const lastSeenText = formatLastSeenRelative(u.lastSeenMs, u.isOnline, liveNowMs);
      const dailyInterviewCount = dailyFamilyCountMap[u.uid] || 0;
      const quotaReached = dailyInterviewCount >= DAILY_INTERVIEW_QUOTA;
      const openLog = openLogByUser[u.uid];
      const currentStatusMinutes = openLog
        ? Math.max(0, Math.round((liveNowMs - openLog.baslangicMs) / 60000))
        : 0;
      const logAgg = todayLogAggByUser[u.uid] || {
        breakMinutes: 0,
        interviewMinutes: 0,
        totalMinutes: 0,
      };
      const monthLogs = monthLogsByUser[u.uid] || [];
      const monthOffAndLeave = computeOffDayAndLeaveMetrics(
        monthLogs,
        u.anlikDurum,
        today,
        liveNowMs,
        true
      );
      const todayOffAndLeave = computeOffDayAndLeaveMetrics(
        monthLogs.filter((l) => l.tarih === today),
        u.anlikDurum,
        today,
        liveNowMs,
        true
      );
      const pStats = peopleStatsByUser[u.uid];
      const todayPeopleCount = pStats ? pStats.todayPeopleCount : 0;
      const todayFamilyCount = pStats ? pStats.todayFamilySet.size : 0;
      const totalPeopleCount = pStats ? pStats.totalPeopleCount : 0;
      const totalFamilyCount = pStats ? pStats.totalFamilySet.size : 0;
      const completedTodayCount = pStats ? pStats.todayCompleted : 0;
      const activeInterview = activeInterviewByUser[u.uid] || null;

      return {
        user: u,
        online,
        lastSeenText,
        dailyInterviewCount,
        quotaReached,
        completedTodayCount,
        activeInterview,
        currentStatusMinutes,
        breakMinutesToday: logAgg.breakMinutes,
        interviewMinutesToday: logAgg.interviewMinutes,
        totalSystemMinutesToday: logAgg.totalMinutes,
        monthOffDayDays: monthOffAndLeave.offDayDays,
        monthFullLeaveDays: monthOffAndLeave.fullLeaveDays,
        monthHalfLeaveDays: monthOffAndLeave.halfLeaveDays,
        monthTotalLeaveDays: monthOffAndLeave.totalLeaveDays,
        todayLeaveDays: todayOffAndLeave.totalLeaveDays,
        todayPeopleCount,
        todayFamilyCount,
        totalPeopleCount,
        totalFamilyCount,
      };
    });

    const summary = {
      totalStaff: rows.length,
      onlineCount: rows.filter((r) => r.online).length,
      offlineCount: rows.filter((r) => !r.online).length,
      inInterviewCount: rows.filter((r) => r.user.anlikDurum === 'Görüşmede').length,
      onBreakCount: rows.filter((r) => r.user.anlikDurum === 'Molada').length,
      quotaFullCount: rows.filter((r) => r.quotaReached).length,
      totalDailyFamilies: rows.reduce((sum, r) => sum + r.dailyInterviewCount, 0),
      totalTodayFamilies: rows.reduce((sum, r) => sum + r.todayFamilyCount, 0),
      totalTodayPeople: rows.reduce((sum, r) => sum + r.todayPeopleCount, 0),
      totalAllFamilies: rows.reduce((sum, r) => sum + r.totalFamilyCount, 0),
      totalAllPeople: rows.reduce((sum, r) => sum + r.totalPeopleCount, 0),
    };

    return { rows, summary };
  }, [
    canViewInstitution,
    sortedUsers,
    referrals,
    memberToAsamMap,
    siraGItems,
    statusLogs,
    today,
    monthPrefix,
    liveNowMs,
  ]);

  const filteredLiveRows = useMemo(() => {
    const q = liveSearch.trim().toLocaleLowerCase('tr');
    const filtered = liveStaffData.rows.filter((row) => {
      if (liveProjectFilter !== 'Tümü' && row.user.proje !== liveProjectFilter) {
        return false;
      }
      if (liveStatusFilter === 'online' && !row.online) return false;
      if (liveStatusFilter === 'offline' && row.online) return false;
      if (liveStatusFilter === 'Görüşmede' && row.user.anlikDurum !== 'Görüşmede') return false;
      if (liveStatusFilter === 'Molada' && row.user.anlikDurum !== 'Molada') return false;
      if (liveStatusFilter === 'Müsait' && row.user.anlikDurum !== 'Müsait') return false;
      if (liveStatusFilter === 'quota_full' && !row.quotaReached) return false;

      if (q) {
        const hay = `${row.user.adSoyad} ${row.user.proje} ${row.user.pozisyon} ${row.user.anlikDurum}`.toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (liveSortBy === 'online') {
        if (a.online !== b.online) return a.online ? -1 : 1;
        if (a.dailyInterviewCount !== b.dailyInterviewCount) {
          return b.dailyInterviewCount - a.dailyInterviewCount;
        }
        return a.user.adSoyad.localeCompare(b.user.adSoyad, 'tr');
      }
      if (liveSortBy === 'interviews') {
        if (a.dailyInterviewCount !== b.dailyInterviewCount) {
          return b.dailyInterviewCount - a.dailyInterviewCount;
        }
        return b.todayPeopleCount - a.todayPeopleCount;
      }
      if (liveSortBy === 'break') {
        if (a.breakMinutesToday !== b.breakMinutesToday) {
          return b.breakMinutesToday - a.breakMinutesToday;
        }
        return b.interviewMinutesToday - a.interviewMinutesToday;
      }
      return a.user.adSoyad.localeCompare(b.user.adSoyad, 'tr');
    });
  }, [liveStaffData.rows, liveSearch, liveStatusFilter, liveProjectFilter, liveSortBy]);

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            {canViewInstitution ? 'Performans ve Kurum İstatistikleri' : 'Kişisel İstatistiklerim'}
          </h1>
          <p className="mt-0.5 text-[11px] sm:text-sm text-slate-500">
            {canViewInstitution
              ? 'Canlı personel takibi, alınan/yönlendirilen danışanlar, görüşme ve mola süreleri ile kurum verileri.'
              : 'Kendi aldığınız görüşmeler, yönlendirdiğiniz danışanlar, görüşme yapılan aile sayıları ve demografik dağılımınız.'}
          </p>
        </div>

        {canViewInstitution && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 self-start">
            <button
              type="button"
              onClick={() => setScopeTab('live_staff')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                scopeTab === 'live_staff'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              Canlı Personel Takip
            </button>
            <button
              type="button"
              onClick={() => setScopeTab('institution')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                scopeTab === 'institution' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              Kurum Geneli
            </button>
            <button
              type="button"
              onClick={() => setScopeTab('personal')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                scopeTab === 'personal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Bireysel / Kişi Bazlı
            </button>
          </div>
        )}
      </div>

      {canViewInstitution && scopeTab === 'live_staff' ? (
        <div className="space-y-3 sm:space-y-4">
          {/* Live KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-medium text-slate-500">
                <span>Aktif Personel</span>
                <Users className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {liveStaffData.summary.totalStaff}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                Toplam aktif hesap
              </div>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-emerald-800">
                <span>Sistemde Online</span>
                <Wifi className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-emerald-900 tabular-nums">
                {liveStaffData.summary.onlineCount}
                <span className="ml-1.5 text-xs font-semibold text-slate-500">
                  / {liveStaffData.summary.offlineCount} offline
                </span>
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-emerald-800/80">
                Anlık aktif tarayıcı oturumu
              </div>
            </div>

            <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-blue-800">
                <span>Görüşmede / Molada</span>
                <Activity className="h-3.5 w-3.5 text-blue-700" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                <span className="text-blue-700">{liveStaffData.summary.inInterviewCount}</span>
                <span className="mx-1 text-slate-400 font-normal">·</span>
                <span className="text-amber-700">{liveStaffData.summary.onBreakCount}</span>
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-600 tabular-nums">
                Görüşmede / Molada personel
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-amber-800">
                <span>Bugün Aile &amp; Kota</span>
                <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {liveStaffData.summary.totalDailyFamilies} Aile
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-amber-900/80 tabular-nums">
                Kota dolan ({DAILY_INTERVIEW_QUOTA}+ Aile):{' '}
                <strong>{liveStaffData.summary.quotaFullCount}</strong> personel
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-slate-700">
                <span>Aile / Toplam Kişi</span>
                <Users className="h-3.5 w-3.5 text-blue-700" />
              </div>
              <div className="mt-1 text-lg sm:text-xl font-bold text-blue-700 tabular-nums">
                {liveStaffData.summary.totalTodayFamilies} Aile{' '}
                <span className="text-sm font-semibold text-slate-700">
                  ({liveStaffData.summary.totalTodayPeople} Kişi)
                </span>
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                Genel: {liveStaffData.summary.totalAllFamilies} Aile ({liveStaffData.summary.totalAllPeople} Kişi)
              </div>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 space-y-2.5">
            <div className="flex flex-col lg:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={liveSearch}
                  onChange={(e) => setLiveSearch(e.target.value)}
                  placeholder="Personel adı, proje, pozisyon veya durum ara..."
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2">
                <select
                  aria-label="Proje Filtresi"
                  value={liveProjectFilter}
                  onChange={(e) => setLiveProjectFilter(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
                >
                  <option value="Tümü">Tüm Projeler</option>
                  {systemLists.projeler.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Sıralama"
                  value={liveSortBy}
                  onChange={(e) =>
                    setLiveSortBy(e.target.value as 'online' | 'interviews' | 'break' | 'name')
                  }
                  className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
                >
                  <option value="online">Sırala: Online &amp; Görüşme</option>
                  <option value="interviews">Sırala: Günlük Görüşme</option>
                  <option value="break">Sırala: Mola Süresi</option>
                  <option value="name">Sırala: İsim (A-Z)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', label: `Tümü (${liveStaffData.summary.totalStaff})` },
                  { id: 'online', label: `Online (${liveStaffData.summary.onlineCount})` },
                  { id: 'offline', label: `Offline (${liveStaffData.summary.offlineCount})` },
                  {
                    id: 'Görüşmede',
                    label: `Görüşmede (${liveStaffData.summary.inInterviewCount})`,
                  },
                  { id: 'Molada', label: `Molada (${liveStaffData.summary.onBreakCount})` },
                  {
                    id: 'Müsait',
                    label: `Müsait (${
                      liveStaffData.rows.filter((r) => r.user.anlikDurum === 'Müsait').length
                    })`,
                  },
                  {
                    id: 'quota_full',
                    label: `Kota Dolu ${DAILY_INTERVIEW_QUOTA}+ (${liveStaffData.summary.quotaFullCount})`,
                  },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setLiveStatusFilter(pill.id)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    liveStatusFilter === pill.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLiveRows.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-slate-800">
                Seçili kriterlere uygun personel kaydı bulunamadı
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Arama veya durum filtrelerini temizleyerek tüm personeli görüntüleyebilirsiniz.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Scannable Live Table */}
              <div className="hidden md:block overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-3 pl-4 pr-3">Personel</th>
                        <th className="py-3 px-3">Sistem Durumu</th>
                        <th className="py-3 px-3">Anlık Durum &amp; Süre</th>
                        <th className="py-3 px-3">Günlük Aile / Kota</th>
                        <th className="py-3 px-3">Aile / Kişi Sayısı</th>
                        <th className="py-3 px-3">Molada / Görüşmede</th>
                        <th className="py-3 pl-3 pr-4 text-right">Detay</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredLiveRows.map((row) => {
                        const st = getStatusStyle(row.user.anlikDurum);
                        const quotaPct = Math.min(
                          100,
                          Math.round((row.dailyInterviewCount / DAILY_INTERVIEW_QUOTA) * 100)
                        );
                        const isOffDayNow = isOffDayStatus(row.user.anlikDurum);
                        const isLeaveNow = isLeaveStatus(row.user.anlikDurum);
                        const activeLeaveLabel = isHalfDayLeaveStatus(row.user.anlikDurum)
                          ? 'Yarım Gün (0,5 gün)'
                          : row.todayLeaveDays >= 1
                          ? 'Tam Gün (1 gün)'
                          : 'Yarım Gün (0,5 gün)';

                        return (
                          <tr
                            key={row.user.uid}
                            onClick={() => {
                              setSelectedUserId(row.user.uid);
                              setScopeTab('personal');
                            }}
                            className={`transition-colors hover:bg-slate-50/90 cursor-pointer ${
                              row.quotaReached ? 'bg-amber-50/25' : ''
                            }`}
                          >
                            <td className="py-3 pl-4 pr-3">
                              <div className="flex items-center gap-2.5">
                                <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-xs font-bold text-slate-700 shrink-0">
                                  {row.user.adSoyad
                                    .split(' ')
                                    .slice(0, 2)
                                    .map((p) => p[0] || '')
                                    .join('')
                                    .toUpperCase()}
                                  <span
                                    className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${
                                      row.online ? 'bg-emerald-500' : 'bg-slate-300'
                                    }`}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 truncate">
                                    {row.user.adSoyad}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {row.user.proje} · {row.user.pozisyon}
                                  </div>
                                  {row.activeInterview && (
                                    <div className="mt-0.5 font-mono text-[10px] font-semibold text-rose-700 truncate">
                                      Aktif:{' '}
                                      {row.activeInterview.memberId ||
                                        row.activeInterview.asamNo ||
                                        'Danışan'}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-bold">
                                {row.online ? (
                                  <span className="inline-flex items-center gap-1.5 text-emerald-700">
                                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                                    Online
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                                    <WifiOff className="h-3 w-3 text-slate-400" />
                                    Offline
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-[10px] text-slate-500 tabular-nums">
                                {row.lastSeenText}
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${st.bg} ${st.text} ${st.border}`}
                              >
                                <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                                {row.user.anlikDurum}
                              </span>
                              <div className="mt-1 text-[10px] font-medium text-slate-500 tabular-nums">
                                {isOffDayNow ? (
                                  <strong className="text-violet-700">Bugün: 1 gün (Off Day)</strong>
                                ) : isLeaveNow ? (
                                  <strong className="text-rose-700">{activeLeaveLabel}</strong>
                                ) : (
                                  <>
                                    Bu durumda:{' '}
                                    <strong className="text-slate-700">
                                      {formatDuration(row.currentStatusMinutes)}
                                    </strong>
                                  </>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-3 min-w-[165px]">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`font-mono text-sm font-bold tabular-nums ${
                                    row.quotaReached ? 'text-amber-800' : 'text-slate-900'
                                  }`}
                                >
                                  {row.dailyInterviewCount} / {DAILY_INTERVIEW_QUOTA}{' '}
                                  <span className="text-xs font-semibold">Aile</span>
                                </span>
                                {row.quotaReached ? (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                    Kota Dolu
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-medium tabular-nums">
                                    <CheckCircle2 className="h-3 w-3" />
                                    {row.completedTodayCount} tamamlandı
                                  </span>
                                )}
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    row.quotaReached ? 'bg-amber-500' : 'bg-blue-700'
                                  }`}
                                  style={{ width: `${quotaPct}%` }}
                                />
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                              <div className="font-bold text-slate-900">
                                {row.todayFamilyCount} Aile{' '}
                                <span className="font-semibold text-blue-700">
                                  ({row.todayPeopleCount} Kişi)
                                </span>
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                Genel toplam: {row.totalFamilyCount} Aile ({row.totalPeopleCount} Kişi)
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                  <Coffee className="h-3 w-3" />
                                  {formatDuration(row.breakMinutesToday)}
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                                  <Timer className="h-3 w-3" />
                                  {formatDuration(row.interviewMinutesToday)}
                                </span>
                              </div>
                              <div className="mt-1 text-[10px] text-slate-500">
                                Bugün sistemde: {formatDuration(row.totalSystemMinutesToday)}
                              </div>
                            </td>

                            <td className="py-3 pl-3 pr-4 text-right">
                              <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">
                                İncele
                                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Live Staff Cards */}
              <div className="grid grid-cols-1 gap-2.5 md:hidden">
                {filteredLiveRows.map((row) => {
                  const st = getStatusStyle(row.user.anlikDurum);
                  const isOffDayNow = isOffDayStatus(row.user.anlikDurum);
                  const isLeaveNow = isLeaveStatus(row.user.anlikDurum);
                  return (
                    <button
                      key={row.user.uid}
                      type="button"
                      onClick={() => {
                        setSelectedUserId(row.user.uid);
                        setScopeTab('personal');
                      }}
                      className={`w-full text-left rounded-2xl border p-3.5 space-y-2.5 transition-colors cursor-pointer ${
                        row.quotaReached
                          ? 'border-amber-200 bg-amber-50/30'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                                row.online ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                            />
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {row.user.adSoyad}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {row.user.proje} · {row.user.pozisyon} ·{' '}
                            <span className={row.online ? 'text-emerald-700 font-semibold' : ''}>
                              {row.online ? 'Online' : `Offline (${row.lastSeenText})`}
                            </span>
                          </div>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${st.bg} ${st.text} ${st.border}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
                          {row.user.anlikDurum}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                        <div className="rounded-xl bg-slate-50 border border-slate-100 p-2">
                          <div className="text-[10px] font-medium text-slate-500">
                            Günlük Aile / Kota
                          </div>
                          <div className="mt-0.5 font-mono font-bold text-slate-900">
                            {row.dailyInterviewCount} / {DAILY_INTERVIEW_QUOTA} Aile
                            {row.quotaReached && (
                              <span className="ml-1.5 text-[10px] font-bold text-amber-800">
                                Kota Dolu
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="rounded-xl bg-slate-50 border border-slate-100 p-2">
                          <div className="text-[10px] font-medium text-slate-500">
                            Aile / Kişi Sayısı
                          </div>
                          <div className="mt-0.5 font-bold text-slate-900">
                            {row.todayFamilyCount} Aile ({row.todayPeopleCount} Kişi)
                          </div>
                        </div>

                        <div className="rounded-xl bg-amber-50/70 border border-amber-100 p-2">
                          <div className="text-[10px] font-medium text-amber-800">
                            Molada Geçen
                          </div>
                          <div className="mt-0.5 font-bold text-amber-950">
                            {formatDuration(row.breakMinutesToday)}
                          </div>
                        </div>

                        <div className="rounded-xl bg-rose-50/70 border border-rose-100 p-2">
                          <div className="text-[10px] font-medium text-rose-800">
                            Görüşmede Geçen
                          </div>
                          <div className="mt-0.5 font-bold text-rose-950">
                            {formatDuration(row.interviewMinutesToday)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-0.5 tabular-nums">
                        <span>
                          {isOffDayNow
                            ? 'Off Day: 1 gün'
                            : isLeaveNow
                            ? `İzin: ${formatDayCount(row.todayLeaveDays)}`
                            : `Mevcut durum: ${formatDuration(row.currentStatusMinutes)}`}
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : !canViewInstitution || scopeTab === 'personal' ? (
        <div className="space-y-3 sm:space-y-4">
          {/* Staff Selector for SuperAdmin & Mudur */}
          {canViewInstitution && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Kişi Bazlı İstatistik İncelemesi
                </div>
                <div className="text-[11px] text-slate-500">
                  Süperadmin ve Müdür yetkisiyle tüm personellerin bireysel verilerini inceleyebilirsiniz.
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={effectiveUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="min-h-[38px] sm:min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  {sortedUsers.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.adSoyad} ({u.proje} · {u.pozisyon})
                      {u.uid === currentUser.uid ? ' — Siz' : ''}
                    </option>
                  ))}
                </select>
                {effectiveUserId !== currentUser.uid && (
                  <button
                    type="button"
                    onClick={() => setSelectedUserId(currentUser.uid)}
                    className="min-h-[38px] sm:min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Kendi Verilerim
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Personal Period Filter Bar (Available for User, Admin, Mudur, SuperAdmin) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  { id: 'bugun', label: 'Bugün' },
                  { id: 'ay', label: 'Bu Ay' },
                  { id: 'yil', label: 'Yıllık' },
                  { id: 'tumu', label: 'Tüm Zamanlar' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPersonalPeriod(p.id)}
                  className={`min-h-[34px] sm:min-h-[36px] rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    personalPeriod === p.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {personalPeriod === 'yil' && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr} Yılı
                  </option>
                ))}
              </select>
            )}

            <div className="text-[11px] font-medium text-slate-500 tabular-nums">
              {inspectedUser.adSoyad} · {inspectedUser.proje} · {inspectedUser.pozisyon}
            </div>
          </div>

          {/* Personal KPI Strip (All roles: User, Admin, Mudur, SuperAdmin) */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-semibold text-emerald-800">Aldığım Görüşme</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {personalStats.takenCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-emerald-800/80 tabular-nums">
                Tamamlanan: {personalStats.completedCount} · Randevulu: {personalStats.randevuluTakenCount}
              </div>
            </div>

            <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-semibold text-blue-800">Açtığım / Yönlendirdiğim</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {personalStats.createdCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-blue-800/80 tabular-nums">
                Bugün: {personalStats.todayCreatedCount} · Bana bekleyen: {personalStats.waitingDirectCount}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-medium text-slate-500">
                <span>Ort. Görüşme Süresi</span>
                <Timer className="h-3.5 w-3.5 text-blue-700" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-blue-700 tabular-nums">
                {personalStats.timedInterviewCount > 0
                  ? formatDuration(personalStats.avgInterviewMinutes)
                  : '—'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                {personalStats.timedInterviewCount} süreli görüşme
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-amber-800">
                <span>Ort. Bekleme Süresi</span>
                <Clock className="h-3.5 w-3.5 text-amber-700" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-amber-900 tabular-nums">
                {personalStats.waitingSampleCount > 0
                  ? formatDuration(personalStats.avgWaitingMinutes)
                  : '—'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-amber-800/80 tabular-nums">
                {personalStats.waitingSampleCount} görüşme
                {personalStats.createdWaitingSampleCount > 0
                  ? ` · Yön: ${formatDuration(personalStats.avgCreatedWaitingMinutes)}`
                  : ''}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-semibold text-slate-700">
                Görüşme Yapılan Aile
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {personalStats.interviewedFamilyCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                ASAM No / Member ID (İlgili: {personalStats.uniqueAsamCount})
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">Tekil Danışan (Member ID)</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {personalStats.uniqueMemberCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                Farklı birey · İptal: {personalStats.cancelledCount}
              </div>
            </div>
          </div>

          {/* Personal Demographic Breakdown */}
          <DemographicCard
            title={`${inspectedUser.adSoyad} — Görüşülen Kişi ve Demografik Dağılım`}
            summary={personalStats.demographics}
            completedCount={personalStats.completedCount}
          />

          {/* Useful Breakdowns for All Roles (User, Admin, Mudur, SuperAdmin) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
            <RankedBreakdownCard
              title="En Çok Yönlendirdiğim Pozisyonlar"
              subtitle="Oluşturduğunuz yönlendirmelerin hedef birim / pozisyon dağılımı"
              icon={<Briefcase className="h-4 w-4 text-blue-700" />}
              rows={personalStats.referredPositionRows}
              emptyText="Seçili dönemde oluşturulmuş yönlendirme kaydı bulunmuyor."
              barColorClass="bg-blue-700"
              highlightTopLabel="En Çok"
            />

            <RankedBreakdownCard
              title="Proje Bazlı İşlem ve Yönlendirme Dağılımı"
              subtitle="Aldığınız görüşmeler ve yaptığınız yönlendirmelerin proje dağılımı"
              icon={<Layers className="h-4 w-4 text-emerald-600" />}
              rows={personalStats.projectRows}
              emptyText="Seçili dönemde proje işlem kaydı bulunmuyor."
              barColorClass="bg-emerald-600"
              highlightTopLabel="En Yoğun"
            />

            <RankedBreakdownCard
              title="Danışmanlık Türü Dağılımı"
              subtitle="Aldığınız ve yönlendirdiğiniz vakaların danışmanlık kategorileri"
              icon={<MessageSquare className="h-4 w-4 text-indigo-600" />}
              rows={personalStats.counselingRows}
              emptyText="Seçili dönemde danışmanlık türü kaydı bulunmuyor."
              barColorClass="bg-indigo-600"
              highlightTopLabel="Öne Çıkan"
            />

            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-amber-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Görüşme Şekli ve Yönlendirme Kaynağı
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Yüz yüze / telefon dağılımı ve vakaların geliş kanalı
                  </p>
                </div>
              </div>

              {personalStats.meetingTypeRows.length === 0 &&
              personalStats.sourceRows.length === 0 ? (
                <p className="text-xs text-slate-500 py-5 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70">
                  Seçili dönemde görüşme kanalı kaydı bulunmuyor.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Görüşme Türü
                    </div>
                    {personalStats.meetingTypeRows.map((item) => {
                      const total = personalStats.meetingTypeRows.reduce((s, x) => s + x.count, 0);
                      const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
                      return (
                        <div
                          key={item.label}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">{item.label}</span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums">
                              {item.count} (%{pct})
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Nereden Yönlendirildi
                    </div>
                    {personalStats.sourceRows.map((item) => {
                      const total = personalStats.sourceRows.reduce((s, x) => s + x.count, 0);
                      const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
                      return (
                        <div
                          key={item.label}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">{item.label}</span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums">
                              {item.count} (%{pct})
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Staff Monitoring Durations — visible ONLY to Mudur & SuperAdmin */}
          {canViewInstitution && (
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 mb-3 sm:mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-blue-700" />
                    <h2 className="text-sm font-bold text-slate-900">
                      {inspectedUser.adSoyad} — Durum Bazlı Çalışma ve Mola Süreleri
                    </h2>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 tabular-nums">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">
                      Sistemde Aktif: {formatDuration(personalStats.totalSystemMinutes)}
                    </span>
                    <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-semibold text-amber-800">
                      Mola Toplamı: {formatDuration(personalStats.totalBreakMinutes)}
                    </span>
                    <span className="rounded-md bg-violet-50 border border-violet-200 px-2 py-0.5 font-semibold text-violet-800">
                      Off Day: {personalStats.leaveAndOffDay.offDayDays} gün
                    </span>
                    <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 font-semibold text-rose-800">
                      İzin: {formatDayCount(personalStats.leaveAndOffDay.totalLeaveDays)} (
                      {personalStats.leaveAndOffDay.fullLeaveDays} Tam ·{' '}
                      {personalStats.leaveAndOffDay.halfLeaveDays} Yarım)
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
                  {(
                    [
                      { id: 'gunluk', label: 'Günlük' },
                      { id: 'haftalik', label: 'Haftalık' },
                      { id: 'aylik', label: 'Aylık' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setDurationPeriod(p.id)}
                      className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                        durationPeriod === p.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
                {personalStats.statusKeys.map((statusKey) => {
                  const st = getStatusStyle(statusKey);
                  const isOffDay = isOffDayStatus(statusKey);
                  const isHalfLeave = isHalfDayLeaveStatus(statusKey);
                  const isLeave = isLeaveStatus(statusKey);
                  let displayValue = formatDuration(personalStats.durations[statusKey] || 0);
                  let subLabel: string | null = null;

                  if (isOffDay) {
                    displayValue = `${personalStats.leaveAndOffDay.offDayDays} gün`;
                    subLabel = 'Gün bazlı hesaplanır';
                  } else if (isHalfLeave) {
                    displayValue = formatDayCount(
                      personalStats.leaveAndOffDay.halfLeaveDays * 0.5
                    );
                    subLabel = `${personalStats.leaveAndOffDay.halfLeaveDays} Yarım gün`;
                  } else if (isLeave) {
                    const isExplicitFull = statusKey.toLocaleLowerCase('tr').includes('tam');
                    if (isExplicitFull) {
                      displayValue = `${personalStats.leaveAndOffDay.fullLeaveDays} gün`;
                      subLabel = `${personalStats.leaveAndOffDay.fullLeaveDays} Tam gün`;
                    } else {
                      displayValue = formatDayCount(personalStats.leaveAndOffDay.totalLeaveDays);
                      subLabel = `${personalStats.leaveAndOffDay.fullLeaveDays} Tam · ${personalStats.leaveAndOffDay.halfLeaveDays} Yarım`;
                    }
                  }

                  return (
                    <div
                      key={statusKey}
                      className={`rounded-xl border p-3 sm:p-3.5 ${st.bg} ${st.text} ${st.border}`}
                    >
                      <div className="text-xs font-semibold">{statusKey}</div>
                      <div className="mt-1 text-lg sm:text-xl font-bold tabular-nums">
                        {displayValue}
                      </div>
                      {subLabel && (
                        <div className="mt-0.5 text-[10px] opacity-80 tabular-nums">
                          {subLabel}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 sm:space-y-4">
          {/* Period Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  { id: 'bugun', label: 'Bugün' },
                  { id: 'ay', label: 'Bu Ay' },
                  { id: 'yil', label: 'Yıllık' },
                  { id: 'tumu', label: 'Tüm Zamanlar' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setInstPeriod(p.id)}
                  className={`min-h-[34px] sm:min-h-[36px] rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    instPeriod === p.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {instPeriod === 'yil' && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr} Yılı
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-1.5 text-xs text-slate-600 tabular-nums">
              <Archive className="h-3.5 w-3.5 text-emerald-600" />
              <span>
                Canlı: <strong>{institutionStats.liveCount}</strong> + Arşiv:{' '}
                <strong>{institutionStats.archivedTotal}</strong>
              </span>
            </div>
          </div>

          {/* Institutional KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">Toplam Kayıt</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {institutionStats.totalCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                Randevulu: {institutionStats.randevuluCount} · Bekleyen: {institutionStats.livePending} · İptal: {institutionStats.liveCancelled}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">Tamamlanan Görüşme</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums">
                {institutionStats.completedCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                %{institutionStats.totalCount > 0
                  ? Math.round((institutionStats.completedCount / institutionStats.totalCount) * 100)
                  : 0}{' '}
                · Randevulu: {institutionStats.randevuluCompleted}
              </div>
            </div>
            <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-blue-800">
                <span>Ort. Görüşme Süresi</span>
                <Timer className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-blue-900 tabular-nums">
                {institutionStats.timedInterviewCount > 0
                  ? formatDuration(institutionStats.avgInterviewMinutes)
                  : '—'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-blue-800/80 tabular-nums">
                {institutionStats.timedInterviewCount} tamamlanan kayıt
              </div>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3 sm:p-4">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-semibold text-amber-800">
                <span>Ort. Bekleme Süresi</span>
                <Clock className="h-3.5 w-3.5 text-amber-700" />
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-amber-900 tabular-nums">
                {institutionStats.waitingSampleCount > 0
                  ? formatDuration(institutionStats.avgWaitingMinutes)
                  : '—'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-amber-900/80 tabular-nums">
                Bugün ort:{' '}
                <strong>
                  {institutionStats.todayWaitingSampleCount > 0
                    ? formatDuration(institutionStats.todayAvgWaitingMinutes)
                    : '—'}
                </strong>{' '}
                ({institutionStats.waitingSampleCount} kayıt)
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-semibold text-slate-700">
                Görüşme Yapılan Aile
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-blue-700 tabular-nums">
                {institutionStats.interviewedFamilyCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500 tabular-nums">
                ASAM No / Member ID (Açılan: {institutionStats.uniqueAsamCount})
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <div className="text-[11px] sm:text-xs font-medium text-slate-500">Tekil Kişi (Member ID)</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {institutionStats.uniqueMemberCount}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] text-slate-500">Korunan kümülatif danışan</div>
            </div>
          </div>

          {/* Institutional Demographic Breakdown */}
          <DemographicCard
            title="Kurum Geneli — Görüşülen Kişi ve Demografik Dağılım"
            summary={institutionStats.demographics}
            completedCount={institutionStats.completedCount}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
            {/* Project Breakdown */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex items-center gap-2 mb-3 sm:mb-4">
                <Layers className="h-4 w-4 text-blue-700" />
                <h2 className="text-sm font-bold text-slate-900">Proje Bazlı İşlem Dağılımı</h2>
              </div>
              <div className="space-y-3">
                {Object.entries(institutionStats.projectTotals)
                  .sort(([, a], [, b]) => b - a)
                  .map(([proj, count]) => {
                    const pct = Math.round((count / institutionStats.maxProjCount) * 100);
                    return (
                      <div key={proj}>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-800">{proj}</span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {count}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-blue-700 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Personnel Performance Table */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-3 sm:mb-4">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-emerald-600" />
                  <h2 className="text-sm font-bold text-slate-900">Personel Bazlı İşlem Hacmi</h2>
                </div>
                <span className="text-[11px] text-slate-400">Detay için kişiye tıklayın</span>
              </div>
              {institutionStats.personnelList.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  Seçili dönemde personel işlem kaydı yok.
                </p>
              ) : (
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {institutionStats.personnelList.map((p) => {
                    const hasProfile = sortedUsers.some((u) => u.uid === p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!hasProfile}
                        onClick={() => {
                          if (!hasProfile) return;
                          setSelectedUserId(p.id);
                          setScopeTab('personal');
                        }}
                        className="flex w-full items-center justify-between gap-2 py-2.5 px-1 text-left text-xs hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-80 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {p.adSoyad}
                            {p.proje && (
                              <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                                ({p.proje})
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums flex flex-wrap gap-x-2">
                            <span>
                              Aldığı: <strong className="text-emerald-700">{p.takenCount}</strong>
                            </span>
                            <span>
                              Yönlendirdiği: <strong className="text-blue-700">{p.createdCount}</strong>
                            </span>
                            <span>Tamamlanan: {p.completedCount}</span>
                            {p.interviewedFamilyCount > 0 && (
                              <span>Görüşülen Aile: {p.interviewedFamilyCount}</span>
                            )}
                            {p.pendingCount > 0 && <span>Bekleyen: {p.pendingCount}</span>}
                            {p.timedInterviewCount > 0 && (
                              <span>Ort. Süre: {formatDuration(p.avgInterviewMinutes)}</span>
                            )}
                            {p.waitingSampleCount > 0 && (
                              <span>Ort. Bekleme: {formatDuration(p.avgWaitingMinutes)}</span>
                            )}
                            {p.gorusmeDakika > 0 && (
                              <span>Görüşmede: {formatDuration(p.gorusmeDakika)}</span>
                            )}
                            {p.archivedCount > 0 && <span>Arşiv: {p.archivedCount}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {p.takenCount}/{p.createdCount}
                          </span>
                          {hasProfile && <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Position Breakdown */}
            <RankedBreakdownCard
              title="En Çok Yönlendirilen Pozisyonlar"
              subtitle="Kurum genelinde yönlendirmelerin hedef pozisyon ve proje havuzu dağılımı"
              icon={<Briefcase className="h-4 w-4 text-blue-700" />}
              rows={institutionStats.positionRows}
              emptyText="Seçili dönemde pozisyon yönlendirme kaydı bulunmuyor."
              barColorClass="bg-blue-700"
              highlightTopLabel="En Yoğun"
            />

            {/* Counseling & Channel Breakdown */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-indigo-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Danışmanlık Türü, Görüşme Şekli ve Kaynak
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Kurum genelindeki görüşme kategorileri ve başvuru kanalları
                  </p>
                </div>
              </div>

              {institutionStats.counselingRows.length === 0 ? (
                <p className="text-xs text-slate-500 py-5 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70">
                  Seçili dönemde kayıt bulunmuyor.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Danışmanlık Türleri
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {institutionStats.counselingRows.map((item) => {
                        const total = institutionStats.counselingRows.reduce(
                          (s, x) => s + x.count,
                          0
                        );
                        const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
                        return (
                          <div
                            key={item.label}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-semibold text-slate-800 truncate">
                              {item.label}
                            </span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                              {item.count} (%{pct})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Görüşme Türü
                      </div>
                      {institutionStats.meetingTypeRows.map((item) => (
                        <div
                          key={item.label}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 flex items-center justify-between text-xs"
                        >
                          <span className="font-medium text-slate-700">{item.label}</span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {item.count}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Nereden Yönlendirildi
                      </div>
                      {institutionStats.sourceRows.map((item) => (
                        <div
                          key={item.label}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 flex items-center justify-between text-xs"
                        >
                          <span className="font-medium text-slate-700">{item.label}</span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {item.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
