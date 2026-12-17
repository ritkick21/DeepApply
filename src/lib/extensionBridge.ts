import {
  EMPTY_AUTOFILL_VAULT,
  type AutofillVault,
  type BaseResume,
  type JobApplication,
  type LearnedAnswerInput,
  type TailoredPacket,
} from '../types';
import { renderPdfApi } from './api';
import { detectJdRequiresOnePage } from './jakeLatex';
import {
  generateCoverLetterPdfBase64,
  generateJakeResumePdfBase64,
} from './pdfGenerator';

export interface AgentFileSettings {
  allowSaveAndAttach: boolean;
  storageMode: 'custom_folder' | 'downloads';
  downloadSubfolder: string;
  customFolderName?: string;
}

export const DEFAULT_AGENT_FILE_SETTINGS: AgentFileSettings = {
  allowSaveAndAttach: true,
  storageMode: 'downloads',
  downloadSubfolder: 'DeepApply-Packets',
  customFolderName: '',
};

export function sanitizeDownloadSubfolder(raw: string): string {
  const parts = String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => segment.replace(/[^a-zA-Z0-9._ -]/g, '').trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  return parts.length > 0 ? parts.slice(0, 4).join('/') : 'DeepApply-Packets';
}

export function isRunningInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export interface ExtensionQueueItem {
  jobId: string;
  company: string;
  title: string;
  applyUrl: string;
  location: string;
  workMode: string;
  description?: string;
  coverLetter: string;
  screeningQA: Array<{ question: string; answer: string }>;
  tailoredResume: BaseResume;
  resumePdfBase64?: string;
  resumeFileName?: string;
  coverLetterPdfBase64?: string;
  coverLetterFileName?: string;
}

export interface ExtensionQueueStatus {
  active: boolean;
  phase:
    | 'idle'
    | 'opening'
    | 'filling'
    | 'ai_reasoning'
    | 'waiting_user'
    | 'countdown'
    | 'submitted'
    | 'complete';
  currentIndex: number;
  total: number;
  currentJobId?: string;
  currentCompany?: string;
  currentTitle?: string;
  filledCount?: number;
  blankCount?: number;
  learnedCount?: number;
  message?: string;
  agentThought?: string;
  agentStep?: number;
  pdfAttached?: boolean;
  pdfSavedPaths?: string[];
  countdownSeconds?: number;
  mode?: 'ai_agent' | 'rules';
  storageMode?: 'custom_folder' | 'downloads';
  customFolderName?: string;
  customFolderAuthorized?: boolean;
}

export interface ExtensionBridgeState {
  connected: boolean;
  version: string | null;
  queueStatus: ExtensionQueueStatus;
}

export const INITIAL_QUEUE_STATUS: ExtensionQueueStatus = {
  active: false,
  phase: 'idle',
  currentIndex: 0,
  total: 0,
};

export function mergeVaultWithBaseResume(
  vault: AutofillVault | undefined,
  baseResume: BaseResume
): AutofillVault {
  const base: AutofillVault = { ...EMPTY_AUTOFILL_VAULT, ...(vault ?? {}) };
  const nameParts = (baseResume.fullName || '').trim().split(/\s+/).filter(Boolean);
  const derivedFirst = nameParts[0] || '';
  const derivedLast = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

  const links = baseResume.links || [];
  const findLink = (re: RegExp) => {
    const match = links.find((l) => re.test(l));
    if (!match) return '';
    return /^https?:\/\//i.test(match) ? match : `https://${match}`;
  };

  const locParts = (baseResume.location || '').split(',').map((s) => s.trim());
  const firstEdu = baseResume.education?.[0];
  const gpaMatch = (firstEdu?.details || '').match(/gpa[:\s]*([0-4]\.\d{1,2})/i);

  return {
    ...base,
    firstName: base.firstName || derivedFirst,
    lastName: base.lastName || derivedLast,
    email: base.email || baseResume.email || '',
    phone: base.phone || baseResume.phone || '',
    city: base.city || locParts[0] || '',
    state: base.state || locParts[1] || '',
    linkedinUrl: base.linkedinUrl || findLink(/linkedin\.com/i),
    githubUrl: base.githubUrl || findLink(/github\.com/i),
    portfolioUrl:
      base.portfolioUrl ||
      findLink(/^(?!.*(linkedin\.com|github\.com)).+\.[a-z]{2,}/i),
    school: base.school || firstEdu?.school || '',
    degree: base.degree || firstEdu?.degree || 'Bachelor of Science',
    graduationDate: base.graduationDate || firstEdu?.dates || '',
    gpa: base.gpa || (gpaMatch ? gpaMatch[1] : ''),
    customAnswers: Array.isArray(base.customAnswers) ? base.customAnswers : [],
    contextualAnswers: Array.isArray(base.contextualAnswers) ? base.contextualAnswers : [],
  };
}

