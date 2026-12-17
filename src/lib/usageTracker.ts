import type { ApiUsageFeature, ApiUsageRecord } from '../types';

const ECONOMY_STORAGE_KEY = 'deepapply_economy_mode_v1';
const SESSION_USAGE_KEY = 'deepapply_session_usage_v1';

export interface FeatureUsageBucket {
  calls: number;
  estimatedCostUsd: number;
  savedCostUsd: number;
  inputTokens: number;
  outputTokens: number;
}

export interface SessionUsageState {
  totalEstimatedCostUsd: number;
  totalSavedCostUsd: number;
  totalCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  byFeature: Record<ApiUsageFeature, FeatureUsageBucket>;
  lastUpdatedAt: string;
}

function emptyBucket(): FeatureUsageBucket {
  return {
    calls: 0,
    estimatedCostUsd: 0,
    savedCostUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
}

export function createEmptySessionUsage(): SessionUsageState {
  return {
    totalEstimatedCostUsd: 0,
    totalSavedCostUsd: 0,
    totalCalls: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    byFeature: {
      free_discovery: emptyBucket(),
      ai_search_discovery: emptyBucket(),
      resume_tailor: emptyBucket(),
      job_import: emptyBucket(),
      resume_parse: emptyBucket(),
      maps_geocode: emptyBucket(),
    },
    lastUpdatedAt: '',
  };
}

type Listener = () => void;
const listeners = new Set<Listener>();

function emitChange() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeUsageStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getEconomyMode(): boolean {
  try {
    const raw = localStorage.getItem(ECONOMY_STORAGE_KEY);
    if (raw === null) return true; // Default ON for maximum savings
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setEconomyModePreference(enabled: boolean): void {
  try {
    localStorage.setItem(ECONOMY_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / private mode errors
  }
  emitChange();
}

let cachedUsage: SessionUsageState | null = null;

function readSessionUsageFromStorage(): SessionUsageState {
  try {
    const raw = sessionStorage.getItem(SESSION_USAGE_KEY);
    if (!raw) return createEmptySessionUsage();
    const parsed = JSON.parse(raw) as Partial<SessionUsageState>;
    const base = createEmptySessionUsage();
    return {
      totalEstimatedCostUsd: Number(parsed.totalEstimatedCostUsd) || 0,
      totalSavedCostUsd: Number(parsed.totalSavedCostUsd) || 0,
      totalCalls: Number(parsed.totalCalls) || 0,
      totalInputTokens: Number(parsed.totalInputTokens) || 0,
      totalOutputTokens: Number(parsed.totalOutputTokens) || 0,
      byFeature: {
        free_discovery: { ...emptyBucket(), ...(parsed.byFeature?.free_discovery ?? {}) },
        ai_search_discovery: { ...emptyBucket(), ...(parsed.byFeature?.ai_search_discovery ?? {}) },
        resume_tailor: { ...emptyBucket(), ...(parsed.byFeature?.resume_tailor ?? {}) },
        job_import: { ...emptyBucket(), ...(parsed.byFeature?.job_import ?? {}) },
        resume_parse: { ...emptyBucket(), ...(parsed.byFeature?.resume_parse ?? {}) },
        maps_geocode: { ...emptyBucket(), ...(parsed.byFeature?.maps_geocode ?? {}) },
      },
      lastUpdatedAt: typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : base.lastUpdatedAt,
    };
  } catch {
    return createEmptySessionUsage();
  }
}

export function getSessionUsage(): SessionUsageState {
  if (!cachedUsage) {
    cachedUsage = readSessionUsageFromStorage();
  }
  return cachedUsage;
}

export function recordApiUsage(record: ApiUsageRecord | null | undefined): void {
  if (!record || !record.feature) return;
  const current = getSessionUsage();
  const prevBucket = current.byFeature[record.feature] ?? emptyBucket();
  const callIncrement = typeof record.count === 'number' ? record.count : 1;
  const costDelta = Math.max(0, Number(record.estimatedCostUsd) || 0);
  const savedDelta = Math.max(0, Number(record.savedCostUsd) || 0);
  const inTok = Math.max(0, Math.round(Number(record.inputTokens) || 0));
  const outTok = Math.max(0, Math.round(Number(record.outputTokens) || 0));

  const nextBucket: FeatureUsageBucket = {
    calls: prevBucket.calls + callIncrement,
    estimatedCostUsd: Number((prevBucket.estimatedCostUsd + costDelta).toFixed(6)),
    savedCostUsd: Number((prevBucket.savedCostUsd + savedDelta).toFixed(6)),
    inputTokens: prevBucket.inputTokens + inTok,
    outputTokens: prevBucket.outputTokens + outTok,
  };

  const next: SessionUsageState = {
    totalEstimatedCostUsd: Number((current.totalEstimatedCostUsd + costDelta).toFixed(6)),
    totalSavedCostUsd: Number((current.totalSavedCostUsd + savedDelta).toFixed(6)),
    totalCalls: current.totalCalls + callIncrement,
    totalInputTokens: current.totalInputTokens + inTok,
    totalOutputTokens: current.totalOutputTokens + outTok,
    byFeature: {
      ...current.byFeature,
      [record.feature]: nextBucket,
    },
    lastUpdatedAt: new Date().toISOString(),
  };

  cachedUsage = next;
  try {
    sessionStorage.setItem(SESSION_USAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures
  }
  emitChange();
}

export function resetSessionUsage(): void {
  cachedUsage = createEmptySessionUsage();
  try {
    sessionStorage.removeItem(SESSION_USAGE_KEY);
  } catch {
    // Ignore storage failures
  }
  emitChange();
}

export function formatUsdCompact(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.000';
  if (usd < 0.001) return '<$0.001';
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}
