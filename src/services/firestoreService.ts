import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatTarihTR,
  getNowTimeStr,
  getTodayStr,
  sanitizeAsamNoInput,
  sanitizeMemberIdInput,
} from '../lib/dateUtils';
import { buildExcelBase64ForDrive } from '../lib/excelExport';
import {
  isImmutableSuperAdminEmail,
  ROLLER,
  type ArchiveConfig,
  type ArchiveSummary,
  type Appointment,
  type ConsentFolder,
  type ConsentFolderDurum,
  type ConsentForm,
  type DanismanlikTuru,
  type DynamicColumn,
  type DynamicEntry,
  type DynamicTable,
  type GorusmeTuru,
  type GorusulenKisi,
  type HesapDurumu,
  type NeredenYon,
  type PersonelDurumu,
  type Pozisyon,
  type Proje,
  type QuickAuthSession,
  type Referral,
  type Rol,
  type SiraGItem,
  type SystemListsConfig,
  type UserProfile,
  type YearlyStatBucket,
  type ZincirAdim,
} from '../types';

export function buildQuickEmailUid(email: string): string {
  const normalized = email.trim().toLowerCase();
  const safe = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 110);
  return `email_${safe || 'user'}`;
}

export async function findQuickEmailSession(email: string): Promise<QuickAuthSession> {
  const normalized = email.trim().toLowerCase();

  const byEmailSnap = await getDocs(
    query(collection(db, 'users'), where('email', '==', normalized), limit(1))
  );
  if (!byEmailSnap.empty) {
    const existingDoc = byEmailSnap.docs[0];
    const data = existingDoc.data() as Partial<UserProfile>;
    return {
      uid: data.uid || existingDoc.id,
      email: data.email || normalized,
      displayName: data.adSoyad,
    };
  }

  const fallbackUid = buildQuickEmailUid(normalized);
  const byIdSnap = await getDoc(doc(db, 'users', fallbackUid));
  if (byIdSnap.exists()) {
    const data = byIdSnap.data() as Partial<UserProfile>;
    return {
      uid: data.uid || byIdSnap.id,
      email: data.email || normalized,
      displayName: data.adSoyad,
    };
  }

  return {
    uid: fallbackUid,
    email: normalized,
  };
}

export async function syncImmutableSuperAdminDoc(profile: UserProfile): Promise<void> {
  if (!isImmutableSuperAdminEmail(profile.email)) return;
  const missingRole = ROLLER.some((role) => !profile.roles?.includes(role));
  if (profile.aktif && profile.hesapDurumu === 'aktif' && !missingRole) return;
  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      roles: [...ROLLER],
      aktif: true,
      hesapDurumu: 'aktif',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal; runtime enforcement still grants full access
  }
}

