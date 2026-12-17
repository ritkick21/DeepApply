import {
  EMPTY_AUTOFILL_VAULT,
  type AutofillVault,
  type BaseResume,
  type JobApplication,
  type TailoredPacket,
} from '../types';
import {
  buildQueueItem,
  DEFAULT_AGENT_FILE_SETTINGS,
  mergeVaultWithBaseResume,
  sanitizeDownloadSubfolder,
  type AgentFileSettings,
  type ExtensionQueueItem,
} from './extensionBridge';

// --- Minimal, Standards-Compliant Pure-JS Store ZIP Builder (CRC32 + PKZIP) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBlob(files: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => new Uint8Array(u)),
    ...centralParts.map((u) => new Uint8Array(u)),
    new Uint8Array(eocd),
  ];
  return new Blob(blobParts, { type: 'application/zip' });
}

export interface ExtensionSyncPayload {
  version: string;
  exportedAt: string;
  appOrigin?: string;
  fileSettings?: AgentFileSettings;
  vault: AutofillVault;
  baseResume?: BaseResume;
  queue?: ExtensionQueueItem[];
  activeJob?: {
    jobId?: string;
    company: string;
    title: string;
    applyUrl: string;
    coverLetter: string;
    screeningQA: Array<{ question: string; answer: string }>;
  };
}

export function buildExtensionPacketPayload(
  vault: AutofillVault | undefined,
  job?: JobApplication | null,
  packet?: TailoredPacket | null,
  baseResume?: BaseResume,
  queue?: ExtensionQueueItem[],
  fileSettings?: AgentFileSettings
): ExtensionSyncPayload {
  const effectiveVault = baseResume
    ? mergeVaultWithBaseResume(vault, baseResume)
    : { ...EMPTY_AUTOFILL_VAULT, ...(vault ?? {}) };

  const cleanFileSettings: AgentFileSettings = fileSettings
    ? {
        allowSaveAndAttach: Boolean(fileSettings.allowSaveAndAttach),
        storageMode: fileSettings.storageMode === 'custom_folder' ? 'custom_folder' : 'downloads',
        downloadSubfolder: sanitizeDownloadSubfolder(fileSettings.downloadSubfolder),
        customFolderName: fileSettings.customFolderName || '',
      }
    : DEFAULT_AGENT_FILE_SETTINGS;

  return {
    version: '3.5.0',
    exportedAt: new Date().toISOString(),
    appOrigin: typeof window !== 'undefined' && window.location ? window.location.origin : '',
    fileSettings: cleanFileSettings,
    vault: effectiveVault,
    ...(baseResume ? { baseResume } : {}),
    ...(queue && queue.length > 0 ? { queue } : {}),
    ...(job
      ? {
          activeJob: {
            jobId: job.id,
            company: job.company,
            title: job.title,
            applyUrl: job.applyUrl,
            coverLetter: packet?.coverLetter || '',
            screeningQA: packet?.screeningQA || [],
          },
        }
      : {}),
  };
}

const MANIFEST_JSON = JSON.stringify(
  {
    manifest_version: 3,
    name: 'DeepApply AI Computer-Control Agent v3.5',
    version: '3.5.0',
    description:
      'Multimodal vision + DOM job application agent that carries seamlessly into new Apply Now tabs, looks first for fill-in material post-apply, never memorizes verification/one-time codes, and attaches LaTeX PDFs.',
    permissions: ['activeTab', 'scripting', 'storage', 'tabs', 'downloads', 'offscreen'],
    host_permissions: ['https://*/*', 'http://*/*'],
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_popup: 'popup.html',
      default_title: 'DeepApply AI Agent v3.5',
    },
    content_scripts: [
      {
        matches: ['https://*/*', 'http://*/*'],
        js: ['bridge.js'],
        all_frames: true,
        match_about_blank: true,
        run_at: 'document_start',
      },
      {
        matches: ['https://*/*', 'http://*/*'],
        js: ['content.js'],
        all_frames: true,
        run_at: 'document_idle',
      },
    ],
  },
  null,
  2
);

const BRIDGE_JS = `// DeepApply Web-App <-> Chrome Extension Live Two-Way Bridge & AI Relay (v3.5.0 — Iframe & Standalone Safe)
(function () {
  if (window.__deepApplyBridgeLoaded) return;
  window.__deepApplyBridgeLoaded = true;

  let isDeepApplyFrame = false;

  function checkMarker() {
    return Boolean(
      document.documentElement &&
        document.documentElement.getAttribute('data-deepapply-app') === 'true'
    );
  }

  function announceReady(status) {
    window.postMessage(
      {
        source: 'deepapply-ext',
        type: 'DEEPAPPLY_EXT_READY',
        version: '3.5.0',
        status: status || null,
      },
      '*'
    );
  }

  function flushPendingLearnedToApp(resp) {
    if (resp && Array.isArray(resp.pendingLearnedAnswers) && resp.pendingLearnedAnswers.length > 0) {
      window.postMessage(
        {
          source: 'deepapply-ext',
          type: 'DEEPAPPLY_LEARNED_ANSWERS',
          answers: resp.pendingLearnedAnswers,
        },
        '*'
      );
    }
  }

  function queryAndAnnounce() {
    isDeepApplyFrame = true;
    try {
      chrome.runtime.sendMessage(
        { type: 'DEEPAPPLY_BRIDGE_REGISTER', appOrigin: window.location.origin },
        (resp) => {
          if (chrome.runtime.lastError) return;
          announceReady(resp && resp.status ? resp.status : null);
          flushPendingLearnedToApp(resp);
        }
      );
    } catch {
      // Ignore if extension context invalidated
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== 'deepapply-app') return;

    isDeepApplyFrame = true;

    if (msg.type === 'DEEPAPPLY_APP_PING') {
      queryAndAnnounce();
      return;
    }

    if (msg.type === 'DEEPAPPLY_AGENT_STEP_RES' && msg.requestId) {
      try {
        chrome.runtime.sendMessage({
          type: 'DEEPAPPLY_AGENT_STEP_RES',
          requestId: msg.requestId,
          ok: Boolean(msg.ok),
          data: msg.data || null,
          error: msg.error || null,
        });
      } catch {
        // Extension reloaded
      }
      return;
    }

    if (msg.type === 'DEEPAPPLY_ACK_LEARNED_ANSWERS') {
      try {
        chrome.runtime.sendMessage({
          type: 'DEEPAPPLY_ACK_LEARNED_ANSWERS',
          answers: Array.isArray(msg.answers) ? msg.answers : [],
        });
      } catch {
        // Extension reloaded
      }
      return;
    }

    if (
      msg.type === 'DEEPAPPLY_START_QUEUE' ||
      msg.type === 'DEEPAPPLY_SYNC_VAULT' ||
      msg.type === 'DEEPAPPLY_STOP_QUEUE' ||
      msg.type === 'DEEPAPPLY_ADVANCE_QUEUE' ||
      msg.type === 'DEEPAPPLY_OPEN_FOLDER_PICKER' ||
      msg.type === 'DEEPAPPLY_CLEAR_CUSTOM_FOLDER'
    ) {
      try {
        chrome.runtime.sendMessage({ type: msg.type, payload: msg.payload || null }, (resp) => {
          if (chrome.runtime.lastError) return;
          if (resp && resp.status) {
            window.postMessage(
              { source: 'deepapply-ext', type: 'DEEPAPPLY_QUEUE_STATUS', status: resp.status },
              '*'
            );
          }
          flushPendingLearnedToApp(resp);
        });
      } catch {
        // Extension reloaded
      }
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.type) return;
    if (!isDeepApplyFrame && !checkMarker()) return;
    if (
      msg.type === 'DEEPAPPLY_QUEUE_STATUS' ||
      msg.type === 'DEEPAPPLY_JOB_APPLIED' ||
      msg.type === 'DEEPAPPLY_LEARNED_ANSWERS' ||
      msg.type === 'DEEPAPPLY_AGENT_STEP_REQ'
    ) {
      window.postMessage({ source: 'deepapply-ext', ...msg }, '*');
    }
  });

  function tryInit() {
    if (checkMarker()) {
      queryAndAnnounce();
      return true;
    }
    return false;
  }

  if (!tryInit()) {
    try {
      const obs = new MutationObserver(() => {
        if (tryInit()) obs.disconnect();
      });
      if (document.documentElement) {
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-deepapply-app'] });
      }
      setTimeout(() => obs.disconnect(), 12000);
    } catch {
      // ignore
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', tryInit);
    }
  }
})();
`;

const FOLDER_PICKER_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>DeepApply — Choose Authorized PDF Folder</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #0b0e14;
        color: #f1f5f9;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        padding: 24px;
        box-sizing: border-box;
      }
      .card {
        width: 100%;
        max-width: 480px;
        background: #121721;
        border: 1px solid #232b3b;
        border-radius: 10px;
        padding: 24px;
        box-shadow: 0 18px 42px rgba(0, 0, 0, 0.45);
      }
      h1 { font-size: 18px; margin: 0 0 8px 0; font-weight: 700; }
      p { font-size: 13px; color: #94a3b8; line-height: 1.5; margin: 0 0 16px 0; }
      .current {
        background: #0b0e14;
        border: 1px solid #232b3b;
        border-radius: 6px;
        padding: 10px 12px;
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 12px;
        color: #cbd5e1;
        margin-bottom: 16px;
      }
      .actions { display: flex; flex-direction: column; gap: 10px; }
      button {
        width: 100%;
        padding: 11px 14px;
        border-radius: 6px;
        border: none;
        font-weight: 600;
        font-size: 13px;
        cursor: pointer;
      }
      .primary { background: #2563eb; color: #fff; }
      .primary:hover { background: #3b82f6; }
      .emerald { background: #10b981; color: #fff; display: none; }
      .secondary { background: #1e2636; color: #e2e8f0; border: 1px solid #2a3447; }
      .status { margin-top: 14px; font-size: 12px; min-height: 18px; line-height: 1.45; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Authorize Any Folder for Tailored PDFs</h1>
      <p>
        Select any folder anywhere on your computer (Desktop, Documents, OneDrive, iCloud, or another drive).
        DeepApply AI Agent v3.4 will automatically organize each company's tailored Jake Resume PDF and Cover Letter PDF inside it.
      </p>
      <div class="current" id="currentFolder">Checking saved folder...</div>
      <div class="actions">
        <button id="reauthBtn" class="emerald">Re-authorize Saved Folder</button>
        <button id="pickBtn" class="primary">Choose Any Folder on Computer...</button>
        <button id="fallbackBtn" class="secondary">Use Chrome Downloads Subfolder Instead</button>
      </div>
      <div class="status" id="status"></div>
    </div>
    <script src="folder-picker.js"></script>
  </body>
</html>
`;

const FOLDER_PICKER_JS = `// DeepApply Top-Level Native OS Folder Picker (File System Access API + IndexedDB Handle Persistence)
const DB_NAME = 'deepapply-fs-db';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'pdfRootDir';

function openFsDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveDirHandle(handle) {
  const db = await openFsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function loadDirHandle() {
  const db = await openFsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function deleteDirHandle() {
  const db = await openFsDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  const currentEl = document.getElementById('currentFolder');
  const statusEl = document.getElementById('status');
  const reauthBtn = document.getElementById('reauthBtn');
  const pickBtn = document.getElementById('pickBtn');
  const fallbackBtn = document.getElementById('fallbackBtn');

  let existingHandle = null;
  try {
    existingHandle = await loadDirHandle();
  } catch {
    existingHandle = null;
  }

  if (existingHandle) {
    let perm = 'prompt';
    try {
      perm = await existingHandle.queryPermission({ mode: 'readwrite' });
    } catch {
      perm = 'prompt';
    }
    currentEl.textContent =
      'Saved folder: ' +
      existingHandle.name +
      '/<Company>/  (' +
      (perm === 'granted' ? 'Authorized' : 'Needs 1-click re-authorization') +
      ')';
    if (perm !== 'granted') {
      reauthBtn.style.display = 'block';
      reauthBtn.textContent = 'Re-authorize "' + existingHandle.name + '"';
    }
  } else {
    currentEl.textContent = 'Currently using Chrome Downloads fallback. Click below to pick any folder on disk.';
  }

  function notifySuccess(folderName) {
    statusEl.style.color = '#34d399';
    statusEl.textContent = 'Authorized "' + folderName + '/<Company>/"! Syncing back to DeepApply...';
    chrome.runtime.sendMessage(
      { type: 'DEEPAPPLY_FOLDER_AUTHORIZED', folderName, authorized: true },
      () => {
        setTimeout(() => {
          window.close();
        }, 700);
      }
    );
  }

  reauthBtn.addEventListener('click', async () => {
    if (!existingHandle) return;
    try {
      const res = await existingHandle.requestPermission({ mode: 'readwrite' });
      if (res === 'granted') {
        notifySuccess(existingHandle.name);
      } else {
        statusEl.style.color = '#fbbf24';
        statusEl.textContent = 'Permission was not granted. Try clicking Choose Any Folder.';
      }
    } catch (err) {
      statusEl.style.color = '#f87171';
      statusEl.textContent = 'Could not re-authorize: ' + (err && err.message ? err.message : 'Unknown error');
    }
  });

  pickBtn.addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker !== 'function') {
      statusEl.style.color = '#f87171';
      statusEl.textContent = 'Your browser does not support File System Access API. Chrome Downloads fallback remains available.';
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({
        id: 'deepapply-pdf-root',
        mode: 'readwrite',
        startIn: 'documents',
      });
      await saveDirHandle(handle);
      currentEl.textContent = 'Saved folder: ' + handle.name + '/<Company>/  (Authorized)';
      notifySuccess(handle.name);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        statusEl.style.color = '#94a3b8';
        statusEl.textContent = 'Folder selection cancelled.';
      } else {
        statusEl.style.color = '#f87171';
        statusEl.textContent = 'Error choosing folder: ' + (err && err.message ? err.message : 'Unknown error');
      }
    }
  });

  fallbackBtn.addEventListener('click', async () => {
    await deleteDirHandle();
    chrome.runtime.sendMessage({ type: 'DEEPAPPLY_CLEAR_CUSTOM_FOLDER' }, () => {
      statusEl.style.color = '#34d399';
      statusEl.textContent = 'Switched to Chrome Downloads subfolder. Returning to DeepApply...';
      setTimeout(() => window.close(), 600);
    });
  });
});
`;

const OFFSCREEN_HTML = `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>DeepApply PDF Disk Writer</title></head>
  <body><script src="offscreen.js"></script></body>
</html>
`;

const OFFSCREEN_JS = `// DeepApply Silent Offscreen Disk Writer (Writes Tailored PDFs to User-Authorized Directory Handle Anywhere on Disk)
const DB_NAME = 'deepapply-fs-db';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'pdfRootDir';

function openFsDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadDirHandle() {
  const db = await openFsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'DEEPAPPLY_OFFSCREEN_WRITE_PDFS') return;
  (async () => {
    try {
      const rootHandle = await loadDirHandle();
      if (!rootHandle) {
        sendResponse({ ok: false, needsReauth: false, error: 'No custom folder handle stored.' });
        return;
      }
      const perm = await rootHandle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        sendResponse({
          ok: false,
          needsReauth: true,
          folderName: rootHandle.name,
          error: 'Folder write permission expired after browser restart.',
        });
        return;
      }

      const companyDir = await rootHandle.getDirectoryHandle(msg.companyFolder || 'Company', {
        create: true,
      });

      const savedPaths = [];
      const files = Array.isArray(msg.files) ? msg.files : [];
      for (const f of files) {
        if (!f || !f.base64 || !f.fileName) continue;
        const fileHandle = await companyDir.getFileHandle(f.fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(base64ToUint8Array(f.base64));
        await writable.close();
        savedPaths.push(rootHandle.name + '/' + (msg.companyFolder || 'Company') + '/' + f.fileName);
      }

      sendResponse({ ok: true, folderName: rootHandle.name, savedPaths });
    } catch (err) {
      sendResponse({
        ok: false,
        needsReauth: false,
        error: err && err.message ? err.message : 'Offscreen PDF write failed',
      });
    }
  })();
  return true;
});
`;

const BACKGROUND_JS = `// DeepApply AI Computer-Control Agent Background Service Worker (v3.5.0 — New-Tab Apply Carryover & Code Filter)
const DEFAULT_STATE = {
  active: false,
  autoSubmit: true,
  autoSubmitDelaySeconds: 60,
  aiAgentEnabled: true,
  appOrigin: '',
  appTabId: null,
  appFrameId: 0,
  workerTabId: null,
  lastTriggeredTabId: null,
  lastTriggeredAt: 0,
  pendingApplyTabId: null,
  pendingApplyAt: 0,
  carryoverTabId: null,
  carryoverAt: 0,
  postApplyTabId: null,
  postApplySetAt: 0,
  fileSettings: {
    allowSaveAndAttach: true,
    storageMode: 'downloads',
    downloadSubfolder: 'DeepApply-Packets',
    customFolderName: '',
    customFolderAuthorized: false,
  },
  queue: [],
  currentIndex: 0,
  vault: {},
  pendingLearnedAnswers: [],
  baseResume: null,
  phase: 'idle',
  filledCount: 0,
  blankCount: 0,
  learnedCount: 0,
  agentThought: '',
  agentStep: 0,
  pdfAttached: false,
  pdfSavedPaths: [],
  countdownSeconds: 0,
  mode: 'ai_agent',
  message: '',
};

const pendingAgentRequests = new Map();
const recentAutoTriggers = new Map();

function sanitizePathSegment(raw, fallback) {
  const clean = String(raw || '')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .replace(/\\.{2,}/g, '_')
    .replace(/\\s+/g, '_')
    .trim()
    .slice(0, 64);
  return clean || fallback;
}

function sanitizeSubfolder(raw) {
  const parts = String(raw || '')
    .replace(/\\\\/g, '/')
    .split('/')
    .map((s) => s.replace(/[^a-zA-Z0-9._ -]/g, '').trim())
    .filter((s) => s.length > 0 && s !== '.' && s !== '..');
  return parts.length > 0 ? parts.slice(0, 4).join('/') : 'DeepApply-Packets';
}

async function getState() {
  const stored = await chrome.storage.local.get(['deepapplyState', 'deepapplyPayload']);
  let state = stored.deepapplyState
    ? {
        ...DEFAULT_STATE,
        ...stored.deepapplyState,
        fileSettings: {
          ...DEFAULT_STATE.fileSettings,
          ...(stored.deepapplyState.fileSettings || {}),
        },
      }
    : { ...DEFAULT_STATE };

  if ((!state.vault || Object.keys(state.vault).length === 0) && stored.deepapplyPayload) {
    state.vault = stored.deepapplyPayload.vault || {};
    state.baseResume = stored.deepapplyPayload.baseResume || null;
    if (stored.deepapplyPayload.appOrigin && !state.appOrigin) {
      state.appOrigin = stored.deepapplyPayload.appOrigin;
    }
    if (stored.deepapplyPayload.fileSettings) {
      state.fileSettings = {
        ...DEFAULT_STATE.fileSettings,
        ...stored.deepapplyPayload.fileSettings,
      };
    }
  }
  if (!state.vault || Object.keys(state.vault).length === 0) {
    try {
      const res = await fetch(chrome.runtime.getURL('vault-data.json'));
      const bundled = await res.json();
      state.vault = bundled.vault || {};
      state.baseResume = bundled.baseResume || null;
      if (bundled.appOrigin && !state.appOrigin) state.appOrigin = bundled.appOrigin;
      if (bundled.fileSettings) {
        state.fileSettings = { ...DEFAULT_STATE.fileSettings, ...bundled.fileSettings };
      }
      if (Array.isArray(bundled.queue) && bundled.queue.length > 0 && state.queue.length === 0) {
        state.queue = bundled.queue;
      }
      await chrome.storage.local.set({ deepapplyState: state, deepapplyPayload: bundled });
    } catch {
      // No bundled seed
    }
  }
  return state;
}

async function saveState(state) {
  await chrome.storage.local.set({
    deepapplyState: state,
    deepapplyPayload: {
      version: '3.5.0',
      appOrigin: state.appOrigin || '',
      fileSettings: state.fileSettings,
      vault: state.vault,
      baseResume: state.baseResume,
      activeJob: state.queue[state.currentIndex] || null,
      queue: state.queue,
    },
  });
}

function recordAppSender(state, sender) {
  if (sender && sender.tab && typeof sender.tab.id === 'number') {
    state.appTabId = sender.tab.id;
    state.appFrameId = typeof sender.frameId === 'number' ? sender.frameId : 0;
  }
}

function buildPublicStatus(state) {
  const curr = state.queue[state.currentIndex] || null;
  const fs = state.fileSettings || DEFAULT_STATE.fileSettings;
  return {
    active: state.active,
    phase: state.phase,
    currentIndex: state.currentIndex,
    total: state.queue.length,
    currentJobId: curr ? curr.jobId : undefined,
    currentCompany: curr ? curr.company : undefined,
    currentTitle: curr ? curr.title : undefined,
    filledCount: state.filledCount || 0,
    blankCount: state.blankCount || 0,
    learnedCount: state.learnedCount || 0,
    agentThought: state.agentThought || '',
    agentStep: state.agentStep || 0,
    pdfAttached: Boolean(state.pdfAttached),
    pdfSavedPaths: Array.isArray(state.pdfSavedPaths) ? state.pdfSavedPaths : [],
    countdownSeconds: state.countdownSeconds || 0,
    mode: state.mode || 'ai_agent',
    storageMode: fs.storageMode || 'downloads',
    customFolderName: fs.customFolderName || '',
    customFolderAuthorized: Boolean(fs.customFolderAuthorized),
    message: state.message || '',
  };
}

// Frame-targeted messaging so replies ALWAYS reach DeepApply inside AI Studio's preview iframe!
async function notifyAppTab(state, msg) {
  if (!state.appTabId) return false;
  try {
    if (typeof state.appFrameId === 'number') {
      await chrome.tabs.sendMessage(state.appTabId, msg, { frameId: state.appFrameId });
      return true;
    }
  } catch {
    // Fallback to tab-level dispatch if iframe navigated
  }
  try {
    await chrome.tabs.sendMessage(state.appTabId, msg);
    return true;
  } catch {
    return false;
  }
}

async function broadcastStatus(state) {
  const status = buildPublicStatus(state);
  await notifyAppTab(state, { type: 'DEEPAPPLY_QUEUE_STATUS', status });
  if (state.workerTabId) {
    try {
      await chrome.tabs.sendMessage(state.workerTabId, { type: 'DEEPAPPLY_HUD_UPDATE', status });
    } catch {
      // Worker tab may still be loading
    }
  }
  return status;
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen || !chrome.offscreen.createDocument) return false;
  try {
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
      if (contexts && contexts.length > 0) return true;
    }
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['DOM_SCRAPING'],
      justification: 'Write tailored resume and cover letter PDFs to user-authorized local directory handle.',
    });
    return true;
  } catch (err) {
    if (err && /single offscreen/i.test(String(err.message || ''))) {
      return true;
    }
    return false;
  }
}

