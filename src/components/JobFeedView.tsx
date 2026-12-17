import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  ListPlus,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  jobMatchesHub,
  resolveLocationHubs,
  YC_WORK_AT_A_STARTUP_URL,
  type ResolvedLocationHub,
} from '../data/locationHubs';
import {
  EDUCATION_STAGE_ORDER,
  EDUCATION_STAGE_SHORT,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVEL_ORDER,
  LENIENCY_OPTIONS,
  STATUS_LABELS,
  WORK_MODE_LABELS,
  type DiscoveryMode,
  type EducationStage,
  type ExperienceLevel,
  type GroundedSource,
  type JobApplication,
  type JobStatus,
  type RequiredEducation,
  type UserProfile,
  type WorkMode,
} from '../types';

interface JobFeedViewProps {
  profile: UserProfile;
  jobs: JobApplication[];
  discovering: boolean;
  discoverMode: DiscoveryMode | null;
  economyMode: boolean;
  activeFetchingHubId: string | null;
  lastSources: GroundedSource[];
  lastProvider?: 'gemini_search' | 'public_boards' | null;
  onDiscover: (
    customQuery: string,
    options?: { hubId?: string; mode?: DiscoveryMode }
  ) => Promise<void>;
  onOpenImport: () => void;
  onOpenWorkbench: (jobId: string) => void;
  onQueueJobs: (jobIds: string[]) => Promise<void>;
  onUpdateStatus: (jobId: string, status: JobStatus) => Promise<void>;
  onDeleteJob: (jobId: string) => Promise<void>;
  onUpdateLeniency: (miles: number) => Promise<void>;
  onUpdateExperienceLevels: (levels: ExperienceLevel[]) => Promise<void>;
  onUpdateEducationStage: (stage: EducationStage) => Promise<void>;
  onGoToProfile: () => void;
}

type SortKey = 'newest' | 'match' | 'company';

function inferJobExperienceLevel(job: JobApplication): ExperienceLevel {
  if (job.experienceLevel) return job.experienceLevel;
  const title = job.title.toLowerCase();
  if (/\b(intern|internship|co-op|coop|summer analyst|student)\b/.test(title)) {
    return 'internship';
  }
  if (/\b(new grad|university grad|campus|entry[\s-]level|junior|jr\.?|associate|early career)\b/.test(title)) {
    return 'entry';
  }
  if (/\b(staff|principal|distinguished|architect|fellow|head of|director|vp|lead)\b/.test(title)) {
    return 'staff';
  }
  if (/\b(senior|sr\.?)\b/.test(title)) {
    return 'senior';
  }
  return 'mid';
}

