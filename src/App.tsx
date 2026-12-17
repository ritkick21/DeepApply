import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  FileCode2,
  Layers,
  ListChecks,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Plus,
  Sun,
  UserCircle2,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  createJobApplication,
  deleteJobAndPacket,
  ensureUserProfile,
  formatFirestoreUserError,
  getTailoredPacket,
  markJobPacketReady,
  saveTailoredPacket,
  subscribeToJobs,
  updateJobNotes,
  updateJobStatus,
  updatePacketEdits,
  updateUserAutofillVault,
  updateUserBaseResume,
  updateUserPreferences,
  updateUserTheme,
} from './lib/firestoreService';
import { discoverJobsApi, renderPdfApi, tailorResumeApi } from './lib/api';
import { learnAnswersIntoVault } from './lib/answerLearner';
import { downloadBase64Pdf } from './lib/pdfGenerator';
import {
  getEconomyMode,
  getSessionUsage,
  resetSessionUsage,
  setEconomyModePreference,
  subscribeUsageStore,
  type SessionUsageState,
} from './lib/usageTracker';
import {
  acknowledgeLearnedAnswers,
  INITIAL_QUEUE_STATUS,
  subscribeToExtensionBridge,
  syncVaultToExtension,
  type ExtensionBridgeState,
} from './lib/extensionBridge';
import { AuthGate } from './components/AuthGate';
import { JobFeedView } from './components/JobFeedView';
import { TailorWorkbenchView } from './components/TailorWorkbenchView';
import { ApplyQueueView } from './components/ApplyQueueView';
import { TrackerView } from './components/TrackerView';
import { ProfileResumeView } from './components/ProfileResumeView';
import { ImportJobModal } from './components/ImportJobModal';
import { ResumeSheet } from './components/ResumeSheet';
import { SidebarUsagePanel } from './components/SidebarUsagePanel';
import {
  EDUCATION_STAGE_SHORT,
  EMPTY_AUTOFILL_VAULT,
  EXPERIENCE_LEVEL_LABELS,
  type AppView,
  type AutofillVault,
  type BaseResume,
  type DiscoveredJobCandidate,
  type DiscoveryMode,
  type EducationStage,
  type ExperienceLevel,
  type GroundedSource,
  type JakeSkillGroups,
  type JobApplication,
  type JobStatus,
  type LearnedAnswerInput,
  type ScreeningQA,
  type TailoredPacket,
  type UserProfile,
  type WorkMode,
} from './types';

interface ToastMessage {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
}