export function buildQueueItem(
  job: JobApplication,
  packet: TailoredPacket | null,
  fallbackResume: BaseResume,
  options?: { includePdfs?: boolean }
): ExtensionQueueItem {
  const effectiveResume = packet?.tailoredResume || fallbackResume;
  const coverLetter = packet?.coverLetter || '';
  const includePdfs = options?.includePdfs !== false;

  let resumePdfBase64: string | undefined;
  let resumeFileName: string | undefined;
  let coverLetterPdfBase64: string | undefined;
  let coverLetterFileName: string | undefined;

  if (includePdfs) {
    try {
      const resumePdf = generateJakeResumePdfBase64(
        effectiveResume,
        packet?.atsAudit?.skillGroups
      );
      resumePdfBase64 = resumePdf.base64;
      resumeFileName = resumePdf.fileName;
    } catch {
      // Ignore PDF generation failure for incomplete resume
    }
    if (coverLetter.trim().length > 20) {
      try {
        const clPdf = generateCoverLetterPdfBase64(
          effectiveResume,
          job.company,
          job.title,
          coverLetter
        );
        coverLetterPdfBase64 = clPdf.base64;
        coverLetterFileName = clPdf.fileName;
      } catch {
        // Ignore cover letter PDF failure
      }
    }
  }

  return {
    jobId: job.id,
    company: job.company,
    title: job.title,
    applyUrl: job.applyUrl,
    location: job.location,
    workMode: job.workMode,
    description: (job.description || '').slice(0, 2200),
    coverLetter,
    screeningQA: packet?.screeningQA || [],
    tailoredResume: effectiveResume,
    ...(resumePdfBase64 ? { resumePdfBase64, resumeFileName } : {}),
    ...(coverLetterPdfBase64 ? { coverLetterPdfBase64, coverLetterFileName } : {}),
  };
}

/**
 * Preferred async queue item builder: compiles publication-grade Jake's Resume & Cover Letter PDFs
 * on the server via pdflatex (with exact AFM PDFKit fallback), falling back to local generation
 * only if the server endpoint is unreachable.
 */
export async function buildQueueItemAsync(
  job: JobApplication,
  packet: TailoredPacket | null,
  fallbackResume: BaseResume,
  options?: { includePdfs?: boolean }
): Promise<ExtensionQueueItem> {
  const effectiveResume = packet?.tailoredResume || fallbackResume;
  const coverLetter = packet?.coverLetter || '';
  const includePdfs = options?.includePdfs !== false;

  let resumePdfBase64: string | undefined;
  let resumeFileName: string | undefined;
  let coverLetterPdfBase64: string | undefined;
  let coverLetterFileName: string | undefined;

  if (includePdfs) {
    const resumeTask = renderPdfApi({
      kind: 'resume',
      resume: effectiveResume,
      skillGroups: packet?.atsAudit?.skillGroups,
      maxPages: detectJdRequiresOnePage(job.description || '') ? 1 : 2,
    }).catch(() => {
      try {
        const fallback = generateJakeResumePdfBase64(
          effectiveResume,
          packet?.atsAudit?.skillGroups
        );
        return { base64: fallback.base64, fileName: fallback.fileName };
      } catch {
        return null;
      }
    });

    const coverLetterTask =
      coverLetter.trim().length > 20
        ? renderPdfApi({
            kind: 'cover_letter',
            resume: effectiveResume,
            company: job.company,
            title: job.title,
            coverLetter,
          }).catch(() => {
            try {
              const fallback = generateCoverLetterPdfBase64(
                effectiveResume,
                job.company,
                job.title,
                coverLetter
              );
              return { base64: fallback.base64, fileName: fallback.fileName };
            } catch {
              return null;
            }
          })
        : Promise.resolve(null);

    const [resumeRes, clRes] = await Promise.all([resumeTask, coverLetterTask]);
    if (resumeRes?.base64) {
      resumePdfBase64 = resumeRes.base64;
      resumeFileName = resumeRes.fileName;
    }
    if (clRes?.base64) {
      coverLetterPdfBase64 = clRes.base64;
      coverLetterFileName = clRes.fileName;
    }
  }

  return {
    jobId: job.id,
    company: job.company,
    title: job.title,
    applyUrl: job.applyUrl,
    location: job.location,
    workMode: job.workMode,
    description: (job.description || '').slice(0, 2200),
    coverLetter,
    screeningQA: packet?.screeningQA || [],
    tailoredResume: effectiveResume,
    ...(resumePdfBase64 ? { resumePdfBase64, resumeFileName } : {}),
    ...(coverLetterPdfBase64 ? { coverLetterPdfBase64, coverLetterFileName } : {}),
  };
}

