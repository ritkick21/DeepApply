import type {
  ApiUsageRecord,
  AtsAudit,
  BaseResume,
  DiscoveredJobCandidate,
  DiscoveryMode,
  EducationStage,
  ExperienceLevel,
  GroundedSource,
  JakeSkillGroups,
  JobApplication,
  ResumeDiffHighlight,
  ScreeningQA,
  WorkMode,
} from '../types';
import { recordApiUsage } from './usageTracker';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  if (data && typeof data === 'object' && 'usage' in data && data.usage) {
    recordApiUsage(data.usage as ApiUsageRecord);
  }
  return data as T;
}

export interface GeocodedLocationResult {
  lat: number;
  lng: number;
  formattedAddress: string;
  placeId?: string;
}

export function geocodeLocationsApi(locations: string[]): Promise<{
  results: Record<string, GeocodedLocationResult | null>;
  usage?: ApiUsageRecord;
}> {
  return postJson('/api/maps/geocode', { locations });
}

export function discoverJobsApi(params: {
  targetRoles: string[];
  workModes: WorkMode[];
  experienceLevels?: ExperienceLevel[];
  educationStage?: EducationStage;
  preferredLocations: string[];
  locationLeniencyMiles: number;
  customQuery?: string;
  baseSkills?: string[];
  hubId?: string;
  mode?: DiscoveryMode;
  economyMode?: boolean;
}): Promise<{
  jobs: DiscoveredJobCandidate[];
  sources: GroundedSource[];
  provider?: 'gemini_search' | 'public_boards';
  modelUsed?: string;
  notice?: string;
  usage?: ApiUsageRecord;
}> {
  return postJson('/api/jobs/discover', params);
}

export function importJobApi(params: {
  url?: string;
  rawText?: string;
  preferredLocations?: string[];
  locationLeniencyMiles?: number;
  baseSkills?: string[];
}): Promise<{ job: DiscoveredJobCandidate; notice?: string; usage?: ApiUsageRecord }> {
  return postJson('/api/jobs/import', params);
}

export function parseResumeApi(params: {
  text?: string;
  pdfBase64?: string;
  fileName?: string;
}): Promise<{
  resume: BaseResume;
  parsedBy?: 'ai' | 'local';
  modelUsed?: string;
  notice?: string;
  usage?: ApiUsageRecord;
}> {
  return postJson('/api/resume/parse', params);
}

export function tailorResumeApi(params: {
  baseResume: BaseResume;
  job: Pick<
    JobApplication,
    | 'title'
    | 'company'
    | 'location'
    | 'workMode'
    | 'experienceLevel'
    | 'requiredEducation'
    | 'locationMatchNote'
    | 'description'
    | 'requiredSkills'
  >;
  educationStage?: EducationStage;
  economyMode?: boolean;
}): Promise<{
  packet: {
    tailoredResume: BaseResume;
    matchedSkills: string[];
    missingSkills: string[];
    diffHighlights: ResumeDiffHighlight[];
    coverLetter: string;
    screeningQA: ScreeningQA[];
    tailorSummary: string;
    atsAudit?: AtsAudit;
  };
  pagePolicy?: {
    maxPages: 1 | 2;
    jdRequiresOnePage: boolean;
  };
  matchScore: number;
  modelUsed?: string;
  usage?: ApiUsageRecord;
}> {
  return postJson('/api/resume/tailor', params);
}

export function renderPdfApi(params: {
  kind: 'resume' | 'cover_letter';
  resume: BaseResume;
  skillGroups?: JakeSkillGroups;
  company?: string;
  title?: string;
  coverLetter?: string;
  texSource?: string;
  maxPages?: 1 | 2;
}): Promise<{
  base64: string;
  fileName: string;
  engine: 'latex' | 'pdfkit_fallback';
  pageCount: number;
  byteLength: number;
  texSource: string;
}> {
  return postJson('/api/render-pdf', params);
}