export async function registerUserProfile(params: {
  uid: string;
  email: string;
  adSoyad: string;
  pozisyon: Pozisyon;
  proje: Proje;
}): Promise<UserProfile> {
  const path = `users/${params.uid}`;
  try {
    // Check if this is the very first user in the system
    const existingSnap = await getDocs(query(collection(db, 'users'), limit(1)));
    const isFirstUser = existingSnap.empty;
    const isPermanentSuperAdmin = isImmutableSuperAdminEmail(params.email);
    const grantFullSuperAdmin = isFirstUser || isPermanentSuperAdmin;

    const profile: UserProfile = {
      uid: params.uid,
      email: params.email.trim(),
      adSoyad: params.adSoyad.trim(),
      pozisyon: params.pozisyon,
      proje: params.proje,
      roles: grantFullSuperAdmin ? [...ROLLER] : ['User'],
      aktif: grantFullSuperAdmin,
      hesapDurumu: grantFullSuperAdmin ? 'aktif' : 'onay_bekliyor',
      anlikDurum: 'Müsait',
    };

    await setDoc(doc(db, 'users', params.uid), {
      ...profile,
      durumGuncelleme: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (grantFullSuperAdmin) {
      await addDoc(collection(db, 'status_logs'), {
        userId: params.uid,
        userAd: profile.adSoyad,
        proje: profile.proje,
        durum: 'Müsait',
        tarih: getTodayStr(),
        baslangicMs: Date.now(),
        bitisMs: null,
        sureDakika: 0,
      });
    }

    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserAdminSettings(
  targetUid: string,
  updates: {
    pozisyon: Pozisyon;
    proje: Proje;
    roles: Rol[];
    aktif: boolean;
    hesapDurumu?: HesapDurumu;
  }
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    const targetSnap = await getDoc(doc(db, 'users', targetUid));
    const targetEmail = targetSnap.exists()
      ? (targetSnap.data() as Partial<UserProfile>).email
      : undefined;
    const isProtected = isImmutableSuperAdminEmail(targetEmail);
    const nextAktif = isProtected ? true : updates.aktif;
    const nextHesapDurumu: HesapDurumu = isProtected
      ? 'aktif'
      : updates.hesapDurumu ?? (nextAktif ? 'aktif' : 'askida');

    await updateDoc(doc(db, 'users', targetUid), {
      pozisyon: updates.pozisyon,
      proje: updates.proje,
      roles: isProtected ? [...ROLLER] : updates.roles,
      aktif: nextAktif,
      hesapDurumu: nextHesapDurumu,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function changeUserStatus(
  user: UserProfile,
  newStatus: PersonelDurumu
): Promise<void> {
  if (user.anlikDurum === newStatus) return;
  const nowMs = Date.now();
  const today = getTodayStr();
  try {
    // Close any active open status log for this user
    const openLogsSnap = await getDocs(
      query(
        collection(db, 'status_logs'),
        where('userId', '==', user.uid),
        where('bitisMs', '==', null)
      )
    );

    const batch = writeBatch(db);

    openLogsSnap.forEach((d) => {
      const data = d.data();
      const startMs = typeof data.baslangicMs === 'number' ? data.baslangicMs : nowMs;
      const diffMinutes = Math.max(1, Math.round((nowMs - startMs) / 60000));
      batch.update(d.ref, {
        bitisMs: nowMs,
        sureDakika: diffMinutes,
      });
    });

    // Open a new status log
    const newLogRef = doc(collection(db, 'status_logs'));
    batch.set(newLogRef, {
      userId: user.uid,
      userAd: user.adSoyad,
      proje: user.proje,
      durum: newStatus,
      tarih: today,
      baslangicMs: nowMs,
      bitisMs: null,
      sureDakika: 0,
    });

    // Update user profile
    batch.update(doc(db, 'users', user.uid), {
      anlikDurum: newStatus,
      durumGuncelleme: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function saveUserFcmToken(uid: string, fcmToken: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      fcmToken,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if user doc not yet approved or token update skipped
  }
}

export async function updateUserPresence(uid: string, isOnline: boolean): Promise<void> {
  if (!uid) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      lastSeenMs: Date.now(),
      isOnline,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal presence heartbeat
  }
}

export interface CreateReferralInput {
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
  siraAtamasi?: boolean;
  zincirGecmisi?: ZincirAdim[];
  consentFolder?: { id: string; ad: string } | null;
  forwardedFromReferralId?: string | null;
}

export async function createReferral(
  currentUser: UserProfile,
  input: CreateReferralInput
): Promise<string> {
  if (input.hedefTipi === 'personel' && input.hedefPersonelId === currentUser.uid) {
    throw new Error('Kendi adınıza yönlendirme açamazsınız.');
  }

  const path = 'referrals';
  const today = getTodayStr();
  const nowTime = getNowTimeStr();
  const cleanMemberId = sanitizeMemberIdInput(input.memberId);
  const cleanAsamNo = sanitizeAsamNoInput(input.asamNo);

  try {
    const hedefLabel =
      input.hedefTipi === 'personel'
        ? input.hedefPersonelAd || 'Personel'
        : `${input.hedefProje || ''} Projesi`;

    const updatedChain: ZincirAdim[] = [
      ...(input.zincirGecmisi || []).slice(-18),
      {
        fromAd: currentUser.adSoyad,
        toHedef: hedefLabel,
        tarih: today,
        saat: nowTime,
        not: input.aciklama.trim().slice(0, 240),
      },
    ];

    const refDoc = await addDoc(collection(db, 'referrals'), {
      memberId: cleanMemberId,
      asamNo: cleanAsamNo,
      hedefTipi: input.hedefTipi,
      hedefPersonelId: input.hedefTipi === 'personel' ? input.hedefPersonelId : null,
      hedefPersonelAd: input.hedefTipi === 'personel' ? input.hedefPersonelAd : null,
      hedefProje: input.hedefTipi === 'proje' ? input.hedefProje : null,
      neredenYon: input.neredenYon,
      danismanlikTuru: input.danismanlikTuru,
      gorusmeTuru: input.gorusmeTuru,
      aciklama: input.aciklama.trim().slice(0, 2000),
      durum: 'Bekliyor',
      siraAtamasi: Boolean(input.siraAtamasi),
      olusturanId: currentUser.uid,
      olusturanAd: currentUser.adSoyad,
      olusturmaTarihi: today,
      olusturmaSaati: nowTime,
      gorusenId: null,
      gorusenAd: null,
      baslangicSaati: null,
      bitisSaati: null,
      sonucNotu: null,
      iptalGerekcesi: null,
      iptalEdenId: null,
      iptalEdenAd: null,
      iptalTarihi: null,
      iptalSaati: null,
      zincirGecmisi: updatedChain,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      baslangicZamani: null,
      bitisZamani: null,
      iptalZamani: null,
    });

    // If forwarded from an existing waiting referral without taking it, close the waiting ticket
    if (input.forwardedFromReferralId) {
      await updateDoc(doc(db, 'referrals', input.forwardedFromReferralId), {
        durum: 'Tamamlandı',
        bitisSaati: nowTime,
        bitisZamani: serverTimestamp(),
        sonucNotu: `${currentUser.adSoyad} tarafından görüşme alınmadan ${hedefLabel} hedefine yönlendirildi.`,
        updatedAt: serverTimestamp(),
      });
    }

    // If an open consent folder was selected during initial intake, save to consent_forms
    if (input.consentFolder?.id && input.consentFolder?.ad) {
      await addDoc(collection(db, 'consent_forms'), {
        memberId: cleanMemberId,
        asamNo: cleanAsamNo,
        onamTarihi: today,
        klasorId: input.consentFolder.id,
        fizikselKlasor: input.consentFolder.ad,
        aciklama: 'İlk kayıt yönlendirmesi sırasında otomatik tanımlandı.',
        kaydedenId: currentUser.uid,
        kaydedenAd: currentUser.adSoyad,
        createdAt: serverTimestamp(),
      });
    }

    const idPart = cleanMemberId
      ? `Member ID: ${cleanMemberId}${cleanAsamNo ? ` (ASAM: ${cleanAsamNo})` : ''}`
      : cleanAsamNo
      ? `ASAM No: ${cleanAsamNo}`
      : 'Yeni Danışan';
    // Dispatch notification to target person or project
    await addDoc(collection(db, 'notifications'), {
      hedefTipi: input.hedefTipi,
      hedefUserId: input.hedefTipi === 'personel' ? input.hedefPersonelId : null,
      hedefProje: input.hedefTipi === 'proje' ? input.hedefProje : null,
      baslik: 'Yeni Bekleyen Yönlendirme',
      mesaj: `${currentUser.adSoyad} → ${idPart} · ${input.danismanlikTuru}`,
      tip: 'yonlendirme',
      ilgiliId: refDoc.id,
      okuyanlar: [],
      olusturanAd: currentUser.adSoyad,
      createdAt: serverTimestamp(),
    });

    return refDoc.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function startReferralInterview(
  referralId: string,
  currentUser: UserProfile
): Promise<void> {
  const path = `referrals/${referralId}`;
  const nowTime = getNowTimeStr();
  try {
    await runTransaction(db, async (tx) => {
      const refDocRef = doc(db, 'referrals', referralId);
      const snap = await tx.get(refDocRef);
      if (!snap.exists()) {
        throw new Error('Yönlendirme kaydı bulunamadı.');
      }
      const data = snap.data();
      if (data.durum !== 'Bekliyor') {
        throw new Error(
          `Bu danışan ${data.gorusenAd || 'başka bir personel'} tarafından ${data.baslangicSaati || ''} saatinde zaten alınmış veya kapatılmış.`
        );
      }

      if (data.hedefTipi === 'personel' && data.hedefPersonelId !== currentUser.uid) {
        throw new Error(
          `Bu yönlendirme sadece hedef personel (${data.hedefPersonelAd || 'atanan kişi'}) tarafından görüşmeye alınabilir.`
        );
      }

      if (data.hedefTipi === 'proje' && data.hedefProje !== currentUser.proje) {
        throw new Error(
          `Bu yönlendirme sadece ${data.hedefProje || ''} projesi personeli tarafından alınabilir.`
        );
      }

      tx.update(refDocRef, {
        durum: 'Görüşmede',
        gorusenId: currentUser.uid,
        gorusenAd: currentUser.adSoyad,
        baslangicSaati: nowTime,
        baslangicZamani: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    if (currentUser.anlikDurum !== 'Görüşmede') {
      await changeUserStatus(currentUser, 'Görüşmede');
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('zaten alınmış') ||
        err.message.includes('bulunamadı') ||
        err.message.includes('tarafından'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function completeReferralInterview(
  referralId: string,
  currentUser: UserProfile,
  sonucNotu?: string,
  gorusulenKisiler?: GorusulenKisi[]
): Promise<void> {
  const path = `referrals/${referralId}`;
  const nowTime = getNowTimeStr();
  let linkedAppointmentId: string | null = null;
  const cleanParticipants = (gorusulenKisiler || [])
    .filter((p) => p.sayi > 0)
    .map((p) => ({
      yasGrubu: p.yasGrubu,
      cinsiyet: p.cinsiyet,
      uyruk: p.uyruk.trim() || 'Diğer',
      sayi: Math.max(1, Math.round(p.sayi)),
    }));

  try {
    await runTransaction(db, async (tx) => {
      const refDocRef = doc(db, 'referrals', referralId);
      const snap = await tx.get(refDocRef);
      if (!snap.exists()) {
        throw new Error('Yönlendirme kaydı bulunamadı.');
      }
      const data = snap.data();
      if (data.gorusenId !== currentUser.uid) {
        throw new Error('Görüşmeyi sadece başlatan personel tamamlayabilir.');
      }
      linkedAppointmentId = typeof data.appointmentId === 'string' ? data.appointmentId : null;
      tx.update(refDocRef, {
        durum: 'Tamamlandı',
        bitisSaati: nowTime,
        bitisZamani: serverTimestamp(),
        sonucNotu: sonucNotu ? sonucNotu.trim().slice(0, 2000) : null,
        gorusulenKisiler: cleanParticipants,
        updatedAt: serverTimestamp(),
      });
    });

    if (linkedAppointmentId) {
      try {
        await updateDoc(doc(db, 'appointments', linkedAppointmentId), {
          durum: 'Tamamlandı',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal appointment sync
      }
    }

    if (currentUser.anlikDurum === 'Görüşmede') {
      await changeUserStatus(currentUser, 'Müsait');
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('sadece başlatan') || err.message.includes('bulunamadı'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelReferralWithReason(
  referral: Referral,
  currentUser: UserProfile,
  reason: string
): Promise<void> {
  const path = `referrals/${referral.id}`;
  const cleanReason = reason.trim().slice(0, 1000);
  if (cleanReason.length < 2) {
    throw new Error('Lütfen geçerli bir iptal gerekçesi giriniz.');
  }
  const today = getTodayStr();
  const nowTime = getNowTimeStr();

  try {
    await runTransaction(db, async (tx) => {
      const refDocRef = doc(db, 'referrals', referral.id);
      const snap = await tx.get(refDocRef);
      if (!snap.exists()) {
        throw new Error('Yönlendirme kaydı bulunamadı.');
      }
      const data = snap.data();
      if (data.durum !== 'Bekliyor') {
        throw new Error('Sadece bekleyen yönlendirmeler alınmadan iptal edilebilir.');
      }

      tx.update(refDocRef, {
        durum: 'İptal Edildi',
        iptalGerekcesi: cleanReason,
        iptalEdenId: currentUser.uid,
        iptalEdenAd: currentUser.adSoyad,
        iptalTarihi: today,
        iptalSaati: nowTime,
        iptalZamani: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    if (
      referral.olusturmaTarihi === today &&
      referral.hedefTipi === 'personel' &&
      referral.hedefPersonelId
    ) {
      try {
        const siraRef = doc(db, 'sira_g', referral.hedefPersonelId);
        const siraSnap = await getDoc(siraRef);
        if (siraSnap.exists()) {
          const siraData = siraSnap.data() as Partial<SiraGItem>;
          if (siraData.tarih === today && typeof siraData.bugunAldigi === 'number' && siraData.bugunAldigi > 0) {
            await updateDoc(siraRef, {
              bugunAldigi: siraData.bugunAldigi - 1,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch {
        // Non-fatal queue count sync
      }
    }

    if (referral.olusturanId && referral.olusturanId !== currentUser.uid) {
      await addDoc(collection(db, 'notifications'), {
        hedefTipi: 'personel',
        hedefUserId: referral.olusturanId,
        hedefProje: null,
        baslik: 'Yönlendirme İptal Edildi',
        mesaj: `${currentUser.adSoyad}, Member ID: ${referral.memberId} yönlendirmesini iptal etti. Gerekçe: ${cleanReason}`,
        tip: 'yonlendirme',
        ilgiliId: referral.id,
        okuyanlar: [],
        olusturanAd: currentUser.adSoyad,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('bekleyen') || err.message.includes('bulunamadı'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export interface UpdateReferralDetailsInput {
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
}

export async function updateReferralDetails(
  referral: Referral,
  currentUser: UserProfile,
  input: UpdateReferralDetailsInput
): Promise<void> {
  const path = `referrals/${referral.id}`;
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');
  if (referral.olusturanId !== currentUser.uid && !isAdmin) {
    throw new Error('Bu yönlendirmeyi sadece oluşturan / yönlendiren kişi veya admin düzenleyebilir.');
  }
  if (referral.durum !== 'Bekliyor') {
    throw new Error('Sadece bekleyen yönlendirmeler düzenlenebilir.');
  }
  if (input.hedefTipi === 'personel' && input.hedefPersonelId === currentUser.uid) {
    throw new Error('Kendi adınıza yönlendirme açamazsınız.');
  }

  const cleanMemberId = sanitizeMemberIdInput(input.memberId);
  const cleanAsamNo = sanitizeAsamNoInput(input.asamNo);

  const nextHedefPersonelId = input.hedefTipi === 'personel' ? input.hedefPersonelId : null;
  const nextHedefPersonelAd = input.hedefTipi === 'personel' ? input.hedefPersonelAd : null;
  const nextHedefProje = input.hedefTipi === 'proje' ? input.hedefProje : null;

  const targetChanged =
    referral.hedefTipi !== input.hedefTipi ||
    referral.hedefPersonelId !== nextHedefPersonelId ||
    referral.hedefProje !== nextHedefProje;

  try {
    await updateDoc(doc(db, 'referrals', referral.id), {
      memberId: cleanMemberId,
      asamNo: cleanAsamNo,
      hedefTipi: input.hedefTipi,
      hedefPersonelId: nextHedefPersonelId,
      hedefPersonelAd: nextHedefPersonelAd,
      hedefProje: nextHedefProje,
      neredenYon: input.neredenYon,
      danismanlikTuru: input.danismanlikTuru,
      gorusmeTuru: input.gorusmeTuru,
      aciklama: input.aciklama.trim().slice(0, 2000),
      updatedAt: serverTimestamp(),
    });

    if (targetChanged) {
      const idPart = cleanMemberId
        ? `Member ID: ${cleanMemberId}${cleanAsamNo ? ` (ASAM: ${cleanAsamNo})` : ''}`
        : cleanAsamNo
        ? `ASAM No: ${cleanAsamNo}`
        : 'Danışan Kaydı';
      await addDoc(collection(db, 'notifications'), {
        hedefTipi: input.hedefTipi,
        hedefUserId: nextHedefPersonelId,
        hedefProje: nextHedefProje,
        baslik: 'Güncellenen Bekleyen Yönlendirme',
        mesaj: `${currentUser.adSoyad} → ${idPart} · ${input.danismanlikTuru}`,
        tip: 'yonlendirme',
        ilgiliId: referral.id,
        okuyanlar: [],
        olusturanAd: currentUser.adSoyad,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createAppointment(
  currentUser: UserProfile,
  input: {
    memberId: string;
    asamNo: string;
    hedefTipi: 'personel' | 'proje';
    danismanId: string | null;
    danismanAd: string | null;
    proje: Proje;
    randevuTarihi: string;
    randevuSaati: string;
    konu: string;
  }
): Promise<void> {
  const path = 'appointments';
  const isProject = input.hedefTipi === 'proje';
  try {
    await addDoc(collection(db, 'appointments'), {
      memberId: sanitizeMemberIdInput(input.memberId),
      asamNo: sanitizeAsamNoInput(input.asamNo),
      hedefTipi: input.hedefTipi,
      danismanId: isProject ? null : input.danismanId,
      danismanAd: isProject ? null : input.danismanAd,
      proje: input.proje,
      randevuTarihi: input.randevuTarihi,
      randevuSaati: input.randevuSaati,
      konu: input.konu.trim().slice(0, 1000),
      durum: 'Bekleniyor',
      referralId: null,
      olusturanId: currentUser.uid,
      olusturanAd: currentUser.adSoyad,
      olusturmaTarihi: getTodayStr(),
      gelisSaati: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markAppointmentArrived(
  appointment: Appointment,
  currentUser: UserProfile
): Promise<void> {
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');
  const hedefTipi: 'personel' | 'proje' =
    appointment.hedefTipi === 'proje' || !appointment.danismanId ? 'proje' : 'personel';
  const matchesTarget =
    hedefTipi === 'personel'
      ? appointment.danismanId === currentUser.uid
      : appointment.proje === currentUser.proje;

  if (!matchesTarget && appointment.olusturanId !== currentUser.uid && !isAdmin) {
    throw new Error(
      'Randevuyu sadece ilgili personel/proje ekibi veya randevuyu oluşturan kişi "Geldi" olarak işaretleyebilir.'
    );
  }

  const path = `appointments/${appointment.id}`;
  const today = getTodayStr();
  const nowTime = getNowTimeStr();
  const cleanMemberId = sanitizeMemberIdInput(appointment.memberId || '');
  const cleanAsamNo = sanitizeAsamNoInput(appointment.asamNo || '');
  const targetDisplay =
    hedefTipi === 'personel'
      ? appointment.danismanAd || 'Personel'
      : `${appointment.proje} Projesi`;

  try {
    let createdReferralId = appointment.referralId || null;

    if (!createdReferralId) {
      const refDoc = await addDoc(collection(db, 'referrals'), {
        memberId: cleanMemberId,
        asamNo: cleanAsamNo,
        hedefTipi,
        hedefPersonelId: hedefTipi === 'personel' ? appointment.danismanId : null,
        hedefPersonelAd: hedefTipi === 'personel' ? appointment.danismanAd : null,
        hedefProje: hedefTipi === 'proje' ? appointment.proje : null,
        neredenYon: 'Randevulu Danışan',
        danismanlikTuru: 'Randevulu Görüşme',
        gorusmeTuru: 'Ofis - Yüz Yüze',
        aciklama: appointment.konu ? appointment.konu.trim().slice(0, 2000) : '',
        durum: 'Bekliyor',
        isRandevulu: true,
        appointmentId: appointment.id,
        randevuTarihi: appointment.randevuTarihi,
        randevuSaati: appointment.randevuSaati,
        olusturanId: currentUser.uid,
        olusturanAd: currentUser.adSoyad,
        olusturmaTarihi: today,
        olusturmaSaati: nowTime,
        gorusenId: null,
        gorusenAd: null,
        baslangicSaati: null,
        bitisSaati: null,
        sonucNotu: null,
        iptalGerekcesi: null,
        iptalEdenId: null,
        iptalEdenAd: null,
        iptalTarihi: null,
        iptalSaati: null,
        zincirGecmisi: [
          {
            fromAd: currentUser.adSoyad,
            toHedef: targetDisplay,
            tarih: today,
            saat: nowTime,
            not: appointment.konu
              ? `Randevulu Danışan: ${appointment.konu.trim().slice(0, 200)}`
              : 'Randevulu danışan geldi olarak işaretlendi.',
          },
        ],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        baslangicZamani: null,
        bitisZamani: null,
        iptalZamani: null,
      });
      createdReferralId = refDoc.id;
    }

    await updateDoc(doc(db, 'appointments', appointment.id), {
      durum: 'Geldi',
      gelisTarihi: today,
      gelisSaati: nowTime,
      referralId: createdReferralId,
      updatedAt: serverTimestamp(),
    });

    const idPart = cleanMemberId
      ? `Member ID: ${cleanMemberId}${cleanAsamNo ? ` (ASAM: ${cleanAsamNo})` : ''}`
      : cleanAsamNo
      ? `ASAM No: ${cleanAsamNo}`
      : 'Randevulu Danışan';
    await addDoc(collection(db, 'notifications'), {
      hedefTipi,
      hedefUserId: hedefTipi === 'personel' ? appointment.danismanId : null,
      hedefProje: hedefTipi === 'proje' ? appointment.proje : null,
      baslik: 'Randevulu Danışan Geldi',
      mesaj: `${idPart} geldi ve bekleme kuyruğuna eklendi. İşaretleyen: ${currentUser.adSoyad} (${formatTarihTR(today)} ${nowTime})`,
      tip: 'randevu_geldi',
      ilgiliId: appointment.id,
      okuyanlar: [],
      olusturanAd: currentUser.adSoyad,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function startAppointmentInterview(
  appointment: Appointment,
  currentUser: UserProfile
): Promise<string> {
  const hedefTipi: 'personel' | 'proje' =
    appointment.hedefTipi === 'proje' || !appointment.danismanId ? 'proje' : 'personel';

  if (hedefTipi === 'personel' && appointment.danismanId !== currentUser.uid) {
    throw new Error(
      `Bu randevu görüşmesini sadece atanan personel (${appointment.danismanAd || 'ilgili kişi'}) başlatabilir.`
    );
  }
  if (hedefTipi === 'proje' && appointment.proje !== currentUser.proje) {
    throw new Error(
      `Bu randevu görüşmesini sadece ${appointment.proje} projesi personeli başlatabilir.`
    );
  }

  let targetReferralId = appointment.referralId || null;

  if (targetReferralId) {
    const existingSnap = await getDoc(doc(db, 'referrals', targetReferralId));
    if (!existingSnap.exists()) {
      targetReferralId = null;
    }
  }

  if (!targetReferralId) {
    const today = getTodayStr();
    const nowTime = getNowTimeStr();
    const cleanMemberId = sanitizeMemberIdInput(appointment.memberId || '');
    const cleanAsamNo = sanitizeAsamNoInput(appointment.asamNo || '');
    const targetDisplay =
      hedefTipi === 'personel'
        ? appointment.danismanAd || 'Personel'
        : `${appointment.proje} Projesi`;

    const refDoc = await addDoc(collection(db, 'referrals'), {
      memberId: cleanMemberId,
      asamNo: cleanAsamNo,
      hedefTipi,
      hedefPersonelId: hedefTipi === 'personel' ? appointment.danismanId : null,
      hedefPersonelAd: hedefTipi === 'personel' ? appointment.danismanAd : null,
      hedefProje: hedefTipi === 'proje' ? appointment.proje : null,
      neredenYon: 'Randevulu Danışan',
      danismanlikTuru: 'Randevulu Görüşme',
      gorusmeTuru: 'Ofis - Yüz Yüze',
      aciklama: appointment.konu ? appointment.konu.trim().slice(0, 2000) : '',
      durum: 'Bekliyor',
      isRandevulu: true,
      appointmentId: appointment.id,
      randevuTarihi: appointment.randevuTarihi,
      randevuSaati: appointment.randevuSaati,
      olusturanId: appointment.olusturanId || currentUser.uid,
      olusturanAd: appointment.olusturanAd || currentUser.adSoyad,
      olusturmaTarihi: appointment.gelisTarihi || today,
      olusturmaSaati: appointment.gelisSaati || nowTime,
      gorusenId: null,
      gorusenAd: null,
      baslangicSaati: null,
      bitisSaati: null,
      sonucNotu: null,
      iptalGerekcesi: null,
      iptalEdenId: null,
      iptalEdenAd: null,
      iptalTarihi: null,
      iptalSaati: null,
      zincirGecmisi: [
        {
          fromAd: appointment.olusturanAd || currentUser.adSoyad,
          toHedef: targetDisplay,
          tarih: appointment.gelisTarihi || today,
          saat: appointment.gelisSaati || nowTime,
          not: appointment.konu
            ? `Randevulu Danışan: ${appointment.konu.trim().slice(0, 200)}`
            : 'Randevulu danışan görüşmesi başlatıldı.',
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      baslangicZamani: null,
      bitisZamani: null,
      iptalZamani: null,
    });
    targetReferralId = refDoc.id;

    await updateDoc(doc(db, 'appointments', appointment.id), {
      referralId: targetReferralId,
      updatedAt: serverTimestamp(),
    });
  }

  await startReferralInterview(targetReferralId, currentUser);
  return targetReferralId;
}

export async function updateAppointmentStatus(
  appointmentId: string,
  durum: Appointment['durum']
): Promise<void> {
  try {
    const apptRef = doc(db, 'appointments', appointmentId);
    const apptSnap = await getDoc(apptRef);
    await updateDoc(apptRef, {
      durum,
      updatedAt: serverTimestamp(),
    });

    if (durum === 'Tamamlandı' && apptSnap.exists()) {
      const apptData = apptSnap.data() as Partial<Appointment>;
      if (apptData.referralId) {
        try {
          const refDocRef = doc(db, 'referrals', apptData.referralId);
          const refSnap = await getDoc(refDocRef);
          if (refSnap.exists() && refSnap.data().durum === 'Bekliyor') {
            await updateDoc(refDocRef, {
              durum: 'Tamamlandı',
              bitisSaati: getNowTimeStr(),
              bitisZamani: serverTimestamp(),
              sonucNotu: 'Randevu üzerinden tamamlandı.',
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Non-fatal sync
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `appointments/${appointmentId}`);
  }
}

export async function updateAppointmentDetails(
  appointment: Appointment,
  currentUser: UserProfile,
  input: {
    memberId: string;
    asamNo: string;
    hedefTipi: 'personel' | 'proje';
    danismanId: string | null;
    danismanAd: string | null;
    proje: Proje;
    randevuTarihi: string;
    randevuSaati: string;
    konu: string;
  }
): Promise<void> {
  const isAdmin =
    currentUser.roles.includes('Admin') || currentUser.roles.includes('SuperAdmin');
  if (appointment.olusturanId !== currentUser.uid && !isAdmin) {
    throw new Error('Bu randevuyu sadece oluşturan kişi veya admin düzenleyebilir.');
  }
  const isProject = input.hedefTipi === 'proje';
  try {
    await updateDoc(doc(db, 'appointments', appointment.id), {
      memberId: sanitizeMemberIdInput(input.memberId),
      asamNo: sanitizeAsamNoInput(input.asamNo),
      hedefTipi: input.hedefTipi,
      danismanId: isProject ? null : input.danismanId,
      danismanAd: isProject ? null : input.danismanAd,
      proje: input.proje,
      randevuTarihi: input.randevuTarihi,
      randevuSaati: input.randevuSaati,
      konu: input.konu.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `appointments/${appointment.id}`);
  }
}

export async function createConsentFolder(
  currentUser: UserProfile,
  input: {
    ad: string;
    kapasiteHedefi?: number | null;
  }
): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'consent_folders'), {
      ad: input.ad.trim().slice(0, 120),
      kapasiteHedefi:
        typeof input.kapasiteHedefi === 'number' && input.kapasiteHedefi > 0
          ? input.kapasiteHedefi
          : null,
      durum: 'Açık' as ConsentFolderDurum,
      olusturanId: currentUser.uid,
      olusturanAd: currentUser.adSoyad,
      olusturmaTarihi: getTodayStr(),
      closedByAd: null,
      closedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'consent_folders');
  }
}

export async function toggleConsentFolderStatus(
  folder: ConsentFolder,
  currentUser: UserProfile,
  nextStatus: ConsentFolderDurum
): Promise<void> {
  try {
    await updateDoc(doc(db, 'consent_folders', folder.id), {
      durum: nextStatus,
      closedByAd: nextStatus === 'Kapalı' ? currentUser.adSoyad : null,
      closedAt: nextStatus === 'Kapalı' ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `consent_folders/${folder.id}`);
  }
}

export async function deleteConsentFolder(folderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'consent_folders', folderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `consent_folders/${folderId}`);
  }
}

export async function createConsentForm(
  currentUser: UserProfile,
  input: {
    memberId: string;
    asamNo: string;
    onamTarihi: string;
    klasorId?: string | null;
    fizikselKlasor: string;
    aciklama: string;
  }
): Promise<void> {
  try {
    await addDoc(collection(db, 'consent_forms'), {
      memberId: sanitizeMemberIdInput(input.memberId),
      asamNo: sanitizeAsamNoInput(input.asamNo),
      onamTarihi: input.onamTarihi,
      klasorId: input.klasorId || null,
      fizikselKlasor: input.fizikselKlasor.trim().slice(0, 160),
      aciklama: input.aciklama.trim().slice(0, 1000),
      kaydedenId: currentUser.uid,
      kaydedenAd: currentUser.adSoyad,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'consent_forms');
  }
}

export async function deleteConsentForm(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'consent_forms', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `consent_forms/${id}`);
  }
}

export async function addStaffToSiraG(
  staff: UserProfile,
  currentCount: number
): Promise<void> {
  try {
    await setDoc(doc(db, 'sira_g', staff.uid), {
      userId: staff.uid,
      userAd: staff.adSoyad,
      pozisyon: staff.pozisyon,
      proje: staff.proje,
      siraNo: currentCount + 1,
      bugunAldigi: 0,
      aktif: true,
      tarih: getTodayStr(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `sira_g/${staff.uid}`);
  }
}

export async function removeStaffFromSiraG(
  itemId: string,
  remainingItems: SiraGItem[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'sira_g', itemId));
    remainingItems
      .filter((i) => i.id !== itemId)
      .sort((a, b) => a.siraNo - b.siraNo)
      .forEach((item, idx) => {
        batch.update(doc(db, 'sira_g', item.id), {
          siraNo: idx + 1,
          updatedAt: serverTimestamp(),
        });
      });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `sira_g/${itemId}`);
  }
}

export async function swapSiraGOrder(
  itemA: SiraGItem,
  itemB: SiraGItem
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'sira_g', itemA.id), {
      siraNo: itemB.siraNo,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'sira_g', itemB.id), {
      siraNo: itemA.siraNo,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'sira_g');
  }
}

export async function syncSiraGForNewDay(siraGItems: SiraGItem[]): Promise<void> {
  const today = getTodayStr();
  const staleItems = siraGItems.filter((item) => item.tarih !== today);
  if (staleItems.length === 0) return;

  try {
    const batch = writeBatch(db);
    staleItems.forEach((item) => {
      batch.update(doc(db, 'sira_g', item.id), {
        bugunAldigi: 0,
        tarih: today,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch {
    // Non-fatal daily reset sync
  }
}

export async function recordSiraGReferralAssignment(params: {
  siraGItems: SiraGItem[];
  assignedUserId: string;
  newDailyCount: number;
  shouldRotate: boolean;
}): Promise<void> {
  const { siraGItems, assignedUserId, newDailyCount, shouldRotate } = params;
  const today = getTodayStr();
  const ordered = [...siraGItems].sort((a, b) => a.siraNo - b.siraNo);
  const target = ordered.find((i) => i.userId === assignedUserId || i.id === assignedUserId);
  if (!target) return;

  const finalOrder = shouldRotate
    ? [...ordered.filter((i) => i.id !== target.id), target]
    : ordered;

  try {
    const batch = writeBatch(db);
    finalOrder.forEach((item, idx) => {
      const baseTodayCount = item.tarih === today ? item.bugunAldigi : 0;
      const isTarget = item.id === target.id;
      const nextCount = isTarget ? Math.max(baseTodayCount + 1, newDailyCount) : baseTodayCount;
      const needsUpdate =
        item.tarih !== today ||
        item.siraNo !== idx + 1 ||
        item.bugunAldigi !== nextCount;

      if (needsUpdate) {
        batch.update(doc(db, 'sira_g', item.id), {
          siraNo: idx + 1,
          bugunAldigi: nextCount,
          tarih: today,
          updatedAt: serverTimestamp(),
        });
      }
    });
    await batch.commit();
  } catch {
    // Non-fatal if Firestore rules haven't enabled sira_g queue update for standard Users yet
  }
}

export async function rotateSiraGNext(
  orderedItems: SiraGItem[],
  assignedItem: SiraGItem,
  nextCountOverride?: number
): Promise<void> {
  try {
    const today = getTodayStr();
    const sorted = [...orderedItems].sort((a, b) => a.siraNo - b.siraNo);
    const others = sorted.filter((i) => i.id !== assignedItem.id);
    const rotated = [...others, assignedItem];

    const batch = writeBatch(db);
    rotated.forEach((item, idx) => {
      const prevCount = item.tarih === today ? item.bugunAldigi : 0;
      const assignedNext =
        typeof nextCountOverride === 'number'
          ? Math.max(prevCount + 1, nextCountOverride)
          : prevCount + 1;
      batch.update(doc(db, 'sira_g', item.id), {
        siraNo: idx + 1,
        bugunAldigi: item.id === assignedItem.id ? assignedNext : prevCount,
        tarih: today,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'sira_g');
  }
}

export async function createDynamicTable(
  currentUser: UserProfile,
  input: {
    baslik: string;
    aciklama: string;
    sutunlar: DynamicColumn[];
  }
): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'dynamic_tables'), {
      baslik: input.baslik.trim().slice(0, 120),
      aciklama: input.aciklama.trim().slice(0, 500),
      sutunlar: input.sutunlar,
      olusturanId: currentUser.uid,
      olusturanAd: currentUser.adSoyad,
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'dynamic_tables');
  }
}

export async function deleteDynamicTable(tableId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'dynamic_tables', tableId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `dynamic_tables/${tableId}`);
  }
}

export async function updateDynamicTable(
  tableId: string,
  input: {
    baslik: string;
    aciklama: string;
    sutunlar: DynamicColumn[];
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'dynamic_tables', tableId), {
      baslik: input.baslik.trim().slice(0, 120),
      aciklama: input.aciklama.trim().slice(0, 500),
      sutunlar: input.sutunlar,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `dynamic_tables/${tableId}`);
  }
}

export async function addDynamicEntry(
  currentUser: UserProfile,
  tableId: string,
  veriler: Record<string, string | number | boolean>
): Promise<void> {
  try {
    await addDoc(collection(db, 'dynamic_entries'), {
      tableId,
      veriler,
      kaydedenId: currentUser.uid,
      kaydedenAd: currentUser.adSoyad,
      tarih: getTodayStr(),
      saat: getNowTimeStr(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'dynamic_entries');
  }
}

export async function deleteDynamicEntry(entryId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'dynamic_entries', entryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `dynamic_entries/${entryId}`);
  }
}

export async function markNotificationRead(notifId: string, uid: string, existingReaders: string[]): Promise<void> {
  if (existingReaders.includes(uid)) return;
  try {
    await updateDoc(doc(db, 'notifications', notifId), {
      okuyanlar: [...existingReaders.slice(-49), uid],
    });
  } catch {
    // Silent fail on read mark
  }
}

export async function saveSystemListsConfig(
  currentUser: UserProfile,
  lists: SystemListsConfig
): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'system_lists'), {
      pozisyonlar: lists.pozisyonlar,
      projeler: lists.projeler,
      neredenYonSecenekleri: lists.neredenYonSecenekleri,
      danismanlikTurleri: lists.danismanlikTurleri,
      gorusmeTurleri: lists.gorusmeTurleri,
      personelDurumlari: lists.personelDurumlari,
      updatedByAd: currentUser.adSoyad,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/system_lists');
  }
}

export function extractDriveFolderId(rawInput: string): string {
  const trimmed = rawInput.trim();
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch?.[1]) return idParamMatch[1];
  return trimmed;
}

export async function saveArchiveConfig(
  currentUser: UserProfile,
  config: ArchiveConfig
): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'archive_config'), {
      webhookUrl: config.webhookUrl.trim(),
      folderId: extractDriveFolderId(config.folderId),
      updatedByAd: currentUser.adSoyad,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/archive_config');
  }
}

function buildReferralStatsAndPayload(params: {
  currentUser: UserProfile;
  targetRows: Referral[];
  startDate: string;
  endDate: string;
  config: ArchiveConfig;
}) {
  const { currentUser, targetRows, startDate, endDate, config } = params;
  const cleanFolderId = extractDriveFolderId(config.folderId);

  const uniqueMembers = new Set<string>();
  const uniqueAsams = new Set<string>();
  const projectBreakdown: Record<string, number> = {};
  const personnelBreakdown: Record<string, { adSoyad: string; count: number }> = {};
  const yearlyMap: Record<
    string,
    {
      totalCount: number;
      completedCount: number;
      members: Set<string>;
      asams: Set<string>;
      byProject: Record<string, number>;
    }
  > = {};

  let completedCount = 0;

  for (const r of targetRows) {
    if (r.memberId) uniqueMembers.add(r.memberId);
    if (r.asamNo) uniqueAsams.add(r.asamNo);
    if (r.durum === 'Tamamlandı') completedCount += 1;

    const proj = r.hedefProje || 'Personel Yön.';
    projectBreakdown[proj] = (projectBreakdown[proj] || 0) + 1;

    const pId = r.gorusenId || r.hedefPersonelId || r.olusturanId;
    const pAd = r.gorusenAd || r.hedefPersonelAd || r.olusturanAd;
    if (pId) {
      if (!personnelBreakdown[pId]) {
        personnelBreakdown[pId] = { adSoyad: pAd || 'Personel', count: 0 };
      }
      personnelBreakdown[pId].count += 1;
    }

    const year = (r.olusturmaTarihi || '').slice(0, 4) || String(new Date().getFullYear());
    if (!yearlyMap[year]) {
      yearlyMap[year] = {
        totalCount: 0,
        completedCount: 0,
        members: new Set<string>(),
        asams: new Set<string>(),
        byProject: {},
      };
    }
    yearlyMap[year].totalCount += 1;
    if (r.durum === 'Tamamlandı') yearlyMap[year].completedCount += 1;
    if (r.memberId) yearlyMap[year].members.add(r.memberId);
    if (r.asamNo) yearlyMap[year].asams.add(r.asamNo);
    yearlyMap[year].byProject[proj] = (yearlyMap[year].byProject[proj] || 0) + 1;
  }

  const yearlyBreakdown: Record<string, YearlyStatBucket> = {};
  for (const [yr, bucket] of Object.entries(yearlyMap)) {
    yearlyBreakdown[yr] = {
      totalCount: bucket.totalCount,
      completedCount: bucket.completedCount,
      uniqueMemberCount: bucket.members.size,
      uniqueAsamCount: bucket.asams.size,
      byProject: bucket.byProject,
    };
  }

  const fileName = `ASAM_Vaka_Yedek_${startDate}_${endDate}`;
  const payload = {
    action: 'archive_referrals',
    folderId: cleanFolderId,
    folder_id: cleanFolderId,
    targetFolderId: cleanFolderId,
    driveFolderId: cleanFolderId,
    klasorId: cleanFolderId,
    fileName,
    startDate,
    endDate,
    archivedBy: currentUser.adSoyad,
    exportedAt: new Date().toISOString(),
    summary: {
      totalCount: targetRows.length,
      completedCount,
      uniqueMemberCount: uniqueMembers.size,
      uniqueAsamCount: uniqueAsams.size,
      projectBreakdown,
    },
    rows: targetRows.map((r) => ({
      id: r.id,
      tarih: r.olusturmaTarihi,
      saat: r.olusturmaSaati,
      memberId: r.memberId,
      asamNo: r.asamNo,
      olusturan: r.olusturanAd,
      hedefTipi: r.hedefTipi,
      hedef: r.hedefTipi === 'personel' ? r.hedefPersonelAd : r.hedefProje,
      neredenYon: r.neredenYon,
      danismanlikTuru: r.danismanlikTuru,
      gorusmeTuru: r.gorusmeTuru,
      durum: r.durum,
      gorusen: r.gorusenAd || '',
      baslangicSaati: r.baslangicSaati || '',
      bitisSaati: r.bitisSaati || '',
      aciklama: r.aciklama,
      sonucNotu: r.sonucNotu || '',
      iptalGerekcesi: r.iptalGerekcesi || '',
    })),
  };

  return {
    cleanFolderId,
    uniqueMembers,
    uniqueAsams,
    completedCount,
    projectBreakdown,
    personnelBreakdown,
    yearlyBreakdown,
    fileName,
    payload,
  };
}

function buildWebhookUrlWithFolder(webhookUrl: string, cleanFolderId: string): string {
  const base = webhookUrl.trim();
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}folderId=${encodeURIComponent(cleanFolderId)}&action=archive_referrals`;
}

export async function testDriveWebhookConnection(config: ArchiveConfig): Promise<{
  ok: boolean;
  message: string;
}> {
  const cleanFolderId = extractDriveFolderId(config.folderId);
  if (!config.webhookUrl.trim()) {
    return { ok: false, message: 'Webhook URL boş olamaz.' };
  }
  if (!cleanFolderId) {
    return { ok: false, message: 'Google Drive Klasör ID boş olamaz.' };
  }
  const targetUrl = buildWebhookUrlWithFolder(config.webhookUrl, cleanFolderId);
  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'ping',
        folderId: cleanFolderId,
        targetFolderId: cleanFolderId,
        folder_id: cleanFolderId,
      }),
    });
    const text = (await res.text()).trim();
    if (!res.ok) {
      return {
        ok: false,
        message: `HTTP ${res.status} hatası alındı. Apps Script erişim ayarını "Anyone (Herkes)" olarak dağıtın.`,
      };
    }
    if (text.startsWith('<!DOCTYPE') || text.startsWith('<html')) {
      return {
        ok: false,
        message:
          'Apps Script JSON yerine HTML sayfası döndürdü. Apps Script içinde "Yeni Dağıtım (New Deployment)" yapıp "Who has access: Anyone" seçin ve DriveApp iznini onaylayın.',
      };
    }
    if (text) {
      try {
        const parsed = JSON.parse(text) as { ok?: boolean; error?: string; message?: string };
        if (parsed.ok === false || parsed.error) {
          return {
            ok: false,
            message: parsed.error || parsed.message || 'Apps Script hata döndürdü.',
          };
        }
        return {
          ok: true,
          message: parsed.message || `Webhook doğrulandı! Hedef klasör (${cleanFolderId}) erişilebilir.`,
        };
      } catch {
        // Non-JSON text response
      }
    }
    return {
      ok: true,
      message: `Webhook yanıt verdi (HTTP ${res.status}).`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Tarayıcı Apps Script yanıtını okuyamadı (${err instanceof Error ? err.message : 'CORS / Ağ hatası'}). Apps Script dağıtımında "Who has access: Anyone" seçili olmalı ve aşağıdaki şablonla yeni sürüm yayınlanmalıdır.`,
    };
  }
}

export async function backupReferralsToDrive(params: {
  currentUser: UserProfile;
  referrals: Referral[];
  appointments?: Appointment[];
  consentForms?: ConsentForm[];
  dynamicTables?: DynamicTable[];
  dynamicEntries?: DynamicEntry[];
  startDate: string;
  endDate: string;
  config: ArchiveConfig;
}): Promise<{
  driveMessage: string;
  recordCount: number;
  fileUrl?: string;
  verifiedByWebhook: boolean;
}> {
  const {
    currentUser,
    referrals,
    appointments = [],
    consentForms = [],
    dynamicTables = [],
    dynamicEntries = [],
    startDate,
    endDate,
    config,
  } = params;

  const builtExcel = buildExcelBase64ForDrive({
    referrals,
    appointments,
    consentForms,
    dynamicTables,
    dynamicEntries,
    startDate,
    endDate,
  });

  const targetRows = builtExcel.filtered.referrals;
  const totalRecords =
    targetRows.length +
    builtExcel.filtered.appointments.length +
    builtExcel.filtered.consentForms.length +
    builtExcel.filtered.dynamicEntries.length;

  if (totalRecords === 0) {
    throw new Error('Seçilen tarih aralığında yedeklenecek hiçbir kayıt bulunamadı.');
  }

  const { cleanFolderId, payload } = buildReferralStatsAndPayload({
    currentUser,
    targetRows,
    startDate,
    endDate,
    config,
  });

  if (!cleanFolderId) {
    throw new Error('Google Drive Klasör ID alanı boş olamaz.');
  }

  const fullPayload = {
    ...payload,
    fileName: `ASAM_Tam_Yedek_${startDate}_${endDate}`,
    xlsxFileName: builtExcel.fileName,
    xlsxBase64: builtExcel.xlsxBase64,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    counts: {
      referrals: builtExcel.filtered.referrals.length,
      appointments: builtExcel.filtered.appointments.length,
      consentForms: builtExcel.filtered.consentForms.length,
      dynamicEntries: builtExcel.filtered.dynamicEntries.length,
    },
    sheets: {
      referrals: builtExcel.referralRows,
      appointments: builtExcel.appointmentRows,
      consentForms: builtExcel.consentRows,
      dynamicEntries: builtExcel.combinedDynamicRows,
    },
  };

  const targetUrl = buildWebhookUrlWithFolder(config.webhookUrl, cleanFolderId);
  const bodyJson = JSON.stringify(fullPayload);

  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: bodyJson,
    });

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`Google Drive webhook HTTP ${res.status} hatası döndürdü.`);
    }

    const trimmed = rawText.trim();
    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
      throw new Error(
        'Apps Script HTML sayfası döndürdü. Dağıtım (Deploy) ayarında "Who has access: Anyone" seçili olduğundan ve doPost fonksiyonunun JSON döndürdüğünden emin olun.'
      );
    }

    if (trimmed) {
      try {
        const parsed = JSON.parse(trimmed) as {
          ok?: boolean;
          status?: string;
          error?: string;
          message?: string;
          fileUrl?: string;
          url?: string;
          folderId?: string;
        };
        if (parsed.ok === false || parsed.status === 'error' || parsed.error) {
          throw new Error(
            parsed.error || parsed.message || 'Google Drive script klasöre yazma hatası bildirdi.'
          );
        }
        return {
          recordCount: totalRecords,
          verifiedByWebhook: true,
          fileUrl: parsed.fileUrl || parsed.url,
          driveMessage: `${totalRecords} kayıt (Yönlendirme, Randevu, Rıza ve Dinamik Takip) "${cleanFolderId}" klasörüne yedeklendi.${parsed.message ? ` (${parsed.message})` : ''}`,
        };
      } catch (parseErr) {
        if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
          throw parseErr;
        }
      }
    }

    return {
      recordCount: totalRecords,
      verifiedByWebhook: true,
      driveMessage: `${totalRecords} kayıt "${cleanFolderId}" klasörüne gönderildi.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isNetworkOrCors = err instanceof TypeError || msg.includes('Failed to fetch');
    if (!isNetworkOrCors) {
      throw err;
    }

    return {
      recordCount: totalRecords,
      verifiedByWebhook: false,
      driveMessage: `Drive webhook CORS/yetki yanıtı alınamadı (${cleanFolderId}). Apps Script'in "Yeni Dağıtım + Erişim: Anyone" ile yayınlandığından emin olun ve dilerseniz "Excel (.xlsx) İndir" ile yedeği doğrudan alın.`,
    };
  }
}

export async function cleanReferralsFromDatabase(params: {
  currentUser: UserProfile;
  referrals: Referral[];
  startDate: string;
  endDate: string;
  config: ArchiveConfig;
}): Promise<{ summary: ArchiveSummary; cleanMessage: string }> {
  const { currentUser, referrals, startDate, endDate, config } = params;
  const targetRows = referrals.filter(
    (r) => r.olusturmaTarihi >= startDate && r.olusturmaTarihi <= endDate
  );

  if (targetRows.length === 0) {
    throw new Error('Seçilen tarih aralığında temizlenecek vaka kaydı bulunamadı.');
  }

  const {
    uniqueMembers,
    uniqueAsams,
    completedCount,
    projectBreakdown,
    personnelBreakdown,
    yearlyBreakdown,
    fileName,
  } = buildReferralStatsAndPayload({
    currentUser,
    targetRows,
    startDate,
    endDate,
    config,
  });

  // 1. Persist permanent statistics into archive_summaries before deletion
  const summaryPayload = {
    startDate,
    endDate,
    recordCount: targetRows.length,
    totalCount: targetRows.length,
    completedCount,
    uniqueMemberCount: uniqueMembers.size,
    uniqueAsamCount: uniqueAsams.size,
    projectBreakdown,
    personnelBreakdown,
    yearlyBreakdown,
    driveFolderId: config.folderId,
    driveFileName: fileName,
    driveStatus: 'İstatistikler korundu, ham kayıtlar temizlendi',
    archivedById: currentUser.uid,
    archivedByAd: currentUser.adSoyad,
    createdAt: serverTimestamp(),
  };

  const summaryRef = await addDoc(collection(db, 'archive_summaries'), summaryPayload);

  // 2. Delete raw documents from Firestore in batches of 400
  const CHUNK_SIZE = 400;
  for (let i = 0; i < targetRows.length; i += CHUNK_SIZE) {
    const slice = targetRows.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    slice.forEach((row) => {
      batch.delete(doc(db, 'referrals', row.id));
    });
    await batch.commit();
  }

  return {
    summary: {
      id: summaryRef.id,
      ...summaryPayload,
    },
    cleanMessage: `${targetRows.length} kayıt Firestore veritabanından temizlendi. Kurumsal istatistik özeti kalıcı olarak korundu.`,
  };
}
