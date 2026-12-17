import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Chrome,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  FileText,
  FolderCheck,
  FolderOpen,
  Layers,
  Loader2,
  Map as MapIcon,
  Play,
  Printer,
  RefreshCw,
  Rocket,
  Square,
  UserCheck,
  X,
} from 'lucide-react';
import { InternshipMapPanel } from './InternshipMapPanel';
import { YC_WORK_AT_A_STARTUP_URL } from '../data/locationHubs';
import { downloadChromeExtensionZip } from '../lib/chromeExtensionZip';
import {
  advanceExtensionAutoApplyQueue,
  buildQueueItemAsync,
  clearExtensionCustomFolder,
  DEFAULT_AGENT_FILE_SETTINGS,
  isRunningInIframe,
  mergeVaultWithBaseResume,
  openExtensionFolderPicker,
  pingDeepApplyExtension,
  sanitizeDownloadSubfolder,
  startExtensionAutoApplyQueue,
  stopExtensionAutoApplyQueue,
  syncVaultToExtension,
  type AgentFileSettings,
  type ExtensionBridgeState,
} from '../lib/extensionBridge';
import { generateJakeLatex } from '../lib/jakeLatex';
import { downloadTextFile } from '../lib/resumeMarkdown';
import {
  EMPTY_AUTOFILL_VAULT,
  EXPERIENCE_LEVEL_LABELS,
  WORK_MODE_LABELS,
  type JobApplication,
  type JobStatus,
  type LearnedAnswerInput,
  type TailoredPacket,
  type UserProfile,
} from '../types';

const FILE_SETTINGS_STORAGE_KEY = 'deepapply_agent_file_settings_v31';

