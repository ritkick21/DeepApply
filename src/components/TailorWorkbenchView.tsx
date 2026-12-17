import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  FileDiff,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { ResumeSheet } from './ResumeSheet';
import { detectJdRequiresOnePage, generateJakeLatex } from '../lib/jakeLatex';
import { downloadTextFile, resumeToMarkdown } from '../lib/resumeMarkdown';
import {
  STATUS_LABELS,
  WORK_MODE_LABELS,
  type BaseResume,
  type JakeSkillGroups,
  type JobApplication,
  type JobStatus,
  type ScreeningQA,
  type TailoredPacket,
  type UserProfile,
} from '../types';

interface TailorWorkbenchViewProps {
  profile: UserProfile;
  jobs: JobApplication[];
  selectedJob: JobApplication | null;
  packet: TailoredPacket | null;
  loadingPacket: boolean;
  tailoring: boolean;
  onSelectJob: (jobId: string) => void;
  onTailorJob: (job: JobApplication) => Promise<void>;
  onSavePacketEdits: (
    jobId: string,
    edits: { tailoredResume: BaseResume; coverLetter: string; screeningQA: ScreeningQA[] }
  ) => Promise<void>;
  onUpdateStatus: (jobId: string, status: JobStatus) => Promise<void>;
  onUpdateNotes: (jobId: string, notes: string) => Promise<void>;
  onPrintResume: (
    resume: BaseResume,
    skillGroups?: JakeSkillGroups,
    maxPages?: 1 | 2
  ) => Promise<void> | void;
  onGoToFeed: () => void;
  onGoToProfile: () => void;
}

type LeftTab = 'brief' | 'gaps' | 'answers';
type RightTab = 'preview' | 'diff' | 'edit';

