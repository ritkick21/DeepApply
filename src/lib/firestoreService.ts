import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { isEphemeralCodeAnswer } from './answerLearner';
import {
  EMPTY_AUTOFILL_VAULT,
  EMPTY_BASE_RESUME,
  type AtsAudit,
  type AutofillVault,
  type BaseResume,
  type DiscoveredJobCandidate,
  type EducationStage,
  type ExperienceLevel,
  type JobApplication,
  type JobStatus,
  type RequiredEducation,
  type ResumeDiffHighlight,
  type ScreeningQA,
  type TailoredPacket,
  type UserProfile,
  type WorkMode,
} from '../types';

function clampStr(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function clampArr(v: unknown, maxItems: number, maxLen = 180): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => clampStr(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function sanitizeBaseResume(input: Partial<BaseResume> | undefined): BaseResume {
  const r = input ?? EMPTY_BASE_RESUME;
  return {
    fullName: clampStr(r.fullName, 120),
    headline: clampStr(r.headline, 200),
    email: clampStr(r.email, 200),
    phone: clampStr(r.phone, 60),
    location: clampStr(r.location, 160),
    links: clampArr(r.links, 10, 200),
    summary: clampStr(r.summary, 2500),
    skills: clampArr(r.skills, 80, 120),
    experience: Array.isArray(r.experience)
      ? r.experience.slice(0, 20).map((e) => ({
          company: clampStr(e?.company, 120),
          role: clampStr(e?.role, 120),
          location: clampStr(e?.location, 120),
          dates: clampStr(e?.dates, 80),
          bullets: clampArr(e?.bullets, 12, 400),
        }))
      : [],
    projects: Array.isArray(r.projects)
      ? r.projects.slice(0, 15).map((p) => ({
          name: clampStr(p?.name, 120),
          tech: clampStr(p?.tech, 180),
          description: clampStr(p?.description, 400),
          bullets: clampArr(p?.bullets, 8, 400),
        }))
      : [],
    education: Array.isArray(r.education)
      ? r.education.slice(0, 10).map((ed) => ({
          school: clampStr(ed?.school, 150),
          degree: clampStr(ed?.degree, 150),
          dates: clampStr(ed?.dates, 80),
          details: clampStr(ed?.details, 300),
        }))
      : [],
    rawText: clampStr(r.rawText, 25000),
  };
}

export function sanitizeAutofillVault(input: Partial<AutofillVault> | undefined): AutofillVault {
  const hasExplicitCountry = input !== undefined && Object.prototype.hasOwnProperty.call(input, 'country');
  const hasExplicitGender = input !== undefined && Object.prototype.hasOwnProperty.call(input, 'eeoGender');
  const hasExplicitEthnicity = input !== undefined && Object.prototype.hasOwnProperty.call(input, 'eeoEthnicity');
  const hasExplicitVeteran = input !== undefined && Object.prototype.hasOwnProperty.call(input, 'eeoVeteran');
  const hasExplicitDisability = input !== undefined && Object.prototype.hasOwnProperty.call(input, 'eeoDisability');
  const v = { ...EMPTY_AUTOFILL_VAULT, ...(input ?? {}) };

  return {
    firstName: clampStr(v.firstName, 80),
    lastName: clampStr(v.lastName, 80),
    email: clampStr(v.email, 200),
    phone: clampStr(v.phone, 60),
    address: clampStr(v.address, 200),
    city: clampStr(v.city, 100),
    state: clampStr(v.state, 80),
    zip: clampStr(v.zip, 30),
    country: hasExplicitCountry ? clampStr(v.country, 100) : clampStr(v.country, 100) || 'United States',
    linkedinUrl: clampStr(v.linkedinUrl, 300),
    githubUrl: clampStr(v.githubUrl, 300),
    portfolioUrl: clampStr(v.portfolioUrl, 300),
    school: clampStr(v.school, 160),
    degree: clampStr(v.degree, 120),
    major: clampStr(v.major, 160),
    gpa: clampStr(v.gpa, 20),
    graduationDate: clampStr(v.graduationDate, 40),
    workAuthorized: Boolean(v.workAuthorized),
    requiresSponsorship: Boolean(v.requiresSponsorship),
    startDate: clampStr(v.startDate, 60),
    willingToRelocate: Boolean(v.willingToRelocate),
    eeoGender: hasExplicitGender ? clampStr(v.eeoGender, 80) : clampStr(v.eeoGender, 80) || 'Decline to answer',
    eeoEthnicity: hasExplicitEthnicity
      ? clampStr(v.eeoEthnicity, 120)
      : clampStr(v.eeoEthnicity, 120) || 'Decline to answer',
    eeoVeteran: hasExplicitVeteran ? clampStr(v.eeoVeteran, 80) : clampStr(v.eeoVeteran, 80) || 'Decline to answer',
    eeoDisability: hasExplicitDisability
      ? clampStr(v.eeoDisability, 80)
      : clampStr(v.eeoDisability, 80) || 'Decline to answer',
    customAnswers: Array.isArray(v.customAnswers)
      ? v.customAnswers
          .slice(-120)
          .map((item) => ({
            label: clampStr(item?.label, 200),
            answer: clampStr(item?.answer, 1200),
          }))
          .filter((item) => item.label && !isEphemeralCodeAnswer(item.label, item.answer))
      : [],
    contextualAnswers: Array.isArray(v.contextualAnswers)
      ? v.contextualAnswers
          .slice(-150)
          .map((item) => ({
            question: clampStr(item?.question, 220),
            answer: clampStr(item?.answer, 600),
            category: (
              [
                'personal_identity',
                'location',
                'work_authorization',
                'sponsorship',
                'relocation',
                'compensation',
                'education',
                'eeo',
                'experience',
                'logistics',
                'other',
              ] as const
            ).includes(item?.category)
              ? item.category
              : 'other',
            company: clampStr(item?.company, 120),
            jobTitle: clampStr(item?.jobTitle, 140),
            jobLocation: clampStr(item?.jobLocation, 120),
            workMode: clampStr(item?.workMode, 40),
            timestamp: clampStr(item?.timestamp, 40) || new Date().toISOString(),
          }))
          .filter(
            (item) =>
              item.question &&
              item.answer &&
              !isEphemeralCodeAnswer(item.question, item.answer)
          )
      : [],
  };
}

export function serializeVaultSnapshot(vault: Partial<AutofillVault> | undefined): string {
  return JSON.stringify(sanitizeAutofillVault(vault));
}

export function formatFirestoreUserError(error: unknown): string {
  let raw = error instanceof Error ? error.message : String(error ?? 'Unknown cloud save error');
  let emailVerified: boolean | null | undefined;
  let signedInUid: string | null | undefined;
  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      authInfo?: { emailVerified?: boolean | null; userId?: string | null };
    };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      raw = parsed.error.trim();
    }
    emailVerified = parsed?.authInfo?.emailVerified;
    signedInUid = parsed?.authInfo?.userId;
  } catch {
    // Plain error message
  }

  const lower = raw.toLowerCase();
  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'Cloud storage daily quota was exceeded. Your edits are still in this tab—quota resets at midnight Pacific.';
  }
  if (lower.includes('permission') || lower.includes('missing or insufficient')) {
    if (!signedInUid) {
      return 'Your sign-in session expired. Sign back in with Google and click Retry Save.';
    }
    if (emailVerified === false) {
      return 'Your signed-in account email is not verified. Sign in with a verified Google account and click Retry Save.';
    }
    return 'Cloud save was rejected by database permissions or field validation. Refresh the page if needed and click Retry Save.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Unable to reach Cloud Firestore (network offline or temporarily unavailable). Your edits are kept locally—click Retry Save when back online.';
  }
  return raw || 'Failed to save Cloud Autofill Vault. Your edits are still on screen—please retry.';
}

