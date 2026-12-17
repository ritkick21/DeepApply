import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FileUp,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { parseResumeApi } from '../lib/api';
import { analyzeContextualTrends } from '../lib/answerLearner';
import { sanitizeAutofillVault, serializeVaultSnapshot } from '../lib/firestoreService';
import { searchCities } from '../data/cities';
import { ALL_CATALOG_ROLES, MAX_TARGET_ROLES, ROLE_TRACKS } from '../data/roleCatalog';
import { ResumeSheet } from './ResumeSheet';
import {
  EDUCATION_STAGE_LABELS,
  EDUCATION_STAGE_ORDER,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVEL_ORDER,
  LENIENCY_OPTIONS,
  WORK_MODE_LABELS,
  type AutofillVault,
  type BaseResume,
  type EducationStage,
  type ExperienceLevel,
  type UserProfile,
  type WorkMode,
} from '../types';

type VaultSaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

interface ProfileResumeViewProps {
  profile: UserProfile;
  onSavePreferences: (prefs: {
    targetRoles: string[];
    workModes: WorkMode[];
    experienceLevels: ExperienceLevel[];
    educationStage: EducationStage;
    preferredLocations: string[];
    locationLeniencyMiles: number;
  }) => Promise<void>;
  onSaveBaseResume: (resume: BaseResume) => Promise<void>;
  onSaveAutofillVault: (
    vault: AutofillVault,
    options?: { silent?: boolean; source?: 'autosave' | 'manual' | 'sync' | 'action' }
  ) => Promise<AutofillVault>;
  onVaultDirtyChange?: (dirty: boolean) => void;
  registerVaultControls?: (
    controls: { flushSave: () => Promise<boolean>; discardChanges: () => void } | null
  ) => void;
}

const SAMPLE_RESUME_TEXT = `Alex Rivera
Senior Machine Learning & Full-Stack Engineer
San Francisco, CA | alex.rivera@example.com | github.com/alexrivera | linkedin.com/in/alexrivera

SUMMARY
Machine Learning and Full-Stack Engineer with 6+ years building low-latency inference pipelines, LLM evaluation tooling, and TypeScript/React developer platforms serving 2M+ monthly active engineers.

SKILLS
Python, PyTorch, TypeScript, React, Node.js, PostgreSQL, Docker, Kubernetes, AWS, GCP, CUDA, FastAPI, Redis, Distributed Systems, RAG, LLM Fine-Tuning

EXPERIENCE
Staff ML Systems Engineer | Vektor Labs | San Francisco, CA | 2023 - Present
- Architected multi-model inference router in Python and Rust, reducing p95 latency by 42% across 18M daily requests.
- Built internal evaluation benchmark platform in React, TypeScript, and PostgreSQL adopted by 65 researchers.
- Led quantization and batching optimizations on A100/H100 clusters, cutting GPU compute spend by $480k/year.

Senior Software Engineer | Northstar Data | Seattle, WA | 2020 - 2023
- Designed streaming feature ingestion pipelines processing 120k events/sec with Kafka and Flink.
- Shipped customer-facing workflow automation studio used by 400+ enterprise analytics teams.
- Mentored 4 engineers and established CI/CD reliability SLOs achieving 99.95% service uptime.

PROJECTS
OpenEval CLI (Python, TypeScript, Docker)
- Open-source benchmark harness for testing retrieval accuracy and hallucination rates across foundation models.

EDUCATION
B.S. Computer Science | University of Washington | 2016 - 2020 | Dean's List`;