export const TailorWorkbenchView: React.FC<TailorWorkbenchViewProps> = ({
  profile,
  jobs,
  selectedJob,
  packet,
  loadingPacket,
  tailoring,
  onSelectJob,
  onTailorJob,
  onSavePacketEdits,
  onUpdateStatus,
  onUpdateNotes,
  onPrintResume,
  onGoToFeed,
  onGoToProfile,
}) => {
  const [leftTab, setLeftTab] = useState<LeftTab>('brief');
  const [rightTab, setRightTab] = useState<RightTab>('preview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Local editable drafts
  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  const [resumeDraft, setResumeDraft] = useState<BaseResume>(profile.baseResume);
  const [coverLetterDraft, setCoverLetterDraft] = useState('');
  const [qaDraft, setQaDraft] = useState<ScreeningQA[]>([]);
  const [savingEdits, setSavingEdits] = useState(false);
  const [dirtyEdits, setDirtyEdits] = useState(false);
  const [compilingPdf, setCompilingPdf] = useState(false);

  useEffect(() => {
    setNotesDraft(selectedJob?.notes || '');
  }, [selectedJob?.id, selectedJob?.notes]);

  useEffect(() => {
    if (packet) {
      setResumeDraft(packet.tailoredResume);
      setCoverLetterDraft(packet.coverLetter);
      setQaDraft(packet.screeningQA);
      setDirtyEdits(false);
    } else {
      setResumeDraft(profile.baseResume);
      setCoverLetterDraft('');
      setQaDraft([]);
      setDirtyEdits(false);
    }
  }, [packet, profile.baseResume, selectedJob?.id]);

  const hasBaseResume = Boolean(
    profile.baseResume.fullName ||
      profile.baseResume.experience.length > 0 ||
      profile.baseResume.skills.length > 0 ||
      profile.baseResume.rawText
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedJob) return;
    setSavingNotes(true);
    try {
      await onUpdateNotes(selectedJob.id, notesDraft);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSaveEdits = async () => {
    if (!selectedJob || !packet) return;
    setSavingEdits(true);
    try {
      await onSavePacketEdits(selectedJob.id, {
        tailoredResume: resumeDraft,
        coverLetter: coverLetterDraft,
        screeningQA: qaDraft,
      });
      setDirtyEdits(false);
    } finally {
      setSavingEdits(false);
    }
  };

  const handleDownloadLatex = () => {
    if (!selectedJob) return;
    const activeResume = packet ? resumeDraft : profile.baseResume;
    const slug = `${selectedJob.company}-${selectedJob.title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 50);
    const tex = generateJakeLatex(activeResume, packet?.atsAudit?.skillGroups);
    downloadTextFile(`resume-${slug}-jake.tex`, tex);
  };

  const handleDownloadMarkdown = () => {
    if (!selectedJob) return;
    const activeResume = packet ? resumeDraft : profile.baseResume;
    const slug = `${selectedJob.company}-${selectedJob.title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 50);
    downloadTextFile(`resume-${slug}.md`, resumeToMarkdown(activeResume));
  };

  if (!selectedJob) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-4">
        <FileText className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Select a role to open the Tailor Workbench
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Compare job requirements side-by-side against your AI-tailored resume, inspect every bullet diff, and export a print-ready PDF.
        </p>
        <button
          type="button"
          onClick={onGoToFeed}
          className="px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer"
        >
          Browse Job Feed
        </button>
      </div>
    );
  }

  const activeResume = packet ? resumeDraft : profile.baseResume;

  return (
    <div className="h-[calc(100vh-3.5rem)] flex flex-col">
      {/* Workbench Command Bar */}
      <div className="px-4 lg:px-6 py-2.5 border-b border-slate-200 dark:border-[#232B3B] bg-white dark:bg-[#0E121B] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <select
            aria-label="Switch active role"
            value={selectedJob.id}
            onChange={(e) => onSelectJob(e.target.value)}
            className="max-w-[260px] sm:max-w-sm px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-50 dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 truncate"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.company} — {j.title} ({j.matchScore}%)
              </option>
            ))}
          </select>

          <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            <span>{WORK_MODE_LABELS[selectedJob.workMode]}</span>
            <span aria-hidden="true">·</span>
            <span>{selectedJob.location}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
              {selectedJob.matchScore}% Fit
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={tailoring || !hasBaseResume}
            onClick={() => onTailorJob(selectedJob)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {tailoring ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : packet ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {tailoring ? 'Tailoring...' : packet ? 'Regenerate' : 'Tailor Resume & Packet'}
          </button>

          <button
            type="button"
            disabled={compilingPdf}
            onClick={async () => {
              setCompilingPdf(true);
              try {
                await onPrintResume(
                  activeResume,
                  packet?.atsAudit?.skillGroups,
                  detectJdRequiresOnePage(selectedJob.description || '') ? 1 : 2
                );
              } finally {
                setCompilingPdf(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] disabled:opacity-60 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {compilingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Printer className="w-3.5 h-3.5" />
            )}
            {compilingPdf ? 'Compiling PDF...' : 'Jake PDF'}
          </button>

          <button
            type="button"
            onClick={handleDownloadLatex}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCode className="w-3.5 h-3.5 text-blue-500" />
            .tex
          </button>

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            .md
          </button>

          {selectedJob.applyUrl && (
            <a
              href={selectedJob.applyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2A3447] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181F2E] transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Portal
            </a>
          )}

          <button
            type="button"
            onClick={() =>
              onUpdateStatus(
                selectedJob.id,
                selectedJob.status === 'applied' ? 'interview' : 'applied'
              )
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
              selectedJob.status === 'applied'
                ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600/25'
                : 'bg-emerald-600 text-white hover:bg-emerald-500'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {selectedJob.status === 'applied' ? 'Applied (Move to Interview)' : 'Mark Applied'}
          </button>
        </div>
      </div>

      {!hasBaseResume && (
        <div className="px-5 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50 flex items-center justify-between gap-4 text-xs">
          <span className="text-amber-800 dark:text-amber-300">
            Add your Master Base Resume first so DeepApply can tailor it factually for this role.
          </span>
          <button
            type="button"
            onClick={onGoToProfile}
            className="font-semibold text-amber-900 dark:text-amber-200 underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Upload Base Resume
          </button>
        </div>
      )}

      {/* Deep-ML Split-Pane IDE Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-[#232B3B]">
        {/* LEFT PANE: Role Brief, Skill Gaps, Cover Letter & Q&A */}
        <section className="flex flex-col min-h-0 bg-slate-50/50 dark:bg-[#0B0E14]">
          <div className="px-4 py-2 border-b border-slate-200 dark:border-[#232B3B] bg-white dark:bg-[#121721] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'brief', label: 'Role Brief' },
                  { id: 'gaps', label: 'ATS & Juicebox Audit' },
                  { id: 'answers', label: 'Cover Letter & Q&A' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLeftTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    leftTab === tab.id
                      ? 'bg-slate-100 dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-xs font-mono text-slate-400 dark:text-slate-500">
              {STATUS_LABELS[selectedJob.status]}
            </span>
          </div>

          <div key={leftTab} className="flex-1 overflow-y-auto p-5 lg:p-6 space-y-6 animate-panel-reveal">
            {leftTab === 'brief' && (
              <>
                <div className="space-y-2">
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
                    {selectedJob.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {selectedJob.company}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedJob.location}</span>
                    <span aria-hidden="true">·</span>
                    <span>{WORK_MODE_LABELS[selectedJob.workMode]}</span>
                    {selectedJob.locationMatchNote && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-blue-600 dark:text-blue-400">
                          {selectedJob.locationMatchNote}
                        </span>
                      </>
                    )}
                    {selectedJob.salaryRange && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {selectedJob.salaryRange}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {selectedJob.requiredSkills.length > 0 && (
                  <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-[#1E2636]">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Extracted Requirements
                    </h3>
                    <p className="text-xs font-mono leading-relaxed text-slate-600 dark:text-slate-300">
                      {selectedJob.requiredSkills.join(' · ')}
                    </p>
                  </div>
                )}

                <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-[#1E2636]">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Job Description
                  </h3>
                  <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {selectedJob.description || 'No description provided for this role.'}
                  </div>
                </div>

                <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-[#1E2636]">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="workbench-notes"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Application Notes
                    </label>
                    <button
                      type="button"
                      onClick={handleSaveNotes}
                      disabled={savingNotes}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {savingNotes ? 'Saving...' : 'Save Notes'}
                    </button>
                  </div>
                  <textarea
                    id="workbench-notes"
                    rows={3}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Recruiter contact, referral name, interview dates, follow-up reminders..."
                    className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </>
            )}

            {leftTab === 'gaps' && (
              <>
                {loadingPacket ? (
                  <div className="py-12 flex items-center justify-center text-xs text-slate-500 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading Juicebox &amp; JobOwl audit...
                  </div>
                ) : !packet ? (
                  <div className="py-12 text-center space-y-3">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      No ATS &amp; Juicebox audit generated yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      Click Tailor Resume &amp; Packet above to run JobOwl keyword extraction, compute your Juicebox fit breakdown, and auto-optimize your Jake&apos;s Resume.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Juicebox Live Score Summary */}
                    {packet.atsAudit ? (
                      <div className="p-4 rounded-lg bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] space-y-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Juicebox Candidate Score
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Weighted rubric: 35% Skills · 25% Relevance · 20% Scope · 10% Impact · 10% Location
                            </p>
                          </div>
                          <div className="text-right">
                            <div className="flex items-baseline justify-end gap-2 font-mono tabular-nums">
                              <span className="text-xs text-slate-400">
                                {packet.atsAudit.baselineScore}%
                              </span>
                              <span className="text-xs text-slate-400" aria-hidden="true">
                                →
                              </span>
                              <span
                                className={`text-lg font-bold ${
                                  packet.atsAudit.tailoredScore >= 75
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : packet.atsAudit.tailoredScore >= 50
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {packet.atsAudit.tailoredScore}%
                              </span>
                              {packet.atsAudit.tailoredScore - packet.atsAudit.baselineScore !== 0 && (
                                <span
                                  className={`text-xs font-semibold ${
                                    packet.atsAudit.tailoredScore >= packet.atsAudit.baselineScore
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-500'
                                  }`}
                                >
                                  ({packet.atsAudit.tailoredScore >= packet.atsAudit.baselineScore ? '+' : ''}
                                  {packet.atsAudit.tailoredScore - packet.atsAudit.baselineScore} pts)
                                </span>
                              )}
                            </div>
                            <p
                              className={`text-[11px] font-semibold ${
                                packet.atsAudit.juiceboxTier === 'strong'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : packet.atsAudit.juiceboxTier === 'potential'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {packet.atsAudit.juiceboxTier === 'strong'
                                ? 'Strong Match'
                                : packet.atsAudit.juiceboxTier === 'potential'
                                ? 'Potential Fit'
                                : 'Weak Fit'}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#1C2333]">
                          {packet.atsAudit.criteriaBreakdown.map((item) => {
                            const barColor =
                              item.score >= 75
                                ? 'bg-emerald-500'
                                : item.score >= 50
                                ? 'bg-amber-500'
                                : 'bg-rose-500';
                            return (
                              <div key={item.name} className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-medium text-slate-800 dark:text-slate-200">
                                    {item.name}{' '}
                                    <span className="font-mono text-[11px] text-slate-400">
                                      ({item.weight}%)
                                    </span>
                                  </span>
                                  <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                                    {item.score}%
                                  </span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#1E2636] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${barColor}`}
                                    style={{ width: `${Math.min(100, Math.max(0, item.score))}%` }}
                                  />
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {item.explanation}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-baseline justify-between">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Tailoring Strategy
                        </h3>
                        <span className="font-mono tabular-nums text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                          {selectedJob.matchScore}% Match
                        </span>
                      </div>
                    )}

                    {/* Tailoring Summary */}
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Optimization Summary
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {packet.tailorSummary}
                      </p>
                    </div>

                    {/* JobOwl Categorized Keyword Breakdown */}
                    {packet.atsAudit ? (
                      <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-4">
                        <div>
                          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            JobOwl ATS Keyword Audit
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Categorized JD keywords verified directly against your tailored resume text.
                          </p>
                        </div>

                        {(
                          [
                            { label: 'Must-Have Tech', data: packet.atsAudit.keywordCategories.mustHaveTech },
                            { label: 'Tools & Systems', data: packet.atsAudit.keywordCategories.toolsAndSystems },
                            { label: 'Domain Concepts', data: packet.atsAudit.keywordCategories.domainConcepts },
                            { label: 'Role & Outcomes', data: packet.atsAudit.keywordCategories.roleAndOutcomes },
                          ] as const
                        ).map(({ label, data }) => (
                          <div
                            key={label}
                            className="p-3.5 rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {label}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                {data.matched.length}/{data.matched.length + data.missing.length} matched
                              </span>
                            </div>

                            {data.matched.length > 0 && (
                              <div className="text-xs leading-relaxed">
                                <span className="font-medium text-emerald-600 dark:text-emerald-400 mr-2">
                                  Present:
                                </span>
                                <span className="font-mono text-slate-700 dark:text-slate-200">
                                  {data.matched.join(' · ')}
                                </span>
                              </div>
                            )}

                            {data.missing.length > 0 && (
                              <div className="text-xs leading-relaxed">
                                <span className="font-medium text-amber-600 dark:text-amber-400 mr-2">
                                  Missing:
                                </span>
                                <span className="font-mono text-slate-500 dark:text-slate-400">
                                  {data.missing.join(' · ')}
                                </span>
                              </div>
                            )}

                            {data.matched.length === 0 && data.missing.length === 0 && (
                              <p className="text-[11px] text-slate-400">
                                No explicit keywords required in this bucket.
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-2">
                          <h4 className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            Verified Skill Overlap ({packet.matchedSkills.length})
                          </h4>
                          <p className="text-xs font-mono leading-relaxed text-slate-700 dark:text-slate-200">
                            {packet.matchedSkills.length > 0
                              ? packet.matchedSkills.join(' · ')
                              : 'None extracted'}
                          </p>
                        </div>

                        <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-2">
                          <h4 className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                            Gaps to Address in Interviews ({packet.missingSkills.length})
                          </h4>
                          <p className="text-xs font-mono leading-relaxed text-slate-600 dark:text-slate-400">
                            {packet.missingSkills.length > 0
                              ? packet.missingSkills.join(' · ')
                              : 'No major gaps detected'}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </>
            )}

            {leftTab === 'answers' && (
              <>
                {!packet ? (
                  <div className="py-12 text-center space-y-3">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      Application packet not generated yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      Generate a tailored packet to get a concise cover letter and copy-ready answers to common portal screening questions.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Tailored Cover Letter
                        </h3>
                        <button
                          type="button"
                          onClick={() => handleCopy('cover', coverLetterDraft)}
                          className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {copiedKey === 'cover' ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy Letter
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        rows={9}
                        value={coverLetterDraft}
                        onChange={(e) => {
                          setCoverLetterDraft(e.target.value);
                          setDirtyEdits(true);
                        }}
                        className="w-full px-3.5 py-2.5 text-sm leading-relaxed rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-4">
                      <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Portal Screening Answers
                      </h3>
                      {qaDraft.map((item, idx) => (
                        <div key={idx} className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              {idx + 1}. {item.question}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleCopy(`qa-${idx}`, item.answer)}
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                            >
                              {copiedKey === `qa-${idx}` ? (
                                <>
                                  <Check className="w-3 h-3" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" /> Copy
                                </>
                              )}
                            </button>
                          </div>
                          <textarea
                            rows={3}
                            value={item.answer}
                            onChange={(e) => {
                              const next = [...qaDraft];
                              next[idx] = { ...next[idx], answer: e.target.value };
                              setQaDraft(next);
                              setDirtyEdits(true);
                            }}
                            className="w-full px-3 py-2 text-xs leading-relaxed rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      ))}
                    </div>

                    {dirtyEdits && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleSaveEdits}
                          disabled={savingEdits}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {savingEdits ? 'Saving...' : 'Save Packet Edits'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* RIGHT PANE: Tailored Resume Preview, Diff View, Inline Editor */}
        <section className="flex flex-col min-h-0 bg-slate-100/70 dark:bg-[#0D1118]">
          <div className="px-4 py-2 border-b border-slate-200 dark:border-[#232B3B] bg-white dark:bg-[#121721] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'preview', label: 'Resume Preview' },
                  { id: 'diff', label: `Diff (${packet?.diffHighlights.length || 0})` },
                  { id: 'edit', label: 'Edit Fields' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRightTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rightTab === tab.id
                      ? 'bg-slate-100 dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {dirtyEdits && packet ? (
              <button
                type="button"
                onClick={handleSaveEdits}
                disabled={savingEdits}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer"
              >
                <Save className="w-3 h-3" />
                {savingEdits ? 'Saving...' : 'Save Changes'}
              </button>
            ) : (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                0.5&quot; margins · 0.36&quot; indents ·{' '}
                {detectJdRequiresOnePage(selectedJob.description || '')
                  ? '1p JD mandate'
                  : 'Up to 2p ATS'}
              </span>
            )}
          </div>

          <div key={rightTab} className="flex-1 overflow-y-auto p-5 lg:p-6 animate-panel-reveal">
            {tailoring ? (
              <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center space-y-3">
                <Loader2 className="w-6 h-6 text-blue-500 animate-spin" />
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  Tailoring resume for {selectedJob.company}...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                  Aligning summary, reordering relevant skills, refining authentic bullets, and drafting screening answers.
                </p>
              </div>
            ) : rightTab === 'preview' ? (
              <div className="max-w-[780px] mx-auto">
                <ResumeSheet
                  resume={activeResume}
                  skillGroups={packet?.atsAudit?.skillGroups}
                />
              </div>
            ) : rightTab === 'diff' ? (
              <div className="space-y-4">
                {!packet || packet.diffHighlights.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <FileDiff className="w-6 h-6 text-slate-400 mx-auto" />
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      No diffs recorded yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Generate a tailored resume to inspect every bullet modification side-by-side against your master resume.
                    </p>
                  </div>
                ) : (
                  packet.diffHighlights.map((diff, i) => (
                    <div
                      key={i}
                      className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg overflow-hidden text-xs"
                    >
                      <div className="px-4 py-2 border-b border-slate-200 dark:border-[#1E2636] flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#0E121B]">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {diff.section}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          {diff.reason}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-[#1C2333] font-mono leading-relaxed">
                        <div className="px-4 py-2.5 bg-rose-50/70 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300">
                          <span className="select-none mr-2 text-rose-500">-</span>
                          {diff.original || '(Section emphasized)'}
                        </div>
                        <div className="px-4 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300">
                          <span className="select-none mr-2 text-emerald-500">+</span>
                          {diff.tailored}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="space-y-5 max-w-2xl">
                {!packet && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Tailor this role first to save role-specific resume edits. Edits to your Master Base Resume live in Profile &amp; Base Resume.
                  </p>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tailored Headline
                  </label>
                  <input
                    type="text"
                    disabled={!packet}
                    value={resumeDraft.headline}
                    onChange={(e) => {
                      setResumeDraft({ ...resumeDraft, headline: e.target.value });
                      setDirtyEdits(true);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tailored Summary
                  </label>
                  <textarea
                    rows={4}
                    disabled={!packet}
                    value={resumeDraft.summary}
                    onChange={(e) => {
                      setResumeDraft({ ...resumeDraft, summary: e.target.value });
                      setDirtyEdits(true);
                    }}
                    className="w-full px-3 py-2 text-xs leading-relaxed rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Prioritized Skills (comma-separated)
                  </label>
                  <textarea
                    rows={2}
                    disabled={!packet}
                    value={resumeDraft.skills.join(', ')}
                    onChange={(e) => {
                      setResumeDraft({
                        ...resumeDraft,
                        skills: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      });
                      setDirtyEdits(true);
                    }}
                    className="w-full px-3 py-2 text-xs font-mono rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-blue-500"
                  />
                </div>

                {resumeDraft.experience.map((exp, expIdx) => (
                  <div
                    key={`${exp.company}-${expIdx}`}
                    className="pt-4 border-t border-slate-200 dark:border-[#232B3B] space-y-2"
                  >
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {exp.role} — {exp.company}{' '}
                      <span className="font-mono font-normal text-slate-500">({exp.dates})</span>
                    </p>
                    <textarea
                      rows={Math.max(3, exp.bullets.length + 1)}
                      disabled={!packet}
                      value={exp.bullets.join('\n')}
                      onChange={(e) => {
                        const nextExp = [...resumeDraft.experience];
                        nextExp[expIdx] = {
                          ...nextExp[expIdx],
                          bullets: e.target.value
                            .split('\n')
                            .map((line) => line.replace(/^[-•*]\s*/, '').trim())
                            .filter(Boolean),
                        };
                        setResumeDraft({ ...resumeDraft, experience: nextExp });
                        setDirtyEdits(true);
                      }}
                      className="w-full px-3 py-2 text-xs leading-relaxed rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))}

                {resumeDraft.projects.map((proj, projIdx) => (
                  <div
                    key={`${proj.name}-${projIdx}`}
                    className="pt-4 border-t border-slate-200 dark:border-[#232B3B] space-y-2"
                  >
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Project: {proj.name}{' '}
                      {proj.tech && (
                        <span className="font-mono font-normal text-slate-500">
                          ({proj.tech})
                        </span>
                      )}
                    </p>
                    <textarea
                      rows={Math.max(3, proj.bullets.length + 1)}
                      disabled={!packet}
                      value={
                        proj.bullets.length > 0
                          ? proj.bullets.join('\n')
                          : proj.description
                      }
                      onChange={(e) => {
                        const bullets = e.target.value
                          .split('\n')
                          .map((line) => line.replace(/^[-•*]\s*/, '').trim())
                          .filter(Boolean);
                        const nextProjects = [...resumeDraft.projects];
                        nextProjects[projIdx] = {
                          ...nextProjects[projIdx],
                          description: bullets[0] || '',
                          bullets,
                        };
                        setResumeDraft({ ...resumeDraft, projects: nextProjects });
                        setDirtyEdits(true);
                      }}
                      className="w-full px-3 py-2 text-xs leading-relaxed rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))}

                {resumeDraft.education.map((ed, edIdx) => (
                  <div
                    key={`${ed.school}-${edIdx}`}
                    className="pt-4 border-t border-slate-200 dark:border-[#232B3B] space-y-2"
                  >
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Education: {ed.school}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        disabled={!packet}
                        value={ed.degree}
                        onChange={(e) => {
                          const nextEdu = [...resumeDraft.education];
                          nextEdu[edIdx] = { ...nextEdu[edIdx], degree: e.target.value };
                          setResumeDraft({ ...resumeDraft, education: nextEdu });
                          setDirtyEdits(true);
                        }}
                        className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                      <input
                        type="text"
                        disabled={!packet}
                        value={ed.dates}
                        onChange={(e) => {
                          const nextEdu = [...resumeDraft.education];
                          nextEdu[edIdx] = { ...nextEdu[edIdx], dates: e.target.value };
                          setResumeDraft({ ...resumeDraft, education: nextEdu });
                          setDirtyEdits(true);
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