export function generateSafeJobId(): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `job_${Date.now()}_${rand}`;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const raw = snap.data() as Partial<UserProfile>;
      const validModes = Array.isArray(raw.workModes)
        ? raw.workModes.filter((m): m is WorkMode => ['remote', 'hybrid', 'onsite'].includes(m))
        : [];
      const validLevels = Array.isArray(raw.experienceLevels)
        ? raw.experienceLevels.filter((l): l is ExperienceLevel =>
            ['internship', 'entry', 'mid', 'senior', 'staff'].includes(l)
          )
        : [];
      return {
        uid: raw.uid || user.uid,
        displayName: clampStr(raw.displayName || user.displayName || user.email?.split('@')[0] || 'Candidate', 120),
        email: clampStr(raw.email || user.email || '', 200),
        targetRoles: Array.isArray(raw.targetRoles) ? clampArr(raw.targetRoles, 30, 120) : ['Software Engineer'],
        workModes: validModes.length > 0 ? validModes.slice(0, 3) : ['remote', 'hybrid', 'onsite'],
        experienceLevels: validLevels,
        educationStage: (
          ['bs_undergrad', 'high_school', 'bs_grad', 'ms_student_or_grad', 'phd', 'any'] as const
        ).includes((raw.educationStage ?? 'bs_undergrad') as EducationStage)
          ? ((raw.educationStage ?? 'bs_undergrad') as EducationStage)
          : 'bs_undergrad',
        autofillVault: sanitizeAutofillVault(raw.autofillVault),
        preferredLocations: Array.isArray(raw.preferredLocations)
          ? clampArr(raw.preferredLocations, 15, 120)
          : ['San Francisco, CA', 'Seattle, WA'],
        locationLeniencyMiles: Math.max(0, Math.min(100, Number(raw.locationLeniencyMiles ?? 30) || 0)),
        theme: raw.theme === 'light' ? 'light' : 'dark',
        baseResume: sanitizeBaseResume(raw.baseResume),
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const initialResume: BaseResume = sanitizeBaseResume({
    ...EMPTY_BASE_RESUME,
    fullName: user.displayName || '',
    email: user.email || '',
  });
  const nameParts = (user.displayName || '').trim().split(/\s+/);
  const initialVault: AutofillVault = sanitizeAutofillVault({
    ...EMPTY_AUTOFILL_VAULT,
    firstName: nameParts[0] || '',
    lastName: nameParts.slice(1).join(' ') || '',
    email: user.email || '',
  });

  const payload = {
    uid: user.uid,
    displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Candidate', 120),
    email: clampStr(user.email || '', 200),
    targetRoles: ['Software Engineer', 'Machine Learning Engineer'],
    workModes: ['remote', 'hybrid', 'onsite'] as WorkMode[],
    experienceLevels: ['internship'] as ExperienceLevel[],
    educationStage: 'bs_undergrad' as EducationStage,
    autofillVault: initialVault,
    preferredLocations: ['San Francisco, CA', 'Seattle, WA'],
    locationLeniencyMiles: 30,
    theme: 'dark' as const,
    baseResume: initialResume,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
    return payload as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  prefs: {
    targetRoles: string[];
    workModes: WorkMode[];
    experienceLevels?: ExperienceLevel[];
    educationStage?: EducationStage;
    preferredLocations: string[];
    locationLeniencyMiles: number;
  }
): Promise<void> {
  const path = `users/${uid}`;
  const validModes = prefs.workModes.filter((m): m is WorkMode =>
    ['remote', 'hybrid', 'onsite'].includes(m)
  );
  const validLevels = (prefs.experienceLevels ?? []).filter((l): l is ExperienceLevel =>
    ['internship', 'entry', 'mid', 'senior', 'staff'].includes(l)
  );
  const validEduStage: EducationStage = (
    ['bs_undergrad', 'high_school', 'bs_grad', 'ms_student_or_grad', 'phd', 'any'] as const
  ).includes((prefs.educationStage ?? 'any') as EducationStage)
    ? ((prefs.educationStage ?? 'any') as EducationStage)
    : 'any';
  try {
    await updateDoc(doc(db, 'users', uid), {
      targetRoles: clampArr(prefs.targetRoles, 30, 120),
      workModes: validModes.length > 0 ? validModes.slice(0, 3) : ['remote'],
      experienceLevels: Array.from(new Set(validLevels)).slice(0, 5),
      educationStage: validEduStage,
      preferredLocations: clampArr(prefs.preferredLocations, 15, 120),
      locationLeniencyMiles: Math.max(0, Math.min(100, Number(prefs.locationLeniencyMiles) || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserAutofillVault(
  uid: string,
  vault: AutofillVault
): Promise<AutofillVault> {
  const path = `users/${uid}`;
  const sanitized = sanitizeAutofillVault(vault);
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      autofillVault: sanitized,
      updatedAt: serverTimestamp(),
    });
    return sanitized;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (
      (code === 'not-found' || msg.includes('no document to update')) &&
      auth.currentUser?.uid === uid
    ) {
      try {
        await ensureUserProfile(auth.currentUser);
        await updateDoc(ref, {
          autofillVault: sanitized,
          updatedAt: serverTimestamp(),
        });
        return sanitized;
      } catch (retryError) {
        handleFirestoreError(retryError, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserBaseResume(uid: string, resume: BaseResume): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      baseResume: sanitizeBaseResume(resume),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserTheme(uid: string, theme: 'dark' | 'light'): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      theme,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToJobs(
  uid: string,
  onData: (jobs: JobApplication[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/jobs`;
  const q = query(collection(db, 'users', uid, 'jobs'), where('uid', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as JobApplication);
      list.sort((a, b) => {
        const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return bSec - aSec;
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function createJobApplication(
  uid: string,
  candidate: DiscoveredJobCandidate,
  initialStatus: JobStatus = 'discovered'
): Promise<JobApplication> {
  const jobId = generateSafeJobId();
  const path = `users/${uid}/jobs/${jobId}`;
  const validMode: WorkMode = ['remote', 'hybrid', 'onsite'].includes(candidate.workMode)
    ? candidate.workMode
    : 'remote';
  const validExpLevel: ExperienceLevel | undefined =
    candidate.experienceLevel &&
    ['internship', 'entry', 'mid', 'senior', 'staff'].includes(candidate.experienceLevel)
      ? candidate.experienceLevel
      : undefined;
  const validReqEdu: RequiredEducation | undefined =
    candidate.requiredEducation &&
    ['high_school', 'bachelors', 'masters', 'phd', 'any'].includes(candidate.requiredEducation)
      ? candidate.requiredEducation
      : undefined;

  const docData: JobApplication = {
    id: jobId,
    uid,
    title: clampStr(candidate.title, 200) || 'Untitled Role',
    company: clampStr(candidate.company, 160) || 'Company',
    location: clampStr(candidate.location, 160) || 'Remote',
    workMode: validMode,
    ...(validExpLevel ? { experienceLevel: validExpLevel } : {}),
    ...(validReqEdu ? { requiredEducation: validReqEdu } : {}),
    locationMatchNote: clampStr(candidate.locationMatchNote, 160),
    salaryRange: clampStr(candidate.salaryRange, 100),
    applyUrl: clampStr(candidate.applyUrl, 1000),
    sourceLabel: clampStr(candidate.sourceLabel, 120) || 'Web Search',
    postedDate: clampStr(candidate.postedDate, 60) || 'Active',
    description: clampStr(candidate.description, 15000),
    requiredSkills: clampArr(candidate.requiredSkills, 40, 100),
    matchScore: Math.max(0, Math.min(100, Math.round(Number(candidate.matchScore) || 0))),
    status: initialStatus,
    hasPacket: false,
    notes: '',
    appliedAt: initialStatus === 'applied' ? new Date().toISOString() : '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'jobs', jobId), docData);
    return docData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateJobStatus(
  uid: string,
  jobId: string,
  status: JobStatus,
  appliedAt?: string
): Promise<void> {
  const path = `users/${uid}/jobs/${jobId}`;
  const updatePayload: Record<string, unknown> = {
    status,
    updatedAt: serverTimestamp(),
  };
  if (typeof appliedAt === 'string') {
    updatePayload.appliedAt = clampStr(appliedAt, 40);
  } else if (status === 'applied') {
    updatePayload.appliedAt = new Date().toISOString();
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'jobs', jobId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateJobNotes(uid: string, jobId: string, notes: string): Promise<void> {
  const path = `users/${uid}/jobs/${jobId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'jobs', jobId), {
      notes: clampStr(notes, 4000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markJobPacketReady(
  uid: string,
  jobId: string,
  matchScore: number,
  currentStatus: JobStatus
): Promise<void> {
  const path = `users/${uid}/jobs/${jobId}`;
  const nextStatus: JobStatus =
    currentStatus === 'discovered' || currentStatus === 'queued' ? 'packet_ready' : currentStatus;
  try {
    await updateDoc(doc(db, 'users', uid, 'jobs', jobId), {
      hasPacket: true,
      status: nextStatus,
      matchScore: Math.max(0, Math.min(100, Math.round(matchScore))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteJobAndPacket(uid: string, jobId: string): Promise<void> {
  const packetPath = `users/${uid}/packets/${jobId}`;
  const jobPath = `users/${uid}/jobs/${jobId}`;
  try {
    const packetRef = doc(db, 'users', uid, 'packets', jobId);
    const packetSnap = await getDoc(packetRef);
    if (packetSnap.exists()) {
      await deleteDoc(packetRef);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, packetPath);
  }
  try {
    await deleteDoc(doc(db, 'users', uid, 'jobs', jobId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, jobPath);
  }
}

export async function getTailoredPacket(uid: string, jobId: string): Promise<TailoredPacket | null> {
  const path = `users/${uid}/packets/${jobId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'packets', jobId));
    return snap.exists() ? (snap.data() as TailoredPacket) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveTailoredPacket(
  uid: string,
  jobId: string,
  packet: {
    tailoredResume: BaseResume;
    matchedSkills: string[];
    missingSkills: string[];
    diffHighlights: ResumeDiffHighlight[];
    coverLetter: string;
    screeningQA: ScreeningQA[];
    tailorSummary: string;
    atsAudit?: AtsAudit;
  }
): Promise<TailoredPacket> {
  const path = `users/${uid}/packets/${jobId}`;
  const ref = doc(db, 'users', uid, 'packets', jobId);
  const sanitized = {
    tailoredResume: sanitizeBaseResume(packet.tailoredResume),
    matchedSkills: clampArr(packet.matchedSkills, 50, 100),
    missingSkills: clampArr(packet.missingSkills, 50, 100),
    diffHighlights: (packet.diffHighlights || []).slice(0, 30).map((d) => ({
      section: clampStr(d.section, 100),
      original: clampStr(d.original, 600),
      tailored: clampStr(d.tailored, 600),
      reason: clampStr(d.reason, 300),
    })),
    coverLetter: clampStr(packet.coverLetter, 8000),
    screeningQA: (packet.screeningQA || []).slice(0, 10).map((q) => ({
      question: clampStr(q.question, 300),
      answer: clampStr(q.answer, 1500),
    })),
    tailorSummary: clampStr(packet.tailorSummary, 1500),
    ...(packet.atsAudit ? { atsAudit: packet.atsAudit } : {}),
  };

  let existsAlready = false;
  try {
    const snap = await getDoc(ref);
    existsAlready = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existsAlready) {
    try {
      await updateDoc(ref, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
      return { jobId, uid, ...sanitized };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    const fullDoc = {
      jobId,
      uid,
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(ref, fullDoc);
      return fullDoc as TailoredPacket;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}

export async function updatePacketEdits(
  uid: string,
  jobId: string,
  edits: {
    tailoredResume: BaseResume;
    coverLetter: string;
    screeningQA: ScreeningQA[];
  }
): Promise<void> {
  const path = `users/${uid}/packets/${jobId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'packets', jobId), {
      tailoredResume: sanitizeBaseResume(edits.tailoredResume),
      coverLetter: clampStr(edits.coverLetter, 8000),
      screeningQA: (edits.screeningQA || []).slice(0, 10).map((q) => ({
        question: clampStr(q.question, 300),
        answer: clampStr(q.answer, 1500),
      })),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