async function writePdfsViaCustomFolder(companyFolder, files) {
  const ready = await ensureOffscreenDocument();
  if (!ready) {
    return { ok: false, needsReauth: false, error: 'Offscreen document unavailable.' };
  }
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: 'DEEPAPPLY_OFFSCREEN_WRITE_PDFS', companyFolder, files },
      (resp) => {
        if (chrome.runtime.lastError || !resp) {
          resolve({ ok: false, needsReauth: false, error: 'No response from disk writer.' });
        } else {
          resolve(resp);
        }
      }
    );
  });
}

async function saveJobPdfsToAuthorizedFolder(state, job) {
  const savedPaths = [];
  if (!state.fileSettings || !state.fileSettings.allowSaveAndAttach || !job) {
    return savedPaths;
  }

  const companyFolder = sanitizePathSegment(job.company, 'Company');
  const filesToWrite = [];
  if (job.resumePdfBase64 && String(job.resumePdfBase64).length >= 40) {
    const cleanName = sanitizePathSegment(job.resumeFileName, 'Tailored_Jake_Resume.pdf');
    filesToWrite.push({
      base64: job.resumePdfBase64,
      fileName: cleanName.toLowerCase().endsWith('.pdf') ? cleanName : cleanName + '.pdf',
    });
  }
  if (job.coverLetterPdfBase64 && String(job.coverLetterPdfBase64).length >= 40) {
    const cleanName = sanitizePathSegment(job.coverLetterFileName, 'Tailored_Cover_Letter.pdf');
    filesToWrite.push({
      base64: job.coverLetterPdfBase64,
      fileName: cleanName.toLowerCase().endsWith('.pdf') ? cleanName : cleanName + '.pdf',
    });
  }

  if (filesToWrite.length === 0) return savedPaths;

  // Tier 1: User-chosen folder ANYWHERE on disk via File System Access API + Offscreen Writer
  if (state.fileSettings.storageMode === 'custom_folder' && state.fileSettings.customFolderName) {
    const res = await writePdfsViaCustomFolder(companyFolder, filesToWrite);
    if (res && res.ok && Array.isArray(res.savedPaths) && res.savedPaths.length > 0) {
      state.fileSettings.customFolderAuthorized = true;
      return res.savedPaths;
    }
    if (res && res.needsReauth) {
      state.fileSettings.customFolderAuthorized = false;
    }
  }

  // Tier 2: Resilient fallback to Chrome Downloads subfolder so apply run NEVER stalls
  if (!chrome.downloads || !chrome.downloads.download) {
    return savedPaths;
  }
  const baseFolder = sanitizeSubfolder(state.fileSettings.downloadSubfolder);
  for (const f of filesToWrite) {
    const relPath = baseFolder + '/' + companyFolder + '/' + f.fileName;
    const saved = await new Promise((resolve) => {
      try {
        chrome.downloads.download(
          {
            url: 'data:application/pdf;base64,' + f.base64,
            filename: relPath,
            conflictAction: 'uniquify',
            saveAs: false,
          },
          (downloadId) => {
            if (chrome.runtime.lastError || !downloadId) resolve(null);
            else resolve('Downloads/' + relPath);
          }
        );
      } catch {
        resolve(null);
      }
    });
    if (saved) savedPaths.push(saved);
  }

  return savedPaths;
}

async function callGeminiAgentStep(state, requestPayload) {
  // 1. Preferred zero-CORS relay through open DeepApply iframe/tab (using exact frameId!)
  if (state.appTabId) {
    const requestId = 'da_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const relayed = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingAgentRequests.delete(requestId);
        resolve(null);
      }, 25000);

      pendingAgentRequests.set(requestId, (result) => {
        clearTimeout(timer);
        pendingAgentRequests.delete(requestId);
        resolve(result);
      });

      const sendOpts = typeof state.appFrameId === 'number' ? { frameId: state.appFrameId } : undefined;
      chrome.tabs
        .sendMessage(
          state.appTabId,
          { type: 'DEEPAPPLY_AGENT_STEP_REQ', requestId, payload: requestPayload },
          sendOpts
        )
        .catch(() => {
          clearTimeout(timer);
          pendingAgentRequests.delete(requestId);
          resolve(null);
        });
    });

    if (relayed && relayed.ok && relayed.data) {
      return { ok: true, data: relayed.data };
    }
  }

  // 2. Direct CORS-enabled fallback to DeepApply server /api/agent/step
  if (state.appOrigin) {
    try {
      const res = await fetch(state.appOrigin.replace(/\\/$/, '') + '/api/agent/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data) {
        return { ok: true, data };
      }
      return { ok: false, error: data && data.error ? data.error : 'Agent HTTP ' + res.status };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Agent network error' };
    }
  }

  return { ok: false, error: 'DeepApply tab not connected for AI agent relay.' };
}

async function triggerAutofillInTab(tabId, state, manualTrigger) {
  const activeJob = state.queue[state.currentIndex] || null;
  const isPostApplyTab = Boolean(
    state.postApplyTabId === tabId && Date.now() - (state.postApplySetAt || 0) < 180000
  );
  const payload = {
    vault: state.vault || {},
    baseResume: state.baseResume || null,
    activeJob,
    queueIndex: state.currentIndex,
    queueTotal: state.queue.length,
    autoSubmit: Boolean(state.autoSubmit && state.active && !manualTrigger),
    autoSubmitDelaySeconds: state.autoSubmitDelaySeconds || 60,
    aiAgentEnabled: state.aiAgentEnabled !== false,
    fileSettings: state.fileSettings || DEFAULT_STATE.fileSettings,
    runnerActive: Boolean(state.active),
    postApplyClicked: isPostApplyTab,
  };

  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'DEEPAPPLY_RUN_AUTOFILL',
      payload,
    });
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ['content.js'],
      });
      setTimeout(() => {
        chrome.tabs.sendMessage(tabId, { type: 'DEEPAPPLY_RUN_AUTOFILL', payload }).catch(() => {});
      }, 380);
    } catch {
      // Restricted chrome:// page
    }
  }
}

async function launchCurrentJob(state) {
  const curr = state.queue[state.currentIndex];
  if (!curr || !curr.applyUrl) {
    state.active = false;
    state.phase = 'complete';
    state.agentThought = '';
    state.countdownSeconds = 0;
    state.carryoverTabId = null;
    state.carryoverAt = 0;
    state.postApplyTabId = null;
    state.postApplySetAt = 0;
    state.message = 'All queued applications processed.';
    await saveState(state);
    await broadcastStatus(state);
    return state;
  }

  state.phase = 'opening';
  state.filledCount = 0;
  state.blankCount = 0;
  state.agentStep = 0;
  state.agentThought = '';
  state.pdfAttached = false;
  state.pdfSavedPaths = [];
  state.countdownSeconds = 0;
  state.pendingApplyTabId = null;
  state.pendingApplyAt = 0;
  state.carryoverTabId = null;
  state.carryoverAt = 0;
  state.postApplyTabId = null;
  state.postApplySetAt = 0;
  state.message = 'Opening ' + curr.company + ' (' + curr.title + ')...';
  await saveState(state);
  await broadcastStatus(state);

  if (state.fileSettings && state.fileSettings.allowSaveAndAttach) {
    const savedPaths = await saveJobPdfsToAuthorizedFolder(state, curr);
    state.pdfSavedPaths = savedPaths;
    if (savedPaths.length > 0) {
      state.message =
        'Saved ' +
        savedPaths.length +
        ' tailored PDF' +
        (savedPaths.length === 1 ? '' : 's') +
        ' · Opening ' +
        curr.company +
        '...';
      await saveState(state);
      await broadcastStatus(state);
    }
  }

  let tab = null;
  if (state.workerTabId) {
    try {
      tab = await chrome.tabs.update(state.workerTabId, { url: curr.applyUrl, active: true });
    } catch {
      tab = null;
    }
  }
  if (!tab) {
    tab = await chrome.tabs.create({ url: curr.applyUrl, active: true });
  }
  state.workerTabId = tab.id;
  state.lastTriggeredTabId = tab.id;
  state.lastTriggeredAt = Date.now();
  await saveState(state);
  return state;
}

function classifyLearnedCategory(labelLower) {
  if (/hispanic|latino|\\bgender\\b|\\bsex\\b|race|ethnic|veteran|military|disabilit/.test(labelLower)) return 'eeo';
  if (/sponsor|visa|h-?1b|immigration|work\\s+authorization|authorized\\s+to\\s+work|eligible\\s+to\\s+work|citizen/.test(labelLower)) return 'sponsorship';
  if (/relocat|willing\\s+to\\s+(work|commute|travel|move)|on-?site|hybrid|in-?office/.test(labelLower)) return 'relocation';
  if (/\\bcity\\b|\\bstate\\b|province|zip|postal|\\bcountry\\b|street|address|where\\s+are\\s+you\\s+(based|located)|current\\s+location/.test(labelLower)) return 'location';
  if (/salary|compensation|pay|hourly|desired\\s+rate/.test(labelLower)) return 'compensation';
  if (/school|university|college|degree|major|gpa|graduation/.test(labelLower)) return 'education';
  if (/linkedin|github|portfolio|website|phone|email|first\\s*name|last\\s*name/.test(labelLower)) return 'identity';
  if (/start\\s+date|availability|notice\\s+period/.test(labelLower)) return 'logistics';
  return 'custom';
}

function parseBoolYesNo(val) {
  const s = String(val || '').trim().toLowerCase();
  if (/^(yes|y|true|i am|i do|i have|authorized)\\b/.test(s)) return true;
  if (/^(no|n|false|i am not|i do not|not required|do not require|will not require)\\b/.test(s)) return false;
  return null;
}

function isEphemeralCodeAnswerBg(label, answer) {
  const q = String(label || '').trim();
  const a = String(answer || '').trim();
  if (!q) return true;
  if (
    /\\b(one[\\s-]?time|otp|2fa|mfa|two[\\s-]?factor|multi[\\s-]?factor|captcha|recaptcha|hcaptcha|passcode|verification|verify\\s+(your\\s+)?(email|phone|identity|account)|security\\s+pin|auth(?:entication)?\\s+token|magic\\s+link|password|passphrase|characters?\\s+shown|letters?\\s+shown|text\\s+shown\\s+above)\\b/i.test(
      q
    )
  ) {
    return true;
  }
  if (
    /\\b(zip|postal|post|country|area|dial|calling|international|phone\\s+country)\\s*code\\b|\\b(code\\s*sample|source\\s*code|coding|codebase|code\\s*repo|leetcode|hackerrank|github)\\b/i.test(
      q
    )
  ) {
    return false;
  }
  if (/\\b(code|codes|pin|otp|token|passcode|captcha|digit\\s*\\d+|enter\\s+digit)\\b/i.test(q)) {
    return true;
  }
  if (
    a.length > 0 &&
    /^[a-z0-9]{1,8}$/i.test(a) &&
    /\\b(verif|confirm|security|auth|digit|code|pin|otp|token|captcha|check)\\b/i.test(q)
  ) {
    return true;
  }
  return false;
}

function mergeLearnedAnswers(vault, incoming) {
  const nextVault = { ...(vault || {}) };
  const existing = Array.isArray(nextVault.customAnswers) ? [...nextVault.customAnswers] : [];
  const contextual = Array.isArray(nextVault.contextualAnswers) ? [...nextVault.contextualAnswers] : [];
  let added = 0;

  for (const item of incoming) {
    const cleanLabel = String(item.label || '').trim().slice(0, 180);
    const cleanAnswer = String(item.answer || '').trim().slice(0, 600);
    if (cleanLabel.length < 2 || !cleanAnswer) continue;
    if (isEphemeralCodeAnswerBg(cleanLabel, cleanAnswer)) continue;
    const low = cleanLabel.toLowerCase();
    const cat = classifyLearnedCategory(low);

    // Promote clear personal fields locally inside extension storage right away
    if (/\\bgender\\b|\\bsex\\b/.test(low) && !/sexual\\s+orientation/.test(low)) nextVault.eeoGender = cleanAnswer.slice(0, 80);
    else if (/race|ethnic|hispanic|latino/.test(low)) nextVault.eeoEthnicity = cleanAnswer.slice(0, 120);
    else if (/veteran|military/.test(low)) nextVault.eeoVeteran = cleanAnswer.slice(0, 80);
    else if (/disabilit/.test(low)) nextVault.eeoDisability = cleanAnswer.slice(0, 80);
    else if (/\\bcity\\b/.test(low) && !/state|location/.test(low)) nextVault.city = cleanAnswer.slice(0, 100);
    else if (/\\bstate\\b|province/.test(low) && !/united\\s+states/.test(low)) nextVault.state = cleanAnswer.slice(0, 80);
    else if (/zip|postal/.test(low)) nextVault.zip = cleanAnswer.slice(0, 30);
    else if (/\\bcountry\\b/.test(low) && !/phone|code/.test(low)) nextVault.country = cleanAnswer.slice(0, 100);
    else if (/current\\s+location|where\\s+are\\s+you\\s+(based|located)|\\blocation\\b/.test(low) && !/relocat|office/.test(low)) {
      const parts = cleanAnswer.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts[0]) nextVault.city = parts[0].slice(0, 100);
      if (parts[1]) nextVault.state = parts[1].slice(0, 80);
    } else if (/linkedin/.test(low)) nextVault.linkedinUrl = cleanAnswer.slice(0, 300);
    else if (/github|gitlab/.test(low)) nextVault.githubUrl = cleanAnswer.slice(0, 300);
    else if (/school|university|college/.test(low)) nextVault.school = cleanAnswer.slice(0, 160);
    else if (/major|field\\s+of\\s+study/.test(low)) nextVault.major = cleanAnswer.slice(0, 160);
    else if (/\\bgpa\\b/.test(low)) nextVault.gpa = cleanAnswer.slice(0, 20);
    else if (/authorized.*without.*sponsor|without\\s+(requiring\\s+|needing\\s+)?(visa\\s+)?sponsor/.test(low)) {
      const b = parseBoolYesNo(cleanAnswer);
      if (b === true) {
        nextVault.workAuthorized = true;
        nextVault.requiresSponsorship = false;
      }
    } else if (/require.*sponsor|need.*sponsor|visa\\s+sponsorship/.test(low) && !/without|able\\s+to\\s+work\\s+with|some\\s+sort\\s+of/.test(low)) {
      const b = parseBoolYesNo(cleanAnswer);
      if (b !== null) nextVault.requiresSponsorship = b;
    } else if (/authorized\\s+to\\s+work|legally\\s+authorized|work\\s+authorization|eligible\\s+to\\s+work/.test(low) && !/sponsor/.test(low)) {
      const b = parseBoolYesNo(cleanAnswer);
      if (b !== null) nextVault.workAuthorized = b;
    }

    // Log contextual trend entry preserving differing answers across companies
    const company = String(item.company || '').trim().slice(0, 120);
    const jobTitle = String(item.jobTitle || '').trim().slice(0, 140);
    const jobLocation = String(item.jobLocation || '').trim().slice(0, 120);
    const workMode = String(item.workMode || '').trim().slice(0, 30);
    const dupIdx = contextual.findIndex(
      (c) =>
        String(c.question || '').toLowerCase() === low &&
        String(c.company || '').toLowerCase() === company.toLowerCase() &&
        String(c.answer || '').toLowerCase() === cleanAnswer.toLowerCase()
    );
    const ctxEntry = {
      question: cleanLabel,
      answer: cleanAnswer,
      category: cat,
      company,
      jobTitle,
      jobLocation,
      workMode,
      timestamp: new Date().toISOString(),
    };
    if (dupIdx >= 0) {
      contextual[dupIdx] = ctxEntry;
    } else {
      contextual.push(ctxEntry);
      added++;
    }

    // Store in static customAnswers ONLY if no conflicting answers exist for this label
    const norm = low.replace(/[^a-z0-9]+/g, ' ').trim();
    const isContextSensitive = cat === 'sponsorship' || cat === 'relocation' || cat === 'compensation';
    if (!isContextSensitive) {
      const idx = existing.findIndex(
        (e) => String(e.label || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === norm
      );
      if (idx >= 0) {
        if (existing[idx].answer !== cleanAnswer) {
          existing[idx] = { label: cleanLabel, answer: cleanAnswer };
        }
      } else {
        existing.push({ label: cleanLabel, answer: cleanAnswer });
      }
    }
  }

  nextVault.customAnswers = existing.slice(-120);
  nextVault.contextualAnswers = contextual.slice(-150);
  return { vault: nextVault, added };
}