const VIEW_LABELS: Record<AppView, string> = {
  feed: 'Job Feed',
  workbench: 'Tailor Workbench',
  queue: 'Auto-Apply Queue',
  tracker: 'Application Tracker',
  profile: 'Profile & Base Resume',
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [jobs, setJobs] = useState<JobApplication[]>([]);
  const [firestoreFatalError, setFirestoreFatalError] = useState<Error | null>(null);

  const [view, setView] = useState<AppView>('feed');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [vaultHasUnsavedChanges, setVaultHasUnsavedChanges] = useState(false);
  const [pendingNavView, setPendingNavView] = useState<AppView | null>(null);
  const [navSavingVault, setNavSavingVault] = useState(false);
  const vaultFlushRef = React.useRef<(() => Promise<boolean>) | null>(null);
  const vaultDiscardRef = React.useRef<(() => void) | null>(null);

  // Discovery state
  const [discovering, setDiscovering] = useState(false);
  const [discoverMode, setDiscoverMode] = useState<DiscoveryMode | null>(null);
  const [activeFetchingHubId, setActiveFetchingHubId] = useState<string | null>(null);
  const [lastSources, setLastSources] = useState<GroundedSource[]>([]);
  const [lastProvider, setLastProvider] = useState<'gemini_search' | 'public_boards' | null>(null);

  // Economy Mode & Session API Usage meter
  const [economyMode, setEconomyMode] = useState<boolean>(() => getEconomyMode());
  const [sessionUsage, setSessionUsage] = useState<SessionUsageState>(() => getSessionUsage());

  // Workbench & Packet state
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [activePacket, setActivePacket] = useState<TailoredPacket | null>(null);
  const [loadingPacket, setLoadingPacket] = useState(false);
  const [tailoringSingle, setTailoringSingle] = useState(false);

  // Batch Auto-Apply Queue state
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    currentTitle: string;
  } | null>(null);

  // Print-to-PDF state (Jake's Resume template)
  const [printResume, setPrintResume] = useState<BaseResume | null>(null);
  const [printSkillGroups, setPrintSkillGroups] = useState<JakeSkillGroups | undefined>(undefined);

  // Live Chrome Extension v2 Bridge state
  const [extensionState, setExtensionState] = useState<ExtensionBridgeState>({
    connected: false,
    version: null,
    queueStatus: INITIAL_QUEUE_STATUS,
  });
  const [recentLearnedAnswers, setRecentLearnedAnswers] = useState<LearnedAnswerInput[]>([]);

  // Toast notifications
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, text, tone });
    setTimeout(() => {
      setToast((curr) => (curr && curr.id === id ? null : curr));
    }, 4200);
  }, []);

  if (firestoreFatalError) {
    throw firestoreFatalError;
  }

  // Subscribe to Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setJobs([]);
        setSelectedJobId(null);
        setActivePacket(null);
        return;
      }

      setProfileLoading(true);
      try {
        const ensured = await ensureUserProfile(nextUser);
        setProfile(ensured);
      } catch (err) {
        if (err instanceof Error) {
          setFirestoreFatalError(err);
        }
      } finally {
        setProfileLoading(false);
      }
    });
    return unsub;
  }, []);

  // Subscribe to Economy Mode & Session API Usage updates
  useEffect(() => {
    return subscribeUsageStore(() => {
      setEconomyMode(getEconomyMode());
      setSessionUsage(getSessionUsage());
    });
  }, []);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const theme = profile?.theme ?? 'dark';
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [profile?.theme]);

  // Subscribe to owner-scoped jobs collection only once auth & profile are ready
  const uid = user?.uid ?? null;
  const hasProfile = Boolean(profile);
  useEffect(() => {
    if (!authReady || !uid || !hasProfile) return;
    const unsub = subscribeToJobs(
      uid,
      (list) => {
        setJobs(list);
        setSelectedJobId((curr) => {
          if (curr && list.some((j) => j.id === curr)) return curr;
          return list[0]?.id ?? null;
        });
      },
      (err) => {
        setFirestoreFatalError(err);
      }
    );
    return unsub;
  }, [authReady, uid, hasProfile]);

  // Keep refs to uid & profile so the Chrome Extension v3.3 bridge mounts immediately on page load (zero auth race)
  const uidRef = React.useRef<string | null>(null);
  const profileRef = React.useRef<UserProfile | null>(null);
  const pendingLearnedBufferRef = React.useRef<LearnedAnswerInput[]>([]);
  uidRef.current = uid;
  profileRef.current = profile;

  const commitLearnedAnswers = useCallback(
    async (incoming: LearnedAnswerInput[]) => {
      if (!incoming || incoming.length === 0) return;
      const activeUid = uidRef.current;
      const currProfile = profileRef.current;

      // Buffer answers that arrive before Firebase Auth / profile finish loading
      if (!activeUid || !currProfile) {
        pendingLearnedBufferRef.current = [
          ...pendingLearnedBufferRef.current,
          ...incoming,
        ].slice(-120);
        return;
      }

      const baseVault: AutofillVault = {
        ...EMPTY_AUTOFILL_VAULT,
        ...(currProfile.autofillVault ?? {}),
      };
      const outcome = learnAnswersIntoVault(baseVault, incoming);
      const hasChanges =
        outcome.promotedFields.length > 0 ||
        outcome.addedContextual.length > 0 ||
        outcome.addedCustomCount > 0;

      if (!hasChanges) {
        // Already persisted in Cloud Vault — ACK immediately so extension outbox drains
        acknowledgeLearnedAnswers(incoming);
        return;
      }

      let savedVault: AutofillVault;
      try {
        savedVault = await updateUserAutofillVault(activeUid, outcome.nextVault);
        acknowledgeLearnedAnswers(incoming);
      } catch (err) {
        console.error('Failed to persist learned autofill vault update:', err);
        showToast(formatFirestoreUserError(err), 'error');
        return;
      }

      setProfile((prev) => {
        if (!prev) return prev;
        const nextProfile: UserProfile = {
          ...prev,
          autofillVault: savedVault,
        };
        profileRef.current = nextProfile;
        return nextProfile;
      });

      syncVaultToExtension(savedVault, currProfile.baseResume);
      setRecentLearnedAnswers((prev) => [...prev, ...incoming].slice(-12));

      const ctxCount = outcome.addedContextual.length;
      const promotedSummary =
        outcome.promotedFields.length > 0
          ? `Updated ${outcome.promotedFields.slice(0, 3).join(', ')}`
          : `Saved ${ctxCount || incoming.length} contextual ${
              (ctxCount || incoming.length) === 1 ? 'answer' : 'answers'
            }`;
      const trendSuffix =
        outcome.promotedFields.length > 0 && ctxCount > 0
          ? ` & logged ${ctxCount} contextual ${ctxCount === 1 ? 'trend' : 'trends'}`
          : '';
      showToast(`${promotedSummary}${trendSuffix} in Cloud Autofill Vault.`, 'success');
    },
    [showToast]
  );

  // Connect live two-way Chrome Extension v3.3 Bridge immediately (works in preview iframe + standalone tab)
  useEffect(() => {
    const unsubscribe = subscribeToExtensionBridge({
      onReady: (version, status) => {
        setExtensionState((prev) => ({
          connected: true,
          version,
          queueStatus: status || prev.queueStatus,
        }));
        const currProfile = profileRef.current;
        if (currProfile) {
          syncVaultToExtension(
            currProfile.autofillVault ?? EMPTY_AUTOFILL_VAULT,
            currProfile.baseResume
          );
        }
      },
      onStatus: (queueStatus) => {
        setExtensionState((prev) => ({
          ...prev,
          connected: true,
          queueStatus,
        }));
      },
      onJobApplied: async ({ jobId, company }) => {
        const activeUid = uidRef.current;
        if (!activeUid) return;
        try {
          await updateJobStatus(activeUid, jobId, 'applied');
          showToast(
            company
              ? `Auto-Apply marked ${company} as Applied.`
              : 'Auto-Apply marked application as Applied.',
            'success'
          );
        } catch {
          // Ignore if job was already removed
        }
      },
      onLearnedAnswers: async (incoming) => {
        await commitLearnedAnswers(incoming);
      },
    });
    return unsubscribe;
  }, [commitLearnedAnswers, showToast]);

  // Once profile finishes loading, flush any buffered learned answers and push latest vault immediately
  useEffect(() => {
    if (!uid || !profile) return;
    if (pendingLearnedBufferRef.current.length > 0) {
      const buffered = pendingLearnedBufferRef.current;
      pendingLearnedBufferRef.current = [];
      void commitLearnedAnswers(buffered);
    }
    if (extensionState.connected) {
      syncVaultToExtension(profile.autofillVault ?? EMPTY_AUTOFILL_VAULT, profile.baseResume);
    }
  }, [extensionState.connected, uid, hasProfile, commitLearnedAnswers]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? null,
    [jobs, selectedJobId]
  );

  // Fetch tailored packet on demand when workbench opens or active job changes
  useEffect(() => {
    if (!uid || !selectedJobId || view !== 'workbench') return;
    let cancelled = false;
    setLoadingPacket(true);
    getTailoredPacket(uid, selectedJobId)
      .then((pkt) => {
        if (!cancelled) setActivePacket(pkt);
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Failed to load packet.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPacket(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uid, selectedJobId, view, showToast]);

  // Compile publication-grade Jake's Resume PDF on the server (LaTeX with PDFKit fallback)
  const handlePrintResume = useCallback(
    async (resume: BaseResume, skillGroups?: JakeSkillGroups, maxPages: 1 | 2 = 2) => {
      try {
        const res = await renderPdfApi({
          kind: 'resume',
          resume,
          skillGroups,
          maxPages,
        });
        downloadBase64Pdf(res.base64, res.fileName);
        showToast(
          res.engine === 'latex'
            ? `Compiled clean LaTeX Jake's Resume PDF (${res.fileName} · ${res.pageCount}p).`
            : `Downloaded crisp vector Jake's Resume PDF (${res.fileName} · ${res.pageCount}p).`,
          'success'
        );
      } catch {
        // Resilient browser print fallback if server is unavailable
        setPrintResume(resume);
        setPrintSkillGroups(skillGroups);
        requestAnimationFrame(() => {
          setTimeout(() => {
            window.print();
          }, 60);
        });
      }
    },
    [showToast]
  );

  const handleQuickPrintPacket = useCallback(
    async (jobId: string) => {
      if (!uid || !profile) return;
      try {
        const pkt = await getTailoredPacket(uid, jobId);
        await handlePrintResume(
          pkt ? pkt.tailoredResume : profile.baseResume,
          pkt?.atsAudit?.skillGroups
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to compile resume PDF.', 'error');
      }
    },
    [uid, profile, handlePrintResume, showToast]
  );

  const handleFetchPacket = useCallback(
    async (jobId: string): Promise<TailoredPacket | null> => {
      if (!uid) return null;
      return getTailoredPacket(uid, jobId);
    },
    [uid]
  );

  const handleToggleEconomyMode = useCallback(
    (enabled: boolean) => {
      setEconomyModePreference(enabled);
      showToast(
        enabled
          ? 'Economy Mode enabled — free boards first & compact tailoring prompts.'
          : 'Economy Mode disabled — AI Web Search first & full tailoring context.',
        'info'
      );
    },
    [showToast]
  );

  const handleResetSessionUsage = useCallback(() => {
    resetSessionUsage();
    showToast('Session API usage counters reset.', 'info');
  }, [showToast]);

  const handleDiscoverJobs = useCallback(
    async (
      customQuery: string,
      options?: { hubId?: string; mode?: DiscoveryMode }
    ) => {
      if (!uid || !profile) return;
      const hubId = options?.hubId;
      const effectiveMode: DiscoveryMode =
        options?.mode ?? (economyMode ? 'free' : 'ai_search');
      setDiscovering(true);
      setDiscoverMode(effectiveMode);
      setActiveFetchingHubId(hubId ?? null);
      try {
        const { jobs: candidates, sources, provider, notice } = await discoverJobsApi({
          targetRoles: profile.targetRoles,
          workModes: profile.workModes,
          experienceLevels: profile.experienceLevels ?? [],
          educationStage: profile.educationStage ?? 'any',
          preferredLocations: profile.preferredLocations,
          locationLeniencyMiles: profile.locationLeniencyMiles,
          customQuery,
          baseSkills: profile.baseResume.skills,
          hubId,
          mode: effectiveMode,
          economyMode,
        });
        setLastSources(sources);
        setLastProvider(provider ?? null);

        const existingKeys = new Set(
          jobs.map((j) => `${j.company.toLowerCase()}::${j.title.toLowerCase()}`)
        );
        const existingUrls = new Set(jobs.map((j) => j.applyUrl.toLowerCase()).filter(Boolean));

        let addedCount = 0;
        for (const cand of candidates) {
          const key = `${cand.company.toLowerCase()}::${cand.title.toLowerCase()}`;
          const urlKey = cand.applyUrl.toLowerCase();
          if (existingKeys.has(key) || (urlKey && existingUrls.has(urlKey))) {
            continue;
          }
          await createJobApplication(uid, cand, 'discovered');
          existingKeys.add(key);
          if (urlKey) existingUrls.add(urlKey);
          addedCount++;
        }

        const sourceNote =
          provider === 'public_boards' && notice ? ` (${notice})` : '';
        showToast(
          addedCount > 0
            ? `Added ${addedCount} live matching ${addedCount === 1 ? 'role' : 'roles'} to your catalog.${sourceNote}`
            : `Search completed — all discovered openings are already in your catalog.${sourceNote}`,
          'success'
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Live job discovery failed.', 'error');
      } finally {
        setDiscovering(false);
        setDiscoverMode(null);
        setActiveFetchingHubId(null);
      }
    },
    [uid, profile, jobs, economyMode, showToast]
  );

  const handleImportedJob = useCallback(
    async (candidate: DiscoveredJobCandidate, queueImmediately: boolean) => {
      if (!uid) return;
      const created = await createJobApplication(
        uid,
        candidate,
        queueImmediately ? 'queued' : 'discovered'
      );
      setSelectedJobId(created.id);
      if (queueImmediately) {
        setView('workbench');
      }
      showToast(`Imported ${created.title} at ${created.company}.`, 'success');
    },
    [uid, showToast]
  );

  const handleTailorJob = useCallback(
    async (job: JobApplication) => {
      if (!uid || !profile) return;
      setTailoringSingle(true);
      try {
        const { packet, matchScore } = await tailorResumeApi({
          baseResume: profile.baseResume,
          educationStage: profile.educationStage ?? 'any',
          economyMode,
          job: {
            title: job.title,
            company: job.company,
            location: job.location,
            workMode: job.workMode,
            experienceLevel: job.experienceLevel,
            requiredEducation: job.requiredEducation,
            locationMatchNote: job.locationMatchNote,
            description: job.description,
            requiredSkills: job.requiredSkills,
          },
        });
        const saved = await saveTailoredPacket(uid, job.id, packet);
        await markJobPacketReady(uid, job.id, matchScore, job.status);
        if (selectedJobId === job.id) {
          setActivePacket(saved);
        }
        const liftNote = packet.atsAudit
          ? ` (Juicebox ${packet.atsAudit.baselineScore}% → ${packet.atsAudit.tailoredScore}%)`
          : '';
        showToast(`Tailored Jake's Resume & packet ready for ${job.company}${liftNote}.`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Resume tailoring failed.', 'error');
      } finally {
        setTailoringSingle(false);
      }
    },
    [uid, profile, selectedJobId, economyMode, showToast]
  );

  const handleRunBatchTailor = useCallback(
    async (queuedJobs: JobApplication[]) => {
      if (!uid || !profile || queuedJobs.length === 0) return;
      setBatchRunning(true);
      let succeeded = 0;
      let failed = 0;
      for (let i = 0; i < queuedJobs.length; i++) {
        const job = queuedJobs[i];
        setBatchProgress({
          current: i + 1,
          total: queuedJobs.length,
          currentTitle: `${job.company} — ${job.title}`,
        });
        try {
          const { packet, matchScore } = await tailorResumeApi({
            baseResume: profile.baseResume,
            educationStage: profile.educationStage ?? 'any',
            economyMode,
            job: {
              title: job.title,
              company: job.company,
              location: job.location,
              workMode: job.workMode,
              experienceLevel: job.experienceLevel,
              requiredEducation: job.requiredEducation,
              locationMatchNote: job.locationMatchNote,
              description: job.description,
              requiredSkills: job.requiredSkills,
            },
          });
          await saveTailoredPacket(uid, job.id, packet);
          await markJobPacketReady(uid, job.id, matchScore, job.status);
          succeeded++;
        } catch {
          failed++;
        }
      }
      setBatchRunning(false);
      setBatchProgress(null);
      showToast(
        failed === 0
          ? `Prepared ${succeeded} tailored application ${succeeded === 1 ? 'packet' : 'packets'}.`
          : `Prepared ${succeeded} packets (${failed} failed — retry anytime).`,
        failed === 0 ? 'success' : 'info'
      );
    },
    [uid, profile, economyMode, showToast]
  );

  const handleSavePacketEdits = useCallback(
    async (
      jobId: string,
      edits: { tailoredResume: BaseResume; coverLetter: string; screeningQA: ScreeningQA[] }
    ) => {
      if (!uid) return;
      await updatePacketEdits(uid, jobId, edits);
      setActivePacket((prev) => (prev ? { ...prev, ...edits } : prev));
      showToast('Tailored packet edits synced to cloud.', 'success');
    },
    [uid, showToast]
  );

  const handleQueueJobs = useCallback(
    async (jobIds: string[]) => {
      if (!uid) return;
      for (const id of jobIds) {
        await updateJobStatus(uid, id, 'queued');
      }
      showToast(`Added ${jobIds.length} ${jobIds.length === 1 ? 'role' : 'roles'} to Auto-Apply Queue.`, 'success');
    },
    [uid, showToast]
  );

  const handleUpdateStatus = useCallback(
    async (jobId: string, status: JobStatus) => {
      if (!uid) return;
      await updateJobStatus(uid, jobId, status);
      if (status === 'applied') {
        showToast('Marked as Applied and logged timestamp.', 'success');
      }
    },
    [uid, showToast]
  );

  const handleUpdateNotes = useCallback(
    async (jobId: string, notes: string) => {
      if (!uid) return;
      await updateJobNotes(uid, jobId, notes);
      showToast('Notes saved.', 'success');
    },
    [uid, showToast]
  );

  const handleDeleteJob = useCallback(
    async (jobId: string) => {
      if (!uid) return;
      await deleteJobAndPacket(uid, jobId);
      if (selectedJobId === jobId) {
        setSelectedJobId(null);
        setActivePacket(null);
      }
      showToast('Removed role from catalog.', 'info');
    },
    [uid, selectedJobId, showToast]
  );

  const handleSavePreferences = useCallback(
    async (prefs: {
      targetRoles: string[];
      workModes: WorkMode[];
      experienceLevels: ExperienceLevel[];
      educationStage: EducationStage;
      preferredLocations: string[];
      locationLeniencyMiles: number;
    }) => {
      const activeUid = uidRef.current;
      if (!activeUid) return;
      await updateUserPreferences(activeUid, prefs);
      setProfile((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...prefs };
        profileRef.current = next;
        return next;
      });
      showToast('Search, scope, experience level, and location preferences saved.', 'success');
    },
    [showToast]
  );

  const handleUpdateLeniencyQuick = useCallback(
    async (miles: number) => {
      const activeUid = uidRef.current;
      const currProfile = profileRef.current;
      if (!activeUid || !currProfile) return;
      const next = {
        targetRoles: currProfile.targetRoles,
        workModes: currProfile.workModes,
        experienceLevels: currProfile.experienceLevels ?? [],
        educationStage: currProfile.educationStage ?? 'any',
        preferredLocations: currProfile.preferredLocations,
        locationLeniencyMiles: miles,
      };
      await updateUserPreferences(activeUid, next);
      setProfile((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, locationLeniencyMiles: miles };
        profileRef.current = updated;
        return updated;
      });
      showToast(
        miles === 0 ? 'Location filter set to exact city only.' : `Location leniency updated to ±${miles} miles.`,
        'info'
      );
    },
    [showToast]
  );

  const handleUpdateExperienceLevelsQuick = useCallback(
    async (levels: ExperienceLevel[]) => {
      const activeUid = uidRef.current;
      const currProfile = profileRef.current;
      if (!activeUid || !currProfile) return;
      const next = {
        targetRoles: currProfile.targetRoles,
        workModes: currProfile.workModes,
        experienceLevels: levels,
        educationStage: currProfile.educationStage ?? 'any',
        preferredLocations: currProfile.preferredLocations,
        locationLeniencyMiles: currProfile.locationLeniencyMiles,
      };
      setProfile((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, experienceLevels: levels };
        profileRef.current = updated;
        return updated;
      });
      await updateUserPreferences(activeUid, next);
      showToast(
        levels.length === 0
          ? 'Experience level filter set to All levels.'
          : `Experience level filter: ${levels.map((l) => EXPERIENCE_LEVEL_LABELS[l]).join(', ')}.`,
        'info'
      );
    },
    [showToast]
  );

  const handleUpdateEducationStageQuick = useCallback(
    async (stage: EducationStage) => {
      const activeUid = uidRef.current;
      const currProfile = profileRef.current;
      if (!activeUid || !currProfile) return;
      const next = {
        targetRoles: currProfile.targetRoles,
        workModes: currProfile.workModes,
        experienceLevels: currProfile.experienceLevels ?? [],
        educationStage: stage,
        preferredLocations: currProfile.preferredLocations,
        locationLeniencyMiles: currProfile.locationLeniencyMiles,
      };
      setProfile((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, educationStage: stage };
        profileRef.current = updated;
        return updated;
      });
      await updateUserPreferences(activeUid, next);
      showToast(
        stage === 'any'
          ? 'Education scope guard disabled (showing all degree levels).'
          : `Strict education scope set to ${EDUCATION_STAGE_SHORT[stage]}.`,
        'info'
      );
    },
    [showToast]
  );

  const handleSaveBaseResume = useCallback(
    async (nextResume: BaseResume) => {
      const activeUid = uidRef.current;
      if (!activeUid) return;
      await updateUserBaseResume(activeUid, nextResume);
      setProfile((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, baseResume: nextResume };
        profileRef.current = updated;
        return updated;
      });
      if (extensionState.connected && profileRef.current) {
        syncVaultToExtension(
          profileRef.current.autofillVault ?? EMPTY_AUTOFILL_VAULT,
          nextResume
        );
      }
      showToast('Master Base Resume saved to cloud.', 'success');
    },
    [extensionState.connected, showToast]
  );

  const handleSaveAutofillVault = useCallback(
    async (
      nextVault: AutofillVault,
      options?: { silent?: boolean; source?: 'autosave' | 'manual' | 'sync' | 'action' }
    ): Promise<AutofillVault> => {
      const activeUid = uidRef.current;
      if (!activeUid) {
        throw new Error('You must be signed in to save the Cloud Autofill Vault.');
      }
      try {
        const savedVault = await updateUserAutofillVault(activeUid, nextVault);
        setProfile((prev) => {
          if (!prev) return prev;
          const updated: UserProfile = { ...prev, autofillVault: savedVault };
          profileRef.current = updated;
          return updated;
        });
        if (extensionState.connected && profileRef.current) {
          syncVaultToExtension(savedVault, profileRef.current.baseResume);
        }
        if (!options?.silent) {
          showToast(
            options?.source === 'sync'
              ? 'Synced resume details into Cloud Autofill Vault.'
              : 'Cloud Autofill Vault saved and synced to Chrome Extension.',
            'success'
          );
        }
        return savedVault;
      } catch (err) {
        const message = formatFirestoreUserError(err);
        if (!options?.silent) {
          showToast(message, 'error');
        }
        throw new Error(message);
      }
    },
    [extensionState.connected, showToast]
  );

  const handleToggleTheme = useCallback(async () => {
    const activeUid = uidRef.current;
    const currProfile = profileRef.current;
    if (!activeUid || !currProfile) return;
    const nextTheme = currProfile.theme === 'dark' ? 'light' : 'dark';
    setProfile((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, theme: nextTheme as 'dark' | 'light' };
      profileRef.current = updated;
      return updated;
    });
    await updateUserTheme(activeUid, nextTheme);
  }, []);

  const requestNavigateView = useCallback(
    (nextView: AppView) => {
      if (nextView === view) {
        setMobileMenuOpen(false);
        return;
      }
      if (view === 'profile' && vaultHasUnsavedChanges) {
        setMobileMenuOpen(false);
        setPendingNavView(nextView);
        return;
      }
      setView(nextView);
      setMobileMenuOpen(false);
    },
    [view, vaultHasUnsavedChanges]
  );

  const handleConfirmSaveAndLeave = useCallback(async () => {
    if (!pendingNavView) return;
    const destination = pendingNavView;
    setNavSavingVault(true);
    try {
      const ok = vaultFlushRef.current ? await vaultFlushRef.current() : true;
      if (ok) {
        setVaultHasUnsavedChanges(false);
        setPendingNavView(null);
        setView(destination);
      } else {
        setPendingNavView(null);
      }
    } finally {
      setNavSavingVault(false);
    }
  }, [pendingNavView]);

  const handleConfirmDiscardAndLeave = useCallback(() => {
    if (!pendingNavView) return;
    const destination = pendingNavView;
    vaultDiscardRef.current?.();
    setVaultHasUnsavedChanges(false);
    setPendingNavView(null);
    setView(destination);
  }, [pendingNavView]);

  const registerVaultControls = useCallback(
    (controls: { flushSave: () => Promise<boolean>; discardChanges: () => void } | null) => {
      vaultFlushRef.current = controls ? controls.flushSave : null;
      vaultDiscardRef.current = controls ? controls.discardChanges : null;
    },
    []
  );

  const handleOpenWorkbench = useCallback((jobId: string) => {
    setSelectedJobId(jobId);
    setView('workbench');
    setMobileMenuOpen(false);
  }, []);

  // Auth loading state
  if (!authReady || (user && profileLoading && !profile)) {
    return (
      <div className="min-h-screen bg-[#0B0E14] text-slate-300 flex items-center justify-center gap-2.5 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
        <span>Loading DeepApply workspace...</span>
      </div>
    );
  }

  // Unauthenticated state
  if (!user || !profile) {
    return <AuthGate />;
  }

  const queuedCount = jobs.filter((j) => j.status === 'queued' || j.status === 'packet_ready').length;
  const appliedCount = jobs.filter(
    (j) => j.status === 'applied' || j.status === 'interview' || j.status === 'offer'
  ).length;

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'feed', label: 'Job Feed', icon: Briefcase, count: jobs.length },
    { id: 'workbench', label: 'Tailor Workbench', icon: FileCode2 },
    { id: 'queue', label: 'Apply Queue', icon: Layers, count: queuedCount },
    { id: 'tracker', label: 'Tracker', icon: ListChecks, count: appliedCount },
    { id: 'profile', label: 'Profile & Resume', icon: UserCircle2 },
  ];

  return (
    <>
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100 flex no-print">
        {/* Desktop Sidebar (240px fixed, Deep-ML matte dark aesthetic) */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-slate-200 dark:border-[#232B3B] bg-white dark:bg-[#0E121B]">
          <div className="h-14 px-5 border-b border-slate-200 dark:border-[#232B3B] flex items-center">
            <button
              type="button"
              onClick={() => requestNavigateView('feed')}
              className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap cursor-pointer"
            >
              DeepApply
            </button>
          </div>

          <nav className="flex-1 p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => requestNavigateView(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-md transition-all duration-150 active:scale-[0.98] whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-slate-100 dark:bg-[#192130] text-slate-900 dark:text-slate-50 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-[#141A26] hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-4 h-4 shrink-0 transition-colors ${
                        active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Economy Mode & Session API Usage Meter */}
          <SidebarUsagePanel
            economyMode={economyMode}
            onToggleEconomyMode={handleToggleEconomyMode}
            usage={sessionUsage}
            onResetUsage={handleResetSessionUsage}
          />

          {/* Account & Theme Footer */}
          <div className="p-3 border-t border-slate-200 dark:border-[#232B3B] space-y-2">
            <div className="px-2.5 py-1.5">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {profile.displayName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {profile.email}
              </p>
            </div>
            <div className="flex items-center justify-between gap-1 pt-1">
              <button
                type="button"
                onClick={handleToggleTheme}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#192130] hover:text-slate-900 dark:hover:text-slate-100 transition-all duration-150 active:scale-[0.98] cursor-pointer"
              >
                {profile.theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" /> Light
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" /> Dark
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#192130] hover:text-rose-600 dark:hover:text-rose-400 transition-all duration-150 active:scale-[0.98] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign out
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/60 animate-modal-backdrop"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 w-64 max-w-[80vw] bg-white dark:bg-[#0E121B] border-r border-slate-200 dark:border-[#232B3B] flex flex-col animate-drawer-enter">
              <div className="h-14 px-4 border-b border-slate-200 dark:border-[#232B3B] flex items-center justify-between">
                <span className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  DeepApply
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-slate-500"
                  aria-label="Close navigation"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => requestNavigateView(item.id)}
                      className={`w-full flex items-center justify-between px-3 py-2.5 text-sm rounded-md transition-all duration-150 active:scale-[0.98] ${
                        active
                          ? 'bg-slate-100 dark:bg-[#192130] text-slate-900 dark:text-slate-50 font-medium'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4" />
                        <span>{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && item.count > 0 && (
                        <span className="font-mono tabular-nums text-xs text-slate-400">
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
              <SidebarUsagePanel
                economyMode={economyMode}
                onToggleEconomyMode={handleToggleEconomyMode}
                usage={sessionUsage}
                onResetUsage={handleResetSessionUsage}
              />
              <div className="p-3 border-t border-slate-200 dark:border-[#232B3B] flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleTheme}
                  className="flex-1 py-2 text-xs rounded-md border border-slate-200 dark:border-[#232B3B]"
                >
                  {profile.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
                </button>
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="flex-1 py-2 text-xs rounded-md border border-slate-200 dark:border-[#232B3B] text-rose-500"
                >
                  Sign out
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Clean 3-Zone Contextual Top Bar */}
          <header className="h-14 border-b border-slate-200 dark:border-[#232B3B] bg-white dark:bg-[#0E121B] px-4 lg:px-6 flex items-center justify-between gap-6 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-[#192130]"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm truncate">
                <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">Workspace</span>
                <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {VIEW_LABELS[view]}
                </h1>
                {view === 'workbench' && selectedJob && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600 hidden md:inline" aria-hidden="true">
                      /
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 truncate hidden md:inline">
                      {selectedJob.company}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Import Job
              </button>
            </div>
          </header>

          {/* Active Workspace View */}
          <main className="flex-1 min-h-0 overflow-y-auto">
            <div key={view} className="animate-view-enter min-h-full">
              {view === 'feed' && (
                <JobFeedView
                  profile={profile}
                  jobs={jobs}
                  discovering={discovering}
                  discoverMode={discoverMode}
                  economyMode={economyMode}
                  activeFetchingHubId={activeFetchingHubId}
                  lastSources={lastSources}
                  lastProvider={lastProvider}
                  onDiscover={handleDiscoverJobs}
                  onOpenImport={() => setImportOpen(true)}
                  onOpenWorkbench={handleOpenWorkbench}
                  onQueueJobs={handleQueueJobs}
                  onUpdateStatus={handleUpdateStatus}
                  onDeleteJob={handleDeleteJob}
                  onUpdateLeniency={handleUpdateLeniencyQuick}
                  onUpdateExperienceLevels={handleUpdateExperienceLevelsQuick}
                  onUpdateEducationStage={handleUpdateEducationStageQuick}
                  onGoToProfile={() => setView('profile')}
                />
              )}

              {view === 'workbench' && (
                <TailorWorkbenchView
                  profile={profile}
                  jobs={jobs}
                  selectedJob={selectedJob}
                  packet={activePacket}
                  loadingPacket={loadingPacket}
                  tailoring={tailoringSingle}
                  onSelectJob={setSelectedJobId}
                  onTailorJob={handleTailorJob}
                  onSavePacketEdits={handleSavePacketEdits}
                  onUpdateStatus={handleUpdateStatus}
                  onUpdateNotes={handleUpdateNotes}
                  onPrintResume={handlePrintResume}
                  onGoToFeed={() => setView('feed')}
                  onGoToProfile={() => setView('profile')}
                />
              )}

              {view === 'queue' && (
                <ApplyQueueView
                  profile={profile}
                  jobs={jobs}
                  batchRunning={batchRunning}
                  batchProgress={batchProgress}
                  extensionState={extensionState}
                  recentLearnedAnswers={recentLearnedAnswers}
                  onRunBatchTailor={handleRunBatchTailor}
                  onOpenWorkbench={handleOpenWorkbench}
                  onQuickPrintPacket={handleQuickPrintPacket}
                  onFetchPacket={handleFetchPacket}
                  onUpdateStatus={handleUpdateStatus}
                  onGoToFeed={() => setView('feed')}
                  onGoToProfile={() => setView('profile')}
                />
              )}

              {view === 'tracker' && (
                <TrackerView
                  jobs={jobs}
                  onUpdateStatus={handleUpdateStatus}
                  onUpdateNotes={handleUpdateNotes}
                  onOpenWorkbench={handleOpenWorkbench}
                />
              )}

              {view === 'profile' && (
                <ProfileResumeView
                  profile={profile}
                  onSavePreferences={handleSavePreferences}
                  onSaveBaseResume={handleSaveBaseResume}
                  onSaveAutofillVault={handleSaveAutofillVault}
                  onVaultDirtyChange={setVaultHasUnsavedChanges}
                  registerVaultControls={registerVaultControls}
                />
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Unsaved Cloud Autofill Vault Navigation Guard Modal */}
      {pendingNavView && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4 no-print animate-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-vault-nav-title"
        >
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] p-5 space-y-4 animate-modal-enter">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2
                  id="unsaved-vault-nav-title"
                  className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Unsaved Cloud Autofill Vault changes
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your latest Vault edits have not finished syncing to the cloud yet. Save before leaving to keep them across sessions.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
              <button
                type="button"
                disabled={navSavingVault}
                onClick={() => setPendingNavView(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-all duration-150 active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                disabled={navSavingVault}
                onClick={handleConfirmDiscardAndLeave}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-all duration-150 active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                Discard &amp; Leave
              </button>
              <button
                type="button"
                disabled={navSavingVault}
                onClick={handleConfirmSaveAndLeave}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-all duration-150 active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                {navSavingVault && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save &amp; Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Job Modal */}
      <ImportJobModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        profile={profile}
        onImported={handleImportedJob}
      />

      {/* Non-blocking Toast */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-2.5 rounded-md border text-xs font-medium flex items-center gap-2.5 no-print animate-toast-enter ${
            toast.tone === 'error'
              ? 'bg-rose-950/95 border-rose-800 text-rose-100'
              : toast.tone === 'success'
              ? 'bg-[#121721] border-emerald-700/70 text-emerald-200'
              : 'bg-[#121721] border-[#2A3447] text-slate-100'
          }`}
        >
          {toast.tone === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Print-Only PDF Sheet (Jake's Resume Layout) */}
      {printResume && (
        <div className="hidden print:block print-only-sheet">
          <ResumeSheet
            resume={printResume}
            skillGroups={printSkillGroups}
            className="!border-0 !rounded-none !px-0 !py-0"
          />
        </div>
      )}
    </>
  );
}