function loadSavedFileSettings(): AgentFileSettings {
  try {
    const raw = localStorage.getItem(FILE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_AGENT_FILE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AgentFileSettings>;
    return {
      allowSaveAndAttach: parsed.allowSaveAndAttach !== false,
      storageMode: parsed.storageMode === 'custom_folder' ? 'custom_folder' : 'downloads',
      downloadSubfolder: sanitizeDownloadSubfolder(
        parsed.downloadSubfolder || DEFAULT_AGENT_FILE_SETTINGS.downloadSubfolder
      ),
      customFolderName: parsed.customFolderName || '',
    };
  } catch {
    return DEFAULT_AGENT_FILE_SETTINGS;
  }
}

function formatCountdown(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

interface ApplyQueueViewProps {
  profile: UserProfile;
  jobs: JobApplication[];
  batchRunning: boolean;
  batchProgress: { current: number; total: number; currentTitle: string } | null;
  extensionState: ExtensionBridgeState;
  recentLearnedAnswers: LearnedAnswerInput[];
  onRunBatchTailor: (queuedJobs: JobApplication[]) => Promise<void>;
  onOpenWorkbench: (jobId: string) => void;
  onQuickPrintPacket: (jobId: string) => Promise<void>;
  onFetchPacket: (jobId: string) => Promise<TailoredPacket | null>;
  onUpdateStatus: (jobId: string, status: JobStatus) => Promise<void>;
  onGoToFeed: () => void;
  onGoToProfile: () => void;
}

export const ApplyQueueView: React.FC<ApplyQueueViewProps> = ({
  profile,
  jobs,
  batchRunning,
  batchProgress,
  extensionState,
  recentLearnedAnswers,
  onRunBatchTailor,
  onOpenWorkbench,
  onQuickPrintPacket,
  onFetchPacket,
  onUpdateStatus,
  onGoToFeed,
  onGoToProfile,
}) => {
  const queuedJobs = useMemo(() => jobs.filter((j) => j.status === 'queued'), [jobs]);
  const readyJobs = useMemo(() => jobs.filter((j) => j.status === 'packet_ready'), [jobs]);
  const appliedCount = useMemo(
    () =>
      jobs.filter(
        (j) => j.status === 'applied' || j.status === 'interview' || j.status === 'offer'
      ).length,
    [jobs]
  );
  const inIframe = useMemo(() => isRunningInIframe(), []);

  const [queueViewMode, setQueueViewMode] = useState<'queue' | 'map'>('queue');
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [runnerIndex, setRunnerIndex] = useState(0);
  const [runnerPacket, setRunnerPacket] = useState<TailoredPacket | null>(null);
  const [loadingRunnerPacket, setLoadingRunnerPacket] = useState(false);
  const [launchingQueue, setLaunchingQueue] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [autoSubmitEnabled, setAutoSubmitEnabled] = useState(true);
  const [aiAgentEnabled, setAiAgentEnabled] = useState(true);
  const [fileSettings, setFileSettings] = useState<AgentFileSettings>(() => loadSavedFileSettings());
  const [folderNotice, setFolderNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showSetupSteps, setShowSetupSteps] = useState(false);
  const [printingJobId, setPrintingJobId] = useState<string | null>(null);

  const hasBaseResume = Boolean(
    profile.baseResume.fullName ||
      profile.baseResume.experience.length > 0 ||
      profile.baseResume.skills.length > 0 ||
      profile.baseResume.rawText
  );

  // Mirror custom folder authorized inside Agent v3.1 back into local UI state
  useEffect(() => {
    const qs = extensionState.queueStatus;
    if (qs.storageMode === 'custom_folder' && qs.customFolderName) {
      setFileSettings((prev) =>
        prev.storageMode === 'custom_folder' && prev.customFolderName === qs.customFolderName
          ? prev
          : {
              ...prev,
              allowSaveAndAttach: true,
              storageMode: 'custom_folder',
              customFolderName: qs.customFolderName,
            }
      );
      setFolderNotice(null);
    } else if (qs.storageMode === 'downloads' && extensionState.connected) {
      setFileSettings((prev) =>
        prev.storageMode === 'downloads' && !prev.customFolderName
          ? prev
          : { ...prev, storageMode: 'downloads', customFolderName: '' }
      );
    }
  }, [
    extensionState.connected,
    extensionState.queueStatus.storageMode,
    extensionState.queueStatus.customFolderName,
  ]);

  // Persist file settings & sync live to connected extension
  useEffect(() => {
    try {
      localStorage.setItem(FILE_SETTINGS_STORAGE_KEY, JSON.stringify(fileSettings));
    } catch {
      // Ignore storage quota errors
    }
    if (extensionState.connected) {
      syncVaultToExtension(
        profile.autofillVault ?? EMPTY_AUTOFILL_VAULT,
        profile.baseResume,
        fileSettings
      );
    }
  }, [fileSettings, extensionState.connected, profile.autofillVault, profile.baseResume]);

  // Sync runnerIndex when extension advances across queued roles
  useEffect(() => {
    const activeJobId = extensionState.queueStatus.currentJobId;
    if (extensionState.queueStatus.active && activeJobId) {
      const idx = readyJobs.findIndex((j) => j.id === activeJobId);
      if (idx >= 0) {
        setRunnerIndex(idx);
        setRunnerOpen(true);
      }
    }
  }, [extensionState.queueStatus.active, extensionState.queueStatus.currentJobId, readyJobs]);

  const safeRunnerIdx = readyJobs.length > 0 ? Math.min(runnerIndex, readyJobs.length - 1) : 0;
  const currentRunnerJob = runnerOpen ? readyJobs[safeRunnerIdx] ?? null : null;

  useEffect(() => {
    if (!currentRunnerJob) {
      setRunnerPacket(null);
      return;
    }
    let cancelled = false;
    setLoadingRunnerPacket(true);
    onFetchPacket(currentRunnerJob.id)
      .then((pkt) => {
        if (!cancelled) setRunnerPacket(pkt);
      })
      .catch(() => {
        if (!cancelled) setRunnerPacket(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingRunnerPacket(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentRunnerJob?.id, onFetchPacket]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const fetchAllReadyPackets = async (targetJobs: JobApplication[]) => {
    const entries = await Promise.all(
      targetJobs.map(async (job) => {
        try {
          const pkt = await onFetchPacket(job.id);
          return [job.id, pkt] as const;
        } catch {
          return [job.id, null] as const;
        }
      })
    );
    return Object.fromEntries(entries) as Record<string, TailoredPacket | null>;
  };

  const isV35Connected =
    extensionState.connected &&
    Boolean(extensionState.version && parseFloat(extensionState.version) >= 3.5);

  const handleChooseAnyFolder = async () => {
    setFolderNotice(null);
    if (isV35Connected) {
      openExtensionFolderPicker();
      return;
    }

    // Standalone tab fallback if extension isn't installed yet
    const winWithPicker = window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: string }) => Promise<{ name: string }>;
    };
    if (!inIframe && typeof winWithPicker.showDirectoryPicker === 'function') {
      try {
        const handle = await winWithPicker.showDirectoryPicker({ mode: 'readwrite' });
        setFileSettings((prev) => ({
          ...prev,
          allowSaveAndAttach: true,
          storageMode: 'custom_folder',
          customFolderName: handle.name,
        }));
        setFolderNotice(
          `Selected "${handle.name}". Load Agent v3.5 (.zip) to write PDFs automatically during auto-apply runs.`
        );
      } catch {
        // User cancelled native picker
      }
      return;
    }

    setShowSetupSteps(true);
    setFolderNotice(
      'Load Agent v3.5 (.zip) in chrome://extensions first so Chrome can open the native OS folder picker from inside the preview pane.'
    );
  };

  const handleUseDownloadsFallback = () => {
    setFileSettings((prev) => ({
      ...prev,
      storageMode: 'downloads',
      customFolderName: '',
    }));
    if (extensionState.connected) {
      clearExtensionCustomFolder();
    }
  };

  const handleQuickPdfClick = async (jobId: string) => {
    setPrintingJobId(jobId);
    try {
      await onQuickPrintPacket(jobId);
    } finally {
      setPrintingJobId((curr) => (curr === jobId ? null : curr));
    }
  };

  // Autonomous 1-click Run AI Apply Agent: compiles real LaTeX/PDFKit Jake Resume & Cover Letter PDFs, pushes full queue to Agent v3.3
  const handleRunAutoApplyRunner = async (startFromIdx = 0) => {
    if (readyJobs.length === 0) return;
    setRunnerIndex(startFromIdx);
    setRunnerOpen(true);

    const orderedJobs = [
      ...readyJobs.slice(startFromIdx),
      ...readyJobs.slice(0, startFromIdx),
    ].filter((j) => Boolean(j.applyUrl));

    if (!extensionState.connected || orderedJobs.length === 0) {
      if (!extensionState.connected) {
        pingDeepApplyExtension();
        setShowSetupSteps(true);
      }
      return;
    }

    setLaunchingQueue(true);
    try {
      const sanitizedSettings: AgentFileSettings = {
        allowSaveAndAttach: fileSettings.allowSaveAndAttach,
        storageMode: fileSettings.storageMode,
        downloadSubfolder: sanitizeDownloadSubfolder(fileSettings.downloadSubfolder),
        customFolderName: fileSettings.customFolderName || '',
      };
      const packetsMap = await fetchAllReadyPackets(orderedJobs);
      const queue = await Promise.all(
        orderedJobs.map((job) =>
          buildQueueItemAsync(job, packetsMap[job.id] ?? null, profile.baseResume, {
            includePdfs: sanitizedSettings.allowSaveAndAttach,
          })
        )
      );
      const mergedVault = mergeVaultWithBaseResume(profile.autofillVault, profile.baseResume);
      startExtensionAutoApplyQueue({
        queue,
        vault: mergedVault,
        baseResume: profile.baseResume,
        autoSubmit: autoSubmitEnabled,
        autoSubmitDelaySeconds: 60,
        aiAgentEnabled,
        fileSettings: sanitizedSettings,
      });
    } finally {
      setLaunchingQueue(false);
    }
  };

  const handleDownloadExtensionV33 = async () => {
    setDownloadingZip(true);
    try {
      const sanitizedSettings: AgentFileSettings = {
        allowSaveAndAttach: fileSettings.allowSaveAndAttach,
        storageMode: fileSettings.storageMode,
        downloadSubfolder: sanitizeDownloadSubfolder(fileSettings.downloadSubfolder),
        customFolderName: fileSettings.customFolderName || '',
      };
      const packetsMap = readyJobs.length > 0 ? await fetchAllReadyPackets(readyJobs) : {};
      const activeJob = currentRunnerJob ?? readyJobs[0] ?? null;
      const activePkt = activeJob ? packetsMap[activeJob.id] ?? runnerPacket : null;
      const prebuiltQueue = await Promise.all(
        readyJobs
          .filter((j) => Boolean(j.applyUrl))
          .map((job) =>
            buildQueueItemAsync(job, packetsMap[job.id] ?? null, profile.baseResume, {
              includePdfs: sanitizedSettings.allowSaveAndAttach,
            })
          )
      );
      downloadChromeExtensionZip(
        profile.autofillVault,
        activeJob,
        activePkt,
        profile.baseResume,
        readyJobs,
        packetsMap,
        sanitizedSettings,
        prebuiltQueue
      );
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleDownloadLatex = (job: JobApplication, pkt: TailoredPacket | null) => {
    const resume = pkt ? pkt.tailoredResume : profile.baseResume;
    const slug = `${job.company}-${job.title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 48);
    downloadTextFile(`jake-resume-${slug}.tex`, generateJakeLatex(resume, pkt?.atsAudit?.skillGroups));
  };

  const handleMarkAppliedAndAdvance = async (job: JobApplication) => {
    if (extensionState.connected && extensionState.queueStatus.active) {
      advanceExtensionAutoApplyQueue();
      return;
    }
    await onUpdateStatus(job.id, 'applied');
    if (safeRunnerIdx >= readyJobs.length - 1) {
      setRunnerIndex(0);
      if (readyJobs.length <= 1) {
        setRunnerOpen(false);
      }
    }
  };

  const extRunning = extensionState.connected && extensionState.queueStatus.active;
  const savedQaCount = (profile.autofillVault?.customAnswers || []).length;
  const contextualCount = (profile.autofillVault?.contextualAnswers || []).length;
  const cleanFolderPreview = sanitizeDownloadSubfolder(fileSettings.downloadSubfolder);
  const usingCustomFolder =
    fileSettings.storageMode === 'custom_folder' && Boolean(fileSettings.customFolderName);
  const needsFolderReauth =
    usingCustomFolder &&
    isV35Connected &&
    extensionState.queueStatus.customFolderAuthorized === false;

  return (
    <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-6 space-y-6">
      {/* Queue Execution Header */}
      <section className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Auto-Apply Queue &amp; AI Computer-Control Agent
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
            Compiles clean LaTeX Jake Resume &amp; Cover Letter PDFs, clicks Apply CTAs before touching forms, ignores job-alert email boxes, handles YC Work at a Startup login gates cleanly, and auto-submits after a 1-minute review window.
          </p>
          <div className="pt-1 flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="text-amber-600 dark:text-amber-400">
              {queuedJobs.length} waiting to tailor
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-blue-600 dark:text-blue-400">
              {readyJobs.length} ready to apply
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-600 dark:text-emerald-400">
              {appliedCount} applied+
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                isV35Connected
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : extensionState.connected
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              {isV35Connected
                ? `AI Agent v${extensionState.version} connected${inIframe ? ' · preview bridge' : ''}`
                : extensionState.connected
                ? `Extension v${extensionState.version} detected (upgrade to v3.5)`
                : inIframe
                ? 'Agent v3.5 not detected in preview pane'
                : 'Agent v3.5 not detected'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Queue Workbench vs Google Maps Toggle */}
          <div
            role="group"
            aria-label="Apply Queue display mode"
            className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-[#0E121B] border border-slate-200 dark:border-[#232B3B]"
          >
            <button
              type="button"
              onClick={() => setQueueViewMode('queue')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                queueViewMode === 'queue'
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Queue
            </button>
            <button
              type="button"
              onClick={() => setQueueViewMode('map')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                queueViewMode === 'map'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Google Map
            </button>
          </div>

          {extRunning ? (
            <button
              type="button"
              onClick={() => stopExtensionAutoApplyQueue()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              Stop AI Agent
            </button>
          ) : (
            readyJobs.length > 0 && (
              <button
                type="button"
                disabled={launchingQueue}
                onClick={() => handleRunAutoApplyRunner(0)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {launchingQueue ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Rocket className="w-3.5 h-3.5" />
                )}
                {launchingQueue
                  ? 'Building PDFs & Syncing...'
                  : `Run AI Apply Agent (${readyJobs.length})`}
              </button>
            )
          )}

          {!hasBaseResume ? (
            <button
              type="button"
              onClick={onGoToProfile}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer"
            >
              Upload Base Resume First
            </button>
          ) : (
            <button
              type="button"
              disabled={batchRunning || queuedJobs.length === 0}
              onClick={() => onRunBatchTailor(queuedJobs)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {batchRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {batchRunning && batchProgress
                ? `Tailoring ${batchProgress.current}/${batchProgress.total}...`
                : `Tailor All Queued (${queuedJobs.length})`}
            </button>
          )}
        </div>
      </section>

      <div key={queueViewMode} className="animate-panel-reveal space-y-6">
      {queueViewMode === 'map' ? (
        <InternshipMapPanel
          jobs={jobs}
          defaultScope="queue_and_applied"
          contextLabel="Queue & Applied Internships Map"
          onOpenWorkbench={onOpenWorkbench}
          onUpdateStatus={onUpdateStatus}
          onGoToFeed={onGoToFeed}
        />
      ) : (
        <>
      {/* Pre-Flight Account Setup Reminder */}
      <section className="bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <UserCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
            <p className="font-semibold">
              Visit job sites and sign into your accounts in Chrome before running Auto-Apply
            </p>
            <p className="text-amber-800/90 dark:text-amber-300/90">
              For Y Combinator startups, create/sign into your Work at a Startup profile first so internships, custom filters, and founder applications load smoothly.
            </p>
          </div>
        </div>
        <a
          href={YC_WORK_AT_A_STARTUP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0"
        >
          YC Work at a Startup (Internships + Filters)
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </section>

      {/* AI Computer-Control Extension v3.5 & Anywhere-on-Disk Folder Controls */}
      <section className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Chrome className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                DeepApply AI Agent Extension v3.5 (New-Tab Carryover · Post-Apply Fill-First · Code Filter · LaTeX PDFs)
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Follows Apply Now into newly opened tabs, prioritizes fill-in fields while ignoring leftover Apply buttons, never memorizes verification/one-time codes, and syncs your Cloud Autofill Vault ({savedQaCount} keepsake Q&amp;As · {contextualCount} contextual trends) two-way.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isV35Connected && (
              <button
                type="button"
                onClick={() => pingDeepApplyExtension()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Check Bridge
              </button>
            )}
            <button
              type="button"
              onClick={onGoToProfile}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Autofill Vault
            </button>
            <button
              type="button"
              onClick={() => setShowSetupSteps((s) => !s)}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showSetupSteps ? 'Hide Setup' : 'Install / Upgrade'}
            </button>
            <button
              type="button"
              disabled={downloadingZip}
              onClick={handleDownloadExtensionV33}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              {downloadingZip ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {downloadingZip ? 'Compiling PDFs...' : 'Download Agent v3.5 (.zip)'}
            </button>
          </div>
        </div>

        {/* Agent Permissions & Anywhere-on-Disk Folder Picker Bar */}
        <div className="pt-3 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={fileSettings.allowSaveAndAttach}
                  onChange={(e) =>
                    setFileSettings((prev) => ({ ...prev, allowSaveAndAttach: e.target.checked }))
                  }
                  className="rounded border-slate-300 dark:border-slate-700 text-emerald-600"
                />
                <span className="font-medium">
                  Authorize PDF save &amp; auto-attach to portals
                </span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={aiAgentEnabled}
                  onChange={(e) => setAiAgentEnabled(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                />
                <span>Gemini Vision + DOM Agent</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoSubmitEnabled}
                  onChange={(e) => setAutoSubmitEnabled(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-emerald-600"
                />
                <span>Auto-submit after 1-min review</span>
              </label>
            </div>
          </div>

          {/* Anywhere-on-Disk Folder Destination Row */}
          {fileSettings.allowSaveAndAttach && (
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderCheck
                  className={`w-4 h-4 shrink-0 ${
                    usingCustomFolder && !needsFolderReauth
                      ? 'text-emerald-500'
                      : needsFolderReauth
                      ? 'text-amber-500'
                      : 'text-blue-500'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                    {usingCustomFolder ? (
                      <>
                        Authorized Folder:{' '}
                        <span className="font-mono text-emerald-600 dark:text-emerald-400">
                          {fileSettings.customFolderName}/&lt;Company&gt;/
                        </span>
                        {needsFolderReauth && (
                          <span className="ml-2 text-amber-600 dark:text-amber-400">
                            (Click Re-authorize after browser restart)
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        PDF Destination:{' '}
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          Downloads/{cleanFolderPreview}/&lt;Company&gt;/
                        </span>
                      </>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pick any folder anywhere on Desktop, Documents, cloud drives, or another disk using Chrome&apos;s native folder picker.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!usingCustomFolder && (
                  <input
                    type="text"
                    value={fileSettings.downloadSubfolder}
                    onChange={(e) =>
                      setFileSettings((prev) => ({ ...prev, downloadSubfolder: e.target.value }))
                    }
                    onBlur={() =>
                      setFileSettings((prev) => ({
                        ...prev,
                        downloadSubfolder: sanitizeDownloadSubfolder(prev.downloadSubfolder),
                      }))
                    }
                    placeholder="DeepApply-Packets"
                    aria-label="Fallback Chrome Downloads subfolder"
                    className="w-36 px-2 py-1 text-xs font-mono rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#2A3447] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                )}
                <button
                  type="button"
                  onClick={handleChooseAnyFolder}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    needsFolderReauth
                      ? 'bg-amber-600 text-white hover:bg-amber-500'
                      : 'bg-blue-600 text-white hover:bg-blue-500'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  {needsFolderReauth
                    ? 'Re-authorize Folder'
                    : usingCustomFolder
                    ? 'Change Folder...'
                    : 'Choose Any Folder...'}
                </button>
                {usingCustomFolder && (
                  <button
                    type="button"
                    onClick={handleUseDownloadsFallback}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E2636] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Use Downloads
                  </button>
                )}
              </div>
            </div>
          )}

          {folderNotice && (
            <p className="text-xs text-amber-600 dark:text-amber-400">{folderNotice}</p>
          )}
        </div>

        {/* Iframe & Extension Diagnostic Helper when not connected */}
        {!isV35Connected && (
          <div className="px-3.5 py-2.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-amber-800 dark:text-amber-300">
              {extensionState.connected
                ? `Agent v${extensionState.version} is loaded. Upgrade to Agent v3.5 (.zip) for new-tab Apply Now carryover, post-apply fill-first logic, and verification-code filtering.`
                : inIframe
                ? 'Running inside preview pane: unzip Agent v3.5 (.zip), click Load Unpacked in chrome://extensions, then return here (reconnects automatically).'
                : 'Unzip Agent v3.5 (.zip) and load the unpacked folder in chrome://extensions, then click Check Bridge.'}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleDownloadExtensionV33}
                className="font-semibold text-amber-900 dark:text-amber-200 underline whitespace-nowrap cursor-pointer"
              >
                Download v3.5 (.zip)
              </button>
              {inIframe && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap"
                >
                  Open Standalone Tab
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        )}

        {showSetupSteps && (
          <div className="pt-3 border-t border-slate-200 dark:border-[#1E2636] grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B]">
              <p className="font-semibold text-slate-800 dark:text-slate-100">
                1. Load Agent v3.5 in Chrome
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Extract the zip, open <span className="font-mono">chrome://extensions</span>, remove any older v2/v3.0–v3.4 extension, turn on Developer Mode, click Load Unpacked, and select <span className="font-mono">deepapply-agent-v3.5</span>.
              </p>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B]">
              <p className="font-semibold text-slate-800 dark:text-slate-100">
                2. Sign Into Job Sites &amp; Pick Folder
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Sign into account-gated boards (like YC Work at a Startup) in Chrome first. Then return here until you see <span className="font-mono text-emerald-500">AI Agent v3.5.0 connected</span> and click <span className="font-semibold">Choose Any Folder...</span>.
              </p>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B]">
              <p className="font-semibold text-slate-800 dark:text-slate-100">
                3. Click Run AI Apply Agent
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Follows Apply Now into new tabs, looks first for fill-in material (ignoring Apply buttons post-apply), skips verification/one-time codes, attaches LaTeX Jake PDFs, and auto-submits after 1:00.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Live AI Agent Telemetry, PDF Status, 60s Countdown & Keepsake Learning Banner */}
      {(extRunning ||
        extensionState.queueStatus.phase === 'complete' ||
        recentLearnedAnswers.length > 0) && (
        <section className="bg-white dark:bg-[#121721] border border-emerald-500/40 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <Bot className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {extensionState.queueStatus.phase === 'complete'
                    ? 'AI Agent Queue Run Completed'
                    : `Live AI Agent · Role ${Math.min(
                        extensionState.queueStatus.currentIndex + 1,
                        Math.max(1, extensionState.queueStatus.total)
                      )} of ${extensionState.queueStatus.total}${
                        extensionState.queueStatus.currentCompany
                          ? ` · ${extensionState.queueStatus.currentCompany}`
                          : ''
                      }`}
                </p>
              </div>
              {extensionState.queueStatus.agentThought && (
                <p className="text-xs text-blue-600 dark:text-blue-400">
                  {extensionState.queueStatus.agentStep
                    ? `Step ${extensionState.queueStatus.agentStep} · `
                    : ''}
                  {extensionState.queueStatus.agentThought}
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {extensionState.queueStatus.message || 'Connected to portal tab.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums shrink-0">
              <span className="text-emerald-600 dark:text-emerald-400">
                {extensionState.queueStatus.filledCount ?? 0} filled
              </span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="text-amber-600 dark:text-amber-400">
                {extensionState.queueStatus.blankCount ?? 0} blank
              </span>
              {extensionState.queueStatus.pdfAttached && (
                <>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">PDF attached</span>
                </>
              )}
              {(extensionState.queueStatus.countdownSeconds ?? 0) > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="text-blue-600 dark:text-blue-400 font-semibold">
                    Submit in {formatCountdown(extensionState.queueStatus.countdownSeconds ?? 0)}
                  </span>
                </>
              )}
              {recentLearnedAnswers.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="text-blue-600 dark:text-blue-400">
                    +{recentLearnedAnswers.length} keepsake
                  </span>
                </>
              )}
              {extRunning && (
                <button
                  type="button"
                  onClick={() => advanceExtensionAutoApplyQueue()}
                  className="px-2.5 py-1 font-sans text-xs font-semibold rounded bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
                >
                  Mark Applied &amp; Next →
                </button>
              )}
            </div>
          </div>

          {extensionState.queueStatus.pdfSavedPaths &&
            extensionState.queueStatus.pdfSavedPaths.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-[#1E2636] text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                <span className="text-emerald-600 dark:text-emerald-400 font-sans font-medium">
                  Saved PDFs:
                </span>
                {extensionState.queueStatus.pdfSavedPaths.map((p, idx) => (
                  <span key={`${p}-${idx}`}>{p}</span>
                ))}
              </div>
            )}

          {recentLearnedAnswers.length > 0 && (
            <div className="pt-2.5 border-t border-slate-200 dark:border-[#1E2636] text-xs space-y-1">
              <p className="font-medium text-slate-700 dark:text-slate-300">
                Recognized Answers Promoted to Vault &amp; Contextual Trend Log:
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                {recentLearnedAnswers.slice(-5).map((qa, i) => (
                  <span key={`${qa.label}-${i}`}>
                    <span className="text-slate-700 dark:text-slate-200 font-medium">
                      {qa.label}:
                    </span>{' '}
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      {qa.answer.slice(0, 60)}
                    </span>
                    {qa.company ? (
                      <span className="text-slate-400"> ({qa.company})</span>
                    ) : null}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Guided Sequential Auto-Apply Runner Deck */}
      {runnerOpen && currentRunnerJob && (
        <section className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#1E2636] pb-3.5">
            <div>
              <p className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                ACTIVE ROLE · {safeRunnerIdx + 1} OF {readyJobs.length}
              </p>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {currentRunnerJob.title} — {currentRunnerJob.company}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {WORK_MODE_LABELS[currentRunnerJob.workMode]} · {currentRunnerJob.location} ·{' '}
                <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                  {currentRunnerJob.matchScore}% Fit
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={printingJobId === currentRunnerJob.id}
                onClick={() => handleQuickPdfClick(currentRunnerJob.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {printingJobId === currentRunnerJob.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Printer className="w-3.5 h-3.5" />
                )}
                {printingJobId === currentRunnerJob.id ? 'Compiling...' : 'Jake PDF'}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadLatex(currentRunnerJob, runnerPacket)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileCode className="w-3.5 h-3.5" />
                .tex
              </button>
              {currentRunnerJob.applyUrl && (
                <a
                  href={currentRunnerJob.applyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Portal
                </a>
              )}
              <button
                type="button"
                onClick={() => handleMarkAppliedAndAdvance(currentRunnerJob)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Mark Applied &amp; Next
              </button>
            </div>
          </div>

          {loadingRunnerPacket ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading tailored packet &amp; screening answers...
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Tailored Cover Letter (Auto-Saved &amp; Attached as PDF)
                  </span>
                  {runnerPacket?.coverLetter && (
                    <button
                      type="button"
                      onClick={() => handleCopy('runner-cover', runnerPacket.coverLetter)}
                      className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {copiedKey === 'runner-cover' ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedKey === 'runner-cover' ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap max-h-44 overflow-y-auto">
                  {runnerPacket?.coverLetter || 'No cover letter generated yet.'}
                </p>
              </div>

              <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] space-y-2.5 max-h-56 overflow-y-auto">
                <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                  Role Screening Q&amp;A ({runnerPacket?.screeningQA.length || 0} · Synced to AI Agent)
                </span>
                {(runnerPacket?.screeningQA || []).map((qa, i) => (
                  <div
                    key={i}
                    className="pb-2 border-b border-slate-200 dark:border-[#1E2636] last:border-0 last:pb-0 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {qa.question}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(`runner-qa-${i}`, qa.answer)}
                        className="text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                      >
                        {copiedKey === `runner-qa-${i}` ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{qa.answer}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {readyJobs.length > 1 && (
            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                disabled={safeRunnerIdx === 0}
                onClick={() => setRunnerIndex((i) => Math.max(0, i - 1))}
                className="text-slate-600 dark:text-slate-300 hover:underline disabled:opacity-40 cursor-pointer"
              >
                ← Previous Ready Role
              </button>
              <button
                type="button"
                disabled={safeRunnerIdx >= readyJobs.length - 1}
                onClick={() => setRunnerIndex((i) => Math.min(readyJobs.length - 1, i + 1))}
                className="text-slate-600 dark:text-slate-300 hover:underline disabled:opacity-40 cursor-pointer"
              >
                Skip to Next Role →
              </button>
            </div>
          )}
        </section>
      )}

      {batchRunning && batchProgress && (
        <div className="bg-white dark:bg-[#121721] border border-blue-500/40 rounded-lg px-5 py-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800 dark:text-slate-100">
              Generating JobOwl + Juicebox tailored packet for {batchProgress.currentTitle}
            </span>
            <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
              {batchProgress.current} / {batchProgress.total}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-200 dark:bg-[#1E2636] rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-300"
              style={{
                width: `${Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Ready to Submit Deck */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ready to Apply ({readyJobs.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            LaTeX Jake PDF + Cover Letter PDF + Q&amp;A auto-attached by AI Agent v3.5
          </span>
        </div>

        {readyJobs.length === 0 ? (
          <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg px-6 py-10 text-center space-y-2">
            <Layers className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No tailored packets waiting for submission
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Queue roles from your Job Feed and run batch tailoring to prepare ready-to-submit packets here.
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg divide-y divide-slate-100 dark:divide-[#1C2333]">
            {readyJobs.map((job, idx) => (
              <div
                key={job.id}
                className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-[#171E2C] transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenWorkbench(job.id)}
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                    >
                      {job.title}
                    </button>
                    <span className="font-mono tabular-nums text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                      {job.matchScore}% Fit
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {job.company}
                    {job.experienceLevel && (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span>{' '}
                        {EXPERIENCE_LEVEL_LABELS[job.experienceLevel]}
                      </>
                    )}{' '}
                    <span aria-hidden="true">·</span> {WORK_MODE_LABELS[job.workMode]}{' '}
                    <span aria-hidden="true">·</span> {job.location}
                    {job.locationMatchNote ? ` (${job.locationMatchNote})` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRunAutoApplyRunner(idx)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Rocket className="w-3.5 h-3.5" />
                    AI Apply
                  </button>
                  <button
                    type="button"
                    disabled={printingJobId === job.id}
                    onClick={() => handleQuickPdfClick(job.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {printingJobId === job.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Printer className="w-3.5 h-3.5" />
                    )}
                    {printingJobId === job.id ? 'Compiling...' : 'Jake PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenWorkbench(job.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Inspect
                  </button>
                  {job.applyUrl && (
                    <a
                      href={job.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Portal
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(job.id, 'applied')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark Applied
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Queued Waiting for Tailoring */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Queued for AI Tailoring ({queuedJobs.length})
          </h3>
          <button
            type="button"
            onClick={onGoToFeed}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Add more from Job Feed
          </button>
        </div>

        {queuedJobs.length === 0 ? (
          <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg px-6 py-8 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No roles waiting in the tailoring queue.
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg divide-y divide-slate-100 dark:divide-[#1C2333]">
            {queuedJobs.map((job) => (
              <div
                key={job.id}
                className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-[#171E2C] transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {job.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {job.company} <span aria-hidden="true">·</span> {job.location}{' '}
                    <span aria-hidden="true">·</span>{' '}
                    <span className="font-mono tabular-nums">{job.matchScore}% Fit</span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenWorkbench(job.id)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2636] transition-colors cursor-pointer"
                  >
                    Tailor Now
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(job.id, 'discovered')}
                    aria-label="Remove from queue"
                    className="p-1.5 rounded text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
        </>
      )}
      </div>
    </div>
  );
};