export function pingDeepApplyExtension(): void {
  window.postMessage({ source: 'deepapply-app', type: 'DEEPAPPLY_APP_PING' }, '*');
}

export function openExtensionFolderPicker(): void {
  window.postMessage({ source: 'deepapply-app', type: 'DEEPAPPLY_OPEN_FOLDER_PICKER' }, '*');
}

export function clearExtensionCustomFolder(): void {
  window.postMessage({ source: 'deepapply-app', type: 'DEEPAPPLY_CLEAR_CUSTOM_FOLDER' }, '*');
}

export function syncVaultToExtension(
  vault: AutofillVault,
  baseResume: BaseResume,
  fileSettings?: AgentFileSettings
): void {
  const merged = mergeVaultWithBaseResume(vault, baseResume);
  const cleanFileSettings: AgentFileSettings = fileSettings
    ? {
        allowSaveAndAttach: Boolean(fileSettings.allowSaveAndAttach),
        storageMode: fileSettings.storageMode === 'custom_folder' ? 'custom_folder' : 'downloads',
        downloadSubfolder: sanitizeDownloadSubfolder(fileSettings.downloadSubfolder),
        customFolderName: fileSettings.customFolderName || '',
      }
    : DEFAULT_AGENT_FILE_SETTINGS;

  window.postMessage(
    {
      source: 'deepapply-app',
      type: 'DEEPAPPLY_SYNC_VAULT',
      payload: {
        vault: merged,
        baseResume,
        appOrigin: window.location.origin,
        fileSettings: cleanFileSettings,
      },
    },
    '*'
  );
}

export function startExtensionAutoApplyQueue(args: {
  queue: ExtensionQueueItem[];
  vault: AutofillVault;
  baseResume: BaseResume;
  autoSubmit: boolean;
  autoSubmitDelaySeconds?: number;
  aiAgentEnabled?: boolean;
  fileSettings?: AgentFileSettings;
}): void {
  const merged = mergeVaultWithBaseResume(args.vault, args.baseResume);
  const cleanFileSettings: AgentFileSettings = args.fileSettings
    ? {
        allowSaveAndAttach: Boolean(args.fileSettings.allowSaveAndAttach),
        storageMode: args.fileSettings.storageMode === 'custom_folder' ? 'custom_folder' : 'downloads',
        downloadSubfolder: sanitizeDownloadSubfolder(args.fileSettings.downloadSubfolder),
        customFolderName: args.fileSettings.customFolderName || '',
      }
    : DEFAULT_AGENT_FILE_SETTINGS;

  window.postMessage(
    {
      source: 'deepapply-app',
      type: 'DEEPAPPLY_START_QUEUE',
      payload: {
        queue: args.queue,
        vault: merged,
        baseResume: args.baseResume,
        autoSubmit: args.autoSubmit,
        autoSubmitDelaySeconds: Math.max(5, Math.round(args.autoSubmitDelaySeconds ?? 60)),
        aiAgentEnabled: args.aiAgentEnabled !== false,
        fileSettings: cleanFileSettings,
        appOrigin: window.location.origin,
      },
    },
    '*'
  );
}

export function stopExtensionAutoApplyQueue(): void {
  window.postMessage({ source: 'deepapply-app', type: 'DEEPAPPLY_STOP_QUEUE' }, '*');
}