export const ProfileResumeView: React.FC<ProfileResumeViewProps> = ({
  profile,
  onSavePreferences,
  onSaveBaseResume,
  onSaveAutofillVault,
  onVaultDirtyChange,
  registerVaultControls,
}) => {
  // Preferences state
  const [targetRoles, setTargetRoles] = useState<string[]>(profile.targetRoles);
  const [roleInput, setRoleInput] = useState('');
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);
  const [roleHighlightedIdx, setRoleHighlightedIdx] = useState(0);
  const [activeRoleTrackId, setActiveRoleTrackId] = useState<string>(ROLE_TRACKS[0].id);
  const roleBoxRef = useRef<HTMLDivElement>(null);
  const [workModes, setWorkModes] = useState<WorkMode[]>(profile.workModes);
  const [experienceLevels, setExperienceLevels] = useState<ExperienceLevel[]>(
    profile.experienceLevels ?? []
  );
  const [educationStage, setEducationStage] = useState<EducationStage>(
    profile.educationStage ?? 'bs_undergrad'
  );
  const [locations, setLocations] = useState<string[]>(profile.preferredLocations);
  const [locationInput, setLocationInput] = useState('');
  const [locationDropdownOpen, setLocationDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const locationBoxRef = useRef<HTMLDivElement>(null);
  const [leniencyMiles, setLeniencyMiles] = useState<number>(profile.locationLeniencyMiles);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Right column active tab: Master Base Resume vs Cloud Autofill Vault
  const [rightSection, setRightSection] = useState<'resume' | 'vault'>('resume');
  const [pendingSectionSwitch, setPendingSectionSwitch] = useState<'resume' | null>(null);
  const [switchingSectionSave, setSwitchingSectionSave] = useState(false);

  // Autofill Vault state with draft isolation, serialized cloud auto-save, and explicit error recovery
  const initialVault = useMemo(
    () => sanitizeAutofillVault(profile.autofillVault),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [vault, setVault] = useState<AutofillVault>(initialVault);
  const vaultRef = useRef<AutofillVault>(initialVault);
  const lastSavedVaultRef = useRef<AutofillVault>(initialVault);
  const lastSavedSnapshotRef = useRef<string>(serializeVaultSnapshot(initialVault));
  const [vaultSaveStatus, setVaultSaveStatus] = useState<VaultSaveStatus>('saved');
  const [vaultSaveError, setVaultSaveError] = useState<string | null>(null);
  const [vaultLastSavedAt, setVaultLastSavedAt] = useState<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightSaveRef = useRef(false);
  const inFlightPromiseRef = useRef<Promise<boolean> | null>(null);
  const queuedSaveRef = useRef<{
    vault: AutofillVault;
    options?: { silent?: boolean; source?: 'autosave' | 'manual' | 'sync' | 'action' };
  } | null>(null);

  // Resume state
  const [resume, setResume] = useState<BaseResume>(profile.baseResume);
  const [rawPaste, setRawPaste] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<{
    text?: string;
    pdfBase64?: string;
    fileName?: string;
  } | null>(null);
  const [savingResume, setSavingResume] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync preferences & base resume when those specific profile slices change (never clobbering Vault drafts)
  useEffect(() => {
    setTargetRoles(profile.targetRoles);
    setWorkModes(profile.workModes);
    setExperienceLevels(profile.experienceLevels ?? []);
    setEducationStage(profile.educationStage ?? 'bs_undergrad');
    setLocations(profile.preferredLocations);
    setLeniencyMiles(profile.locationLeniencyMiles);
  }, [
    profile.targetRoles,
    profile.workModes,
    profile.experienceLevels,
    profile.educationStage,
    profile.preferredLocations,
    profile.locationLeniencyMiles,
  ]);

  useEffect(() => {
    setResume(profile.baseResume);
  }, [profile.baseResume]);

  // Sync incoming cloud Vault updates (e.g. Chrome Extension learned answers) ONLY when local draft is clean
  useEffect(() => {
    const incomingSanitized = sanitizeAutofillVault(profile.autofillVault);
    const incomingSnapshot = serializeVaultSnapshot(incomingSanitized);
    const prevSavedSnapshot = lastSavedSnapshotRef.current;

    if (incomingSnapshot === prevSavedSnapshot) return;

    const localDraftMatchesPrevSaved =
      serializeVaultSnapshot(vaultRef.current) === prevSavedSnapshot;

    lastSavedVaultRef.current = incomingSanitized;
    lastSavedSnapshotRef.current = incomingSnapshot;

    if (localDraftMatchesPrevSaved && !inFlightSaveRef.current) {
      vaultRef.current = incomingSanitized;
      setVault(incomingSanitized);
      setVaultSaveStatus('saved');
      setVaultSaveError(null);
    }
  }, [profile.autofillVault]);

  const hasDraftOnlyCustomRow = vault.customAnswers.some(
    (qa) => !qa.label.trim() && qa.answer.trim().length > 0
  );
  const hasUnsavedVaultChanges =
    vaultSaveStatus === 'dirty' ||
    vaultSaveStatus === 'saving' ||
    vaultSaveStatus === 'error' ||
    hasDraftOnlyCustomRow;

  const formatSavedTime = () =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const persistVault = useCallback(
    async (
      targetVault: AutofillVault,
      options?: { silent?: boolean; source?: 'autosave' | 'manual' | 'sync' | 'action' }
    ): Promise<boolean> => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const targetSnapshot = serializeVaultSnapshot(targetVault);
      if (
        options?.source === 'autosave' &&
        targetSnapshot === lastSavedSnapshotRef.current
      ) {
        setVaultSaveStatus('saved');
        setVaultSaveError(null);
        return true;
      }

      if (inFlightSaveRef.current) {
        queuedSaveRef.current = { vault: targetVault, options };
        if (inFlightPromiseRef.current) {
          await inFlightPromiseRef.current;
        }
        return serializeVaultSnapshot(vaultRef.current) === lastSavedSnapshotRef.current;
      }

      const runSave = async (): Promise<boolean> => {
        inFlightSaveRef.current = true;
        setVaultSaveStatus('saving');
        setVaultSaveError(null);

        let succeeded = false;
        try {
          const confirmed = await onSaveAutofillVault(targetVault, options);
          const confirmedSnapshot = serializeVaultSnapshot(confirmed);
          lastSavedVaultRef.current = confirmed;
          lastSavedSnapshotRef.current = confirmedSnapshot;
          setVaultLastSavedAt(formatSavedTime());

          const latestDraftSnapshot = serializeVaultSnapshot(vaultRef.current);
          if (latestDraftSnapshot === confirmedSnapshot) {
            setVaultSaveStatus('saved');
            setVaultSaveError(null);
          } else {
            setVaultSaveStatus('dirty');
          }
          succeeded = true;
        } catch (err) {
          setVaultSaveStatus('error');
          setVaultSaveError(
            err instanceof Error
              ? err.message
              : 'Failed to save Cloud Autofill Vault. Your edits are still on screen—please retry.'
          );
          succeeded = false;
        } finally {
          inFlightSaveRef.current = false;
          inFlightPromiseRef.current = null;
        }

        const queued = queuedSaveRef.current;
        if (queued) {
          queuedSaveRef.current = null;
          return persistVault(queued.vault, queued.options);
        }

        return succeeded;
      };

      const promise = runSave();
      inFlightPromiseRef.current = promise;
      return promise;
    },
    [onSaveAutofillVault]
  );

  const scheduleVaultAutosave = useCallback(
    (nextVault: AutofillVault) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void persistVault(vaultRef.current, { silent: true, source: 'autosave' });
      }, 1200);

      const nextSnapshot = serializeVaultSnapshot(nextVault);
      if (nextSnapshot !== lastSavedSnapshotRef.current) {
        setVaultSaveStatus('dirty');
        setVaultSaveError(null);
      } else if (!inFlightSaveRef.current) {
        setVaultSaveStatus('saved');
        setVaultSaveError(null);
      }
    },
    [persistVault]
  );

  const updateVaultDebounced = useCallback(
    (updater: (prev: AutofillVault) => AutofillVault) => {
      const next = updater(vaultRef.current);
      vaultRef.current = next;
      setVault(next);
      scheduleVaultAutosave(next);
    },
    [scheduleVaultAutosave]
  );

  const updateVaultImmediate = useCallback(
    (
      updater: (prev: AutofillVault) => AutofillVault,
      source: 'sync' | 'action' = 'action'
    ) => {
      const next = updater(vaultRef.current);
      vaultRef.current = next;
      setVault(next);
      void persistVault(next, { silent: source === 'action', source });
    },
    [persistVault]
  );

  const handleDiscardVaultChanges = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    queuedSaveRef.current = null;
    const reverted = lastSavedVaultRef.current;
    vaultRef.current = reverted;
    setVault(reverted);
    setVaultSaveStatus('saved');
    setVaultSaveError(null);
  }, []);

  const flushVaultSave = useCallback(async (): Promise<boolean> => {
    return persistVault(vaultRef.current, { silent: false, source: 'manual' });
  }, [persistVault]);

  // Notify App shell of unsaved Vault changes and register imperative flush/discard hooks
  useEffect(() => {
    onVaultDirtyChange?.(hasUnsavedVaultChanges);
  }, [hasUnsavedVaultChanges, onVaultDirtyChange]);

  useEffect(() => {
    registerVaultControls?.({
      flushSave: flushVaultSave,
      discardChanges: handleDiscardVaultChanges,
    });
    return () => {
      registerVaultControls?.(null);
    };
  }, [flushVaultSave, handleDiscardVaultChanges, registerVaultControls]);

  // Cleanup debounce timer & reset parent dirty flag strictly on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      onVaultDirtyChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Native browser tab close / reload guard when Vault edits are unsaved, saving, or failed
  useEffect(() => {
    if (!hasUnsavedVaultChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedVaultChanges]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        locationBoxRef.current &&
        !locationBoxRef.current.contains(event.target as Node)
      ) {
        setLocationDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const locationSuggestions = useMemo(
    () => searchCities(locationInput, locations, 8),
    [locationInput, locations]
  );

  const trimmedLocation = locationInput.trim();
  const locationAlreadyAdded = locations.some(
    (l) => l.toLowerCase() === trimmedLocation.toLowerCase()
  );
  const exactMatchInSuggestions = locationSuggestions.some(
    (c) => c.label.toLowerCase() === trimmedLocation.toLowerCase()
  );
  const showCustomLocationOption = Boolean(
    trimmedLocation && !locationAlreadyAdded && !exactMatchInSuggestions
  );
  const totalDropdownItems =
    locationSuggestions.length + (showCustomLocationOption ? 1 : 0);

  // Role autocomplete filtering & outside-click close
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (roleBoxRef.current && !roleBoxRef.current.contains(e.target as Node)) {
        setRoleDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const roleSuggestions = useMemo(() => {
    const q = roleInput.trim().toLowerCase();
    const existingLower = new Set(targetRoles.map((r) => r.toLowerCase()));
    const available = ALL_CATALOG_ROLES.filter((r) => !existingLower.has(r.title.toLowerCase()));
    if (!q) {
      return available.slice(0, 10);
    }
    const startsWith: typeof available = [];
    const contains: typeof available = [];
    for (const item of available) {
      const lower = item.title.toLowerCase();
      const trackLower = item.trackLabel.toLowerCase();
      if (lower.startsWith(q)) startsWith.push(item);
      else if (lower.includes(q) || trackLower.includes(q)) contains.push(item);
    }
    return [...startsWith, ...contains].slice(0, 12);
  }, [roleInput, targetRoles]);

  const trimmedRole = roleInput.trim();
  const roleAlreadyAdded = targetRoles.some(
    (r) => r.toLowerCase() === trimmedRole.toLowerCase()
  );
  const exactRoleInSuggestions = roleSuggestions.some(
    (s) => s.title.toLowerCase() === trimmedRole.toLowerCase()
  );
  const showCustomRoleOption = Boolean(
    trimmedRole && !roleAlreadyAdded && !exactRoleInSuggestions
  );
  const totalRoleDropdownItems = roleSuggestions.length + (showCustomRoleOption ? 1 : 0);

  const activeRoleTrack = useMemo(
    () => ROLE_TRACKS.find((t) => t.id === activeRoleTrackId) ?? ROLE_TRACKS[0],
    [activeRoleTrackId]
  );

  const addRole = (explicitValue?: string) => {
    const val = (explicitValue ?? roleInput).trim();
    if (
      !val ||
      targetRoles.some((r) => r.toLowerCase() === val.toLowerCase()) ||
      targetRoles.length >= MAX_TARGET_ROLES
    ) {
      return;
    }
    setTargetRoles((prev) => [...prev, val]);
    setRoleInput('');
    setRoleHighlightedIdx(0);
    setRoleDropdownOpen(false);
  };

  const toggleCatalogRole = (roleTitle: string) => {
    const exists = targetRoles.some((r) => r.toLowerCase() === roleTitle.toLowerCase());
    if (exists) {
      setTargetRoles((prev) => prev.filter((r) => r.toLowerCase() !== roleTitle.toLowerCase()));
      return;
    }
    if (targetRoles.length >= MAX_TARGET_ROLES) return;
    setTargetRoles((prev) => [...prev, roleTitle]);
  };

  const addTrackStarterRoles = (starterRoles: string[]) => {
    setTargetRoles((prev) => {
      const existingLower = new Set(prev.map((r) => r.toLowerCase()));
      const next = [...prev];
      for (const r of starterRoles) {
        if (next.length >= MAX_TARGET_ROLES) break;
        if (!existingLower.has(r.toLowerCase())) {
          existingLower.add(r.toLowerCase());
          next.push(r);
        }
      }
      return next;
    });
  };

  const addLocation = (explicitValue?: string) => {
    const val = (explicitValue ?? locationInput).trim();
    if (
      !val ||
      locations.some((l) => l.toLowerCase() === val.toLowerCase()) ||
      locations.length >= 15
    ) {
      return;
    }
    setLocations([...locations, val]);
    setLocationInput('');
    setHighlightedIdx(0);
    setLocationDropdownOpen(false);
  };

  const toggleWorkMode = (mode: WorkMode) => {
    setWorkModes((prev) => {
      if (prev.includes(mode)) {
        if (prev.length === 1) return prev; // Keep at least one mode
        return prev.filter((m) => m !== mode);
      }
      return [...prev, mode];
    });
  };

  const toggleExperienceLevel = (level: ExperienceLevel | 'all') => {
    if (level === 'all') {
      setExperienceLevels([]);
      return;
    }
    setExperienceLevels((prev) =>
      prev.includes(level) ? prev.filter((item) => item !== level) : [...prev, level]
    );
  };

  const handleSavePrefsClick = async () => {
    setSavingPrefs(true);
    try {
      await onSavePreferences({
        targetRoles,
        workModes,
        experienceLevels,
        educationStage,
        preferredLocations: locations,
        locationLeniencyMiles: leniencyMiles,
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSaveVaultClick = async () => {
    await persistVault(vaultRef.current, { silent: false, source: 'manual' });
  };

  const handleSyncVaultFromResume = () => {
    const parts = (resume.fullName || '').trim().split(/\s+/);
    const edu = resume.education?.[0];
    const [cityPart = '', statePart = ''] = (resume.location || '').split(',').map((s) => s.trim());

    updateVaultImmediate((prev) => {
      const firstName = parts[0] || prev.firstName;
      const lastName = parts.slice(1).join(' ') || prev.lastName;
      const linkedin =
        (resume.links || []).find((l) => l.toLowerCase().includes('linkedin')) || prev.linkedinUrl;
      const github =
        (resume.links || []).find((l) => l.toLowerCase().includes('github')) || prev.githubUrl;
      const portfolio =
        (resume.links || []).find(
          (l) => !l.toLowerCase().includes('linkedin') && !l.toLowerCase().includes('github')
        ) || prev.portfolioUrl;

      return {
        ...prev,
        firstName,
        lastName,
        email: resume.email || prev.email,
        phone: resume.phone || prev.phone,
        city: cityPart || prev.city,
        state: statePart || prev.state,
        linkedinUrl: linkedin,
        githubUrl: github,
        portfolioUrl: portfolio,
        school: edu?.school || prev.school,
        degree: edu?.degree || prev.degree,
        graduationDate: edu?.dates || prev.graduationDate,
      };
    }, 'sync');
  };

  const handleRequestRightSection = (target: 'resume' | 'vault') => {
    if (target === rightSection) return;
    if (rightSection === 'vault' && target === 'resume' && hasUnsavedVaultChanges) {
      setPendingSectionSwitch('resume');
      return;
    }
    setRightSection(target);
  };

  const handleConfirmSwitchSave = async () => {
    setSwitchingSectionSave(true);
    try {
      const ok = await persistVault(vaultRef.current, { silent: false, source: 'manual' });
      if (ok && pendingSectionSwitch) {
        setRightSection(pendingSectionSwitch);
      }
      setPendingSectionSwitch(null);
    } finally {
      setSwitchingSectionSave(false);
    }
  };

  const handleConfirmSwitchDiscard = () => {
    handleDiscardVaultChanges();
    if (pendingSectionSwitch) {
      setRightSection(pendingSectionSwitch);
    }
    setPendingSectionSwitch(null);
  };

  const runParsePayload = async (payload: {
    text?: string;
    pdfBase64?: string;
    fileName?: string;
  }) => {
    setLastPayload(payload);
    setParsing(true);
    setParseError(null);
    setParseNotice(null);
    try {
      const result = await parseResumeApi(payload);
      setResume(result.resume);
      await onSaveBaseResume(result.resume);
      if (result.notice) {
        setParseNotice(result.notice);
      }
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse resume.');
    } finally {
      setParsing(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    setParseNotice(null);

    if (file.size > 8 * 1024 * 1024) {
      setParseError('File must be under 8 MB.');
      return;
    }

    try {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const str = String(reader.result || '');
            const idx = str.indexOf(',');
            resolve(idx >= 0 ? str.slice(idx + 1) : str);
          };
          reader.onerror = () => reject(new Error('Could not read PDF file.'));
          reader.readAsDataURL(file);
        });
        await runParsePayload({ pdfBase64: base64, fileName: file.name });
      } else {
        const text = await file.text();
        setRawPaste(text);
        await runParsePayload({ text, fileName: file.name });
      }
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Could not read resume file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleParseText = async (sourceText?: string) => {
    const content = (sourceText ?? rawPaste).trim();
    if (!content) {
      setParseError('Paste your resume text or upload a PDF first.');
      return;
    }
    await runParsePayload({ text: content });
  };

  const handleSaveResumeClick = async () => {
    setSavingResume(true);
    try {
      await onSaveBaseResume(resume);
    } finally {
      setSavingResume(false);
    }
  };

  return (
    <div className="max-w-[1320px] mx-auto px-5 lg:px-8 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* LEFT COLUMN: Search & Flexible Location Leniency Settings */}
      <section className="lg:col-span-5 bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-5 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E2636] pb-3.5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Search &amp; Location Targets
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Controls automated job discovery and geographic leniency matching.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSavePrefsClick}
            disabled={savingPrefs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {savingPrefs ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save
          </button>
        </div>

        {/* Target Roles — Searchable Autocomplete + Categorized Role Tracks */}
        <div className="space-y-3" ref={roleBoxRef}>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="target-role-search"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Target Role Titles
            </label>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {targetRoles.length} / {MAX_TARGET_ROLES} selected
            </span>
          </div>

          <div className="relative">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="target-role-search"
                  type="text"
                  value={roleInput}
                  onFocus={() => setRoleDropdownOpen(true)}
                  onChange={(e) => {
                    setRoleInput(e.target.value);
                    setRoleDropdownOpen(true);
                    setRoleHighlightedIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setRoleDropdownOpen(true);
                      if (totalRoleDropdownItems > 0) {
                        setRoleHighlightedIdx((prev) => (prev + 1) % totalRoleDropdownItems);
                      }
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (totalRoleDropdownItems > 0) {
                        setRoleHighlightedIdx(
                          (prev) => (prev - 1 + totalRoleDropdownItems) % totalRoleDropdownItems
                        );
                      }
                    } else if (e.key === 'Escape') {
                      setRoleDropdownOpen(false);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (roleDropdownOpen && roleHighlightedIdx < roleSuggestions.length) {
                        const picked = roleSuggestions[roleHighlightedIdx];
                        if (picked) {
                          addRole(picked.title);
                          return;
                        }
                      }
                      addRole();
                    }
                  }}
                  placeholder="Search 120+ roles (e.g. DevOps Manager, SRE, Platform, AI Engineer) or type custom..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="button"
                onClick={() => addRole()}
                disabled={!trimmedRole || targetRoles.length >= MAX_TARGET_ROLES}
                title="Add role title"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>

            {roleDropdownOpen && totalRoleDropdownItems > 0 && (
              <div
                role="listbox"
                className="animate-panel-reveal absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-md bg-white dark:bg-[#151B27] border border-slate-200 dark:border-[#2A3447] shadow-lg divide-y divide-slate-100 dark:divide-[#1E2636]"
              >
                {roleSuggestions.map((item, idx) => {
                  const active = idx === roleHighlightedIdx;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setRoleHighlightedIdx(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        addRole(item.title);
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-600/20 text-blue-700 dark:text-blue-200'
                          : 'text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1B2333]'
                      }`}
                    >
                      <span className="font-medium truncate">{item.title}</span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
                        {item.trackLabel}
                      </span>
                    </button>
                  );
                })}
                {showCustomRoleOption && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={roleHighlightedIdx === roleSuggestions.length}
                    onMouseEnter={() => setRoleHighlightedIdx(roleSuggestions.length)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addRole(trimmedRole);
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      roleHighlightedIdx === roleSuggestions.length
                        ? 'bg-blue-50 dark:bg-blue-600/20 text-blue-700 dark:text-blue-200'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1B2333]'
                    }`}
                  >
                    <span>
                      Add custom title: <strong className="font-semibold">&ldquo;{trimmedRole}&rdquo;</strong>
                    </span>
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Categorized Career Track Browser */}
          <div className="rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50/70 dark:bg-[#0B0E14] p-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {ROLE_TRACKS.map((track) => {
                  const isActive = track.id === activeRoleTrack.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => setActiveRoleTrackId(track.id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white'
                          : 'bg-white dark:bg-[#121721] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-[#232B3B] hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {track.shortLabel}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={targetRoles.length >= MAX_TARGET_ROLES}
                onClick={() => addTrackStarterRoles(activeRoleTrack.starterRoles)}
                className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                + Add {activeRoleTrack.shortLabel} starter pack
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
              {activeRoleTrack.roles.map((roleTitle) => {
                const selected = targetRoles.some(
                  (r) => r.toLowerCase() === roleTitle.toLowerCase()
                );
                const disabled = !selected && targetRoles.length >= MAX_TARGET_ROLES;
                return (
                  <button
                    key={roleTitle}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleCatalogRole(roleTitle)}
                    className={`px-2.5 py-1.5 text-left text-[11px] rounded border flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 ${
                      selected
                        ? 'bg-blue-600/12 border-blue-500/70 text-blue-700 dark:text-blue-300 font-medium'
                        : 'bg-white dark:bg-[#121721] border-slate-200 dark:border-[#1E2636] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-[#2E3A50]'
                    }`}
                  >
                    <span className="truncate">{roleTitle}</span>
                    {selected ? (
                      <Check className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                    ) : (
                      <Plus className="w-3 h-3 text-slate-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Saved Target Roles List */}
          <div className="divide-y divide-slate-100 dark:divide-[#1C2333] border border-slate-200 dark:border-[#1E2636] rounded-md max-h-48 overflow-y-auto">
            {targetRoles.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-500">
                No target roles added yet. Search above or pick from any career track.
              </p>
            ) : (
              targetRoles.map((role) => (
                <div
                  key={role}
                  className="px-3 py-1.5 flex items-center justify-between text-xs text-slate-800 dark:text-slate-200"
                >
                  <span>{role}</span>
                  <button
                    type="button"
                    onClick={() => setTargetRoles(targetRoles.filter((r) => r !== role))}
                    aria-label={`Remove ${role}`}
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Work Modes */}
        <div className="space-y-2.5">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Work Arrangements
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(['remote', 'hybrid', 'onsite'] as const).map((mode) => {
              const active = workModes.includes(mode);
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => toggleWorkMode(mode)}
                  className={`py-2 px-3 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600/12 border-blue-500 text-blue-600 dark:text-blue-400'
                      : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-[#232B3B] text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {WORK_MODE_LABELS[mode]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Experience Levels */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Experience Levels
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {experienceLevels.length === 0
                ? 'All levels'
                : `${experienceLevels.length} selected`}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              aria-pressed={experienceLevels.length === 0}
              onClick={() => toggleExperienceLevel('all')}
              className={`py-2 px-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                experienceLevels.length === 0
                  ? 'bg-blue-600/12 border-blue-500 text-blue-600 dark:text-blue-400'
                  : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-[#232B3B] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              All Levels
            </button>
            {EXPERIENCE_LEVEL_ORDER.map((level) => {
              const active = experienceLevels.includes(level);
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleExperienceLevel(level)}
                  className={`py-2 px-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-blue-600/12 border-blue-500 text-blue-600 dark:text-blue-400'
                      : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-[#232B3B] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {EXPERIENCE_LEVEL_LABELS[level]}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Select one or more levels (e.g. Internship + New Grad) to scope live discovery and Job Feed results.
          </p>
        </div>

        {/* Education & Background Scope Guard */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
          <div className="flex items-center justify-between">
            <label
              htmlFor="education-scope-select"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Education &amp; Background Scope
            </label>
            <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
              Strict filter
            </span>
          </div>
          <select
            id="education-scope-select"
            value={educationStage}
            onChange={(e) => setEducationStage(e.target.value as EducationStage)}
            className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
          >
            {EDUCATION_STAGE_ORDER.map((stage) => (
              <option key={stage} value={stage}>
                {EDUCATION_STAGE_LABELS[stage]}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Automatically excludes postings outside your degree scope (for example, hiding Master&apos;s-only, PhD-only, High School, and senior roles when pursuing a BS undergrad).
          </p>
        </div>

        {/* Preferred In-Person Cities with Typeahead Autocomplete */}
        <div className="space-y-2.5" ref={locationBoxRef}>
          <label
            htmlFor="preferred-location-input"
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            <MapPin className="w-3.5 h-3.5 text-blue-500" />
            Desired In-Person / Hybrid Locations
          </label>
          <div className="relative">
            <div className="flex gap-2">
              <input
                id="preferred-location-input"
                type="text"
                role="combobox"
                aria-expanded={locationDropdownOpen && totalDropdownItems > 0}
                aria-autocomplete="list"
                aria-controls="location-suggestions-listbox"
                autoComplete="off"
                value={locationInput}
                onFocus={() => {
                  setLocationDropdownOpen(true);
                  setHighlightedIdx(0);
                }}
                onChange={(e) => {
                  setLocationInput(e.target.value);
                  setLocationDropdownOpen(true);
                  setHighlightedIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!locationDropdownOpen) {
                      setLocationDropdownOpen(true);
                      setHighlightedIdx(0);
                    } else if (totalDropdownItems > 0) {
                      setHighlightedIdx((prev) => (prev + 1) % totalDropdownItems);
                    }
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (!locationDropdownOpen) {
                      setLocationDropdownOpen(true);
                      setHighlightedIdx(Math.max(0, totalDropdownItems - 1));
                    } else if (totalDropdownItems > 0) {
                      setHighlightedIdx(
                        (prev) => (prev - 1 + totalDropdownItems) % totalDropdownItems
                      );
                    }
                  } else if (e.key === 'Escape') {
                    setLocationDropdownOpen(false);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (
                      locationDropdownOpen &&
                      highlightedIdx >= 0 &&
                      highlightedIdx < locationSuggestions.length
                    ) {
                      addLocation(locationSuggestions[highlightedIdx].label);
                    } else if (trimmedLocation) {
                      addLocation(trimmedLocation);
                    }
                  }
                }}
                placeholder="Type a city (e.g. SF, Seattle, Austin, London)..."
                className="flex-1 px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => addLocation()}
                aria-label="Add location"
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {locationDropdownOpen && totalDropdownItems > 0 && (
              <div
                id="location-suggestions-listbox"
                role="listbox"
                className="absolute left-0 right-0 top-full mt-1 z-30 rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#2A3447] shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1C2333]"
              >
                {locationSuggestions.map((city, idx) => {
                  const isHighlighted = idx === highlightedIdx;
                  return (
                    <button
                      key={city.label}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        addLocation(city.label);
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                        isHighlighted
                          ? 'bg-blue-600/10 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                          : 'text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171E2C]'
                      }`}
                    >
                      <span className="font-medium truncate">{city.label}</span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                        {city.region}
                      </span>
                    </button>
                  );
                })}
                {showCustomLocationOption && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={highlightedIdx === locationSuggestions.length}
                    onMouseEnter={() => setHighlightedIdx(locationSuggestions.length)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addLocation(trimmedLocation);
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      highlightedIdx === locationSuggestions.length
                        ? 'bg-blue-600/10 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#171E2C]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium truncate">
                      <Plus className="w-3 h-3 shrink-0" />
                      Add &ldquo;{trimmedLocation}&rdquo;
                    </span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                      Custom
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#1C2333] border border-slate-200 dark:border-[#1E2636] rounded-md">
            {locations.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-500">Remote-only or any location.</p>
            ) : (
              locations.map((loc) => (
                <div
                  key={loc}
                  className="px-3 py-2 flex items-center justify-between text-xs text-slate-800 dark:text-slate-200"
                >
                  <span>{loc}</span>
                  <button
                    type="button"
                    onClick={() => setLocations(locations.filter((l) => l !== loc))}
                    aria-label={`Remove ${loc}`}
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Location Leniency Radius */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
          <div className="flex items-center justify-between">
            <label htmlFor="profile-leniency" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              In-Person Location Leniency
            </label>
            <span className="font-mono tabular-nums text-xs text-blue-600 dark:text-blue-400">
              {leniencyMiles === 0 ? 'Exact only' : `±${leniencyMiles} miles`}
            </span>
          </div>
          <select
            id="profile-leniency"
            value={leniencyMiles}
            onChange={(e) => setLeniencyMiles(Number(e.target.value))}
            className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
          >
            {LENIENCY_OPTIONS.map((opt) => (
              <option key={opt.miles} value={opt.miles}>
                {opt.label}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            When set above 0, live discovery also surfaces neighboring cities and satellite offices within this radius (for example, Mountain View or Oakland when targeting San Francisco).
          </p>
        </div>
      </section>

      {/* RIGHT COLUMN: Master Base Resume (Jake's Template) & Cloud Autofill Vault */}
      <section className="lg:col-span-7 bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-5 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#1E2636] pb-3.5">
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-200/70 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B]">
            <button
              type="button"
              onClick={() => handleRequestRightSection('resume')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightSection === 'resume'
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Master Base Resume
            </button>
            <button
              type="button"
              onClick={() => handleRequestRightSection('vault')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightSection === 'vault'
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Cloud Autofill Vault
            </button>
          </div>

          {rightSection === 'resume' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPreview((p) => !p)}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {showPreview ? 'Edit Fields' : "Preview Jake's Sheet"}
              </button>
              <button
                type="button"
                onClick={handleSaveResumeClick}
                disabled={savingResume}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {savingResume ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Save Resume
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSyncVaultFromResume}
                disabled={vaultSaveStatus === 'saving'}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sync from Resume
              </button>
              <button
                type="button"
                onClick={handleSaveVaultClick}
                disabled={vaultSaveStatus === 'saving'}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md text-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  vaultSaveStatus === 'error'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {vaultSaveStatus === 'saving' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : vaultSaveStatus === 'error' ? (
                  <RefreshCw className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                {vaultSaveStatus === 'saving'
                  ? 'Saving...'
                  : vaultSaveStatus === 'error'
                  ? 'Retry Save'
                  : 'Save Now'}
              </button>
            </div>
          )}
        </div>

        {rightSection === 'vault' ? (
          <div className="space-y-5">
            {/* Inline Error Banner with One-Click Retry */}
            {vaultSaveError && (
              <div
                role="alert"
                className="p-3.5 rounded-md border border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                      Could not save Cloud Autofill Vault
                    </p>
                    <p className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                      {vaultSaveError}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSaveVaultClick}
                  disabled={vaultSaveStatus === 'saving'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Save
                </button>
              </div>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Store recurring portal answers once. Changes auto-save to Cloud Firestore and sync to your Chrome Extension for Greenhouse, Lever, Ashby, and Workday forms.
            </p>

            {/* Contact & Profiles */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Identity &amp; Profiles
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'firstName', label: 'First Name', placeholder: 'Alex' },
                  { key: 'lastName', label: 'Last Name', placeholder: 'Rivera' },
                  { key: 'email', label: 'Email', placeholder: 'alex@university.edu' },
                  { key: 'phone', label: 'Phone', placeholder: '(555) 123-4567' },
                  {
                    key: 'address',
                    label: 'Street Address',
                    placeholder: '123 Market St, Apt 4B (optional)',
                    fullWidth: true,
                  },
                  { key: 'city', label: 'City', placeholder: 'San Francisco' },
                  { key: 'state', label: 'State / Province', placeholder: 'CA' },
                  { key: 'zip', label: 'ZIP / Postal Code', placeholder: '94107' },
                  {
                    key: 'country',
                    label: 'Country',
                    placeholder: 'United States (leave blank to clear)',
                  },
                  { key: 'linkedinUrl', label: 'LinkedIn URL', placeholder: 'https://linkedin.com/in/...' },
                  { key: 'githubUrl', label: 'GitHub URL', placeholder: 'https://github.com/...' },
                  {
                    key: 'portfolioUrl',
                    label: 'Portfolio / Website',
                    placeholder: 'https://...',
                    fullWidth: true,
                  },
                ].map((field) => (
                  <div
                    key={field.key}
                    className={`space-y-1 ${field.fullWidth ? 'sm:col-span-2' : ''}`}
                  >
                    <label
                      htmlFor={`vault-${field.key}`}
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      {field.label}
                    </label>
                    <input
                      id={`vault-${field.key}`}
                      type="text"
                      value={String(vault[field.key as keyof AutofillVault] ?? '')}
                      onChange={(e) =>
                        updateVaultDebounced((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={field.placeholder}
                      className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Academic Background */}
            <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Academic Background
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'school', label: 'University / School', placeholder: 'University of Washington' },
                  { key: 'degree', label: 'Degree', placeholder: 'Bachelor of Science' },
                  { key: 'major', label: 'Major', placeholder: 'Computer Science' },
                  { key: 'graduationDate', label: 'Expected Graduation', placeholder: 'May 2027' },
                  { key: 'gpa', label: 'GPA', placeholder: '3.85' },
                  { key: 'startDate', label: 'Earliest Start Date', placeholder: 'Summer 2027' },
                ].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label
                      htmlFor={`vault-${field.key}`}
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      {field.label}
                    </label>
                    <input
                      id={`vault-${field.key}`}
                      type="text"
                      value={String(vault[field.key as keyof AutofillVault] ?? '')}
                      onChange={(e) =>
                        updateVaultDebounced((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={field.placeholder}
                      className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Work Authorization & Logistics */}
            <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Work Authorization &amp; Logistics
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="flex items-center gap-2 p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vault.workAuthorized}
                    onChange={(e) =>
                      updateVaultImmediate((prev) => ({
                        ...prev,
                        workAuthorized: e.target.checked,
                      }))
                    }
                    className="rounded text-blue-600"
                  />
                  <span className="text-slate-700 dark:text-slate-200">Authorized to work</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vault.requiresSponsorship}
                    onChange={(e) =>
                      updateVaultImmediate((prev) => ({
                        ...prev,
                        requiresSponsorship: e.target.checked,
                      }))
                    }
                    className="rounded text-blue-600"
                  />
                  <span className="text-slate-700 dark:text-slate-200">Needs visa sponsorship</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vault.willingToRelocate}
                    onChange={(e) =>
                      updateVaultImmediate((prev) => ({
                        ...prev,
                        willingToRelocate: e.target.checked,
                      }))
                    }
                    className="rounded text-blue-600"
                  />
                  <span className="text-slate-700 dark:text-slate-200">Willing to relocate</span>
                </label>
              </div>
            </div>

            {/* Voluntary EEO Disclosures */}
            <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Voluntary EEO Disclosures (Optional)
                </h3>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Clear any field to leave blank
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'eeoGender', label: 'Gender', placeholder: 'Decline to answer' },
                  { key: 'eeoEthnicity', label: 'Race / Ethnicity', placeholder: 'Decline to answer' },
                  { key: 'eeoVeteran', label: 'Veteran Status', placeholder: 'Decline to answer' },
                  { key: 'eeoDisability', label: 'Disability Status', placeholder: 'Decline to answer' },
                ].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label
                      htmlFor={`vault-${field.key}`}
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      {field.label}
                    </label>
                    <input
                      id={`vault-${field.key}`}
                      type="text"
                      value={String(vault[field.key as keyof AutofillVault] ?? '')}
                      onChange={(e) =>
                        updateVaultDebounced((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={field.placeholder}
                      className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Reusable Custom Q&A Memory Bank */}
            <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Saved Recurring Question Memory{' '}
                  <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 font-normal">
                    ({vault.customAnswers.length})
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const next = {
                      ...vaultRef.current,
                      customAnswers: [...vaultRef.current.customAnswers, { label: '', answer: '' }],
                    };
                    vaultRef.current = next;
                    setVault(next);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Question
                </button>
              </div>
              {vault.customAnswers.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No recurring questions saved yet. Click Add Question to store reusable answers for portals.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {vault.customAnswers.map((qa, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Question keyword (e.g. How did you hear about us?)"
                          value={qa.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateVaultDebounced((prev) => {
                              const next = [...prev.customAnswers];
                              next[idx] = { ...next[idx], label: val };
                              return { ...prev, customAnswers: next };
                            });
                          }}
                          className="flex-1 px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateVaultImmediate((prev) => ({
                              ...prev,
                              customAnswers: prev.customAnswers.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label="Remove saved answer"
                          className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder="Stored answer..."
                        value={qa.answer}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateVaultDebounced((prev) => {
                            const next = [...prev.customAnswers];
                            next[idx] = { ...next[idx], answer: val };
                            return { ...prev, customAnswers: next };
                          });
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                      />
                      {!qa.label.trim() && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          Enter a question keyword to save this row to the cloud.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Contextual Answer Trends (Cross-Company Adaptive Memory) */}
            <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Contextual Answer Trends{' '}
                    <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 font-normal">
                      ({(vault.contextualAnswers || []).length})
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Logged automatically with company, location, and work mode whenever you answer or edit portal questions. When answers differ across roles, the AI agent reasons from exact question wording and job context.
                  </p>
                </div>
              </div>

              {(() => {
                const entries = vault.contextualAnswers || [];
                const trends = analyzeContextualTrends(entries);
                const varyingCategories = new Set(
                  trends.filter((t) => t.hasVariation).map((t) => t.category)
                );

                if (entries.length === 0) {
                  return (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                      No contextual answers logged yet. Fill or edit any application form with Agent v3.3 to start building adaptive cross-company memory.
                    </p>
                  );
                }

                return (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {entries
                      .slice()
                      .reverse()
                      .map((entry, revIdx) => {
                        const actualIdx = entries.length - 1 - revIdx;
                        const hasVar = varyingCategories.has(entry.category);
                        return (
                          <div
                            key={`${entry.question}-${entry.company}-${entry.timestamp}-${actualIdx}`}
                            className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] flex items-start justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 space-y-1">
                              <p className="font-medium text-slate-800 dark:text-slate-100 leading-snug">
                                {entry.question}
                              </p>
                              <p className="font-mono text-emerald-700 dark:text-emerald-400">
                                {entry.answer}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="capitalize">{entry.category.replace('_', ' ')}</span>
                                {entry.company ? ` · ${entry.company}` : ''}
                                {entry.jobLocation ? ` · ${entry.jobLocation}` : ''}
                                {entry.workMode ? ` · ${entry.workMode}` : ''}
                                {hasVar ? ' · Adaptive variation tracked' : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                updateVaultImmediate((prev) => ({
                                  ...prev,
                                  contextualAnswers: (prev.contextualAnswers || []).filter(
                                    (_, i) => i !== actualIdx
                                  ),
                                }))
                              }
                              aria-label="Remove contextual entry"
                              className="p-1 text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                  </div>
                );
              })()}
            </div>

            {/* Compact Sticky Save Status Bar */}
            <div
              role="status"
              aria-live="polite"
              className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-6 px-5 py-2.5 border-t border-slate-200 dark:border-[#232B3B] bg-white/95 dark:bg-[#121721]/95 backdrop-blur-sm rounded-b-lg flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 min-w-0 text-xs">
                {vaultSaveStatus === 'saving' && (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="text-slate-700 dark:text-slate-200 truncate">
                      Saving to cloud…
                    </span>
                  </>
                )}
                {vaultSaveStatus === 'error' && (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span className="text-rose-600 dark:text-rose-400 font-medium truncate">
                      Save failed · Changes kept locally
                    </span>
                  </>
                )}
                {vaultSaveStatus === 'dirty' && (
                  <>
                    <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="text-amber-700 dark:text-amber-300 truncate">
                      Unsaved edits · Auto-saving shortly
                    </span>
                  </>
                )}
                {vaultSaveStatus === 'saved' && (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-slate-600 dark:text-slate-300 truncate">
                      All changes saved
                      {vaultLastSavedAt ? (
                        <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          {' '}
                          · {vaultLastSavedAt}
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500"> · Cloud synced</span>
                      )}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {(vaultSaveStatus === 'dirty' || vaultSaveStatus === 'error') && (
                  <button
                    type="button"
                    onClick={handleDiscardVaultChanges}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Discard
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveVaultClick}
                  disabled={vaultSaveStatus === 'saving'}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                    vaultSaveStatus === 'error'
                      ? 'bg-rose-600 text-white hover:bg-rose-500'
                      : vaultSaveStatus === 'dirty'
                      ? 'bg-blue-600 text-white hover:bg-blue-500'
                      : 'border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E]'
                  }`}
                >
                  {vaultSaveStatus === 'saving' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : vaultSaveStatus === 'error' ? (
                    <RefreshCw className="w-3.5 h-3.5" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {vaultSaveStatus === 'saving'
                    ? 'Saving…'
                    : vaultSaveStatus === 'error'
                    ? 'Retry Save'
                    : 'Save Now'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>

        {/* Upload / Paste Ingestion Bar */}
        <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt,.md,application/pdf,text/plain"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={parsing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
              >
                {parsing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileUp className="w-3.5 h-3.5" />
                )}
                {parsing ? 'Parsing Document...' : 'Upload PDF / TXT'}
              </button>
              <button
                type="button"
                disabled={parsing}
                onClick={() => {
                  setRawPaste(SAMPLE_RESUME_TEXT);
                  handleParseText(SAMPLE_RESUME_TEXT);
                }}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Load sample resume
              </button>
            </div>
            <span className="text-[11px] text-slate-400 font-mono">PDF · TXT · MD</span>
          </div>

          <div className="space-y-2">
            <textarea
              rows={4}
              value={rawPaste}
              onChange={(e) => setRawPaste(e.target.value)}
              placeholder="Or paste your full plain-text resume here and click Parse with AI..."
              className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {parseError ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-rose-500">
                  <span>{parseError}</span>
                  {lastPayload && (
                    <button
                      type="button"
                      disabled={parsing}
                      onClick={() => runParsePayload(lastPayload)}
                      className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              ) : parseNotice ? (
                <span className="text-xs text-amber-600 dark:text-amber-400">{parseNotice}</span>
              ) : (
                <span className="text-[11px] text-slate-500">
                  Parsed via Gemini Flash Lite with automatic fallback and local TXT/MD backup.
                </span>
              )}
              <button
                type="button"
                disabled={parsing || !rawPaste.trim()}
                onClick={() => handleParseText()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                Parse Pasted Text
              </button>
            </div>
          </div>
        </div>

        {showPreview ? (
          <ResumeSheet resume={resume} />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Full Name
                </label>
                <input
                  type="text"
                  value={resume.fullName}
                  onChange={(e) => setResume({ ...resume, fullName: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Headline
                </label>
                <input
                  type="text"
                  value={resume.headline}
                  onChange={(e) => setResume({ ...resume, headline: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Email
                </label>
                <input
                  type="email"
                  value={resume.email}
                  onChange={(e) => setResume({ ...resume, email: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Location
                </label>
                <input
                  type="text"
                  value={resume.location}
                  onChange={(e) => setResume({ ...resume, location: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Summary
              </label>
              <textarea
                rows={3}
                value={resume.summary}
                onChange={(e) => setResume({ ...resume, summary: e.target.value })}
                className="w-full px-3 py-2 text-xs leading-relaxed rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Skills (comma-separated)
              </label>
              <textarea
                rows={2}
                value={resume.skills.join(', ')}
                onChange={(e) =>
                  setResume({
                    ...resume,
                    skills: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Experience Blocks */}
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Experience ({resume.experience.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setResume({
                      ...resume,
                      experience: [
                        ...resume.experience,
                        { company: '', role: '', location: '', dates: '', bullets: [''] },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Role
                </button>
              </div>

              {resume.experience.map((exp, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                      <input
                        type="text"
                        placeholder="Role Title"
                        value={exp.role}
                        onChange={(e) => {
                          const next = [...resume.experience];
                          next[idx] = { ...next[idx], role: e.target.value };
                          setResume({ ...resume, experience: next });
                        }}
                        className="px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        placeholder="Company"
                        value={exp.company}
                        onChange={(e) => {
                          const next = [...resume.experience];
                          next[idx] = { ...next[idx], company: e.target.value };
                          setResume({ ...resume, experience: next });
                        }}
                        className="px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setResume({
                          ...resume,
                          experience: resume.experience.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label="Remove experience"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Location"
                      value={exp.location}
                      onChange={(e) => {
                        const next = [...resume.experience];
                        next[idx] = { ...next[idx], location: e.target.value };
                        setResume({ ...resume, experience: next });
                      }}
                      className="px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="Dates (e.g. 2022 - Present)"
                      value={exp.dates}
                      onChange={(e) => {
                        const next = [...resume.experience];
                        next[idx] = { ...next[idx], dates: e.target.value };
                        setResume({ ...resume, experience: next });
                      }}
                      className="px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <textarea
                    rows={3}
                    placeholder="One achievement bullet per line..."
                    value={exp.bullets.join('\n')}
                    onChange={(e) => {
                      const next = [...resume.experience];
                      next[idx] = {
                        ...next[idx],
                        bullets: e.target.value.split('\n').map((l) => l.replace(/^[-•*]\s*/, '')),
                      };
                      setResume({ ...resume, experience: next });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs leading-relaxed rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                  />
                </div>
              ))}
            </div>

            {/* Projects Blocks */}
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Projects ({resume.projects.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setResume({
                      ...resume,
                      projects: [
                        ...resume.projects,
                        { name: '', tech: '', description: '', bullets: [''] },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Project
                </button>
              </div>
              {resume.projects.map((proj, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                      <input
                        type="text"
                        placeholder="Project Name"
                        value={proj.name}
                        onChange={(e) => {
                          const next = [...resume.projects];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setResume({ ...resume, projects: next });
                        }}
                        className="px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        placeholder="Tech Stack (e.g. Python, React, PostgreSQL)"
                        value={proj.tech}
                        onChange={(e) => {
                          const next = [...resume.projects];
                          next[idx] = { ...next[idx], tech: e.target.value };
                          setResume({ ...resume, projects: next });
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setResume({
                          ...resume,
                          projects: resume.projects.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label="Remove project"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="One project achievement bullet per line..."
                    value={
                      proj.bullets.length > 0
                        ? proj.bullets.join('\n')
                        : proj.description
                    }
                    onChange={(e) => {
                      const lines = e.target.value
                        .split('\n')
                        .map((l) => l.replace(/^[-•*]\s*/, ''));
                      const next = [...resume.projects];
                      next[idx] = {
                        ...next[idx],
                        description: lines.filter(Boolean)[0] || '',
                        bullets: lines,
                      };
                      setResume({ ...resume, projects: next });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs leading-relaxed rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                  />
                </div>
              ))}
            </div>

            {/* Education Blocks */}
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E2636] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Education ({resume.education.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setResume({
                      ...resume,
                      education: [
                        ...resume.education,
                        { school: '', degree: '', dates: '', details: '' },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add School
                </button>
              </div>
              {resume.education.map((ed, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                      <input
                        type="text"
                        placeholder="University / Institution"
                        value={ed.school}
                        onChange={(e) => {
                          const next = [...resume.education];
                          next[idx] = { ...next[idx], school: e.target.value };
                          setResume({ ...resume, education: next });
                        }}
                        className="px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        placeholder="Degree (e.g. B.S. in Computer Science)"
                        value={ed.degree}
                        onChange={(e) => {
                          const next = [...resume.education];
                          next[idx] = { ...next[idx], degree: e.target.value };
                          setResume({ ...resume, education: next });
                        }}
                        className="px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setResume({
                          ...resume,
                          education: resume.education.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label="Remove education"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Dates (e.g. Aug 2023 - May 2027)"
                      value={ed.dates}
                      onChange={(e) => {
                        const next = [...resume.education];
                        next[idx] = { ...next[idx], dates: e.target.value };
                        setResume({ ...resume, education: next });
                      }}
                      className="px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="Location / GPA / Coursework (optional)"
                      value={ed.details || ''}
                      onChange={(e) => {
                        const next = [...resume.education];
                        next[idx] = { ...next[idx], details: e.target.value };
                        setResume({ ...resume, education: next });
                      }}
                      className="px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
          </>
        )}
      </section>

      {/* Unsaved Vault Sub-Tab Switch Confirmation Modal */}
      {pendingSectionSwitch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-vault-subtab-title"
        >
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] p-5 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2
                  id="unsaved-vault-subtab-title"
                  className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Unsaved Cloud Autofill Vault changes
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your Vault edits have not finished syncing to the cloud yet. Save before switching to Master Base Resume?
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
              <button
                type="button"
                disabled={switchingSectionSave}
                onClick={() => setPendingSectionSwitch(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] whitespace-nowrap cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                disabled={switchingSectionSave}
                onClick={handleConfirmSwitchDiscard}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap cursor-pointer"
              >
                Discard &amp; Switch
              </button>
              <button
                type="button"
                disabled={switchingSectionSave}
                onClick={handleConfirmSwitchSave}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {switchingSectionSave && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save &amp; Switch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