function normQuestionKeyBg(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/\\(required\\)|\\(optional\\)|\\*/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function appendPendingLearnedAnswers(pendingList, incoming) {
  const out = Array.isArray(pendingList) ? [...pendingList] : [];
  for (const item of incoming || []) {
    const label = String(item && item.label || '').trim().slice(0, 180);
    const answer = String(item && item.answer || '').trim().slice(0, 600);
    if (label.length < 2 || !answer) continue;
    if (isEphemeralCodeAnswerBg(label, answer)) continue;
    const company = String(item.company || '').trim().slice(0, 120);
    const key = normQuestionKeyBg(label) + '::' + company.toLowerCase();
    const idx = out.findIndex(
      (p) => normQuestionKeyBg(p.label) + '::' + String(p.company || '').toLowerCase() === key
    );
    const entry = {
      label,
      answer,
      fieldType: item.fieldType ? String(item.fieldType).trim().slice(0, 40) : undefined,
      company,
      jobTitle: item.jobTitle ? String(item.jobTitle).trim().slice(0, 140) : '',
      jobLocation: item.jobLocation ? String(item.jobLocation).trim().slice(0, 120) : '',
      workMode: item.workMode ? String(item.workMode).trim().slice(0, 30) : '',
      url: item.url ? String(item.url).trim().slice(0, 400) : '',
    };
    if (idx >= 0) out[idx] = entry;
    else out.push(entry);
  }
  return out.slice(-120);
}

// Non-destructive two-way merge: incoming app vault updates canonical fields,
// while preserving extension-learned customAnswers, contextualAnswers, and any un-ACKed pending answers.
function mergeVaultsNonDestructive(existingVault, incomingVault, pendingLearned) {
  const prev = existingVault && typeof existingVault === 'object' ? existingVault : {};
  const next = incomingVault && typeof incomingVault === 'object' ? incomingVault : {};
  const merged = { ...prev, ...next };

  // Preserve non-empty scalar fields if incoming omitted or left blank
  for (const [k, v] of Object.entries(prev)) {
    if (k === 'customAnswers' || k === 'contextualAnswers') continue;
    const incVal = next[k];
    if ((incVal === undefined || incVal === null || incVal === '') && v !== undefined && v !== null && v !== '') {
      merged[k] = v;
    }
  }

  // Merge customAnswers by normalized question key (keep both sides; incoming wins if both present; drop ephemeral codes)
  const customMap = new Map();
  for (const ca of Array.isArray(prev.customAnswers) ? prev.customAnswers : []) {
    const k = normQuestionKeyBg(ca && ca.label);
    if (k && ca && ca.answer && !isEphemeralCodeAnswerBg(ca.label, ca.answer)) {
      customMap.set(k, { label: String(ca.label).trim(), answer: String(ca.answer).trim() });
    }
  }
  for (const ca of Array.isArray(next.customAnswers) ? next.customAnswers : []) {
    const k = normQuestionKeyBg(ca && ca.label);
    if (k && ca && ca.answer && !isEphemeralCodeAnswerBg(ca.label, ca.answer)) {
      customMap.set(k, { label: String(ca.label).trim(), answer: String(ca.answer).trim() });
    }
  }
  merged.customAnswers = Array.from(customMap.values()).slice(-120);

  // Merge contextualAnswers without losing extension-learned history (drop ephemeral codes)
  const ctxMap = new Map();
  const addCtx = (entry) => {
    if (!entry || !entry.question || !entry.answer) return;
    if (isEphemeralCodeAnswerBg(entry.question, entry.answer)) return;
    const key =
      normQuestionKeyBg(entry.question) +
      '::' +
      String(entry.company || '').trim().toLowerCase() +
      '::' +
      String(entry.answer || '').trim().toLowerCase();
    const existingEntry = ctxMap.get(key);
    if (!existingEntry || String(entry.timestamp || '') >= String(existingEntry.timestamp || '')) {
      ctxMap.set(key, entry);
    }
  };
  for (const c of Array.isArray(prev.contextualAnswers) ? prev.contextualAnswers : []) addCtx(c);
  for (const c of Array.isArray(next.contextualAnswers) ? next.contextualAnswers : []) addCtx(c);
  merged.contextualAnswers = Array.from(ctxMap.values())
    .sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')))
    .slice(-150);

  // Re-apply any unacknowledged extension-learned answers on top so nothing is ever clobbered!
  if (Array.isArray(pendingLearned) && pendingLearned.length > 0) {
    return mergeLearnedAnswers(merged, pendingLearned).vault;
  }
  return merged;
}

function scheduleTabAutoTrigger(tabId, manualMode, delayMs) {
  const now = Date.now();
  const prev = recentAutoTriggers.get(tabId) || 0;
  if (now - prev < 1400) return;
  recentAutoTriggers.set(tabId, now);

  setTimeout(async () => {
    const fresh = await getState();
    const isManaged =
      (fresh.active && fresh.workerTabId === tabId) ||
      (fresh.carryoverTabId === tabId && Date.now() - (fresh.carryoverAt || 0) < 120000) ||
      (fresh.postApplyTabId === tabId && Date.now() - (fresh.postApplySetAt || 0) < 120000);
    if (!isManaged) return;
    await triggerAutofillInTab(tabId, fresh, manualMode);
  }, delayMs || 1200);
}

// Carry the AI extension seamlessly into any new tab opened when "Apply Now" is clicked!
chrome.tabs.onCreated.addListener(async (newTab) => {
  if (!newTab || typeof newTab.id !== 'number' || typeof newTab.openerTabId !== 'number') return;
  const candidateUrl = String(newTab.pendingUrl || newTab.url || '');
  if (/^(chrome|chrome-extension|edge|about:settings):/i.test(candidateUrl)) return;

  const state = await getState();
  const now = Date.now();
  const openerMatchesActiveWorker = Boolean(
    state.active && state.workerTabId && newTab.openerTabId === state.workerTabId
  );
  const openerMatchesRecentApply = Boolean(
    state.pendingApplyTabId &&
      newTab.openerTabId === state.pendingApplyTabId &&
      now - (state.pendingApplyAt || 0) < 30000
  );
  const openerMatchesManualSession = Boolean(
    state.lastTriggeredTabId &&
      newTab.openerTabId === state.lastTriggeredTabId &&
      now - (state.lastTriggeredAt || 0) < 180000
  );

  if (!openerMatchesActiveWorker && !openerMatchesRecentApply && !openerMatchesManualSession) {
    return;
  }

  state.workerTabId = newTab.id;
  state.lastTriggeredTabId = newTab.id;
  state.lastTriggeredAt = now;
  state.carryoverTabId = newTab.id;
  state.carryoverAt = now;
  state.postApplyTabId = newTab.id;
  state.postApplySetAt = now;
  state.phase = 'opening';
  state.filledCount = 0;
  state.blankCount = 0;
  state.agentStep = 0;
  state.countdownSeconds = 0;
  state.message = 'Followed Apply Now into new tab — looking first for fill-in form fields...';
  await saveState(state);
  await broadcastStatus(state);

  if (newTab.status === 'complete' && /^https?:/i.test(candidateUrl)) {
    scheduleTabAutoTrigger(newTab.id, !state.active, 900);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const tabUrl = String((tab && tab.url) || changeInfo.url || '');
  if (tabUrl && !/^https?:/i.test(tabUrl)) return;

  const state = await getState();
  const now = Date.now();
  const isActiveWorker = Boolean(state.active && tabId === state.workerTabId);
  const isCarryoverTab = Boolean(
    state.carryoverTabId === tabId && now - (state.carryoverAt || 0) < 120000
  );
  const isPostApplyTab = Boolean(
    state.postApplyTabId === tabId && now - (state.postApplySetAt || 0) < 120000
  );

  if (!isActiveWorker && !isCarryoverTab && !isPostApplyTab) return;

  state.phase = 'filling';
  const curr = state.queue[state.currentIndex];
  if (isPostApplyTab || isCarryoverTab) {
    state.message = curr
      ? 'Apply Now tab ready — looking first for fill-in material on ' + curr.company + '...'
      : 'Apply Now tab ready — looking first for fill-in material...';
  } else {
    state.message = curr
      ? 'AI Agent inspecting ' + curr.company + ' portal...'
      : 'AI Agent inspecting application...';
  }
  await saveState(state);
  await broadcastStatus(state);

  scheduleTabAutoTrigger(tabId, !state.active, 1150);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  recentAutoTriggers.delete(tabId);
  const state = await getState();
  let dirty = false;
  if (tabId === state.workerTabId) {
    state.workerTabId = null;
    dirty = true;
  }
  if (tabId === state.carryoverTabId) {
    state.carryoverTabId = null;
    state.carryoverAt = 0;
    dirty = true;
  }
  if (tabId === state.postApplyTabId) {
    state.postApplyTabId = null;
    state.postApplySetAt = 0;
    dirty = true;
  }
  if (tabId === state.lastTriggeredTabId) {
    state.lastTriggeredTabId = null;
    state.lastTriggeredAt = 0;
    dirty = true;
  }
  if (tabId === state.appTabId) {
    state.appTabId = null;
    state.appFrameId = 0;
    dirty = true;
  }
  if (dirty) {
    await saveState(state);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg && msg.type === 'DEEPAPPLY_AGENT_STEP_RES' && msg.requestId) {
      const resolver = pendingAgentRequests.get(msg.requestId);
      if (resolver) {
        resolver({ ok: Boolean(msg.ok), data: msg.data, error: msg.error });
      }
      sendResponse({ ok: true });
      return;
    }

    const state = await getState();

    if (msg.type === 'DEEPAPPLY_BRIDGE_REGISTER') {
      recordAppSender(state, sender);
      if (msg.appOrigin) state.appOrigin = String(msg.appOrigin);
      await saveState(state);
      sendResponse({
        ok: true,
        version: '3.5.0',
        status: buildPublicStatus(state),
        pendingLearnedAnswers: Array.isArray(state.pendingLearnedAnswers)
          ? state.pendingLearnedAnswers
          : [],
      });
      return;
    }

    if (msg.type === 'DEEPAPPLY_APPLY_CTA_CLICKED') {
      const srcTabId = (sender.tab && sender.tab.id) || state.workerTabId || state.lastTriggeredTabId;
      const now = Date.now();
      if (srcTabId) {
        state.pendingApplyTabId = srcTabId;
        state.pendingApplyAt = now;
        state.postApplyTabId = srcTabId;
        state.postApplySetAt = now;
        state.carryoverTabId = srcTabId;
        state.carryoverAt = now;
        await saveState(state);
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === 'DEEPAPPLY_ACK_LEARNED_ANSWERS') {
      const acked = Array.isArray(msg.answers) ? msg.answers : [];
      if (acked.length > 0 && Array.isArray(state.pendingLearnedAnswers)) {
        const ackKeys = new Set(
          acked.map(
            (a) =>
              normQuestionKeyBg(a && a.label) +
              '::' +
              String((a && a.company) || '').toLowerCase() +
              '::' +
              String((a && a.answer) || '').trim().toLowerCase()
          )
        );
        state.pendingLearnedAnswers = state.pendingLearnedAnswers.filter((p) => {
          const k =
            normQuestionKeyBg(p && p.label) +
            '::' +
            String((p && p.company) || '').toLowerCase() +
            '::' +
            String((p && p.answer) || '').trim().toLowerCase();
          return !ackKeys.has(k);
        });
        await saveState(state);
      }
      sendResponse({ ok: true, remaining: (state.pendingLearnedAnswers || []).length });
      return;
    }

    if (msg.type === 'DEEPAPPLY_OPEN_FOLDER_PICKER') {
      recordAppSender(state, sender);
      await saveState(state);
      await chrome.tabs.create({ url: chrome.runtime.getURL('folder-picker.html'), active: true });
      sendResponse({ ok: true, status: buildPublicStatus(state) });
      return;
    }

    if (msg.type === 'DEEPAPPLY_FOLDER_AUTHORIZED') {
      state.fileSettings = {
        ...state.fileSettings,
        allowSaveAndAttach: true,
        storageMode: 'custom_folder',
        customFolderName: String(msg.folderName || '').slice(0, 100),
        customFolderAuthorized: Boolean(msg.authorized !== false),
      };
      await saveState(state);
      const status = await broadcastStatus(state);
      if (state.appTabId) {
        chrome.tabs.update(state.appTabId, { active: true }).catch(() => {});
      }
      sendResponse({ ok: true, status });
      return;
    }

    if (msg.type === 'DEEPAPPLY_CLEAR_CUSTOM_FOLDER') {
      state.fileSettings = {
        ...state.fileSettings,
        storageMode: 'downloads',
        customFolderName: '',
        customFolderAuthorized: false,
      };
      await saveState(state);
      const status = await broadcastStatus(state);
      sendResponse({ ok: true, status });
      return;
    }

    if (msg.type === 'DEEPAPPLY_SYNC_VAULT') {
      recordAppSender(state, sender);
      const p = msg.payload || {};
      if (p.vault) {
        state.vault = mergeVaultsNonDestructive(
          state.vault,
          p.vault,
          state.pendingLearnedAnswers
        );
      }
      if (p.baseResume) state.baseResume = p.baseResume;
      if (p.appOrigin) state.appOrigin = String(p.appOrigin);
      if (p.fileSettings) {
        state.fileSettings = {
          ...state.fileSettings,
          allowSaveAndAttach: Boolean(p.fileSettings.allowSaveAndAttach),
          downloadSubfolder: sanitizeSubfolder(p.fileSettings.downloadSubfolder),
        };
      }
      await saveState(state);
      sendResponse({
        ok: true,
        status: buildPublicStatus(state),
        pendingLearnedAnswers: Array.isArray(state.pendingLearnedAnswers)
          ? state.pendingLearnedAnswers
          : [],
      });
      return;
    }

    if (msg.type === 'DEEPAPPLY_START_QUEUE') {
      recordAppSender(state, sender);
      const p = msg.payload || {};
      state.queue = Array.isArray(p.queue) ? p.queue.filter((j) => j && j.applyUrl) : [];
      if (p.vault) {
        state.vault = mergeVaultsNonDestructive(
          state.vault,
          p.vault,
          state.pendingLearnedAnswers
        );
      }
      if (p.baseResume) state.baseResume = p.baseResume;
      if (p.appOrigin) state.appOrigin = String(p.appOrigin);
      if (p.fileSettings) {
        state.fileSettings = {
          ...state.fileSettings,
          allowSaveAndAttach: Boolean(p.fileSettings.allowSaveAndAttach),
          downloadSubfolder: sanitizeSubfolder(p.fileSettings.downloadSubfolder),
        };
      }
      state.autoSubmit = p.autoSubmit !== false;
      state.autoSubmitDelaySeconds = Math.max(5, Math.round(Number(p.autoSubmitDelaySeconds) || 60));
      state.aiAgentEnabled = p.aiAgentEnabled !== false;
      state.currentIndex = 0;
      state.learnedCount = 0;
      state.active = state.queue.length > 0;
      await saveState(state);

      if (state.active) {
        await launchCurrentJob(state);
      }
      sendResponse({
        ok: true,
        status: buildPublicStatus(state),
        pendingLearnedAnswers: Array.isArray(state.pendingLearnedAnswers)
          ? state.pendingLearnedAnswers
          : [],
      });
      return;
    }

    if (msg.type === 'DEEPAPPLY_STOP_QUEUE') {
      state.active = false;
      state.phase = 'idle';
      state.countdownSeconds = 0;
      state.carryoverTabId = null;
      state.carryoverAt = 0;
      state.postApplyTabId = null;
      state.postApplySetAt = 0;
      state.message = 'AI Apply Agent paused.';
      await saveState(state);
      const status = await broadcastStatus(state);
      sendResponse({ ok: true, status });
      return;
    }

    if (msg.type === 'DEEPAPPLY_ADVANCE_QUEUE' || msg.type === 'DEEPAPPLY_MARK_APPLIED_AND_NEXT') {
      const curr = state.queue[state.currentIndex];
      if (curr && msg.markApplied !== false) {
        await notifyAppTab(state, {
          type: 'DEEPAPPLY_JOB_APPLIED',
          jobId: curr.jobId,
          company: curr.company,
          title: curr.title,
        });
      }
      state.currentIndex += 1;
      if (state.currentIndex >= state.queue.length) {
        state.active = false;
        state.phase = 'complete';
        state.countdownSeconds = 0;
        state.message = 'Completed all ' + state.queue.length + ' queued applications.';
        await saveState(state);
        const status = await broadcastStatus(state);
        if (state.appTabId) {
          chrome.tabs.update(state.appTabId, { active: true }).catch(() => {});
        }
        sendResponse({ ok: true, status });
        return;
      }
      state.active = true;
      await saveState(state);
      await launchCurrentJob(state);
      sendResponse({ ok: true, status: buildPublicStatus(state) });
      return;
    }

    if (msg.type === 'DEEPAPPLY_OBSERVE_AND_REASON') {
      const tab = sender.tab;
      let screenshotBase64 = '';
      if (tab && typeof tab.windowId === 'number') {
        try {
          screenshotBase64 = await chrome.tabs.captureVisibleTab(tab.windowId, {
            format: 'jpeg',
            quality: 58,
          });
        } catch {
          screenshotBase64 = '';
        }
      }

      const activeJob = state.queue[state.currentIndex] || null;
      const obs = msg.observation || {};
      const stepNumber = Number(obs.stepNumber) || 1;
      state.phase = 'ai_reasoning';
      state.agentStep = stepNumber;
      state.mode = 'ai_agent';
      state.agentThought = 'Observing screenshot + ' + ((obs.elements || []).length) + ' interactive controls...';
      await saveState(state);
      await broadcastStatus(state);

      const agentReq = {
        screenshotBase64,
        url: obs.url || (tab ? tab.url : '') || '',
        pageTitle: obs.pageTitle || (tab ? tab.title : '') || '',
        pagePhase: obs.pagePhase || '',
        isYcSite: Boolean(obs.isYcSite),
        postApplyClicked: Boolean(obs.postApplyClicked),
        stepNumber,
        elements: Array.isArray(obs.elements) ? obs.elements : [],
        vault: state.vault || {},
        baseResume: state.baseResume || null,
        activeJob: activeJob
          ? {
              company: activeJob.company,
              title: activeJob.title,
              location: activeJob.location || '',
              workMode: activeJob.workMode || '',
              description: activeJob.description || '',
              hasResumePdf: Boolean(
                state.fileSettings &&
                  state.fileSettings.allowSaveAndAttach &&
                  activeJob.resumePdfBase64
              ),
              hasCoverLetterPdf: Boolean(
                state.fileSettings &&
                  state.fileSettings.allowSaveAndAttach &&
                  activeJob.coverLetterPdfBase64
              ),
              coverLetter: activeJob.coverLetter || '',
              screeningQA: activeJob.screeningQA || [],
            }
          : null,
        history: Array.isArray(obs.history) ? obs.history : [],
        scrollState: obs.scrollState || null,
        failedActions: Array.isArray(obs.failedActions) ? obs.failedActions : [],
      };

      const result = await callGeminiAgentStep(state, agentReq);
      if (result.ok && result.data) {
        state.agentThought = result.data.thought || 'Completed AI reasoning step.';
        state.agentStep = stepNumber;
        await saveState(state);
        await broadcastStatus(state);
        sendResponse({ ok: true, decision: result.data });
      } else {
        state.mode = 'rules';
        state.agentThought = result.error || 'Fell back to local deterministic rules.';
        await saveState(state);
        await broadcastStatus(state);
        sendResponse({ ok: false, error: result.error || 'Agent step failed' });
      }
      return;
    }

    if (msg.type === 'DEEPAPPLY_FRAME_REPORT') {
      const r = msg.report || {};
      if (r.isTopFrame) {
        state.filledCount = Math.max(state.filledCount || 0, r.filled || 0);
        state.blankCount = typeof r.blankCount === 'number' ? r.blankCount : state.blankCount || 0;
      } else {
        state.filledCount = (state.filledCount || 0) + (r.filled || 0);
        state.blankCount = (state.blankCount || 0) + (r.blankCount || 0);
      }
      if (typeof r.pdfAttached === 'boolean') state.pdfAttached = state.pdfAttached || r.pdfAttached;
      if (typeof r.countdownSeconds === 'number') state.countdownSeconds = r.countdownSeconds;
      if (typeof r.agentStep === 'number') state.agentStep = r.agentStep;
      if (r.agentThought) state.agentThought = r.agentThought;
      if (r.phase) state.phase = r.phase;
      if (r.message) state.message = r.message;
      await saveState(state);
      const status = await broadcastStatus(state);
      sendResponse({ ok: true, status });
      return;
    }

    if (msg.type === 'DEEPAPPLY_LEARNED_ANSWERS') {
      const rawIncoming = Array.isArray(msg.answers) ? msg.answers : [];
      const incoming = rawIncoming.filter(
        (a) => a && !isEphemeralCodeAnswerBg(a.label, a.answer)
      );
      if (incoming.length === 0) {
        sendResponse({ ok: true, added: 0, totalLearned: state.learnedCount || 0 });
        return;
      }
      const { vault: updatedVault, added } = mergeLearnedAnswers(state.vault || {}, incoming);
      state.vault = updatedVault;
      state.learnedCount = (state.learnedCount || 0) + added;
      state.pendingLearnedAnswers = appendPendingLearnedAnswers(
        state.pendingLearnedAnswers,
        incoming
      );
      await saveState(state);
      await notifyAppTab(state, { type: 'DEEPAPPLY_LEARNED_ANSWERS', answers: incoming });
      await broadcastStatus(state);
      sendResponse({ ok: true, added, totalLearned: state.learnedCount });
      return;
    }

    if (msg.type === 'DEEPAPPLY_REFILL_ACTIVE_TAB') {
      const tabId = (sender.tab && sender.tab.id) || msg.tabId;
      if (tabId) {
        state.workerTabId = tabId;
        state.lastTriggeredTabId = tabId;
        state.lastTriggeredAt = Date.now();
        state.filledCount = 0;
        state.blankCount = 0;
        state.agentStep = 0;
        state.countdownSeconds = 0;
        await saveState(state);
        await triggerAutofillInTab(tabId, state, Boolean(msg.manual));
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === 'DEEPAPPLY_GET_STATE') {
      sendResponse({ ok: true, state, status: buildPublicStatus(state) });
      return;
    }

    sendResponse({ ok: false });
  })();
  return true;
});
`;

const CONTENT_JS = `// DeepApply AI Computer-Control Agent & Universal ATS Harness v3.5
(function () {
  if (window.__deepApplyContentLoaded) return;
  if (document.documentElement && document.documentElement.getAttribute('data-deepapply-app') === 'true') {
    return;
  }
  window.__deepApplyContentLoaded = true;

  const IS_TOP = window === window.top;
  let currentPayload = null;
  let countdownTimer = null;
  let activeCountdownSubmitBtn = null;
  let autoSubmitCancelled = false;
  let lastFilledTotal = 0;
  let lastBlankItems = [];
  let learnedSessionCount = 0;
  let pdfAttachedInSession = false;
  let lastAgentThought = '';
  let lastAgentStep = 0;
  let activeCountdownSecs = 0;
  let preSubmitHooked = false;
  let dynamicFieldObserver = null;
  let captureDelegateHooked = false;
  let sessionPostApplyClicked = false;

  const monitoredBlanks = new Map();
  const actionFailureCounts = new Map();

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isPostApplyActive(payload) {
    if (payload && payload.postApplyClicked) return true;
    if (sessionPostApplyClicked) return true;
    try {
      const ts = Number(sessionStorage.getItem('da_post_apply_at') || 0);
      if (ts > 0 && Date.now() - ts < 180000) return true;
    } catch {
      // ignore storage restrictions
    }
    return false;
  }

  function markPostApplyClicked(reason) {
    sessionPostApplyClicked = true;
    try {
      sessionStorage.setItem('da_post_apply_at', String(Date.now()));
    } catch {
      // ignore
    }
    try {
      chrome.runtime.sendMessage({
        type: 'DEEPAPPLY_APPLY_CTA_CLICKED',
        url: location.href,
        reason: String(reason || 'apply_cta'),
      });
    } catch {
      // ignore
    }
  }

  function isEphemeralCodeControl(el, label, answer) {
    if (el) {
      const t = String(el.type || '').toLowerCase();
      if (t === 'password') return true;
      const ac = String((el.getAttribute && el.getAttribute('autocomplete')) || el.autocomplete || '').toLowerCase();
      if (/one-time-code|current-password|new-password/.test(ac)) return true;
      if (el.tagName === 'INPUT' && Number(el.maxLength) === 1) return true;
    }
    const attrBlob = el
      ? [
          label || '',
          el.name || '',
          el.id || '',
          el.placeholder || '',
          (el.getAttribute && el.getAttribute('aria-label')) || '',
        ]
          .filter(Boolean)
          .join(' ')
      : String(label || '');
    const q = attrBlob.trim();
    const a = String(answer || '').trim();
    if (!q) return true;
    if (
      /\\b(one[\\s-]?time|otp|2fa|mfa|two[\\s-]?factor|multi[\\s-]?factor|captcha|recaptcha|hcaptcha|passcode|verification|verify\\s+(your\\s+)?(email|phone|identity|account)|security\\s+pin|auth(?:entication)?\\s+token|magic\\s+link|password|passphrase|characters?\\s+shown|letters?\\s+shown|text\\s+shown\\s+above)\\b/i.test(
        q
      )
    ) {
      return true;
    }
    if (
      /\\b(zip|postal|post|country|area|dial|calling|international|phone\\s+country)\\s*code\\b|\\b(code\\s*sample|source\\s*code|coding|codebase|code\\s*repo|leetcode|hackerrank|github)\\b/i.test(
        q
      )
    ) {
      return false;
    }
    if (/\\b(code|codes|pin|otp|token|passcode|captcha|digit\\s*\\d+|enter\\s+digit)\\b/i.test(q)) {
      return true;
    }
    if (
      a.length > 0 &&
      /^[a-z0-9]{1,8}$/i.test(a) &&
      /\\b(verif|confirm|security|auth|digit|code|pin|otp|token|captcha|check)\\b/i.test(q)
    ) {
      return true;
    }
    return false;
  }

  function normalizeText(str) {
    return String(str || '').replace(/\\s+/g, ' ').trim().toLowerCase();
  }

  function normalizeQuestionKey(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/\\(required\\)|\\(optional\\)|\\*/g, ' ')
      .replace(/\\b(please\\s+specify|please\\s+select|please\\s+enter|select\\s+one|choose\\s+one)\\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
  }

  function makeActionSignature(type, elementId, value) {
    return (
      String(type || '') +
      ':' +
      String(Number(elementId) || 0) +
      ':' +
      String(value || '').trim().toLowerCase().slice(0, 60)
    );
  }

  function recordActionFailure(signature, reason) {
    const prev = actionFailureCounts.get(signature) || { count: 0, reason: '' };
    const next = { count: prev.count + 1, reason: String(reason || 'no_state_change').slice(0, 120) };
    actionFailureCounts.set(signature, next);
    return next.count;
  }

  function getFailedActionsLedger() {
    const out = [];
    for (const [signature, info] of actionFailureCounts.entries()) {
      if (info && info.count > 0) {
        out.push({ signature, count: info.count, reason: info.reason || 'no_state_change' });
      }
    }
    return out.slice(-25);
  }

  function isElementVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  // --- AGENT 1: SMART SCROLL ENGINE (Nested ATS Panes + Center-Pane Pointer + Keyboard Fallback) ---
  function isScrollableElement(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (!isElementVisible(el)) return false;
    if (el.closest && el.closest('#deepapply-hud')) return false;
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY || style.overflow || '';
    if (!/(auto|scroll|overlay)/i.test(overflowY)) return false;
    if (el.scrollHeight <= el.clientHeight + 24) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 260 && rect.height >= 200;
  }

  function findActiveScrollContainer() {
    // Prefer a scrollable container that wraps actual form inputs or ATS modal/drawer content
    const candidates = [];
    const formAnchors = document.querySelectorAll(
      'form, main, [role="main"], [role="dialog"], [data-automation-id*="apply" i], [class*="application" i], [class*="modal" i], [class*="drawer" i]'
    );
    const seen = new Set();
    const inspectAncestors = (start) => {
      let cur = start;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (!seen.has(cur)) {
          seen.add(cur);
          if (isScrollableElement(cur)) {
            const rect = cur.getBoundingClientRect();
            const area = rect.width * rect.height;
            const formControls = cur.querySelectorAll('input, select, textarea, [role="combobox"]').length;
            candidates.push({ el: cur, score: area + formControls * 12000 });
          }
        }
        cur = cur.parentElement;
      }
    };
    formAnchors.forEach(inspectAncestors);

    if (candidates.length === 0) {
      const allDivs = document.querySelectorAll('div, section, main, article');
      for (let i = 0; i < Math.min(allDivs.length, 350); i++) {
        const node = allDivs[i];
        if (!seen.has(node) && isScrollableElement(node)) {
          const rect = node.getBoundingClientRect();
          const formControls = node.querySelectorAll('input, select, textarea, [role="combobox"]').length;
          candidates.push({ el: node, score: rect.width * rect.height + formControls * 12000 });
        }
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      const best = candidates[0].el;
      const docEl = document.scrollingElement || document.documentElement;
      const docScrollable = docEl ? docEl.scrollHeight - window.innerHeight : 0;
      const bestScrollable = best.scrollHeight - best.clientHeight;
      if (bestScrollable >= 80 && (docScrollable < 80 || best.querySelectorAll('input, textarea, select').length >= 2)) {
        return best;
      }
    }
    return document.scrollingElement || document.documentElement || document.body;
  }

  function getScrollMetrics(container) {
    const target = container || findActiveScrollContainer();
    const isWindow =
      !target ||
      target === document.body ||
      target === document.documentElement ||
      target === document.scrollingElement;
    if (isWindow) {
      const docEl = document.scrollingElement || document.documentElement;
      const scrollTop = Math.round(window.scrollY || (docEl && docEl.scrollTop) || 0);
      const clientHeight = Math.round(window.innerHeight || (docEl && docEl.clientHeight) || 800);
      const scrollHeight = Math.round((docEl && docEl.scrollHeight) || document.body.scrollHeight || clientHeight);
      const maxScroll = Math.max(0, scrollHeight - clientHeight);
      return {
        isWindow: true,
        target: docEl || document.documentElement,
        scrollTop,
        maxScroll,
        clientHeight,
        canScrollDown: scrollTop < maxScroll - 24,
        canScrollUp: scrollTop > 24,
        scrollTarget: 'window',
      };
    }
    const scrollTop = Math.round(target.scrollTop || 0);
    const clientHeight = Math.round(target.clientHeight || 600);
    const maxScroll = Math.max(0, Math.round(target.scrollHeight - clientHeight));
    const desc =
      target.getAttribute('data-automation-id') ||
      target.getAttribute('role') ||
      target.id ||
      (typeof target.className === 'string' ? target.className.split(/\\s+/)[0] : '') ||
      target.tagName.toLowerCase();
    return {
      isWindow: false,
      target,
      scrollTop,
      maxScroll,
      clientHeight,
      canScrollDown: scrollTop < maxScroll - 24,
      canScrollUp: scrollTop > 24,
      scrollTarget: String(desc || 'pane').slice(0, 60),
    };
  }

  function getScrollState() {
    const m = getScrollMetrics();
    return {
      scrollTop: m.scrollTop,
      maxScroll: m.maxScroll,
      clientHeight: m.clientHeight,
      canScrollDown: m.canScrollDown,
      canScrollUp: m.canScrollUp,
      scrollTarget: m.scrollTarget,
    };
  }

  function dispatchKeyboardScroll(target, keyName) {
    const key = keyName === 'PageUp' || keyName === 'Page_Up'
      ? 'PageUp'
      : keyName === 'Space' || keyName === ' '
      ? ' '
      : 'PageDown';
    const code = key === 'PageUp' ? 'PageUp' : key === ' ' ? 'Space' : 'PageDown';
    const keyCode = key === 'PageUp' ? 33 : key === ' ' ? 32 : 34;

    const focusHost =
      target && target !== document.documentElement && target !== document.body
        ? target
        : document.querySelector('main, [role="main"], form') || document.body;

    try {
      if (focusHost && focusHost.focus) {
        if (!focusHost.hasAttribute('tabindex')) {
          focusHost.setAttribute('tabindex', '-1');
        }
        focusHost.focus({ preventScroll: true });
      }
    } catch {
      // ignore focus restriction
    }

    const active = document.activeElement || focusHost || document.body;
    const init = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true };
    active.dispatchEvent(new KeyboardEvent('keydown', init));
    active.dispatchEvent(new KeyboardEvent('keyup', init));
    window.dispatchEvent(new KeyboardEvent('keydown', init));
  }

  async function performSmartScroll(direction, mode, explicitKey) {
    const dirUp = /up|page_?up/i.test(String(direction || '')) || /up/i.test(String(explicitKey || ''));
    const container = findActiveScrollContainer();
    const before = getScrollMetrics(container);
    const stepPx = Math.max(360, Math.round(before.clientHeight * 0.72));
    const delta = dirUp ? -stepPx : stepPx;

    // Rule 2: Always move pointer to the exact center of the target scrollable pane before scrolling
    const rect = before.isWindow
      ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
      : before.target.getBoundingClientRect();
    const cx = Math.round(Math.max(12, Math.min(window.innerWidth - 12, rect.left + rect.width / 2)));
    const cy = Math.round(Math.max(12, Math.min(window.innerHeight - 12, rect.top + rect.height / 2)));
    const paneElAtCenter = document.elementFromPoint(cx, cy);
    const pointerTarget =
      paneElAtCenter && (!paneElAtCenter.closest || !paneElAtCenter.closest('#deepapply-hud'))
        ? paneElAtCenter
        : before.target;

    try {
      pointerTarget.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerType: 'mouse' })
      );
      pointerTarget.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: cx, clientY: cy })
      );
    } catch {
      // ignore synthetic pointer issues
    }

    let methodUsed = mode === 'key' ? 'keyboard' : 'wheel';

    if (mode !== 'key') {
      try {
        pointerTarget.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            clientX: cx,
            clientY: cy,
            deltaY: delta,
            deltaMode: 0,
          })
        );
      } catch {
        // ignore wheel failure
      }
      if (before.isWindow) {
        window.scrollBy({ top: delta, behavior: 'instant' });
      } else {
        before.target.scrollTop = Math.max(0, Math.min(before.maxScroll, before.scrollTop + delta));
      }
      await sleep(160);
    }

    let after = getScrollMetrics(container);
    let moved = Math.abs(after.scrollTop - before.scrollTop);

    // Rule 3: If wheel scroll failed or barely moved (< 40px), immediately switch to keyboard PageDown/PageUp/Space
    if (mode === 'key' || (moved < 40 && (dirUp ? before.canScrollUp : before.canScrollDown))) {
      methodUsed = 'keyboard_fallback';
      const keyChoice = explicitKey || (dirUp ? 'PageUp' : 'PageDown');
      dispatchKeyboardScroll(before.target, keyChoice);
      await sleep(140);
      after = getScrollMetrics(container);
      moved = Math.abs(after.scrollTop - before.scrollTop);

      // Programmatic safety guarantee on the container if synthetic KeyboardEvent did not trigger native browser scroll
      if (moved < 40 && (dirUp ? before.canScrollUp : before.canScrollDown)) {
        if (before.isWindow) {
          window.scrollTo({ top: Math.max(0, Math.min(before.maxScroll, before.scrollTop + delta)), behavior: 'instant' });
        } else {
          before.target.scrollTop = Math.max(0, Math.min(before.maxScroll, before.scrollTop + delta));
        }
        await sleep(120);
        after = getScrollMetrics(container);
        moved = Math.abs(after.scrollTop - before.scrollTop);
      }
    }

    return {
      moved: moved >= 20,
      delta: after.scrollTop - before.scrollTop,
      methodUsed,
      scrollState: {
        scrollTop: after.scrollTop,
        maxScroll: after.maxScroll,
        clientHeight: after.clientHeight,
        canScrollDown: after.canScrollDown,
        canScrollUp: after.canScrollUp,
        scrollTarget: after.scrollTarget,
      },
    };
  }

  // --- AGENT 2: SILENT GEOMETRIC-CENTER CLICK, OCCLUSION & VERIFICATION ENGINE ---
  function getElementCenter(el) {
    const r = el.getBoundingClientRect();
    return {
      cx: Math.round(r.left + r.width / 2),
      cy: Math.round(r.top + r.height / 2),
      w: Math.round(r.width),
      h: Math.round(r.height),
      inViewport: r.bottom > 4 && r.top < window.innerHeight - 4 && r.right > 4 && r.left < window.innerWidth - 4,
    };
  }

  function getInnerTextOrIconCenter(el) {
    const inner = el.querySelector('span, svg, strong, b, p, label, i, [class*="label" i], [class*="text" i]');
    if (inner && isElementVisible(inner)) {
      const r = inner.getBoundingClientRect();
      if (r.width >= 4 && r.height >= 4) {
        return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
      }
    }
    const base = getElementCenter(el);
    return { cx: base.cx, cy: Math.max(4, base.cy - 2) };
  }

  function checkElementOcclusion(el) {
    const rect = getElementCenter(el);
    if (!rect.inViewport) {
      return { occluded: false, occludedBy: '', hitEl: null, rect };
    }
    const cx = Math.max(1, Math.min(window.innerWidth - 1, rect.cx));
    const cy = Math.max(1, Math.min(window.innerHeight - 1, rect.cy));
    const hitEl = document.elementFromPoint(cx, cy);
    if (!hitEl || hitEl === el || el.contains(hitEl) || hitEl.contains(el)) {
      return { occluded: false, occludedBy: '', hitEl, rect };
    }
    if (hitEl.closest && hitEl.closest('#deepapply-hud')) {
      return { occluded: true, occludedBy: 'deepapply-hud', hitEl, rect };
    }
    const hitLabel = normalizeText(
      (hitEl.id || '') + ' ' + (typeof hitEl.className === 'string' ? hitEl.className : '') + ' ' + (hitEl.getAttribute('role') || '')
    );
    if (/cookie|consent|onetrust|gdpr|banner/.test(hitLabel)) {
      return { occluded: true, occludedBy: 'cookie-banner', hitEl, rect };
    }
    if (/tooltip|popover|toast|snackbar/.test(hitLabel)) {
      return { occluded: true, occludedBy: 'tooltip-overlay', hitEl, rect };
    }
    const hitStyle = window.getComputedStyle(hitEl);
    if (hitStyle.position === 'fixed' || hitStyle.position === 'sticky') {
      return { occluded: true, occludedBy: 'sticky-chrome', hitEl, rect };
    }
    return { occluded: true, occludedBy: (hitEl.tagName || 'overlay').toLowerCase(), hitEl, rect };
  }

  function moveHudOutOfWay() {
    const hud = document.getElementById('deepapply-hud');
    if (!hud) return;
    if (hud.style.right && hud.style.right !== 'auto') {
      hud.style.right = 'auto';
      hud.style.left = '18px';
    } else {
      hud.style.left = 'auto';
      hud.style.right = '18px';
    }
  }

  async function ensureUnobscured(el) {
    try {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    } catch {
      // ignore
    }
    await sleep(60);

    let occ = checkElementOcclusion(el);
    if (!occ.occluded) return occ;

    if (occ.occludedBy === 'deepapply-hud') {
      moveHudOutOfWay();
      await sleep(50);
      return checkElementOcclusion(el);
    }

    if (occ.occludedBy === 'cookie-banner' && occ.hitEl) {
      const banner = occ.hitEl.closest('[id*="cookie" i], [class*="cookie" i], [id*="onetrust" i], [role="dialog"]') || occ.hitEl;
      const dismissBtn = banner.querySelector(
        'button[id*="accept" i], button[class*="accept" i], button[class*="close" i], button[aria-label*="close" i], button[aria-label*="dismiss" i]'
      );
      if (dismissBtn && isElementVisible(dismissBtn)) {
        dismissBtn.click();
        await sleep(160);
      }
      return checkElementOcclusion(el);
    }

    if (occ.occludedBy === 'tooltip-overlay') {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(80);
      return checkElementOcclusion(el);
    }

    if (occ.occludedBy === 'sticky-chrome') {
      const m = getScrollMetrics();
      const nudge = occ.rect.cy < window.innerHeight / 2 ? -140 : 140;
      if (m.isWindow) window.scrollBy({ top: nudge, behavior: 'instant' });
      else m.target.scrollTop = Math.max(0, m.target.scrollTop + nudge);
      await sleep(80);
      return checkElementOcclusion(el);
    }

    return occ;
  }

  function dispatchPointerSequence(target, cx, cy) {
    const common = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: cx,
      clientY: cy,
      button: 0,
      buttons: 1,
    };
    try {
      target.dispatchEvent(new PointerEvent('pointerover', { ...common, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseover', common));
      target.dispatchEvent(new PointerEvent('pointerenter', { ...common, bubbles: false, pointerType: 'mouse' }));
      target.dispatchEvent(new PointerEvent('pointermove', { ...common, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousemove', common));
      target.dispatchEvent(new PointerEvent('pointerdown', { ...common, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', common));
      if (typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      target.dispatchEvent(new PointerEvent('pointerup', { ...common, buttons: 0, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...common, buttons: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...common, buttons: 0 }));
    } catch {
      if (typeof target.click === 'function') {
        target.click();
      }
    }
  }

  function captureUiSnapshot(el) {
    const openMenus = document.querySelectorAll(
      '[role="listbox"], [role="menu"], .select__menu, .select2-dropdown, [data-automation-id="activeListContainer"]'
    ).length;
    return {
      url: location.href,
      activeEl: document.activeElement,
      checked: el && typeof el.checked === 'boolean' ? el.checked : null,
      ariaChecked: el ? el.getAttribute('aria-checked') : null,
      ariaExpanded: el ? el.getAttribute('aria-expanded') : null,
      ariaPressed: el ? el.getAttribute('aria-pressed') : null,
      ariaSelected: el ? el.getAttribute('aria-selected') : null,
      value: el && 'value' in el ? String(el.value || '') : '',
      className: el && typeof el.className === 'string' ? el.className : '',
      openMenus,
      domSize: document.body ? document.body.children.length : 0,
      scrollTop: getScrollMetrics().scrollTop,
    };
  }

  function didUiStateChange(before, after, el) {
    if (!before || !after) return true;
    if (before.url !== after.url) return true;
    if (before.checked !== after.checked) return true;
    if (before.ariaChecked !== after.ariaChecked) return true;
    if (before.ariaExpanded !== after.ariaExpanded) return true;
    if (before.ariaPressed !== after.ariaPressed) return true;
    if (before.ariaSelected !== after.ariaSelected) return true;
    if (before.value !== after.value) return true;
    if (before.className !== after.className) return true;
    if (before.openMenus !== after.openMenus) return true;
    if (before.domSize !== after.domSize) return true;
    if (Math.abs(before.scrollTop - after.scrollTop) >= 20) return true;
    if (el && after.activeEl && (after.activeEl === el || el.contains(after.activeEl)) && before.activeEl !== after.activeEl) {
      return true;
    }
    return false;
  }

  // Rule 1 & Rule 4: Center-target click with occlusion clearing, state verification, and 1 adjusted inner-center retry
  async function verifiedCenterClick(el) {
    if (!el) return { ok: false, retried: false, reason: 'missing_element' };
    const occ = await ensureUnobscured(el);
    const center = getElementCenter(el);
    const before = captureUiSnapshot(el);

    dispatchPointerSequence(el, center.cx, center.cy);
    await sleep(140);
    let after = captureUiSnapshot(el);
    if (didUiStateChange(before, after, el)) {
      return { ok: true, retried: false, reason: 'verified' };
    }

    // Rule 1 retry: adjust coordinates slightly toward inner text/icon center and retry once
    const adjusted = getInnerTextOrIconCenter(el);
    const retryTarget = document.elementFromPoint(adjusted.cx, adjusted.cy);
    const clickTarget =
      retryTarget && (retryTarget === el || el.contains(retryTarget)) ? retryTarget : el;
    dispatchPointerSequence(clickTarget, adjusted.cx, adjusted.cy);
    await sleep(150);
    after = captureUiSnapshot(el);
    if (didUiStateChange(before, after, el)) {
      return { ok: true, retried: true, reason: 'verified_after_retry' };
    }

    return {
      ok: false,
      retried: true,
      reason: occ.occluded ? 'occluded_by_' + occ.occludedBy : 'no_ui_change_after_click',
    };
  }

  function queryAllDeep(root, selector) {
    const results = [];
    const seen = new Set();
    function walk(node) {
      if (!node || !node.querySelectorAll) return;
      try {
        node.querySelectorAll(selector).forEach((el) => {
          if (!seen.has(el)) {
            seen.add(el);
            results.push(el);
          }
        });
      } catch {
        // Ignore invalid selector in isolated node
      }
      const all = node.querySelectorAll('*');
      for (let i = 0; i < all.length; i++) {
        if (all[i].shadowRoot) {
          walk(all[i].shadowRoot);
        }
      }
    }
    walk(root || document);
    return results;
  }

  function buildEffectiveVault(payload) {
    const v = { ...(payload.vault || {}) };
    const br = payload.baseResume || {};
    const nameParts = String(br.fullName || '').trim().split(/\\s+/).filter(Boolean);
    if (!v.firstName && nameParts[0]) v.firstName = nameParts[0];
    if (!v.lastName && nameParts.length > 1) v.lastName = nameParts.slice(1).join(' ');
    if (!v.email && br.email) v.email = br.email;
    if (!v.phone && br.phone) v.phone = br.phone;
    const locParts = String(br.location || '').split(',').map((s) => s.trim());
    if (!v.city && locParts[0]) v.city = locParts[0];
    if (!v.state && locParts[1]) v.state = locParts[1];
    if (!v.country) v.country = 'United States';

    const links = Array.isArray(br.links) ? br.links : [];
    const findLink = (re) => {
      const m = links.find((l) => re.test(String(l)));
      if (!m) return '';
      return /^https?:\\/\\//i.test(m) ? m : 'https://' + m;
    };
    if (!v.linkedinUrl) v.linkedinUrl = findLink(/linkedin\\.com/i);
    if (!v.githubUrl) v.githubUrl = findLink(/github\\.com/i);
    if (!v.portfolioUrl) v.portfolioUrl = findLink(/^(?!.*(linkedin\\.com|github\\.com)).+\\.[a-z]{2,}/i);

    const edu0 = Array.isArray(br.education) && br.education[0] ? br.education[0] : null;
    if (edu0) {
      if (!v.school && edu0.school) v.school = edu0.school;
      if (!v.degree && edu0.degree) v.degree = edu0.degree;
      if (!v.graduationDate && edu0.dates) v.graduationDate = edu0.dates;
      if (!v.gpa && edu0.details) {
        const m = String(edu0.details).match(/gpa[:\\s]*([0-4]\\.\\d{1,2})/i);
        if (m) v.gpa = m[1];
      }
    }
    const exp0 = Array.isArray(br.experience) && br.experience[0] ? br.experience[0] : null;
    v._currentCompany = exp0 ? exp0.company || '' : '';
    v._currentTitle = exp0 ? exp0.role || '' : '';
    return v;
  }

  function parseGradMonthYear(gradStr) {
    const s = String(gradStr || '');
    const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
    let month = '';
    for (const m of months) {
      if (s.toLowerCase().includes(m.slice(0, 3))) {
        month = m.charAt(0).toUpperCase() + m.slice(1);
        break;
      }
    }
    const years = s.match(/20\\d{2}/g);
    const year = years ? years[years.length - 1] : '';
    const startYear = years && years.length > 1 ? years[0] : '';
    return { month, year, startYear };
  }

  function extractCleanTextExcludingOptions(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll('select, option, [role="listbox"], script, style, input, textarea').forEach((n) => n.remove());
    return (clone.textContent || '').replace(/\\s+/g, ' ').trim();
  }

  function getControlContext(el) {
    const parts = [];
    const rootNode = el.getRootNode && el.getRootNode().querySelector ? el.getRootNode() : document;

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      labelledBy.split(/\\s+/).forEach((id) => {
        const ref = rootNode.getElementById ? rootNode.getElementById(id) : document.getElementById(id);
        if (ref) parts.push(ref.textContent || '');
      });
    }

    if (el.id) {
      try {
        const explicit = rootNode.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (explicit) parts.push(explicit.textContent || '');
      } catch {
        // ignore
      }
    }

    const parentLabel = el.closest('label');
    if (parentLabel) {
      parts.push(extractCleanTextExcludingOptions(parentLabel));
    }

    const containerSelectors = [
      '.ashby-application-form-field-entry',
      '.application-field',
      '.application-question',
      '[data-automation-id*="formField"]',
      '[data-testid*="field"]',
      '[data-testid*="question"]',
      '.field',
      '.form-group',
      '.form-field',
      'fieldset',
      '[role="group"]',
      '[role="radiogroup"]',
      'li',
    ].join(', ');

    const container = el.closest(containerSelectors) || el.parentElement;
    if (container) {
      const heading = container.querySelector(
        'label, legend, h3, h4, .label, .field-label, .question-title, [data-automation-id="fieldLabel"], [class*="label" i], [class*="question" i]'
      );
      if (heading) {
        parts.push(extractCleanTextExcludingOptions(heading));
      }
    }

    parts.push(
      el.getAttribute('aria-label') || '',
      el.getAttribute('placeholder') || '',
      el.getAttribute('data-automation-id') || '',
      el.getAttribute('name') || '',
      el.getAttribute('id') || '',
      el.getAttribute('autocomplete') || ''
    );

    const rawLabel = parts.find((p) => p && p.trim().length > 1) || parts.join(' ');
    const displayLabel = rawLabel.replace(/\\*/g, '').replace(/\\s+/g, ' ').trim().slice(0, 120);
    const fullLower = normalizeText(parts.join(' '));
    const isRequired = Boolean(
      el.required ||
        el.getAttribute('aria-required') === 'true' ||
        (container && /\\*|required/i.test((container.querySelector('label, legend') || {}).textContent || ''))
    );

    return { label: fullLower, displayLabel, isRequired, container };
  }

  function hasContextualVariation(vault, category) {
    const entries = Array.isArray(vault.contextualAnswers) ? vault.contextualAnswers : [];
    const distinct = new Set();
    for (const e of entries) {
      if (e && e.category === category && e.answer) {
        distinct.add(normalizeText(e.answer));
      }
    }
    return distinct.size > 1;
  }

  function resolveAnswerForQuestion(label, payload) {
    const v = buildEffectiveVault(payload);
    const job = payload.activeJob || {};
    const aiEnabled = payload.aiAgentEnabled !== false;
    const fullName = [v.firstName, v.lastName].filter(Boolean).join(' ').trim();
    const grad = parseGradMonthYear(v.graduationDate);
    const normQuery = normalizeQuestionKey(label);

    // Defer nuanced sponsorship / conflicting-trend questions to Gemini Vision + Contextual Trend Reasoning
    const isAuthWithoutSponsor =
      /authorized.*without.*sponsor|work.*without.*(visa|sponsorship)|eligible.*without.*sponsor|without\\s+(requiring\\s+|needing\\s+)?(visa\\s+)?sponsor/.test(label);
    const isNuancedSponsor =
      /able\\s+to\\s+work\\s+with.*sponsor|open\\s+to.*sponsor|some\\s+sort\\s+of\\s+sponsor|can\\s+you\\s+work\\s+with.*sponsor|willing\\s+to\\s+work\\s+with.*sponsor/.test(label);
    const isSponsorQuestion = /sponsor|visa|h-?1b|immigration|work\\s+authorization|authorized\\s+to\\s+work|eligible\\s+to\\s+work/.test(label);
    const isRelocationQuestion =
      /relocat|willing\\s+to\\s+work\\s+in|commute|hybrid|on-?site/.test(label) &&
      /willing|able|open|relocat|commute/.test(label);

    if (aiEnabled) {
      if (isNuancedSponsor) return '';
      if (isSponsorQuestion && hasContextualVariation(v, 'sponsorship')) return '';
      if (isRelocationQuestion && hasContextualVariation(v, 'relocation')) return '';
      if (/salary|compensation|desired\\s+pay|hourly\\s+rate/.test(label) && hasContextualVariation(v, 'compensation')) return '';
    }

    // AGENT 3: Instant exact-question recall from Contextual Trend Log (when candidate gave a consistent answer or matched company/location)
    if (Array.isArray(v.contextualAnswers) && v.contextualAnswers.length > 0 && normQuery.length >= 4) {
      const exactMatches = [];
      for (const entry of v.contextualAnswers) {
        if (!entry || !entry.question || !entry.answer) continue;
        const eKey = normalizeQuestionKey(entry.question);
        if (!eKey) continue;
        if ((isAuthWithoutSponsor || isNuancedSponsor) && eKey !== normQuery) continue;
        if (
          eKey === normQuery ||
          (eKey.length >= 12 && (normQuery.includes(eKey) || eKey.includes(normQuery)))
        ) {
          exactMatches.push(entry);
        }
      }
      if (exactMatches.length > 0) {
        const distinctAnswers = new Set(exactMatches.map((e) => normalizeText(e.answer)));
        if (distinctAnswers.size === 1) {
          return exactMatches[exactMatches.length - 1].answer;
        }
        // If user varied answers across companies, prefer an exact same-company or same-workMode/location match
        const targetComp = normalizeText(job.company);
        const targetLoc = normalizeText(job.location);
        const targetMode = normalizeText(job.workMode);
        if (targetComp) {
          const sameComp = exactMatches.slice().reverse().find((e) => normalizeText(e.company) === targetComp);
          if (sameComp) return sameComp.answer;
        }
        if (!aiEnabled && (targetLoc || targetMode)) {
          const sameCtx = exactMatches
            .slice()
            .reverse()
            .find(
              (e) =>
                (targetMode && normalizeText(e.workMode) === targetMode) ||
                (targetLoc && normalizeText(e.jobLocation) === targetLoc)
            );
          if (sameCtx) return sameCtx.answer;
        }
      }
    }

    if (Array.isArray(v.customAnswers)) {
      let bestCustom = '';
      let bestScore = 0;
      for (const ca of v.customAnswers) {
        const cLabel = normalizeQuestionKey(ca.label);
        if (!cLabel || !ca.answer) continue;
        // Skip static customAnswers for nuanced sponsorship questions so polarity stays exact
        if ((isAuthWithoutSponsor || isNuancedSponsor) && /sponsor|authorized/.test(cLabel)) continue;
        if (cLabel === normQuery || (cLabel.length >= 6 && (normQuery.includes(cLabel) || cLabel.includes(normQuery.slice(0, 50))))) {
          return ca.answer;
        }
        const words = cLabel.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
        const hits = words.filter((w) => normQuery.includes(w)).length;
        const ratio = words.length > 0 ? hits / words.length : 0;
        if (words.length >= 2 && hits >= 2 && ratio >= 0.6 && ratio > bestScore) {
          bestScore = ratio;
          bestCustom = ca.answer;
        }
      }
      if (bestCustom) return bestCustom;
    }

    if (Array.isArray(job.screeningQA)) {
      for (const qa of job.screeningQA) {
        const qWords = normalizeText(qa.question).split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
        const hits = qWords.filter((w) => label.includes(w)).length;
        if (qWords.length > 0 && hits >= Math.min(3, qWords.length)) {
          return qa.answer;
        }
      }
    }

    if (/preferred[\\s_-]?first|preferred[\\s_-]?name/.test(label)) return v.firstName;
    if (/first[\\s_-]?name|given[\\s_-]?name|\\bfname\\b/.test(label)) return v.firstName;
    if (/last[\\s_-]?name|family[\\s_-]?name|surname|\\blname\\b/.test(label)) return v.lastName;
    if (
      (/full[\\s_-]?name|legal[\\s_-]?name|your[\\s_-]?name|^name\\b|\\bcandidate[\\s_-]?name\\b/.test(label)) &&
      !/company|school|university|employer|file|first|last/.test(label)
    ) {
      return fullName;
    }
    if (/e[-\\s]?mail/.test(label)) return v.email;
    if (/country[\\s_-]?code|phone[\\s_-]?code|dial[\\s_-]?code/.test(label)) return 'United States (+1)';
    if (/phone|mobile|telephone|cell/.test(label) && !/extension|ext\\b|type/.test(label)) return v.phone;

    if (/linkedin/.test(label)) return v.linkedinUrl;
    if (/github|gitlab/.test(label)) return v.githubUrl;
    if (/portfolio|personal\\s*(site|web)|website|other\\s*url|blog/.test(label)) {
      return v.portfolioUrl || v.githubUrl;
    }

    if (/street|address\\s*line\\s*1|\\baddress\\b/.test(label) && !/email|ip/.test(label)) return v.address;
    if (/\\bcity\\b/.test(label) && !/state|location/.test(label)) return v.city;
    if (/current\\s+location|location\\s*\\(city\\)|where\\s+are\\s+you\\s+(based|located)|\\blocation\\b/.test(label) && !/relocat|office|work\\s+location\\s+preference/.test(label)) {
      return [v.city, v.state].filter(Boolean).join(', ');
    }
    if (/\\bstate\\b|province|region/.test(label) && !/united\\s+states/.test(label)) return v.state;
    if (/zip|postal/.test(label)) return v.zip;
    if (/\\bcountry\\b/.test(label) && !/phone|code/.test(label)) return v.country || 'United States';

    if (/school|university|college|institution/.test(label)) return v.school;
    if (/\\bdegree\\b|education\\s+level/.test(label)) return v.degree;
    if (/major|discipline|field\\s+of\\s+study|area\\s+of\\s+study|concentration/.test(label)) return v.major;
    if (/\\bgpa\\b|grade\\s+point/.test(label)) return v.gpa;
    if (/start\\s+year|from\\s+year/.test(label) && /edu|school|degree|grad/.test(label)) return grad.startYear;
    if (/grad.*month|end\\s+month|expected\\s+month/.test(label)) return grad.month;
    if (/grad.*year|end\\s+year|expected\\s+year|class\\s+of/.test(label)) return grad.year;
    if (/graduation|grad\\s+date|expected\\s+grad/.test(label)) return v.graduationDate;
    if (/currently\\s+enrolled|pursuing\\s+a\\s+bachelor|undergraduate\\s+student|returning\\s+to\\s+school/.test(label)) {
      return 'Yes';
    }

    if (/current\\s+company|current\\s+employer|most\\s+recent\\s+company/.test(label)) return v._currentCompany || v.school;
    if (/current\\s+title|current\\s+role|job\\s+title/.test(label)) return v._currentTitle || 'Student';
    if (/years\\s+of\\s+(professional\\s+|relevant\\s+|work\\s+)?experience/.test(label)) return '0-1';

    // Polarity-exact work authorization & sponsorship logic
    if (isAuthWithoutSponsor) {
      return v.workAuthorized !== false && !v.requiresSponsorship ? 'Yes' : 'No';
    }
    if (/sponsor|visa|h-?1b|immigration|require.*sponsorship/.test(label)) {
      return v.requiresSponsorship ? 'Yes' : 'No';
    }
    if (/authorized\\s+to\\s+work|legally\\s+authorized|work\\s+authorization|eligible\\s+to\\s+work|right\\s+to\\s+work/.test(label)) {
      return v.workAuthorized !== false ? 'Yes' : 'No';
    }
    if (isRelocationQuestion) {
      return v.willingToRelocate !== false ? 'Yes' : 'No';
    }
    if (/start\\s+date|when\\s+can\\s+you\\s+start|earliest\\s+start|availability/.test(label)) return v.startDate;
    if (/18\\s+years|at\\s+least\\s+18|legal\\s+age/.test(label)) return 'Yes';
    if (/previously\\s+(worked|employed)|former\\s+employee|worked\\s+(at|for)\\s+us\\s+before/.test(label)) return 'No';
    if (/how\\s+did\\s+you\\s+hear|source|where\\s+did\\s+you\\s+(find|learn)/.test(label)) return 'Company Careers Page';

    if (/hispanic|latino/.test(label)) return v.eeoEthnicity || 'Decline to answer';
    if (/\\bgender\\b|\\bsex\\b/.test(label) && !/sexual\\s+orientation/.test(label)) return v.eeoGender || 'Decline to answer';
    if (/sexual\\s+orientation|lgbtq|transgender/.test(label)) return 'Decline to answer';
    if (/race|ethnic/.test(label)) return v.eeoEthnicity || 'Decline to answer';
    if (/veteran|military/.test(label)) return v.eeoVeteran || 'Decline to answer';
    if (/disabilit/.test(label)) return v.eeoDisability || 'Decline to answer';

    if (/cover\\s*letter|additional\\s+information|why\\s+do\\s+you\\s+want\\s+to\\s+work/.test(label) && job.coverLetter) {
      return job.coverLetter;
    }

    return '';
  }

  const STATE_ABBR_MAP = {
    ca: 'california', ny: 'new york', wa: 'washington', tx: 'texas', ma: 'massachusetts',
    il: 'illinois', co: 'colorado', ga: 'georgia', nc: 'north carolina', va: 'virginia',
    nj: 'new jersey', pa: 'pennsylvania', fl: 'florida', oh: 'ohio', mi: 'michigan',
    az: 'arizona', or: 'oregon', ut: 'utah', md: 'maryland', mn: 'minnesota', ct: 'connecticut',
    dc: 'district of columbia', wi: 'wisconsin', in: 'indiana', tn: 'tennessee', mo: 'missouri',
  };

  function scoreOptionMatch(optionText, desiredValue) {
    const opt = normalizeText(optionText);
    const target = normalizeText(desiredValue);
    if (!opt || !target) return 0;
    if (opt === target) return 100;

    if (target === 'yes') {
      if (/^yes\\b/.test(opt) || opt === 'true' || /\\bi am\\b|\\bi do\\b|\\bi have\\b/.test(opt)) return 92;
      if (/^no\\b/.test(opt)) return 0;
    }
    if (target === 'no') {
      if (/^no\\b/.test(opt) || opt === 'false' || /do not require|will not require|not a/.test(opt)) return 92;
      if (/^yes\\b/.test(opt)) return 0;
    }
    if (/decline|prefer not|do not wish|not to answer|not to disclose/.test(target)) {
      if (/decline|prefer not|do not wish|choose not|not to (answer|disclose|identify|self-identify)/.test(opt)) {
        return 95;
      }
    }
    // Gender synonym awareness (Male <-> Man, Female <-> Woman, Non-binary)
    if ((target === 'male' || target === 'man') && (/^male\\b|^man\\b|\\bcisgender man\\b/.test(opt) && !/female|woman/.test(opt))) {
      return 94;
    }
    if ((target === 'female' || target === 'woman') && (/^female\\b|^woman\\b|\\bcisgender woman\\b/.test(opt))) {
      return 94;
    }
    if (/non[-\\s]?binary/.test(target) && /non[-\\s]?binary/.test(opt)) {
      return 94;
    }
    // US State code <-> full state name matching
    const mappedState = STATE_ABBR_MAP[target];
    if (mappedState && (opt === mappedState || opt.includes(mappedState))) {
      return 93;
    }
    for (const [abbr, full] of Object.entries(STATE_ABBR_MAP)) {
      if (target === full && (opt === abbr || opt === full || opt.includes(full))) {
        return 93;
      }
    }
    if (/bachelor|b\\.s\\.|b\\.a\\./.test(target) && /bachelor|b\\.s\\b|b\\.a\\b|bs\\b|undergrad/.test(opt)) {
      return 90;
    }
    if ((target === 'united states' || target === 'usa' || target === 'us') && /united states|\\busa\\b/.test(opt)) {
      return 90;
    }
    if (opt.includes(target) && target.length >= 2) return 85;
    if (target.includes(opt) && opt.length >= 3) return 78;

    const tWords = target.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    const oWords = opt.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    if (tWords.length === 0 || oWords.length === 0) return 0;
    const hits = tWords.filter((w) => oWords.some((o) => o === w || o.startsWith(w))).length;
    const ratio = hits / Math.max(tWords.length, 1);
    return ratio >= 0.5 ? Math.round(ratio * 75) : 0;
  }

  function highlightElement(el, color) {
    if (!el || !el.style) return;
    el.style.outline = '2px solid ' + color;
    el.style.outlineOffset = '1px';
    if (color === '#10b981') {
      setTimeout(() => {
        if (el.style.outline.includes('10b981') || el.style.outline.includes('16, 185, 129')) {
          el.style.outline = '';
          el.style.outlineOffset = '';
        }
      }, 2600);
    }
  }

  function attachPdfToFileInput(fileInput, base64, fileName) {
    try {
      if (!fileInput || fileInput.type !== 'file' || !base64 || base64.length < 40) return false;
      const binary = atob(base64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const cleanName = fileName && fileName.toLowerCase().endsWith('.pdf') ? fileName : 'Tailored_Document.pdf';
      const pdfFile = new File([bytes], cleanName, { type: 'application/pdf', lastModified: Date.now() });
      const dt = new DataTransfer();
      dt.items.add(pdfFile);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('input', { bubbles: true }));
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));

      const dropzone = fileInput.closest('[class*="drop" i], [class*="upload" i], label, .field');
      if (dropzone) {
        highlightElement(dropzone, '#10b981');
      } else {
        highlightElement(fileInput, '#10b981');
      }
      pdfAttachedInSession = true;
      return true;
    } catch {
      return false;
    }
  }

  function autoAttachJobPdfs(payload) {
    const settings = payload.fileSettings || {};
    const job = payload.activeJob || {};
    if (!settings.allowSaveAndAttach) return 0;

    let attached = 0;
    const fileInputs = queryAllDeep(document, 'input[type="file"]');
    for (const fi of fileInputs) {
      if (fi.disabled) continue;
      if (fi.files && fi.files.length > 0) continue;

      const ctx = getControlContext(fi);
      const containerText = ctx.container ? normalizeText(ctx.container.textContent) : '';
      if (/\\.pdf\\b|\\.docx?\\b|remove file|replace file|uploaded/i.test(containerText)) {
        pdfAttachedInSession = true;
        continue;
      }

      const isCoverLetter = /cover\\s*letter|letter\\s*of\\s*interest/i.test(ctx.label);
      const isResume = /resume|cv|curriculum\\s*vitae/i.test(ctx.label) || (!isCoverLetter && fileInputs.length === 1);

      if (isCoverLetter && job.coverLetterPdfBase64) {
        if (attachPdfToFileInput(fi, job.coverLetterPdfBase64, job.coverLetterFileName || 'Cover_Letter.pdf')) {
          attached++;
        }
      } else if (isResume && job.resumePdfBase64) {
        if (attachPdfToFileInput(fi, job.resumePdfBase64, job.resumeFileName || 'Tailored_Resume.pdf')) {
          attached++;
        }
      }
    }
    return attached;
  }

  function setNativeInputValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    el.focus();
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, String(value));
    } else {
      el.value = String(value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function fillNativeSelect(el, value) {
    const opts = Array.from(el.options || []).filter((o) => !o.disabled && o.value !== '');
    let bestOpt = null;
    let bestScore = 0;
    for (const opt of opts) {
      const s = Math.max(scoreOptionMatch(opt.text, value), scoreOptionMatch(opt.value, value));
      if (s > bestScore) {
        bestScore = s;
        bestOpt = opt;
      }
    }
    if (bestOpt && bestScore >= 55) {
      el.value = bestOpt.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      return true;
    }
    return false;
  }

  async function fillCustomDropdown(triggerEl, value) {
    try {
      await verifiedCenterClick(triggerEl);
      await sleep(170);

      const searchInput =
        triggerEl.tagName === 'INPUT'
          ? triggerEl
          : triggerEl.querySelector('input[type="text"], input[type="search"], input[role="combobox"]');
      if (searchInput && !searchInput.readOnly) {
        setNativeInputValue(searchInput, String(value).slice(0, 40));
        await sleep(320);
      } else {
        await sleep(150);
      }

      const optionSelectors = [
        '[role="option"]',
        '[role="menuitem"]',
        '.select__option',
        '.select2-results__option',
        '[data-automation-id="promptOption"]',
        '[data-automation-id="selectOption"]',
        '[class*="option" i]:not(select)',
        'ul[role="listbox"] li',
      ].join(', ');

      const candidates = queryAllDeep(document, optionSelectors).filter(isElementVisible);
      let bestEl = null;
      let bestScore = 0;
      for (const opt of candidates) {
        const txt = (opt.textContent || '').trim();
        if (!txt || txt.length > 140) continue;
        const s = scoreOptionMatch(txt, value);
        if (s > bestScore) {
          bestScore = s;
          bestEl = opt;
        }
      }

      if (bestEl && bestScore >= 55) {
        await verifiedCenterClick(bestEl);
        await sleep(140);
        return true;
      }

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (searchInput && !searchInput.readOnly && !bestEl) {
        setNativeInputValue(searchInput, '');
      }
      return false;
    } catch {
      return false;
    }
  }

  async function fillRadioGroup(radios, questionLabel, payload) {
    if (radios.some((r) => r.checked)) return { filled: false, alreadySet: true };
    const desired = resolveAnswerForQuestion(questionLabel, payload);
    if (!desired) return { filled: false, alreadySet: false };

    let bestRadio = null;
    let bestScore = 0;
    for (const radio of radios) {
      let optText = '';
      if (radio.id) {
        const lbl = document.querySelector('label[for="' + CSS.escape(radio.id) + '"]');
        if (lbl) optText = lbl.textContent || '';
      }
      if (!optText && radio.closest('label')) {
        optText = radio.closest('label').textContent || '';
      }
      if (!optText) optText = radio.getAttribute('aria-label') || radio.value || '';
      const s = scoreOptionMatch(optText, desired);
      if (s > bestScore) {
        bestScore = s;
        bestRadio = radio;
      }
    }

    if (bestRadio && bestScore >= 60) {
      const clickTarget =
        (bestRadio.id && document.querySelector('label[for="' + CSS.escape(bestRadio.id) + '"]')) ||
        bestRadio.closest('label') ||
        bestRadio;
      await verifiedCenterClick(clickTarget);
      if (!bestRadio.checked) {
        bestRadio.checked = true;
        bestRadio.dispatchEvent(new Event('change', { bubbles: true }));
      }
      highlightElement(clickTarget, '#10b981');
      return { filled: true, alreadySet: false };
    }
    return { filled: false, alreadySet: false };
  }

  async function fillButtonOptionGroup(groupEl, questionLabel, payload) {
    const buttons = Array.from(groupEl.querySelectorAll('button, [role="radio"]')).filter(isElementVisible);
    if (buttons.length < 2 || buttons.length > 8) return { filled: false, alreadySet: false };
    if (
      buttons.some(
        (b) =>
          b.getAttribute('aria-checked') === 'true' ||
          b.getAttribute('aria-pressed') === 'true' ||
          /selected|active|checked/i.test(b.className || '')
      )
    ) {
      return { filled: false, alreadySet: true };
    }

    const desired = resolveAnswerForQuestion(questionLabel, payload);
    if (!desired) return { filled: false, alreadySet: false };

    let bestBtn = null;
    let bestScore = 0;
    for (const btn of buttons) {
      const s = scoreOptionMatch(btn.textContent || btn.getAttribute('aria-label') || '', desired);
      if (s > bestScore) {
        bestScore = s;
        bestBtn = btn;
      }
    }
    if (bestBtn && bestScore >= 60) {
      await verifiedCenterClick(bestBtn);
      highlightElement(bestBtn, '#10b981');
      return { filled: true, alreadySet: false };
    }
    return { filled: false, alreadySet: false };
  }

  function readControlValue(el, meta) {
    if (!el) return '';
    if (meta && meta.kind === 'radio_group' && Array.isArray(meta.radios)) {
      const checked = meta.radios.find((r) => r.checked);
      if (!checked) return '';
      const lbl =
        (checked.id && document.querySelector('label[for="' + CSS.escape(checked.id) + '"]')) ||
        checked.closest('label');
      return (lbl ? lbl.textContent : checked.value || '').trim();
    }
    if (meta && meta.kind === 'button_group') {
      const buttons = Array.from(el.querySelectorAll('button, [role="radio"]'));
      const chosen = buttons.find(
        (b) =>
          b.getAttribute('aria-checked') === 'true' ||
          b.getAttribute('aria-pressed') === 'true' ||
          /selected|active|checked/i.test(b.className || '')
      );
      return chosen ? (chosen.textContent || chosen.getAttribute('aria-label') || '').trim() : '';
    }
    if (el.tagName === 'SELECT') {
      const opt = el.options[el.selectedIndex];
      if (!opt || !el.value) return '';
      return (opt.text || el.value).trim();
    }
    if (el.type === 'checkbox') {
      return el.checked ? 'Yes' : '';
    }
    if (el.type === 'radio') {
      if (!el.checked) return '';
      const lbl =
        (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) ||
        el.closest('label');
      return (lbl ? lbl.textContent : el.value || '').trim();
    }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      return (el.value || '').trim();
    }
    // Check React-Select / Workday / Ashby / Greenhouse selected-value subnodes
    const selectedChip = el.querySelector(
      '.select__single-value, [class*="singleValue" i], [data-automation-id*="selected" i], [aria-selected="true"]'
    );
    const txt = ((selectedChip ? selectedChip.textContent : el.textContent) || '').replace(/\\s+/g, ' ').trim();
    if (/^(select|choose|please select|--|none|select one|select\\.\\.\\.)$/i.test(txt)) return '';
    return txt.slice(0, 140);
  }

  function buildLearnedAnswerObject(meta, val) {
    const job = (currentPayload && currentPayload.activeJob) || {};
    return {
      label: meta.label,
      answer: val,
      fieldType: meta.kind || 'standard',
      company: job.company || '',
      jobTitle: job.title || '',
      jobLocation: job.location || '',
      workMode: job.workMode || '',
      url: location.href,
    };
  }

  function recordLearnedEntry(el, meta) {
    const val = readControlValue(el, meta);
    if (!val || val === meta.initialValue || val === meta.lastSentValue) return false;
    if (isEphemeralCodeControl(el, meta.label, val)) return false;
    meta.lastSentValue = val;
    meta.initialValue = val;
    highlightElement(el, '#10b981');
    learnedSessionCount += 1;

    try {
      chrome.runtime.sendMessage({
        type: 'DEEPAPPLY_LEARNED_ANSWERS',
        answers: [buildLearnedAnswerObject(meta, val)],
      });
    } catch {
      // ignore
    }

    updateHudLocal();
    checkIfReadyForAutoSubmitAfterManualFill();
    return true;
  }

  function attachBlankLearner(el, displayLabel, kind, extraRadios) {
    if (!el) return;
    const cleanLabel = String(displayLabel || '').trim();
    if (cleanLabel.length < 2) return;
    if (isEphemeralCodeControl(el, cleanLabel, '')) return;

    const currentVal = readControlValue(el, { kind: kind || 'standard', radios: extraRadios });
    if (monitoredBlanks.has(el)) {
      const existingMeta = monitoredBlanks.get(el);
      existingMeta.initialValue = currentVal;
      if (cleanLabel.length > existingMeta.label.length) {
        existingMeta.label = cleanLabel;
      }
      return;
    }

    const meta = {
      label: cleanLabel,
      kind: kind || 'standard',
      initialValue: currentVal,
      lastSentValue: '',
      radios: extraRadios || null,
    };
    monitoredBlanks.set(el, meta);

    const onCheck = () => recordLearnedEntry(el, meta);

    if (kind === 'radio_group' && Array.isArray(extraRadios)) {
      extraRadios.forEach((r) => r.addEventListener('change', onCheck));
    } else if (kind === 'button_group') {
      el.addEventListener('click', () => setTimeout(onCheck, 120));
    } else if (kind === 'custom_dropdown') {
      try {
        const obs = new MutationObserver(() => setTimeout(onCheck, 150));
        obs.observe(el, { childList: true, subtree: true, characterData: true });
      } catch {
        // ignore
      }
      el.addEventListener('click', () => setTimeout(onCheck, 600));
    } else {
      el.addEventListener('change', onCheck);
      el.addEventListener('blur', onCheck);
    }
  }

  function captureAllBlankDiffs() {
    const batch = [];
    for (const [el, meta] of monitoredBlanks.entries()) {
      const val = readControlValue(el, meta);
      if (val && val !== meta.initialValue && val !== meta.lastSentValue) {
        if (isEphemeralCodeControl(el, meta.label, val)) continue;
        meta.lastSentValue = val;
        meta.initialValue = val;
        learnedSessionCount += 1;
        batch.push(buildLearnedAnswerObject(meta, val));
      }
    }
    if (batch.length > 0) {
      try {
        chrome.runtime.sendMessage({
          type: 'DEEPAPPLY_LEARNED_ANSWERS',
          answers: batch,
        });
      } catch {
        // ignore
      }
      updateHudLocal();
    }
    return batch.length;
  }

  function startDynamicFieldObserver() {
    if (!captureDelegateHooked) {
      captureDelegateHooked = true;
      const onCaptureEdit = (evt) => {
        const target = evt && evt.target;
        if (!target || (target.closest && target.closest('#deepapply-hud'))) return;
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && target.tagName !== 'SELECT') return;
        if (
          target.type === 'hidden' ||
          target.type === 'file' ||
          target.type === 'submit' ||
          target.type === 'button' ||
          target.type === 'password'
        ) {
          return;
        }
        if (monitoredBlanks.has(target)) {
          recordLearnedEntry(target, monitoredBlanks.get(target));
          return;
        }
        const ctx = getControlContext(target);
        if (ctx.displayLabel && ctx.displayLabel.length >= 2) {
          const val = readControlValue(target, { kind: target.type === 'radio' ? 'radio' : 'standard' });
          if (isEphemeralCodeControl(target, ctx.displayLabel, val)) return;
          if (val) {
            const meta = {
              label: ctx.displayLabel,
              kind: target.type === 'radio' ? 'radio' : 'standard',
              initialValue: '',
              lastSentValue: '',
              radios: null,
            };
            monitoredBlanks.set(target, meta);
            recordLearnedEntry(target, meta);
          } else {
            attachBlankLearner(target, ctx.displayLabel, 'standard');
          }
        }
      };
      document.addEventListener('change', onCaptureEdit, true);
      document.addEventListener('focusout', onCaptureEdit, true);
    }

    if (dynamicFieldObserver) return;
    let debounceTimer = null;
    try {
      dynamicFieldObserver = new MutationObserver(() => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const controls = queryAllDeep(
            document,
            'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="password"]), textarea, select, button[aria-haspopup="listbox"], [role="combobox"]:not(input), .select__control, [data-automation-id="selectWidget"]'
          );
          for (const el of controls) {
            if (monitoredBlanks.has(el) || !isElementVisible(el) || (el.closest && el.closest('#deepapply-hud'))) continue;
            const ctx = getControlContext(el);
            if (!ctx.displayLabel || ctx.displayLabel.length < 2) continue;
            if (isEphemeralCodeControl(el, ctx.displayLabel, '')) continue;
            const isStd = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
            attachBlankLearner(el, ctx.displayLabel, isStd ? 'standard' : 'custom_dropdown');
          }
        }, 450);
      });
      if (document.body) {
        dynamicFieldObserver.observe(document.body, { childList: true, subtree: true });
      }
    } catch {
      // ignore observer errors on restricted frames
    }
  }

  function ensurePreSubmitSnapshotHook() {
    if (preSubmitHooked) return;
    preSubmitHooked = true;
    document.addEventListener(
      'click',
      (e) => {
        const target =
          e.target && e.target.closest
            ? e.target.closest('button, input[type="submit"], input[type="button"], a[href], a[role="button"], [role="button"]')
            : null;
        if (!target || target.closest('#deepapply-hud')) return;
        const txt = normalizeText(target.textContent || target.value || target.getAttribute('aria-label') || '');
        if (/submit|apply|next|continue|save|review|finish/.test(txt)) {
          captureAllBlankDiffs();
        }
        // Carry the AI agent into any new tab opened when clicking Apply / Apply Now!
        if (
          /^(apply|apply\\s+now|apply\\s+for\\s+this\\s+(job|role|position)|apply\\s+on\\s+company\\s+site|apply\\s+externally|apply\\s+today|apply\\s+here|start\\s+application|easy\\s+apply|quick\\s+apply)$/i.test(
            txt
          ) &&
          target.type !== 'submit'
        ) {
          markPostApplyClicked('apply_cta_click');
        }
      },
      true
    );
  }

  function detectCaptcha() {
    const captchas = queryAllDeep(
      document,
      'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, [data-sitekey]'
    );
    return captchas.some(isElementVisible);
  }

  function detectMissingRequiredFile() {
    const fileInputs = queryAllDeep(document, 'input[type="file"]');
    for (const fi of fileInputs) {
      if (fi.files && fi.files.length > 0) continue;
      const ctx = getControlContext(fi);
      if (ctx.isRequired || /resume|cv/i.test(ctx.label)) {
        const containerText = ctx.container ? normalizeText(ctx.container.textContent) : '';
        if (/\\.pdf\\b|\\.docx?\\b|remove file|replace file|uploaded/i.test(containerText)) {
          continue;
        }
        return fi;
      }
    }
    return null;
  }

  function detectSubmissionConfirmation() {
    const text = normalizeText((document.body && document.body.innerText) || '').slice(0, 3500);
    return /thank you for applying|application (has been )?(submitted|received)|we have received your application|successfully submitted your application/.test(
      text
    );
  }

  function isYcWorkAtAStartupPage() {
    return /(?:^|\\.)workatastartup\\.com$/i.test(location.hostname) || /(?:^|\\.)ycombinator\\.com$/i.test(location.hostname);
  }

  function isNonApplicationInput(el, ctx) {
    if (!el) return false;
    const insideExplicitApplyForm = Boolean(
      el.closest(
        'form[action*="apply" i], form[id*="apply" i], form[class*="apply" i], form[id*="application" i], form[class*="application" i], [data-automation-id*="application" i], #application_form, .application-form'
      )
    );
    if (insideExplicitApplyForm) return false;

    if (el.closest('footer, header, nav, [role="search"], [role="banner"], [role="contentinfo"], .cookie-banner, #onetrust-banner-sdk')) {
      return true;
    }

    const combinedText = normalizeText(
      [
        (ctx && ctx.displayLabel) || '',
        (ctx && ctx.label) || '',
        el.placeholder || '',
        el.name || '',
        el.id || '',
        el.getAttribute('aria-label') || '',
        (ctx && ctx.container ? (ctx.container.textContent || '').slice(0, 260) : ''),
        (el.form ? (el.form.textContent || '').slice(0, 260) : ''),
      ].join(' ')
    );

    if (
      /\\b(job\\s*alert|email\\s*alert|newsletter|subscribe|unsubscribe|mailing\\s*list|talent\\s*(network|community|pool)|get\\s*notified|notify\\s*me|stay\\s*(updated|connected|in\\s*touch)|sign\\s*up\\s*for\\s*(job|email|alert|update)|receive\\s*(job|email)\\s*(alert|update)|search\\s*(jobs|roles|companies|keywords|openings)|filter\\s*by|keyword\\s*search)\\b/i.test(
        combinedText
      )
    ) {
      return true;
    }

    if (el.type === 'search') return true;
    return false;
  }

  function countRealApplicationFields() {
    const fileInputs = queryAllDeep(document, 'input[type="file"]').filter(
      (fi) => !fi.disabled && !fi.closest('#deepapply-hud')
    );
    const std = queryAllDeep(
      document,
      'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="search"]):not([type="password"]), textarea, select'
    ).filter((el) => !el.disabled && !el.readOnly && isElementVisible(el) && !el.closest('#deepapply-hud'));

    let coreCount = 0;
    let hasNameOrResume = fileInputs.length > 0;
    for (const el of std) {
      const ctx = getControlContext(el);
      if (isNonApplicationInput(el, ctx)) continue;
      coreCount++;
      const lbl = normalizeText((ctx && ctx.label) || el.name || el.placeholder || '');
      if (/first\\s*name|last\\s*name|full\\s*name|phone|resume|cv|cover\\s*letter|linkedin|github|why\\s*(do\\s*you|are\\s*you|this\\s*role)|message\\s*to\\s*founder/i.test(lbl)) {
        hasNameOrResume = true;
      }
    }
    return { coreCount, fileCount: fileInputs.length, hasNameOrResume };
  }

  function findActionButtons() {
    const candidates = queryAllDeep(
      document,
      'button, input[type="submit"], a[role="button"], a[href]'
    ).filter((b) => isElementVisible(b) && !b.disabled && !b.closest('#deepapply-hud'));

    const { coreCount, fileCount, hasNameOrResume } = countRealApplicationFields();
    const looksLikeActiveForm = fileCount > 0 || (coreCount >= 3 && hasNameOrResume) || coreCount >= 5;

    let applyCtaBtn = null;
    let applyCtaScore = -1;
    const applyCtaList = [];
    let nextBtn = null;
    let submitBtn = null;

    for (const b of candidates) {
      const tag = b.tagName.toLowerCase();
      if (tag === 'a' && b.closest('nav, footer, header')) continue;
      const text = normalizeText(b.textContent || b.value || b.getAttribute('aria-label') || '');
      if (!text || text.length > 56) continue;

      const href = tag === 'a' ? (b.getAttribute('href') || '') : '';
      const isStrongApplyCta =
        /^(apply|apply now|apply for this job|apply for this role|apply for position|apply to this job|apply on company site|apply externally|start application|begin application|easy apply|quick apply|continue to application|apply with .+|interested\\??\\s*apply)$/i.test(
          text
        ) ||
        (/\\bapply\\s+(now|for\\s+this|on\\s+company|externally|today)\\b/i.test(text) && !/submit/i.test(text));

      if (isStrongApplyCta) {
        // Only treat "Apply Now" as a final submit button when already inside a multi-field application form
        if (looksLikeActiveForm && tag !== 'a' && /^apply now$/i.test(text) && b.closest('form')) {
          if (!submitBtn) submitBtn = b;
          continue;
        }
        let score = 10;
        if (/^apply now$|^apply for this (job|role|position)$|^start application$/i.test(text)) score += 12;
        else if (/^apply$/i.test(text)) score += 9;
        else if (/apply on company site|continue to application|easy apply/i.test(text)) score += 8;
        if (tag === 'button') score += 4;
        if (/apply|application|greenhouse|lever|ashby|workday|jobs/i.test(href)) score += 3;
        const rect = b.getBoundingClientRect();
        if (rect.top >= 0 && rect.top < window.innerHeight * 0.9) score += 3;
        if (rect.width >= 70 && rect.height >= 28) score += 2;

        applyCtaList.push({ el: b, score, text });
        if (score > applyCtaScore) {
          applyCtaScore = score;
          applyCtaBtn = b;
        }
        continue;
      }

      if (
        tag !== 'a' &&
        (/^(submit|submit application|send application|complete application|finish|finish application|send message|submit & apply)$/i.test(
          text
        ) ||
          /submit application/i.test(text))
      ) {
        submitBtn = b;
      } else if (
        /^(next|continue|save and continue|save & continue|next step|review|review application)$/i.test(text)
      ) {
        nextBtn = b;
      }
    }

    applyCtaList.sort((a, b) => b.score - a.score);
    return {
      applyCtaBtn,
      applyCtaList: applyCtaList.slice(0, 4).map((x) => x.el),
      nextBtn,
      submitBtn,
      looksLikeActiveForm,
    };
  }

  function detectPagePhase(postApplyActive) {
    const bodyText = normalizeText((document.body && document.body.innerText) || '').slice(0, 4500);
    const { coreCount, fileCount, hasNameOrResume } = countRealApplicationFields();
    const { applyCtaBtn, looksLikeActiveForm } = findActionButtons();
    const hasPasswordInput = queryAllDeep(document, 'input[type="password"]').some(
      (p) => !p.disabled && isElementVisible(p) && !p.closest('#deepapply-hud')
    );

    const isYc = isYcWorkAtAStartupPage();
    if (
      isYc &&
      !looksLikeActiveForm &&
      (hasPasswordInput ||
        /\\b(log\\s*in\\s*to\\s*apply|sign\\s*in\\s*to\\s*apply|create\\s*(a|your)\\s*(free\\s*)?(work\\s*at\\s*a\\s*startup|yc)\\s*(account|profile)|sign\\s*up\\s*to\\s*apply|sign\\s*in\\s*with\\s*hacker\\s*news)\\b/i.test(
          bodyText
        ) ||
        (/\\/login|\\/sign_in|\\/signup|\\/users\\/sign_in/i.test(location.pathname)))
    ) {
      return { phase: 'login_gate', isYc, applyCtaBtn, looksLikeActiveForm };
    }

    if (
      hasPasswordInput &&
      !hasNameOrResume &&
      fileCount === 0 &&
      coreCount <= 2 &&
      /\\b(sign\\s*in|log\\s*in|create\\s*account|already\\s*have\\s*an\\s*account|forgot\\s*password)\\b/i.test(bodyText)
    ) {
      return { phase: 'login_gate', isYc, applyCtaBtn, looksLikeActiveForm };
    }

    // After clicking Apply Now (including in a newly opened tab), look FIRST for fill-in material and IGNORE Apply Now buttons!
    if (postApplyActive) {
      return { phase: 'application_form', isYc, applyCtaBtn: null, looksLikeActiveForm: true };
    }

    if (applyCtaBtn && !looksLikeActiveForm) {
      return { phase: 'job_description_landing', isYc, applyCtaBtn, looksLikeActiveForm };
    }

    return { phase: 'application_form', isYc, applyCtaBtn, looksLikeActiveForm };
  }

  function collectInteractiveDomMap(postApplyActive) {
    const elements = [];
    const elementById = new Map();
    const seen = new Set();
    let nextId = 1;
    const phaseInfo = detectPagePhase(Boolean(postApplyActive));

    function pushEl(el, info) {
      if (seen.has(el) || elements.length >= 90) return;
      seen.add(el);
      const id = nextId++;
      elementById.set(id, el);
      const occ = checkElementOcclusion(el);
      elements.push({
        id,
        ...info,
        inViewport: occ.rect.inViewport,
        occluded: occ.occluded,
        ...(occ.occludedBy ? { occludedBy: occ.occludedBy } : {}),
        rect: {
          cx: occ.rect.cx,
          cy: occ.rect.cy,
          w: occ.rect.w,
          h: occ.rect.h,
        },
      });
    }

    const { applyCtaBtn, applyCtaList, nextBtn, submitBtn } = findActionButtons();
    // Only surface Apply CTA buttons BEFORE Apply Now has been clicked! After Apply Now, ignore them so AI focuses strictly on fill-in material.
    if (!postApplyActive && applyCtaBtn) {
      pushEl(applyCtaBtn, {
        tag: applyCtaBtn.tagName.toLowerCase(),
        role: 'button',
        type: 'apply_cta',
        label: (applyCtaBtn.textContent || applyCtaBtn.value || applyCtaBtn.getAttribute('aria-label') || 'Apply').trim(),
        value: '',
        required: false,
        isFile: false,
        isApplyCta: true,
        isAlertOrNewsletter: false,
        isNext: false,
        isSubmit: false,
      });
    }
    if (!postApplyActive && phaseInfo.phase === 'job_description_landing' && Array.isArray(applyCtaList)) {
      for (const extraCta of applyCtaList) {
        if (extraCta === applyCtaBtn) continue;
        pushEl(extraCta, {
          tag: extraCta.tagName.toLowerCase(),
          role: 'button',
          type: 'apply_cta',
          label: (extraCta.textContent || extraCta.value || extraCta.getAttribute('aria-label') || 'Apply').trim(),
          value: '',
          required: false,
          isFile: false,
          isApplyCta: true,
          isAlertOrNewsletter: false,
          isNext: false,
          isSubmit: false,
        });
      }
    }

    const fileInputs = queryAllDeep(document, 'input[type="file"]');
    for (const fi of fileInputs) {
      if (fi.disabled || fi.closest('#deepapply-hud')) continue;
      const ctx = getControlContext(fi);
      const containerText = ctx.container ? normalizeText(ctx.container.textContent) : '';
      const hasFile =
        (fi.files && fi.files.length > 0) ||
        /\\.pdf\\b|\\.docx?\\b|remove file|replace file|uploaded/i.test(containerText);
      pushEl(fi, {
        tag: 'input',
        role: 'file',
        type: 'file',
        label: ctx.displayLabel || 'Upload file',
        value: hasFile ? 'ATTACHED' : '',
        required: ctx.isRequired,
        isFile: true,
        isApplyCta: false,
        isAlertOrNewsletter: false,
        isNext: false,
        isSubmit: false,
      });
    }

    const std = queryAllDeep(
      document,
      'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]), textarea, select'
    );
    for (const el of std) {
      if (el.disabled || el.readOnly || !isElementVisible(el) || el.closest('#deepapply-hud')) continue;
      const ctx = getControlContext(el);
      const isAlertBox = isNonApplicationInput(el, ctx);
      // On a job posting landing page with an Apply button, omit alert/newsletter boxes so the agent clicks Apply immediately
      if (isAlertBox && phaseInfo.phase === 'job_description_landing') continue;
      let val = '';
      let options;
      if (el.tagName === 'SELECT') {
        const opt = el.options[el.selectedIndex];
        val = el.value && el.selectedIndex > 0 && opt ? opt.text.trim() : '';
        options = Array.from(el.options || [])
          .filter((o) => !o.disabled && o.value !== '')
          .slice(0, 18)
          .map((o) => o.text.trim());
      } else if (el.type === 'checkbox' || el.type === 'radio') {
        val = el.checked ? 'CHECKED' : '';
      } else {
        val = (el.value || '').trim();
      }
      const isCombo =
        el.getAttribute('role') === 'combobox' ||
        el.getAttribute('aria-autocomplete') === 'list' ||
        Boolean(el.closest('.select__input-container, .select2-container'));
      pushEl(el, {
        tag: el.tagName.toLowerCase(),
        role: isCombo ? 'combobox' : el.getAttribute('role') || el.type || el.tagName.toLowerCase(),
        type: el.type || el.tagName.toLowerCase(),
        label: ctx.displayLabel || el.name || el.id || 'Field',
        value: val.slice(0, 120),
        required: ctx.isRequired,
        isFile: false,
        isApplyCta: false,
        isAlertOrNewsletter: isAlertBox,
        isNext: false,
        isSubmit: false,
        ...(options ? { options } : {}),
      });
    }

    const customDds = queryAllDeep(
      document,
      'button[aria-haspopup="listbox"], [role="combobox"]:not(input), .select__control, [data-automation-id="selectWidget"], [data-automation-id*="dropdown"] button'
    );
    for (const dd of customDds) {
      if (!isElementVisible(dd) || dd.closest('#deepapply-hud') || seen.has(dd)) continue;
      if (dd.querySelector('input[role="combobox"]')) continue;
      const ctx = getControlContext(dd);
      const isAlertBox = isNonApplicationInput(dd, ctx);
      if (isAlertBox && phaseInfo.phase === 'job_description_landing') continue;
      const txt = readControlValue(dd, { kind: 'custom_dropdown' });
      pushEl(dd, {
        tag: dd.tagName.toLowerCase(),
        role: 'combobox',
        type: 'dropdown',
        label: ctx.displayLabel || 'Dropdown',
        value: txt.slice(0, 80),
        required: ctx.isRequired,
        isFile: false,
        isApplyCta: false,
        isAlertOrNewsletter: isAlertBox,
        isNext: false,
        isSubmit: false,
      });
    }

    if (nextBtn) {
      pushEl(nextBtn, {
        tag: nextBtn.tagName.toLowerCase(),
        role: 'button',
        type: 'button',
        label: (nextBtn.textContent || nextBtn.value || 'Next').trim(),
        value: '',
        required: false,
        isFile: false,
        isApplyCta: false,
        isAlertOrNewsletter: false,
        isNext: true,
        isSubmit: false,
      });
    }
    if (submitBtn) {
      pushEl(submitBtn, {
        tag: submitBtn.tagName.toLowerCase(),
        role: 'button',
        type: 'submit',
        label: (submitBtn.textContent || submitBtn.value || 'Submit').trim(),
        value: '',
        required: false,
        isFile: false,
        isApplyCta: false,
        isAlertOrNewsletter: false,
        isNext: false,
        isSubmit: true,
      });
    }

    return {
      elements,
      elementById,
      scrollState: getScrollState(),
      pagePhase: phaseInfo.phase,
      isYcSite: phaseInfo.isYc,
    };
  }

  async function executeAgentActions(actions, elementById, payload, postApplyActive) {
    let executed = 0;
    const actionNotes = [];
    const job = payload.activeJob || {};
    const allowAttach = Boolean(payload.fileSettings && payload.fileSettings.allowSaveAndAttach);

    for (const act of actions) {
      if (!act) continue;
      const sig = makeActionSignature(act.type, act.elementId, act.value);
      const priorFail = actionFailureCounts.get(sig);
      if (priorFail && priorFail.count >= 2) {
        actionNotes.push('skipped_capped:' + sig);
        continue;
      }

      if (act.type === 'scroll' || act.type === 'key_scroll') {
        const mode = act.type === 'key_scroll' ? 'key' : 'wheel';
        const res = await performSmartScroll(
          act.value || 'down',
          mode,
          act.type === 'key_scroll' ? act.value : undefined
        );
        if (res.moved) {
          executed++;
          actionNotes.push(act.type + ':' + res.methodUsed + ':delta=' + res.delta);
        } else {
          recordActionFailure(sig, 'scroll_delta_zero');
          actionNotes.push(act.type + ':no_movement');
        }
        await sleep(160);
        continue;
      }

      const el = elementById.get(Number(act.elementId));
      if (!el) {
        recordActionFailure(sig, 'element_not_found');
        continue;
      }

      const btnText = normalizeText(el.textContent || el.value || el.getAttribute('aria-label') || '');
      const isFinalSubmitBtn =
        el.type === 'submit' || /^(submit|submit application|send application|complete application)$/i.test(btnText);
      const isApplyCtaText =
        /^(apply|apply\\s+now|apply\\s+for\\s+this\\s+(job|role|position)|apply\\s+on\\s+company\\s+site|apply\\s+externally|apply\\s+today|apply\\s+here|start\\s+application|easy\\s+apply)$/i.test(
          btnText
        );
      if (act.type === 'click' && isFinalSubmitBtn) {
        continue;
      }
      // After clicking Apply Now, ignore any leftover Apply Now button!
      if (act.type === 'click' && postApplyActive && isApplyCtaText) {
        actionNotes.push('ignored_post_apply_cta');
        continue;
      }
      if (act.type === 'click' && !postApplyActive && isApplyCtaText) {
        markPostApplyClicked('ai_action_apply_cta');
      }

      try {
        if (act.type === 'upload_file' && allowAttach && el.type === 'file') {
          const wantCover = /cover/i.test(String(act.value || ''));
          const ok = wantCover
            ? attachPdfToFileInput(el, job.coverLetterPdfBase64, job.coverLetterFileName || 'Cover_Letter.pdf')
            : attachPdfToFileInput(el, job.resumePdfBase64, job.resumeFileName || 'Tailored_Resume.pdf');
          if (ok) executed++;
          else recordActionFailure(sig, 'upload_failed');
        } else if (act.type === 'set_value') {
          await ensureUnobscured(el);
          let ok = false;
          if (el.tagName === 'SELECT') {
            ok = fillNativeSelect(el, act.value);
          } else if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list') {
            ok = await fillCustomDropdown(el, act.value);
          } else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            ok = setNativeInputValue(el, act.value);
          }
          if (ok) {
            highlightElement(el, '#10b981');
            executed++;
          } else {
            recordActionFailure(sig, 'set_value_failed');
          }
        } else if (act.type === 'select_dropdown') {
          const ok = el.tagName === 'SELECT' ? fillNativeSelect(el, act.value) : await fillCustomDropdown(el, act.value);
          if (ok) {
            highlightElement(el, '#10b981');
            executed++;
          } else {
            recordActionFailure(sig, 'dropdown_option_not_matched');
          }
        } else if (act.type === 'click') {
          const clickRes = await verifiedCenterClick(el);
          if (clickRes.ok) {
            highlightElement(el, '#10b981');
            executed++;
            actionNotes.push('click_ok' + (clickRes.retried ? '_retry' : ''));
          } else {
            recordActionFailure(sig, clickRes.reason);
            actionNotes.push('click_failed:' + clickRes.reason);
          }
          await sleep(160);
        }
      } catch {
        recordActionFailure(sig, 'action_exception');
      }
    }
    return { executed, actionNotes };
  }

  async function executeDeterministicPass(payload) {
    let filled = 0;
    const blanks = [];
    const processedContainers = new Set();

    filled += autoAttachJobPdfs(payload);

    const standardControls = queryAllDeep(
      document,
      'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="radio"]):not([type="checkbox"]), textarea, select'
    );

    for (const el of standardControls) {
      if (el.disabled || el.readOnly || !isElementVisible(el) || el.closest('#deepapply-hud')) continue;

      const isCombobox =
        el.getAttribute('role') === 'combobox' ||
        el.getAttribute('aria-autocomplete') === 'list' ||
        Boolean(el.closest('.select__input-container, .select2-container, [data-automation-id*="select"]'));

      const hasValue =
        el.tagName === 'SELECT'
          ? Boolean(el.value && el.selectedIndex > 0)
          : Boolean(el.value && el.value.trim().length > 0);

      const ctx = getControlContext(el);
      if (!ctx.label || isNonApplicationInput(el, ctx)) continue;

      if (hasValue) {
        attachBlankLearner(el, ctx.displayLabel, 'standard');
        continue;
      }

      const val = resolveAnswerForQuestion(ctx.label, payload);

      if (val) {
        let ok = false;
        if (el.tagName === 'SELECT') {
          ok = fillNativeSelect(el, val);
        } else if (isCombobox) {
          ok = await fillCustomDropdown(el, val);
        } else {
          ok = setNativeInputValue(el, val);
        }

        if (ok) {
          filled++;
          highlightElement(el, '#10b981');
          attachBlankLearner(el, ctx.displayLabel, 'standard');
          continue;
        }
      }

      highlightElement(el, '#f59e0b');
      attachBlankLearner(el, ctx.displayLabel, 'standard');
      blanks.push({ el, label: ctx.displayLabel, required: ctx.isRequired });
    }

    const customDropdowns = queryAllDeep(
      document,
      'button[aria-haspopup="listbox"], [role="combobox"]:not(input), .select__control, [data-automation-id="selectWidget"], [data-automation-id*="dropdown"] button'
    );
    for (const dd of customDropdowns) {
      if (!isElementVisible(dd) || dd.closest('#deepapply-hud')) continue;
      if (dd.querySelector('input[role="combobox"]')) continue;
      const ctx = getControlContext(dd);
      if (!ctx.label) continue;
      const currentTxt = readControlValue(dd, { kind: 'custom_dropdown' });
      if (currentTxt) {
        attachBlankLearner(dd, ctx.displayLabel, 'custom_dropdown');
        continue;
      }

      const val = resolveAnswerForQuestion(ctx.label, payload);
      if (val) {
        const ok = await fillCustomDropdown(dd, val);
        if (ok) {
          filled++;
          highlightElement(dd, '#10b981');
          attachBlankLearner(dd, ctx.displayLabel, 'custom_dropdown');
          continue;
        }
      }
      highlightElement(dd, '#f59e0b');
      attachBlankLearner(dd, ctx.displayLabel, 'custom_dropdown');
      blanks.push({ el: dd, label: ctx.displayLabel, required: ctx.isRequired });
    }

    const allRadios = queryAllDeep(document, 'input[type="radio"]').filter((r) => !r.disabled);
    const radioBuckets = new Map();
    for (const r of allRadios) {
      const grpContainer = r.closest('fieldset, [role="radiogroup"], .field, .application-question');
      const key =
        r.name ||
        (grpContainer
          ? 'grp-' + Array.from(document.querySelectorAll('fieldset, [role="radiogroup"], .field, .application-question')).indexOf(grpContainer)
          : r.id);
      if (!radioBuckets.has(key)) radioBuckets.set(key, []);
      radioBuckets.get(key).push(r);
    }

    for (const [, radios] of radioBuckets.entries()) {
      const first = radios[0];
      const ctx = getControlContext(first);
      if (!ctx.label) continue;
      const box = ctx.container || first;
      const res = await fillRadioGroup(radios, ctx.label, payload);
      if (res.filled) {
        filled++;
        attachBlankLearner(box, ctx.displayLabel, 'radio_group', radios);
      } else if (res.alreadySet) {
        attachBlankLearner(box, ctx.displayLabel, 'radio_group', radios);
      } else {
        highlightElement(box, '#f59e0b');
        attachBlankLearner(box, ctx.displayLabel, 'radio_group', radios);
        blanks.push({ el: box, label: ctx.displayLabel, required: ctx.isRequired });
      }
      if (ctx.container) processedContainers.add(ctx.container);
    }

    const radioGroups = queryAllDeep(document, '[role="radiogroup"], .ashby-application-form-yes-no, .application-question');
    for (const grp of radioGroups) {
      if (processedContainers.has(grp) || !isElementVisible(grp) || grp.closest('#deepapply-hud')) continue;
      if (grp.querySelector('input[type="radio"]')) continue;
      const ctx = getControlContext(grp);
      if (!ctx.label) continue;
      const res = await fillButtonOptionGroup(grp, ctx.label, payload);
      if (res.filled) {
        filled++;
        attachBlankLearner(grp, ctx.displayLabel, 'button_group');
      } else if (res.alreadySet) {
        attachBlankLearner(grp, ctx.displayLabel, 'button_group');
      } else if (grp.querySelectorAll('button, [role="radio"]').length >= 2) {
        highlightElement(grp, '#f59e0b');
        attachBlankLearner(grp, ctx.displayLabel, 'button_group');
        blanks.push({ el: grp, label: ctx.displayLabel, required: ctx.isRequired });
      }
    }

    const checkboxes = queryAllDeep(document, 'input[type="checkbox"]').filter((c) => !c.disabled && !c.checked);
    for (const cb of checkboxes) {
      const ctx = getControlContext(cb);
      if (
        /privacy|terms|consent|acknowledge|certify|agree|confirm.*accurate|policy/.test(ctx.label) &&
        !/sms|text\\s+message|marketing|newsletter/.test(ctx.label)
      ) {
        const clickTarget = cb.closest('label') || cb;
        await verifiedCenterClick(clickTarget);
        if (!cb.checked) {
          cb.checked = true;
          cb.dispatchEvent(new Event('change', { bubbles: true }));
        }
        highlightElement(clickTarget, '#10b981');
        filled++;
      }
    }

    return { filled, blanks };
  }

  function scanRemainingBlanks() {
    const blanks = [];
    const controls = queryAllDeep(
      document,
      'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="radio"]):not([type="checkbox"]), textarea, select'
    );
    for (const el of controls) {
      if (el.disabled || el.readOnly || !isElementVisible(el) || el.closest('#deepapply-hud')) continue;
      const hasValue =
        el.tagName === 'SELECT'
          ? Boolean(el.value && el.selectedIndex > 0)
          : Boolean(el.value && el.value.trim().length > 0);
      if (!hasValue) {
        const ctx = getControlContext(el);
        if (ctx.label) {
          blanks.push({ el, label: ctx.displayLabel, required: ctx.isRequired });
        }
      }
    }
    const customDds = queryAllDeep(
      document,
      'button[aria-haspopup="listbox"], [role="combobox"]:not(input), .select__control, [data-automation-id="selectWidget"], [data-automation-id*="dropdown"] button'
    );
    for (const dd of customDds) {
      if (!isElementVisible(dd) || dd.closest('#deepapply-hud') || dd.querySelector('input[role="combobox"]')) continue;
      const val = readControlValue(dd, { kind: 'custom_dropdown' });
      if (!val) {
        const ctx = getControlContext(dd);
        if (ctx.label) {
          blanks.push({ el: dd, label: ctx.displayLabel, required: ctx.isRequired });
        }
      }
    }
    return blanks;
  }

  function formatMmSs(totalSeconds) {
    const s = Math.max(0, Math.round(totalSeconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return mins + ':' + (secs < 10 ? '0' + secs : String(secs));
  }

  function ensureHud() {
    if (!IS_TOP) return null;
    let hud = document.getElementById('deepapply-hud');
    if (hud) return hud;

    hud = document.createElement('div');
    hud.id = 'deepapply-hud';
    hud.style.cssText = [
      'position:fixed',
      'right:18px',
      'bottom:18px',
      'z-index:2147483647',
      'width:360px',
      'background:#0b0e14',
      'color:#f1f5f9',
      'border:1px solid #232b3b',
      'border-radius:10px',
      'padding:12px 14px',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      'font-size:12px',
      'box-shadow:0 14px 36px rgba(0,0,0,0.5)',
    ].join(';');

    hud.innerHTML = \`
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
        <div style="font-weight:700;font-size:13px;color:#f8fafc;">DeepApply AI Agent v3.5</div>
        <button id="da-hud-close" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:15px;padding:0 4px;">×</button>
      </div>
      <div id="da-hud-role" style="color:#94a3b8;font-size:11px;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Ready</div>
      <div id="da-hud-metrics" style="font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;color:#cbd5e1;margin-bottom:6px;">0 filled · 0 blank</div>
      <div id="da-hud-thought" style="font-size:11px;line-height:1.35;color:#93c5fd;margin-bottom:6px;display:none;"></div>
      <div id="da-hud-msg" style="font-size:11px;line-height:1.4;color:#fbbf24;margin-bottom:10px;"></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button id="da-hud-refill" style="flex:1;padding:6px 8px;border-radius:6px;border:1px solid #2a3447;background:#121721;color:#e2e8f0;font-size:11px;font-weight:600;cursor:pointer;">Re-run AI</button>
        <button id="da-hud-submit-now" style="flex:1.2;padding:6px 8px;border-radius:6px;border:none;background:#2563eb;color:#fff;font-size:11px;font-weight:600;cursor:pointer;display:none;">Submit Now</button>
        <button id="da-hud-pause" style="flex:1;padding:6px 8px;border-radius:6px;border:1px solid #2a3447;background:#121721;color:#fbbf24;font-size:11px;font-weight:600;cursor:pointer;display:none;">Pause</button>
        <button id="da-hud-next" style="flex:1.3;padding:6px 8px;border-radius:6px;border:none;background:#10b981;color:#fff;font-size:11px;font-weight:600;cursor:pointer;">Applied & Next →</button>
      </div>
    \`;

    document.body.appendChild(hud);

    hud.querySelector('#da-hud-close').addEventListener('click', () => {
      cancelCountdown();
      hud.remove();
    });
    hud.querySelector('#da-hud-refill').addEventListener('click', () => {
      autoSubmitCancelled = false;
      chrome.runtime.sendMessage({ type: 'DEEPAPPLY_REFILL_ACTIVE_TAB', manual: false });
    });
    hud.querySelector('#da-hud-submit-now').addEventListener('click', () => {
      if (activeCountdownSubmitBtn) {
        triggerFinalSubmitClick(activeCountdownSubmitBtn);
      }
    });
    hud.querySelector('#da-hud-pause').addEventListener('click', () => {
      cancelCountdown();
      autoSubmitCancelled = true;
      setHudMessage('Auto-submit paused. Review fields and submit when ready.', '#fbbf24');
    });
    hud.querySelector('#da-hud-next').addEventListener('click', () => {
      captureAllBlankDiffs();
      cancelCountdown();
      chrome.runtime.sendMessage({ type: 'DEEPAPPLY_MARK_APPLIED_AND_NEXT', markApplied: true });
    });

    return hud;
  }

  function setHudThought(step, thought) {
    if (!IS_TOP) return;
    const hud = ensureHud();
    if (!hud) return;
    const el = hud.querySelector('#da-hud-thought');
    if (!el) return;
    if (thought) {
      el.style.display = 'block';
      el.textContent = (step ? 'AI Step ' + step + ' · ' : 'AI · ') + thought;
    } else {
      el.style.display = 'none';
    }
  }

  function setHudMessage(text, color) {
    if (!IS_TOP) return;
    const hud = ensureHud();
    if (!hud) return;
    const msgEl = hud.querySelector('#da-hud-msg');
    if (msgEl) {
      msgEl.textContent = text;
      msgEl.style.color = color || '#94a3b8';
    }
  }

  function updateHudLocal(statusOverride) {
    if (!IS_TOP) return;
    const hud = ensureHud();
    if (!hud) return;
    const roleEl = hud.querySelector('#da-hud-role');
    const metricsEl = hud.querySelector('#da-hud-metrics');
    const job = currentPayload && currentPayload.activeJob;
    if (roleEl) {
      if (job) {
        const idxStr = currentPayload.queueTotal
          ? 'Role ' + (currentPayload.queueIndex + 1) + '/' + currentPayload.queueTotal + ' · '
          : '';
        roleEl.textContent = idxStr + job.company + ' — ' + job.title;
      } else {
        roleEl.textContent = location.hostname;
      }
    }
    const filled =
      statusOverride && typeof statusOverride.filledCount === 'number'
        ? Math.max(statusOverride.filledCount, lastFilledTotal)
        : lastFilledTotal;
    const blanks =
      statusOverride && typeof statusOverride.blankCount === 'number'
        ? statusOverride.blankCount
        : lastBlankItems.length;
    const learned = Math.max(learnedSessionCount, (statusOverride && statusOverride.learnedCount) || 0);
    const pdfDone = pdfAttachedInSession || Boolean(statusOverride && statusOverride.pdfAttached);

    if (metricsEl) {
      metricsEl.textContent =
        filled +
        ' filled · ' +
        blanks +
        ' blank' +
        (pdfDone ? ' · PDF attached' : '') +
        (learned > 0 ? ' · +' + learned + ' learned' : '');
    }
    if (statusOverride && statusOverride.agentThought) {
      setHudThought(statusOverride.agentStep || lastAgentStep, statusOverride.agentThought);
    }
  }

  function cancelCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    activeCountdownSubmitBtn = null;
    activeCountdownSecs = 0;
    const pauseBtn = document.querySelector('#da-hud-pause');
    const submitNowBtn = document.querySelector('#da-hud-submit-now');
    if (pauseBtn) pauseBtn.style.display = 'none';
    if (submitNowBtn) submitNowBtn.style.display = 'none';
  }

  function triggerFinalSubmitClick(submitBtn) {
    captureAllBlankDiffs();
    cancelCountdown();
    setHudMessage('Submitting application...', '#34d399');
    submitBtn.click();
    setTimeout(() => {
      if (detectSubmissionConfirmation()) {
        chrome.runtime.sendMessage({ type: 'DEEPAPPLY_MARK_APPLIED_AND_NEXT', markApplied: true });
      } else {
        setHudMessage('Clicked Submit. Verify confirmation or click Applied & Next.', '#34d399');
      }
    }, 2800);
  }

  function startAutoSubmitCountdown(submitBtn, delaySeconds) {
    cancelCountdown();
    activeCountdownSubmitBtn = submitBtn;
    let secs = Math.max(5, Math.round(delaySeconds || 60));
    activeCountdownSecs = secs;

    const pauseBtn = document.querySelector('#da-hud-pause');
    const submitNowBtn = document.querySelector('#da-hud-submit-now');
    if (IS_TOP) {
      if (pauseBtn) pauseBtn.style.display = 'block';
      if (submitNowBtn) submitNowBtn.style.display = 'block';
      setHudMessage(
        'All required fields & PDFs ready! Auto-submitting in ' + formatMmSs(secs) + ' (edits auto-save to Vault).',
        '#34d399'
      );
    }

    chrome.runtime.sendMessage({
      type: 'DEEPAPPLY_FRAME_REPORT',
      report: {
        isTopFrame: IS_TOP,
        filled: lastFilledTotal,
        blankCount: lastBlankItems.length,
        pdfAttached: pdfAttachedInSession,
        countdownSeconds: secs,
        phase: 'countdown',
        message: 'Auto-submitting in ' + formatMmSs(secs) + '...',
      },
    });

    countdownTimer = setInterval(() => {
      secs -= 1;
      activeCountdownSecs = secs;
      if (autoSubmitCancelled) {
        cancelCountdown();
        return;
      }
      if (secs <= 0) {
        triggerFinalSubmitClick(submitBtn);
      } else {
        if (IS_TOP) {
          setHudMessage(
            'All required fields & PDFs ready! Auto-submitting in ' + formatMmSs(secs) + ' (click Submit Now or Pause).',
            '#34d399'
          );
        }
        if (secs % 5 === 0 || secs <= 10) {
          chrome.runtime.sendMessage({
            type: 'DEEPAPPLY_FRAME_REPORT',
            report: {
              isTopFrame: IS_TOP,
              filled: lastFilledTotal,
              blankCount: lastBlankItems.length,
              pdfAttached: pdfAttachedInSession,
              countdownSeconds: secs,
              phase: 'countdown',
              message: 'Auto-submitting in ' + formatMmSs(secs) + '...',
            },
          });
        }
      }
    }, 1000);
  }

  function checkIfReadyForAutoSubmitAfterManualFill() {
    if (!currentPayload || !currentPayload.autoSubmit || autoSubmitCancelled || countdownTimer) return;
    const remaining = scanRemainingBlanks();
    lastBlankItems = remaining;
    const requiredBlanks = remaining.filter((b) => b.required);
    const missingFile = detectMissingRequiredFile();
    const hasCaptcha = detectCaptcha();
    const { submitBtn } = findActionButtons();
    if (requiredBlanks.length === 0 && !missingFile && !hasCaptcha && submitBtn) {
      startAutoSubmitCountdown(submitBtn, currentPayload.autoSubmitDelaySeconds || 60);
    }
  }

  async function requestAiAgentDecision(observation) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: 'DEEPAPPLY_OBSERVE_AND_REASON', observation },
          (resp) => {
            if (chrome.runtime.lastError || !resp || !resp.ok) {
              resolve(null);
            } else {
              resolve(resp.decision || null);
            }
          }
        );
      } catch {
        resolve(null);
      }
    });
  }

  async function runFullAutofillSequence(payload) {
    currentPayload = payload;
    actionFailureCounts.clear();
    ensurePreSubmitSnapshotHook();
    startDynamicFieldObserver();
    cancelCountdown();

    if (detectSubmissionConfirmation()) {
      captureAllBlankDiffs();
      if (IS_TOP) {
        ensureHud();
        setHudMessage('Application confirmation detected! Marking Applied & opening next role...', '#34d399');
      }
      chrome.runtime.sendMessage({
        type: 'DEEPAPPLY_FRAME_REPORT',
        report: {
          isTopFrame: IS_TOP,
          filled: 0,
          blankCount: 0,
          pdfAttached: pdfAttachedInSession,
          phase: 'submitted',
          message: 'Application submitted!',
        },
      });
      if (payload.runnerActive) {
        setTimeout(() => {
          chrome.runtime.sendMessage({ type: 'DEEPAPPLY_MARK_APPLIED_AND_NEXT', markApplied: true });
        }, 1600);
      }
      return { filled: 0, blankCount: 0 };
    }

    if (IS_TOP) {
      ensureHud();
      updateHudLocal();
    }

    let postApplyActive = isPostApplyActive(payload);

    // Pre-flight Page Phase Check: Detect sign-in walls (e.g. YC Work at a Startup) or Job Description Landing Pages BEFORE touching any email box!
    const prePhase = detectPagePhase(postApplyActive);
    if (prePhase.phase === 'login_gate') {
      const loginMsg = prePhase.isYc
        ? 'YC Work at a Startup requires signing in first. Sign into your Work at a Startup account on this page, then click Run Agent again.'
        : 'Account sign-in required before applying. Sign into this job site first, then click Run Agent again.';
      if (IS_TOP) {
        setHudThought(0, loginMsg);
        setHudMessage(loginMsg, '#fbbf24');
      }
      chrome.runtime.sendMessage({
        type: 'DEEPAPPLY_FRAME_REPORT',
        report: {
          isTopFrame: IS_TOP,
          filled: 0,
          blankCount: 0,
          pdfAttached: pdfAttachedInSession,
          phase: 'waiting_user',
          message: loginMsg,
        },
      });
      return { filled: 0, blankCount: 0, host: location.hostname };
    }

    if (!postApplyActive && prePhase.phase === 'job_description_landing' && prePhase.applyCtaBtn) {
      const ctaText = normalizeText(
        prePhase.applyCtaBtn.textContent || prePhase.applyCtaBtn.value || prePhase.applyCtaBtn.getAttribute('aria-label') || 'Apply'
      );
      if (IS_TOP) {
        setHudThought(0, 'Job posting landing page detected — clicking "' + ctaText + '" first and carrying agent into the application interface...');
        setHudMessage('Clicking "' + ctaText + '" to open the application interface...', '#60a5fa');
      }
      highlightElement(prePhase.applyCtaBtn, '#3b82f6');
      markPostApplyClicked('preflight_apply_cta');
      postApplyActive = true;
      const prevUrl = location.href;
      await verifiedCenterClick(prePhase.applyCtaBtn);
      await sleep(1650);
      // If clicking navigated to another page, that tab load will re-trigger the agent automatically
      if (location.href !== prevUrl && !document.body) {
        return { filled: 0, blankCount: 0, host: location.hostname };
      }
    } else if (postApplyActive && IS_TOP) {
      setHudThought(0, 'Post-Apply mode active — looking first for fill-in material and ignoring any Apply Now buttons...');
    }

    if (IS_TOP) {
      setHudMessage(
        postApplyActive
          ? 'Pass 0 (Post-Apply): Searching for fill-in material & attaching tailored PDFs...'
          : 'Pass 0: Attaching tailored PDFs & filling deterministic fields...',
        '#60a5fa'
      );
    }

    let pass0 = await executeDeterministicPass(payload);
    let totalFilled = pass0.filled;
    await sleep(450);

    // If Apply Now was already clicked and no fill-in fields were visible above the fold, scroll down once to find fill-in material!
    if (postApplyActive && totalFilled === 0 && pass0.blanks.length === 0) {
      const preScroll = getScrollState();
      if (preScroll.canScrollDown) {
        if (IS_TOP) {
          setHudThought(0, 'Post-Apply mode: scrolling down to locate fill-in form fields...');
        }
        await performSmartScroll('down', 'wheel');
        await sleep(550);
        pass0 = await executeDeterministicPass(payload);
        totalFilled += pass0.filled;
        await sleep(350);
      }
    }

    let aiStatus = null;
    let aiUserPrompt = '';
    const history = [];
    const filledEmailTargets = new Set();
    const initialSnap = collectInteractiveDomMap(postApplyActive);

    if (payload.aiAgentEnabled !== false && initialSnap.elements.length > 0) {
      const postApplyIgnoreRe =
        /^(apply|apply\\s+now|apply\\s+for\\s+this\\s+(job|role|position)|apply\\s+on\\s+company\\s+site|apply\\s+externally|apply\\s+today|apply\\s+here|start\\s+application|easy\\s+apply)$/i;

      for (let step = 1; step <= 6; step++) {
        if (autoSubmitCancelled) break;
        const { elements, elementById, scrollState, pagePhase, isYcSite } = collectInteractiveDomMap(postApplyActive);
        if (elements.length === 0) break;

        const hasApplyCta = !postApplyActive && elements.some((e) => e.isApplyCta);
        const hasUnfilled = elements.some(
          (e) => !e.isSubmit && !e.isNext && !e.isApplyCta && !e.isAlertOrNewsletter && !e.value
        );
        const hasVisibleSubmit = elements.some((e) => e.isSubmit && e.inViewport);
        if (!hasUnfilled && !hasApplyCta && step === 1 && (!scrollState.canScrollDown || hasVisibleSubmit)) {
          lastAgentThought = 'All detected form controls and PDFs are already filled.';
          lastAgentStep = 1;
          setHudThought(1, lastAgentThought);
          break;
        }

        if (IS_TOP) {
          setHudThought(
            step,
            (postApplyActive ? 'Post-Apply fill-first: analyzing ' : 'Analyzing ') +
              pagePhase.replace(/_/g, ' ') +
              ' (' +
              elements.length +
              ' controls) with Gemini Vision...'
          );
        }

        const decision = await requestAiAgentDecision({
          url: location.href,
          pageTitle: document.title,
          pagePhase,
          isYcSite,
          postApplyClicked: postApplyActive,
          stepNumber: step,
          elements,
          scrollState,
          failedActions: getFailedActionsLedger(),
          history,
        });

        if (!decision) break;

        lastAgentStep = step;
        lastAgentThought = decision.thought || 'Analyzed page state.';
        aiStatus = decision.status;
        aiUserPrompt = decision.userPrompt || '';
        setHudThought(step, lastAgentThought);

        if (Array.isArray(decision.unansweredIds)) {
          for (const uid of decision.unansweredIds) {
            const targetEl = elementById.get(Number(uid));
            if (targetEl) {
              const ctx = getControlContext(targetEl);
              highlightElement(targetEl, '#f59e0b');
              attachBlankLearner(targetEl, ctx.displayLabel || 'Question', 'standard');
            }
          }
        }

        if (decision.status === 'submitted') {
          if (payload.runnerActive) {
            setTimeout(() => {
              chrome.runtime.sendMessage({ type: 'DEEPAPPLY_MARK_APPLIED_AND_NEXT', markApplied: true });
            }, 1200);
          }
          break;
        }

        // Client-side post-apply Apply-Now blocker + email-loop & alert-box breaker
        const rawActions = Array.isArray(decision.actions) ? decision.actions : [];
        const actions = [];
        let strippedPostApply = false;
        let clickingApplyNowInStep = false;
        for (const act of rawActions) {
          if (!act) continue;
          const metaEl = elements.find((x) => x.id === Number(act.elementId));
          if (postApplyActive && act.type === 'click' && metaEl) {
            if (metaEl.isApplyCta || (!metaEl.isSubmit && postApplyIgnoreRe.test(String(metaEl.label || '').trim()))) {
              strippedPostApply = true;
              continue;
            }
          }
          if (!postApplyActive && act.type === 'click' && metaEl && metaEl.isApplyCta) {
            clickingApplyNowInStep = true;
          }
          if (act.type === 'set_value' && metaEl) {
            if (metaEl.isAlertOrNewsletter) continue;
            const looksEmail =
              metaEl.type === 'email' || /email/i.test(metaEl.label || '') || /@/.test(act.value || '');
            const emailKey = (metaEl.label || '') + '|' + String(act.value || '').trim().toLowerCase();
            if (looksEmail && (filledEmailTargets.has(emailKey) || metaEl.value.trim().toLowerCase() === String(act.value || '').trim().toLowerCase())) {
              continue;
            }
            if (looksEmail) filledEmailTargets.add(emailKey);
          }
          actions.push(act);
        }

        // Before clicking Apply Now: if all proposed actions were stripped as email loops and an Apply CTA exists, auto-click Apply CTA!
        if (!postApplyActive && actions.length === 0 && hasApplyCta) {
          const primaryApply = elements.find((e) => e.isApplyCta);
          if (primaryApply) {
            clickingApplyNowInStep = true;
            actions.push({ type: 'click', elementId: primaryApply.id, value: primaryApply.label || 'Apply' });
          }
        } else if (postApplyActive && actions.length === 0 && strippedPostApply && scrollState.canScrollDown) {
          actions.push({ type: 'scroll', elementId: 0, value: 'down' });
        }

        if (actions.length === 0) break;

        if (clickingApplyNowInStep) {
          markPostApplyClicked('ai_step_apply_cta');
        }

        const execRes = await executeAgentActions(actions, elementById, payload, postApplyActive);
        if (clickingApplyNowInStep) {
          postApplyActive = true;
        }
        totalFilled += execRes.executed;
        history.push({
          step,
          pagePhase,
          postApplyClicked: postApplyActive,
          thought: lastAgentThought,
          actionsCount: execRes.executed,
          notes: execRes.actionNotes.slice(0, 6),
          status: decision.status,
        });

        if (decision.status === 'ready_to_submit' || decision.status === 'wait_for_user') {
          break;
        }

        await sleep(clickingApplyNowInStep ? 1400 : 750);
      }
    }

    const verifyPass = await executeDeterministicPass(payload);
    totalFilled += verifyPass.filled;
    const remainingBlanks = verifyPass.blanks;
    const requiredBlanks = remainingBlanks.filter((b) => b.required);
    lastFilledTotal = totalFilled;
    lastBlankItems = remainingBlanks;

    const hasCaptcha = detectCaptcha();
    const missingFile = detectMissingRequiredFile();
    const { nextBtn, submitBtn } = findActionButtons();

    let phase = 'waiting_user';
    let msg = '';

    if (missingFile) {
      highlightElement(missingFile.closest('label, .field, div') || missingFile, '#f59e0b');
      missingFile.scrollIntoView({ behavior: 'smooth', block: 'center' });
      msg = 'Paused: Attach your tailored Jake PDF resume (enable auto-attach in DeepApply to automate this).';
    } else if (hasCaptcha) {
      msg = 'Paused: Complete the CAPTCHA verification to continue.';
    } else if (requiredBlanks.length > 0) {
      requiredBlanks[0].el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      msg =
        aiUserPrompt ||
        requiredBlanks.length +
          ' required blank ' +
          (requiredBlanks.length === 1 ? 'field' : 'fields') +
          ' highlighted in amber. Fill them once — DeepApply keepsakes your answers automatically & starts the 1-min submit timer.';
    } else if (payload.autoSubmit && !autoSubmitCancelled && nextBtn && !submitBtn) {
      phase = 'filling';
      msg = 'Step complete! Advancing to next application step...';
      setTimeout(async () => {
        if (!autoSubmitCancelled) {
          captureAllBlankDiffs();
          await verifiedCenterClick(nextBtn);
          setTimeout(() => runFullAutofillSequence(payload), 1500);
        }
      }, 1100);
    } else if (payload.autoSubmit && !autoSubmitCancelled && submitBtn) {
      phase = 'countdown';
      const delaySecs = Math.max(5, Math.round(Number(payload.autoSubmitDelaySeconds) || 60));
      msg = 'All required fields ready! Auto-submitting in ' + formatMmSs(delaySecs) + '...';
      startAutoSubmitCountdown(submitBtn, delaySecs);
    } else if (remainingBlanks.length > 0) {
      msg =
        aiUserPrompt ||
        'Filled ' +
          totalFilled +
          ' fields. ' +
          remainingBlanks.length +
          ' optional blank fields highlighted in amber (edits auto-save to Vault).';
    } else if (aiStatus === 'ready_to_submit') {
      msg = 'AI verified form is ready. Review and submit or click Applied & Next.';
    } else {
      msg = 'Filled ' + totalFilled + ' fields. Review and submit or click Applied & Next.';
    }

    if (IS_TOP) {
      updateHudLocal();
      if (phase !== 'countdown') {
        setHudMessage(
          msg,
          totalFilled > 0 && remainingBlanks.length === 0 ? '#34d399' : '#fbbf24'
        );
      }
    }

    chrome.runtime.sendMessage({
      type: 'DEEPAPPLY_FRAME_REPORT',
      report: {
        isTopFrame: IS_TOP,
        filled: totalFilled,
        blankCount: remainingBlanks.length,
        pdfAttached: pdfAttachedInSession,
        agentStep: lastAgentStep,
        agentThought: lastAgentThought,
        countdownSeconds: activeCountdownSecs,
        phase,
        message: msg,
      },
    });

    return { filled: totalFilled, blankCount: remainingBlanks.length, host: location.hostname };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'DEEPAPPLY_RUN_AUTOFILL' || msg.type === 'DEEPAPPLY_AUTOFILL') {
      autoSubmitCancelled = false;
      runFullAutofillSequence(msg.payload || {})
        .then((res) => sendResponse(res))
        .catch(() => sendResponse({ filled: 0, blankCount: 0, host: location.hostname }));
      return true;
    }
    if (msg.type === 'DEEPAPPLY_HUD_UPDATE' && IS_TOP && msg.status) {
      updateHudLocal(msg.status);
    }
  });
})();
`;

const POPUP_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>DeepApply AI Agent v3.5</title>
    <style>
      body {
        width: 350px;
        margin: 0;
        padding: 14px;
        background: #0b0e14;
        color: #f1f5f9;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
      }
      h1 { font-size: 15px; margin: 0 0 4px 0; font-weight: 700; }
      .sub { color: #94a3b8; font-size: 11px; margin: 0 0 12px 0; line-height: 1.4; }
      .card { background: #121721; border: 1px solid #232b3b; border-radius: 6px; padding: 10px; margin-bottom: 10px; }
      button { width: 100%; padding: 9px 12px; border: none; border-radius: 6px; font-weight: 600; font-size: 12px; cursor: pointer; }
      .primary { background: #2563eb; color: #fff; }
      .primary:hover { background: #3b82f6; }
      .emerald { background: #10b981; color: #fff; margin-top: 6px; }
      .secondary { background: #1e2636; color: #e2e8f0; margin-top: 6px; }
      .status { margin-top: 8px; font-size: 11px; color: #34d399; min-height: 16px; line-height: 1.4; }
      .meta { font-size: 11px; color: #cbd5e1; margin-bottom: 6px; }
      .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: #94a3b8; margin-bottom: 4px; }
    </style>
  </head>
  <body>
    <h1>DeepApply AI Agent v3.5</h1>
    <p class="sub">Follows Apply Now into new tabs, prioritizes fill-in fields post-apply, skips verification/one-time codes, syncs Vault two-way, and attaches LaTeX PDFs.</p>

    <div class="card">
      <div class="meta" id="vaultSummary">Loading vault...</div>
      <div class="mono" id="folderSummary"></div>
      <div class="mono" id="queueSummary"></div>
      <button id="fillBtn" class="primary" style="margin-top:8px;">Run AI Agent on Current Page</button>
      <button id="folderBtn" class="secondary">Choose Any PDF Folder on Computer...</button>
      <button id="nextBtn" class="emerald" style="display:none;">Mark Applied &amp; Open Next Role</button>
      <button id="stopBtn" class="secondary" style="display:none;">Pause AI Agent</button>
      <div class="status" id="status"></div>
    </div>

    <script src="popup.js"></script>
  </body>
</html>
`;

const POPUP_JS = `async function refreshState() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'DEEPAPPLY_GET_STATE' }, (resp) => {
      resolve(resp || { state: {}, status: {} });
    });
  });
}

function render(resp) {
  const s = resp.state || {};
  const st = resp.status || {};
  const v = s.vault || {};
  const fs = s.fileSettings || {};
  const name = [v.firstName, v.lastName].filter(Boolean).join(' ') || v.email || 'Vault Ready';
  document.getElementById('vaultSummary').textContent =
    name + (v.school ? ' · ' + v.school : '') + ' · ' + ((v.customAnswers || []).length) + ' keepsake Q&As';

  if (!fs.allowSaveAndAttach) {
    document.getElementById('folderSummary').textContent = 'PDF Auto-Attach: Off';
  } else if (fs.storageMode === 'custom_folder' && fs.customFolderName) {
    document.getElementById('folderSummary').textContent =
      'PDF Folder: ' + fs.customFolderName + '/<Company>/' + (fs.customFolderAuthorized ? '' : ' (re-auth needed)');
  } else {
    document.getElementById('folderSummary').textContent =
      'PDF Folder: Downloads/' + (fs.downloadSubfolder || 'DeepApply-Packets') + '/<Company>/';
  }

  const qEl = document.getElementById('queueSummary');
  const nextBtn = document.getElementById('nextBtn');
  const stopBtn = document.getElementById('stopBtn');
  if (st.total > 0) {
    qEl.textContent =
      'Queue: Role ' + Math.min(st.currentIndex + 1, st.total) + '/' + st.total +
      (st.currentCompany ? ' · ' + st.currentCompany : '');
    nextBtn.style.display = st.active ? 'block' : 'none';
    stopBtn.style.display = st.active ? 'block' : 'none';
  } else {
    qEl.textContent = 'Start AI Apply Agent from DeepApply to load queued jobs & PDFs automatically.';
    nextBtn.style.display = 'none';
    stopBtn.style.display = 'none';
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const statusEl = document.getElementById('status');
  const resp = await refreshState();
  render(resp);

  document.getElementById('fillBtn').addEventListener('click', async () => {
    statusEl.style.color = '#94a3b8';
    statusEl.textContent = 'Running Gemini Vision + DOM Agent & PDF auto-attach...';
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return;
    chrome.runtime.sendMessage({ type: 'DEEPAPPLY_REFILL_ACTIVE_TAB', tabId: tab.id, manual: true }, () => {
      statusEl.style.color = '#34d399';
      statusEl.textContent = 'AI Agent active on ' + (tab.url ? new URL(tab.url).hostname : 'page') + '. Watch the floating HUD.';
    });
  });

  document.getElementById('folderBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('folder-picker.html'), active: true });
  });

  document.getElementById('nextBtn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'DEEPAPPLY_MARK_APPLIED_AND_NEXT', markApplied: true }, async () => {
      render(await refreshState());
      statusEl.style.color = '#34d399';
      statusEl.textContent = 'Marked applied and launching next queued job...';
    });
  });

  document.getElementById('stopBtn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'DEEPAPPLY_STOP_QUEUE' }, async () => {
      render(await refreshState());
      statusEl.style.color = '#fbbf24';
      statusEl.textContent = 'AI Agent paused.';
    });
  });
});
`;

const README_TXT = `DeepApply AI Computer-Control Agent Extension v3.5 — Setup
===========================================================
1. Unzip this folder on your computer.
2. Open Chrome -> chrome://extensions
3. Turn ON "Developer mode" (top right), remove any older DeepApply extension, click "Load unpacked", and select the unzipped "deepapply-agent-v3.5" folder.
4. Before auto-applying on account-gated boards (such as YC Work at a Startup or Built In), visit the site and sign into your account in Chrome first.
5. Switch back to DeepApply (works inside AI Studio's preview pane AND standalone Chrome tabs!).

What's New in v3.5:
- Seamless New-Tab Carryover: Clicking "Apply Now" (by the AI or by you) automatically carries the running AI Agent into the newly opened application tab and resumes filling as soon as it loads.
- Post-Apply Fill-First Logic: Once "Apply Now" has been clicked, the AI looks first for fill-in form fields and file uploads (scrolling down if needed) and completely ignores leftover or sticky "Apply Now" buttons.
- No Verification / One-Time Code Memorization: Automatically ignores verification codes, OTPs, 2FA/security codes, captchas, passcodes, passwords, and general one-time codes (while preserving ZIP/Postal/Country/Area codes).
- Job Posting Landing-Page Intelligence, Alert-Box Filtering, YC Work at a Startup Login Detection & LaTeX Jake PDF Auto-Attachment.
`;

export const EXTENSION_SCRIPT_SOURCES = {
  MANIFEST_JSON,
  BRIDGE_JS,
  BACKGROUND_JS,
  CONTENT_JS,
  FOLDER_PICKER_JS,
  OFFSCREEN_JS,
  POPUP_JS,
};

export function downloadChromeExtensionZip(
  vault: AutofillVault | undefined,
  activeJob?: JobApplication | null,
  activePacket?: TailoredPacket | null,
  baseResume?: BaseResume,
  readyJobs?: JobApplication[],
  packetsByJobId?: Record<string, TailoredPacket | null>,
  fileSettings?: AgentFileSettings,
  prebuiltQueue?: ExtensionQueueItem[]
): void {
  const queue: ExtensionQueueItem[] =
    prebuiltQueue && prebuiltQueue.length > 0
      ? prebuiltQueue
      : readyJobs && baseResume
      ? readyJobs
          .filter((j) => Boolean(j.applyUrl))
          .map((j) =>
            buildQueueItem(j, packetsByJobId?.[j.id] ?? null, baseResume, {
              includePdfs: fileSettings?.allowSaveAndAttach !== false,
            })
          )
      : [];

  const payload = buildExtensionPacketPayload(
    vault,
    activeJob,
    activePacket,
    baseResume,
    queue,
    fileSettings
  );
  const blob = buildZipBlob([
    { name: 'deepapply-agent-v3.5/manifest.json', content: MANIFEST_JSON },
    { name: 'deepapply-agent-v3.5/bridge.js', content: BRIDGE_JS },
    { name: 'deepapply-agent-v3.5/background.js', content: BACKGROUND_JS },
    { name: 'deepapply-agent-v3.5/content.js', content: CONTENT_JS },
    { name: 'deepapply-agent-v3.5/folder-picker.html', content: FOLDER_PICKER_HTML },
    { name: 'deepapply-agent-v3.5/folder-picker.js', content: FOLDER_PICKER_JS },
    { name: 'deepapply-agent-v3.5/offscreen.html', content: OFFSCREEN_HTML },
    { name: 'deepapply-agent-v3.5/offscreen.js', content: OFFSCREEN_JS },
    { name: 'deepapply-agent-v3.5/popup.html', content: POPUP_HTML },
    { name: 'deepapply-agent-v3.5/popup.js', content: POPUP_JS },
    { name: 'deepapply-agent-v3.5/vault-data.json', content: JSON.stringify(payload, null, 2) },
    { name: 'deepapply-agent-v3.5/README.txt', content: README_TXT },
  ]);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'deepapply-ai-agent-extension-v3.5.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