export function advanceExtensionAutoApplyQueue(): void {
  window.postMessage({ source: 'deepapply-app', type: 'DEEPAPPLY_ADVANCE_QUEUE' }, '*');
}

export function acknowledgeLearnedAnswers(answers: LearnedAnswerInput[]): void {
  if (!Array.isArray(answers) || answers.length === 0) return;
  window.postMessage(
    {
      source: 'deepapply-app',
      type: 'DEEPAPPLY_ACK_LEARNED_ANSWERS',
      answers,
    },
    '*'
  );
}

export function subscribeToExtensionBridge(handlers: {
  onReady: (version: string, status?: ExtensionQueueStatus) => void;
  onStatus: (status: ExtensionQueueStatus) => void;
  onJobApplied: (data: { jobId: string; company?: string; title?: string }) => void;
  onLearnedAnswers: (answers: LearnedAnswerInput[]) => void;
}): () => void {
  document.documentElement.setAttribute('data-deepapply-app', 'true');

  const onMessage = (event: MessageEvent) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== 'deepapply-ext') return;

    if (msg.type === 'DEEPAPPLY_EXT_READY') {
      handlers.onReady(String(msg.version || '3.3.0'), msg.status);
    } else if (msg.type === 'DEEPAPPLY_QUEUE_STATUS' && msg.status) {
      handlers.onStatus(msg.status as ExtensionQueueStatus);
    } else if (msg.type === 'DEEPAPPLY_JOB_APPLIED' && msg.jobId) {
      handlers.onJobApplied({
        jobId: String(msg.jobId),
        company: msg.company,
        title: msg.title,
      });
    } else if (msg.type === 'DEEPAPPLY_LEARNED_ANSWERS' && Array.isArray(msg.answers)) {
      const cleaned: LearnedAnswerInput[] = msg.answers
        .map((a: Record<string, unknown>) => ({
          label: String(a.label || '').trim().slice(0, 180),
          answer: String(a.answer || '').trim().slice(0, 600),
          fieldType: a.fieldType ? String(a.fieldType).trim().slice(0, 40) : undefined,
          company: a.company ? String(a.company).trim().slice(0, 120) : undefined,
          jobTitle: a.jobTitle ? String(a.jobTitle).trim().slice(0, 140) : undefined,
          jobLocation: a.jobLocation ? String(a.jobLocation).trim().slice(0, 120) : undefined,
          workMode: a.workMode ? String(a.workMode).trim().slice(0, 30) : undefined,
          url: a.url ? String(a.url).trim().slice(0, 400) : undefined,
        }))
        .filter((a: LearnedAnswerInput) => a.label.length >= 2 && a.answer.length >= 1);
      if (cleaned.length > 0) {
        handlers.onLearnedAnswers(cleaned);
      }
    } else if (msg.type === 'DEEPAPPLY_AGENT_STEP_REQ' && msg.requestId) {
      const requestId = String(msg.requestId);
      fetch('/api/agent/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg.payload || {}),
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          window.postMessage(
            {
              source: 'deepapply-app',
              type: 'DEEPAPPLY_AGENT_STEP_RES',
              requestId,
              ok: res.ok,
              data,
              error: res.ok ? null : String(data?.error || `HTTP ${res.status}`),
            },
            '*'
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              source: 'deepapply-app',
              type: 'DEEPAPPLY_AGENT_STEP_RES',
              requestId,
              ok: false,
              data: null,
              error: err instanceof Error ? err.message : 'Agent request failed',
            },
            '*'
          );
        });
    }
  };

  const onFocusOrVisible = () => {
    if (document.visibilityState === 'visible') {
      pingDeepApplyExtension();
    }
  };

  window.addEventListener('message', onMessage);
  window.addEventListener('focus', pingDeepApplyExtension);
  document.addEventListener('visibilitychange', onFocusOrVisible);

  // Staggered discovery pings so iframe bridge catches even late-injected scripts
  pingDeepApplyExtension();
  const retry1 = window.setTimeout(pingDeepApplyExtension, 450);
  const retry2 = window.setTimeout(pingDeepApplyExtension, 1500);

  return () => {
    window.clearTimeout(retry1);
    window.clearTimeout(retry2);
    window.removeEventListener('message', onMessage);
    window.removeEventListener('focus', pingDeepApplyExtension);
    document.removeEventListener('visibilitychange', onFocusOrVisible);
  };
}