function detectClientRequiredEducation(job: JobApplication): RequiredEducation {
  if (job.requiredEducation) return job.requiredEducation;
  const titleLower = job.title.toLowerCase();
  const descLower = (job.description || '').toLowerCase();

  if (/\b(high\s+school|secondary\s+school)\b/.test(titleLower)) return 'high_school';
  if (/\b(ph\.?d\.?|doctoral|doctorate|postdoc)\b/.test(titleLower)) return 'phd';
  if (/\b(master'?s|m\.s\.|m\.sc\.?|mba|grad(?:uate)?\s+student)\b/.test(titleLower)) {
    return 'masters';
  }
  if (
    /\b(ph\.?d\.?\s*(?:required|only|candidate|student)|pursuing\s+a\s+ph\.?d\.?|enrolled\s+in\s+a\s+ph\.?d\.?|must\s+hold\s+a\s+ph\.?d\.?)\b/.test(
      descLower
    )
  ) {
    return 'phd';
  }
  const hasMastersReq =
    /\b(master'?s\s+(?:degree\s+)?(?:required|only)|currently\s+(?:enrolled\s+in|pursuing)\s+a\s+master'?s|m\.s\.?\s+or\s+ph\.?d\.?\s+(?:required|only|candidate|student)|mba\s+required)\b/.test(
      descLower
    );
  const acceptsBachelors =
    /\b(bachelor'?s|b\.s\.|b\.a\.|undergrad(?:uate)?|bs\/ms|b\.s\.\/m\.s\.)\b/.test(descLower);
  if (hasMastersReq && !acceptsBachelors) return 'masters';
  if (acceptsBachelors) return 'bachelors';
  return 'any';
}

function isJobWithinClientEducationScope(
  job: JobApplication,
  stage: EducationStage
): boolean {
  if (stage === 'any') return true;
  const req = detectClientRequiredEducation(job);
  const jobLevel = inferJobExperienceLevel(job);
  const descLower = (job.description || '').toLowerCase();

  if (stage === 'bs_undergrad') {
    if (req === 'phd' || req === 'masters' || req === 'high_school') return false;
    if (jobLevel === 'senior' || jobLevel === 'staff') return false;
    const yearsMatch = descLower.match(/\b(\d{1,2})\s*\+?\s*years?\s+(?:of\s+)?(?:professional\s+|industry\s+|relevant\s+|software\s+)?experience\b/);
    if (yearsMatch && Number(yearsMatch[1]) >= 3 && jobLevel !== 'internship') {
      return false;
    }
    return true;
  }

  if (stage === 'bs_grad') {
    if (req === 'phd' || req === 'masters' || req === 'high_school') return false;
    return true;
  }

  if (stage === 'ms_student_or_grad') {
    if (req === 'phd' || req === 'high_school') return false;
    return true;
  }

  if (stage === 'high_school') {
    if (req === 'phd' || req === 'masters' || req === 'bachelors') return false;
    if (jobLevel === 'mid' || jobLevel === 'senior' || jobLevel === 'staff') return false;
    return true;
  }

  return true;
}

export const JobFeedView: React.FC<JobFeedViewProps> = ({
  profile,
  jobs,
  discovering,
  discoverMode,
  economyMode,
  activeFetchingHubId,
  lastSources,
  lastProvider,
  onDiscover,
  onOpenImport,
  onOpenWorkbench,
  onQueueJobs,
  onUpdateStatus,
  onDeleteJob,
  onUpdateLeniency,
  onUpdateExperienceLevels,
  onUpdateEducationStage,
  onGoToProfile,
}) => {
  const [customQuery, setCustomQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | WorkMode>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | JobStatus>('active');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [hubsExpanded, setHubsExpanded] = useState(true);
  const [showSiteSetupTip, setShowSiteSetupTip] = useState(() => {
    try {
      return localStorage.getItem('deepapply_hide_site_setup_tip_v1') !== 'true';
    } catch {
      return true;
    }
  });
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkQueueing, setBulkQueueing] = useState(false);
  const [showOutOfScope, setShowOutOfScope] = useState(false);

  const hasBaseResume = Boolean(
    profile.baseResume.fullName ||
      profile.baseResume.experience.length > 0 ||
      profile.baseResume.skills.length > 0 ||
      profile.baseResume.rawText
  );

  const activeExperienceLevels = profile.experienceLevels ?? [];
  const activeEducationStage: EducationStage = profile.educationStage ?? 'any';

  const resolvedHubs = useMemo(
    () =>
      resolveLocationHubs({
        preferredLocations: profile.preferredLocations,
        locationLeniencyMiles: profile.locationLeniencyMiles,
        experienceLevels: activeExperienceLevels,
        educationStage: activeEducationStage,
      }),
    [
      profile.preferredLocations,
      profile.locationLeniencyMiles,
      activeExperienceLevels,
      activeEducationStage,
    ]
  );

  const hubStats = useMemo(() => {
    const stats: Record<string, { roles: number; companies: number }> = {};
    for (const hub of resolvedHubs) {
      const matched = jobs.filter((j) => j.status !== 'archived' && jobMatchesHub(j, hub));
      const companySet = new Set(matched.map((j) => j.company.toLowerCase()));
      stats[hub.id] = { roles: matched.length, companies: companySet.size };
    }
    return stats;
  }, [resolvedHubs, jobs]);

  const activeHubFilterObj: ResolvedLocationHub | null = useMemo(() => {
    if (!sourceFilter.startsWith('hub:')) return null;
    const id = sourceFilter.slice(4);
    return resolvedHubs.find((h) => h.id === id) ?? null;
  }, [sourceFilter, resolvedHubs]);

  const handleToggleExperienceLevel = (level: ExperienceLevel | 'all') => {
    if (level === 'all') {
      if (activeExperienceLevels.length > 0) {
        onUpdateExperienceLevels([]);
      }
      return;
    }
    const next = activeExperienceLevels.includes(level)
      ? activeExperienceLevels.filter((item) => item !== level)
      : [...activeExperienceLevels, level];
    onUpdateExperienceLevels(next);
  };

  const { filteredJobs, hiddenByScopeCount } = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    let hiddenScope = 0;

    const list = jobs.filter((job) => {
      if (modeFilter !== 'all' && job.workMode !== modeFilter) return false;
      if (activeExperienceLevels.length > 0) {
        const jobLevel = inferJobExperienceLevel(job);
        if (!activeExperienceLevels.includes(jobLevel)) return false;
      }
      if (statusFilter === 'active' && job.status === 'archived') return false;
      if (statusFilter !== 'all' && statusFilter !== 'active' && job.status !== statusFilter) {
        return false;
      }
      if (sourceFilter !== 'all') {
        const srcLower = (job.sourceLabel || '').toLowerCase();
        const urlLower = (job.applyUrl || '').toLowerCase();
        if (sourceFilter === 'provider:builtin') {
          if (!srcLower.includes('built in') && !srcLower.includes('builtin') && !urlLower.includes('builtin')) {
            return false;
          }
        } else if (sourceFilter === 'provider:yc') {
          if (
            !srcLower.includes('yc') &&
            !srcLower.includes('y combinator') &&
            !urlLower.includes('ycombinator') &&
            !urlLower.includes('workatastartup')
          ) {
            return false;
          }
        } else if (sourceFilter === 'provider:github') {
          if (!srcLower.includes('summer 2027') && !srcLower.includes('vanshb03') && !urlLower.includes('vanshb03')) {
            return false;
          }
        } else if (sourceFilter === 'provider:greenhouse') {
          if (!srcLower.includes('greenhouse') && !urlLower.includes('greenhouse.io')) {
            return false;
          }
        } else if (sourceFilter === 'provider:remote_boards') {
          if (!srcLower.includes('remotive') && !srcLower.includes('himalayas')) {
            return false;
          }
        } else if (activeHubFilterObj) {
          if (!jobMatchesHub(job, activeHubFilterObj)) return false;
        }
      }
      if (activeEducationStage !== 'any' && !isJobWithinClientEducationScope(job, activeEducationStage)) {
        hiddenScope++;
        if (!showOutOfScope) return false;
      }
      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.company.toLowerCase().includes(q) ||
        job.location.toLowerCase().includes(q) ||
        (job.sourceLabel || '').toLowerCase().includes(q) ||
        job.requiredSkills.some((s) => s.toLowerCase().includes(q))
      );
    });

    const sorted =
      sortBy === 'match'
        ? [...list].sort((a, b) => b.matchScore - a.matchScore)
        : sortBy === 'company'
        ? [...list].sort((a, b) => a.company.localeCompare(b.company))
        : list;

    return { filteredJobs: sorted, hiddenByScopeCount: hiddenScope };
  }, [
    jobs,
    searchFilter,
    modeFilter,
    sourceFilter,
    activeHubFilterObj,
    activeExperienceLevels,
    activeEducationStage,
    showOutOfScope,
    statusFilter,
    sortBy,
  ]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredJobs.length && filteredJobs.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredJobs.map((j) => j.id)));
    }
  };

  const handleBulkQueue = async () => {
    if (selectedIds.size === 0) return;
    setBulkQueueing(true);
    try {
      await onQueueJobs(Array.from(selectedIds));
      setSelectedIds(new Set());
    } finally {
      setBulkQueueing(false);
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onDiscover(customQuery, { mode: economyMode ? 'free' : 'ai_search' });
  };

  const isFreeSearching = discovering && discoverMode === 'free' && !activeFetchingHubId;
  const isAiSearching = discovering && discoverMode === 'ai_search' && !activeFetchingHubId;

  const getMatchColor = (score: number) => {
    if (score >= 80) return 'text-emerald-600 dark:text-emerald-400';
    if (score >= 60) return 'text-amber-600 dark:text-amber-400';
    return 'text-rose-600 dark:text-rose-400';
  };

  const getStatusColor = (status: JobStatus) => {
    switch (status) {
      case 'applied':
      case 'offer':
        return 'text-emerald-600 dark:text-emerald-400';
      case 'packet_ready':
        return 'text-blue-600 dark:text-blue-400';
      case 'queued':
      case 'interview':
        return 'text-amber-600 dark:text-amber-400';
      case 'archived':
        return 'text-slate-400 dark:text-slate-500';
      default:
        return 'text-slate-600 dark:text-slate-300';
    }
  };

  const getWorkModeColor = (mode: WorkMode) => {
    if (mode === 'remote') return 'text-emerald-600 dark:text-emerald-400';
    if (mode === 'hybrid') return 'text-blue-600 dark:text-blue-400';
    return 'text-amber-600 dark:text-amber-400';
  };

  return (
    <div className="max-w-[1320px] mx-auto px-5 lg:px-8 py-6 space-y-6">
      {/* Compact Base Resume Prompt if user hasn't uploaded yet */}
      {!hasBaseResume && (
        <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Upload your master resume to enable AI tailoring and accurate match scores
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload a PDF or paste plain text once. DeepApply uses it as the factual ground truth for every tailored resume.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToProfile}
            className="px-3.5 py-2 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            Set up Base Resume
          </button>
        </div>
      )}

      {/* Discovery Control Strip */}
      <section className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-4 lg:p-5 space-y-4">
        <form onSubmit={handleSearchSubmit} className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder={`Search live openings (default: ${profile.targetRoles.join(', ') || 'Software Engineer'})...`}
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={discovering}
              onClick={() => onDiscover(customQuery, { mode: 'free' })}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-md disabled:opacity-60 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
                economyMode
                  ? 'bg-blue-600 text-white hover:bg-blue-500'
                  : 'border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E]'
              }`}
            >
              {isFreeSearching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{isFreeSearching ? 'Syncing Boards...' : 'Fetch Free Boards'}</span>
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  economyMode
                    ? 'text-blue-100'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                $0
              </span>
            </button>

            <button
              type="button"
              disabled={discovering}
              onClick={() => onDiscover(customQuery, { mode: 'ai_search' })}
              title="Run Gemini + Google Search grounding across the live web (~$0.035 per search)"
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-md disabled:opacity-60 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
                economyMode
                  ? 'border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-950/40'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              {isAiSearching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{isAiSearching ? 'Searching Web...' : 'AI Web Search'}</span>
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  economyMode
                    ? 'text-amber-700/80 dark:text-amber-400/80'
                    : 'text-blue-100'
                }`}
              >
                ~$0.035
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs sm:text-sm font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Import URL
            </button>
          </div>
        </form>

        {/* Active Geographic & Leniency Context Line (Zero-Pill Clean Metadata) */}
        <div className="pt-3 border-t border-slate-200 dark:border-[#1E2636] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
              <MapPin className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
              Locations:
            </span>
            <span>
              {profile.preferredLocations.length > 0
                ? profile.preferredLocations.join(', ')
                : 'Any location'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Modes: {profile.workModes.map((m) => WORK_MODE_LABELS[m]).join(' / ')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Level:{' '}
              <span className="text-slate-700 dark:text-slate-200 font-medium">
                {activeExperienceLevels.length === 0
                  ? 'All'
                  : activeExperienceLevels.map((l) => EXPERIENCE_LEVEL_LABELS[l]).join(', ')}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onGoToProfile}
              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3" />
              Edit targets
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <label htmlFor="feed-scope-select" className="text-slate-500 dark:text-slate-400">
                Scope:
              </label>
              <select
                id="feed-scope-select"
                value={activeEducationStage}
                onChange={(e) => {
                  setShowOutOfScope(false);
                  onUpdateEducationStage(e.target.value as EducationStage);
                }}
                className="px-2.5 py-1 text-xs rounded bg-slate-100 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
              >
                {EDUCATION_STAGE_ORDER.map((stage) => (
                  <option key={stage} value={stage}>
                    {EDUCATION_STAGE_SHORT[stage]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="feed-leniency-select" className="text-slate-500 dark:text-slate-400">
                Leniency:
              </label>
              <select
                id="feed-leniency-select"
                value={profile.locationLeniencyMiles}
                onChange={(e) => onUpdateLeniency(Number(e.target.value))}
                className="px-2.5 py-1 text-xs font-mono tabular-nums rounded bg-slate-100 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
              >
                {LENIENCY_OPTIONS.map((opt) => (
                  <option key={opt.miles} value={opt.miles}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Pre-Flight Account Setup Notice for Account-Gated Boards (YC Work at a Startup, Built In, etc.) */}
      {showSiteSetupTip && (
        <section className="animate-panel-reveal bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 rounded-lg px-4 py-3.5 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <UserCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Before checking for jobs or running Auto-Apply: visit job sites and create / sign into an account first
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                Boards like <span className="font-semibold">Y Combinator (Work at a Startup)</span> require an active signed-in profile to view full internships, customize filters, and submit applications without hitting a login wall.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <a
                  href={YC_WORK_AT_A_STARTUP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-500 transition-colors whitespace-nowrap"
                >
                  Open YC Work at a Startup (Internships + Custom Filters)
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href="https://builtin.com/jobs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/30 transition-colors whitespace-nowrap"
                >
                  Built In Jobs
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href="https://github.com/vanshb03/Summer2027-Internships"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/30 transition-colors whitespace-nowrap"
                >
                  Summer 2027 GitHub
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowSiteSetupTip(false);
              try {
                localStorage.setItem('deepapply_hide_site_setup_tip_v1', 'true');
              } catch {
                // ignore storage errors
              }
            }}
            aria-label="Dismiss account setup reminder"
            className="p-1 rounded text-amber-700 dark:text-amber-400 hover:bg-amber-200/60 dark:hover:bg-amber-900/40 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* Location & Internship Hubs Browser (Auto-Matched to Saved Locations, Radius & Scope) */}
      <section className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1E2636] flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#0E121B]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <Compass className="w-4 h-4 text-blue-500 shrink-0" />
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Location &amp; Internship Hubs
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              <span aria-hidden="true">·</span>{' '}
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {resolvedHubs.filter((h) => h.matched).length}
              </span>{' '}
              matched to your saved locations &amp; scope
              {profile.locationLeniencyMiles > 0 && (
                <>
                  {' '}
                  <span aria-hidden="true">·</span>{' '}
                  <span className="font-mono tabular-nums">±{profile.locationLeniencyMiles} mi</span>
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {sourceFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                Clear hub filter
              </button>
            )}
            <button
              type="button"
              onClick={() => setHubsExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap transition-colors cursor-pointer"
            >
              {hubsExpanded ? (
                <>
                  Hide Hubs <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Show Hubs ({resolvedHubs.length}) <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {hubsExpanded && (
          <div className="animate-panel-reveal p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {resolvedHubs.map((hub) => {
              const isFetchingThis = discovering && activeFetchingHubId === hub.id;
              const isSelectedFilter = sourceFilter === `hub:${hub.id}`;
              const stats = hubStats[hub.id] ?? { roles: 0, companies: 0 };

              return (
                <div
                  key={hub.id}
                  className={`rounded-md border p-3.5 flex flex-col justify-between gap-3 transition-all duration-150 hover:-translate-y-0.5 ${
                    isSelectedFilter
                      ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-500'
                      : 'bg-slate-50/50 dark:bg-[#0E121B] border-slate-200 dark:border-[#232B3B] hover:border-slate-300 dark:hover:border-[#324059]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {hub.name}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {hub.providerLabel} <span aria-hidden="true">·</span>{' '}
                          {hub.city === 'Nationwide'
                            ? hub.state
                            : `${hub.city}, ${hub.stateAbbr}`}
                          {hub.supportsRadius && (
                            <>
                              {' '}
                              <span aria-hidden="true">·</span>{' '}
                              <span className="font-mono tabular-nums">
                                {hub.effectiveRadiusMiles}mi
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setSourceFilter((prev) =>
                            prev === `hub:${hub.id}` ? 'all' : `hub:${hub.id}`
                          )
                        }
                        title="Filter catalog to saved roles from this hub"
                        className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          isSelectedFilter
                            ? 'text-blue-600 dark:text-blue-400 font-semibold underline'
                            : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                        }`}
                      >
                        {stats.roles}r · {stats.companies}c
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                      {hub.regionSummary}
                    </p>

                    {hub.matched && hub.matchReason && (
                      <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 truncate">
                        {hub.matchReason}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-200/80 dark:border-[#1E2636] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={discovering}
                      onClick={() =>
                        onDiscover(customQuery, {
                          hubId: hub.id,
                          mode: economyMode ? 'free' : 'ai_search',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isFetchingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      {isFetchingThis ? 'Fetching...' : economyMode ? 'Fetch Free' : 'Fetch Roles'}
                    </button>
                    <a
                      href={hub.resolvedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0"
                    >
                      Open Site
                      <ExternalLink className="w-3 h-3 text-slate-400" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Experience Level Multi-Select Tabs (Synced to Discovery & Catalog Filter) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Experience Level:
          </span>
          <div
            role="group"
            aria-label="Filter by experience level"
            className="inline-flex flex-wrap items-center p-0.5 gap-0.5 rounded-md bg-slate-200/70 dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B]"
          >
            <button
              type="button"
              aria-pressed={activeExperienceLevels.length === 0}
              onClick={() => handleToggleExperienceLevel('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeExperienceLevels.length === 0
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              All Levels
            </button>
            {EXPERIENCE_LEVEL_ORDER.map((level) => {
              const active = activeExperienceLevels.includes(level);
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleExperienceLevel(level)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {EXPERIENCE_LEVEL_LABELS[level]}
                </button>
              );
            })}
          </div>
        </div>

        {hiddenByScopeCount > 0 && activeEducationStage !== 'any' && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {showOutOfScope
                ? `Showing ${hiddenByScopeCount} out-of-scope ${hiddenByScopeCount === 1 ? 'role' : 'roles'}`
                : `${hiddenByScopeCount} higher-degree / out-of-scope ${hiddenByScopeCount === 1 ? 'role' : 'roles'} hidden for ${EDUCATION_STAGE_SHORT[activeEducationStage]}`}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setShowOutOfScope((prev) => !prev)}
              className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              {showOutOfScope ? 'Re-enable strict guard' : 'Show anyway'}
            </button>
          </div>
        )}
      </div>

      {/* Filter & Bulk Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Work Mode Filter */}
          <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B]">
            {(['all', 'remote', 'hybrid', 'onsite'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setModeFilter(mode)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  modeFilter === mode
                    ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {mode === 'all' ? 'All Modes' : WORK_MODE_LABELS[mode]}
              </button>
            ))}
          </div>

          {/* Status Select */}
          <select
            aria-label="Filter by stage"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | JobStatus)}
            className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="active">Active Pipeline</option>
            <option value="all">All Stages</option>
            <option value="discovered">Discovered</option>
            <option value="queued">Queued</option>
            <option value="packet_ready">Packet Ready</option>
            <option value="applied">Applied</option>
            <option value="interview">Interview</option>
            <option value="offer">Offer</option>
            <option value="archived">Archived</option>
          </select>

          {/* Source / Hub Select */}
          <select
            aria-label="Filter by source or hub"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="all">All Sources</option>
            <option value="provider:github">Summer 2027 GitHub</option>
            <option value="provider:yc">Y Combinator</option>
            <option value="provider:builtin">Built In (All Cities)</option>
            <option value="provider:greenhouse">Greenhouse</option>
            <option value="provider:remote_boards">Remotive / Himalayas</option>
            <optgroup label="Specific Hubs">
              {resolvedHubs.map((hub) => (
                <option key={hub.id} value={`hub:${hub.id}`}>
                  {hub.name}
                </option>
              ))}
            </optgroup>
          </select>

          {/* Local Table Filter */}
          <input
            type="text"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Filter catalog..."
            className="w-44 sm:w-56 px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-3">
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={handleBulkQueue}
              disabled={bulkQueueing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {bulkQueueing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ListPlus className="w-3.5 h-3.5" />
              )}
              Queue {selectedIds.size} Selected
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              setSortBy((prev) =>
                prev === 'newest' ? 'match' : prev === 'match' ? 'company' : 'newest'
              )
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 rounded-md border border-slate-200 dark:border-[#232B3B] bg-white dark:bg-[#121721] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            Sort: {sortBy === 'newest' ? 'Recent' : sortBy === 'match' ? 'Fit %' : 'Company'}
          </button>
        </div>
      </div>

      {/* Deep-ML Style High-Density Job Catalog Table */}
      <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#232B3B] bg-slate-50/70 dark:bg-[#0E121B] text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-2 w-9">
                  <input
                    type="checkbox"
                    aria-label="Select all visible jobs"
                    checked={filteredJobs.length > 0 && selectedIds.size === filteredJobs.length}
                    onChange={toggleSelectAll}
                    className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                  />
                </th>
                <th className="py-2.5 px-2 w-10 font-mono">#</th>
                <th className="py-2.5 px-3">Role &amp; Organization</th>
                <th className="py-2.5 px-3">Location &amp; Mode</th>
                <th className="py-2.5 px-3 text-right w-20">Fit</th>
                <th className="py-2.5 px-3 w-28">Stage</th>
                <th className="py-2.5 pl-3 pr-4 text-right w-48">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1C2333] text-sm">
              {discovering && (
                <>
                  {[1, 2, 3, 4].map((n) => (
                    <tr key={`skeleton-${n}`} className="animate-pulse">
                      <td className="py-3.5 pl-4 pr-2">
                        <div className="w-4 h-4 rounded bg-slate-200 dark:bg-[#1E2636]" />
                      </td>
                      <td className="py-3.5 px-2">
                        <div className="w-5 h-3.5 rounded bg-slate-200 dark:bg-[#1E2636]" />
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="w-56 h-4 rounded bg-slate-200 dark:bg-[#1E2636] mb-1.5" />
                        <div className="w-36 h-3 rounded bg-slate-100 dark:bg-[#181F2E]" />
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="w-40 h-3.5 rounded bg-slate-200 dark:bg-[#1E2636]" />
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <div className="w-10 h-4 ml-auto rounded bg-slate-200 dark:bg-[#1E2636]" />
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="w-20 h-3.5 rounded bg-slate-200 dark:bg-[#1E2636]" />
                      </td>
                      <td className="py-3.5 pl-3 pr-4 text-right">
                        <div className="w-28 h-7 ml-auto rounded bg-slate-200 dark:bg-[#1E2636]" />
                      </td>
                    </tr>
                  ))}
                </>
              )}

              {!discovering && filteredJobs.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-14 px-6 text-center">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      {jobs.length === 0
                        ? 'Your role catalog is empty.'
                        : activeHubFilterObj
                        ? `No saved roles from ${activeHubFilterObj.name} yet.`
                        : 'No roles match the current filter.'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                      {jobs.length === 0
                        ? 'Click Discover Live Jobs or Fetch Roles on any Location Hub above to pull real openings, or import any posting URL.'
                        : activeHubFilterObj
                        ? `Fetch live listings directly from ${activeHubFilterObj.name} into your catalog or open the hub directory in a new tab.`
                        : activeExperienceLevels.length > 0
                        ? `No saved roles match ${activeExperienceLevels.map((l) => EXPERIENCE_LEVEL_LABELS[l]).join(' / ')} yet. Run live discovery to pull matching openings.`
                        : 'Clear your search text or switch source, experience level, work mode, and stage filters above.'}
                    </p>
                    {(jobs.length === 0 || activeExperienceLevels.length > 0 || Boolean(activeHubFilterObj)) && (
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onDiscover(customQuery, {
                              hubId: activeHubFilterObj?.id,
                              mode: 'free',
                            })
                          }
                          className="px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                        >
                          {activeHubFilterObj
                            ? `Fetch Free from ${activeHubFilterObj.shortName} ($0)`
                            : 'Fetch Free Boards ($0)'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onDiscover(customQuery, {
                              hubId: activeHubFilterObj?.id,
                              mode: 'ai_search',
                            })
                          }
                          className="px-4 py-2 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                        >
                          Try AI Web Search (~$0.035)
                        </button>
                        {activeHubFilterObj ? (
                          <button
                            type="button"
                            onClick={() => setSourceFilter('all')}
                            className="px-4 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-colors cursor-pointer"
                          >
                            Show All Sources
                          </button>
                        ) : activeExperienceLevels.length > 0 && jobs.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleToggleExperienceLevel('all')}
                            className="px-4 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-colors cursor-pointer"
                          >
                            Show All Levels
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onOpenImport}
                            className="px-4 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-colors cursor-pointer"
                          >
                            Import Job URL
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              )}

              {filteredJobs.map((job, idx) => {
                const jobLevel = inferJobExperienceLevel(job);
                return (
                <tr
                  key={job.id}
                  className="hover:bg-slate-50 dark:hover:bg-[#171E2C] transition-colors group"
                >
                  <td className="py-3 pl-4 pr-2 align-middle">
                    <input
                      type="checkbox"
                      aria-label={`Select ${job.title}`}
                      checked={selectedIds.has(job.id)}
                      onChange={() => toggleSelect(job.id)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                    />
                  </td>
                  <td className="py-3 px-2 align-middle font-mono tabular-nums text-xs text-slate-400 dark:text-slate-500">
                    {String(idx + 1).padStart(2, '0')}
                  </td>
                  <td className="py-3 px-3 align-middle max-w-sm">
                    <button
                      type="button"
                      onClick={() => onOpenWorkbench(job.id)}
                      className="text-left block w-full group/title cursor-pointer"
                    >
                      <span className="font-medium text-slate-900 dark:text-slate-100 group-hover/title:text-blue-600 dark:group-hover/title:text-blue-400 transition-colors line-clamp-1">
                        {job.title}
                      </span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {job.company}
                        {' '}
                        <span aria-hidden="true">·</span>{' '}
                        <span
                          className={
                            jobLevel === 'internship' || jobLevel === 'entry'
                              ? 'text-blue-600 dark:text-blue-400 font-medium'
                              : ''
                          }
                        >
                          {EXPERIENCE_LEVEL_LABELS[jobLevel]}
                        </span>
                        {job.sourceLabel && (
                          <>
                            {' '}
                            <span aria-hidden="true">·</span> {job.sourceLabel}
                          </>
                        )}
                        {job.salaryRange && (
                          <>
                            {' '}
                            <span aria-hidden="true">·</span>{' '}
                            <span className="font-mono tabular-nums">{job.salaryRange}</span>
                          </>
                        )}
                        {job.postedDate && (
                          <>
                            {' '}
                            <span aria-hidden="true">·</span> {job.postedDate}
                          </>
                        )}
                      </span>
                    </button>
                  </td>
                  <td className="py-3 px-3 align-middle max-w-xs">
                    <div className="text-xs">
                      <span className={`font-medium ${getWorkModeColor(job.workMode)}`}>
                        {WORK_MODE_LABELS[job.workMode]}
                      </span>
                      <span className="text-slate-400 mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-700 dark:text-slate-200">{job.location}</span>
                    </div>
                    {job.locationMatchNote && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {job.locationMatchNote}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-3 align-middle text-right">
                    <span className={`font-mono tabular-nums text-xs font-semibold ${getMatchColor(job.matchScore)}`}>
                      {job.matchScore}%
                    </span>
                  </td>
                  <td className="py-3 px-3 align-middle">
                    <span className={`text-xs font-medium whitespace-nowrap ${getStatusColor(job.status)}`}>
                      {STATUS_LABELS[job.status]}
                    </span>
                  </td>
                  <td className="py-3 pl-3 pr-4 align-middle text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {job.status === 'discovered' && (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(job.id, 'queued')}
                          className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Queue
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(job.id)}
                        className="px-2.5 py-1 text-xs font-medium rounded bg-slate-100 dark:bg-[#1D2536] text-slate-800 dark:text-slate-100 hover:bg-blue-600 hover:text-white transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {job.hasPacket ? 'Open Packet' : 'Tailor'}
                      </button>
                      {job.applyUrl && (
                        <a
                          href={job.applyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${job.company} listing`}
                          className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1D2536] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteJob(job.id)}
                        aria-label={`Delete ${job.title}`}
                        className="p-1.5 rounded text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-[#1D2536] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Grounded Web Citations Footer (shown when Gemini Google Search returned sources) */}
        {lastSources.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-[#232B3B] bg-slate-50/60 dark:bg-[#0E121B] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {lastProvider === 'public_boards'
                ? 'Live Public Career Boards:'
                : 'Grounded Search Sources:'}
            </span>
            {lastSources.slice(0, 6).map((src, i) => (
              <a
                key={`${src.url}-${i}`}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 hover:underline truncate max-w-[220px]"
              >
                {src.title || src.url.replace(/^https?:\/\//, '')}
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
