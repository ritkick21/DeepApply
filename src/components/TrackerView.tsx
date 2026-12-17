import React, { useMemo, useState } from 'react';
import { ExternalLink, FileText, Map as MapIcon, Search, Table2 } from 'lucide-react';
import { InternshipMapPanel } from './InternshipMapPanel';
import {
  STATUS_LABELS,
  WORK_MODE_LABELS,
  type JobApplication,
  type JobStatus,
} from '../types';

interface TrackerViewProps {
  jobs: JobApplication[];
  onUpdateStatus: (jobId: string, status: JobStatus) => Promise<void>;
  onUpdateNotes: (jobId: string, notes: string) => Promise<void>;
  onOpenWorkbench: (jobId: string) => void;
}

const ALL_STATUSES: JobStatus[] = [
  'discovered',
  'queued',
  'packet_ready',
  'applied',
  'interview',
  'offer',
  'archived',
];

export const TrackerView: React.FC<TrackerViewProps> = ({
  jobs,
  onUpdateStatus,
  onUpdateNotes,
  onOpenWorkbench,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'map'>('table');
  const [stageFilter, setStageFilter] = useState<'all' | JobStatus>('all');
  const [search, setSearch] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteValue, setNoteValue] = useState('');

  const counts = useMemo(() => {
    const map: Record<JobStatus, number> = {
      discovered: 0,
      queued: 0,
      packet_ready: 0,
      applied: 0,
      interview: 0,
      offer: 0,
      archived: 0,
    };
    for (const j of jobs) {
      map[j.status] = (map[j.status] || 0) + 1;
    }
    return map;
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((j) => {
      if (stageFilter !== 'all' && j.status !== stageFilter) return false;
      if (!q) return true;
      return (
        j.title.toLowerCase().includes(q) ||
        j.company.toLowerCase().includes(q) ||
        j.location.toLowerCase().includes(q) ||
        j.notes.toLowerCase().includes(q)
      );
    });
  }, [jobs, stageFilter, search]);

  const formatAppliedDate = (iso: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const commitNote = async (jobId: string) => {
    await onUpdateNotes(jobId, noteValue);
    setEditingNoteId(null);
  };

  const totalActive = jobs.length - counts.archived;
  const submittedTotal = counts.applied + counts.interview + counts.offer;

  return (
    <div className="max-w-[1320px] mx-auto px-5 lg:px-8 py-6 space-y-6">
      {/* Unboxed Deep-ML-Style Pipeline Stat Strip */}
      <section className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-[#1E2636]">
          {[
            { label: 'Total Tracked', val: totalActive, color: 'text-slate-900 dark:text-slate-100' },
            { label: 'Queued', val: counts.queued, color: 'text-amber-600 dark:text-amber-400' },
            { label: 'Packet Ready', val: counts.packet_ready, color: 'text-blue-600 dark:text-blue-400' },
            { label: 'Applied', val: counts.applied, color: 'text-emerald-600 dark:text-emerald-400' },
            { label: 'Interviewing', val: counts.interview, color: 'text-amber-600 dark:text-amber-400' },
            { label: 'Offers', val: counts.offer, color: 'text-emerald-600 dark:text-emerald-400' },
          ].map((stat, i) => (
            <div key={stat.label} className={i > 0 ? 'sm:pl-6 pt-3 sm:pt-0' : ''}>
              <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
              <p className={`text-2xl font-mono tabular-nums font-semibold mt-1 ${stat.color}`}>
                {stat.val}
              </p>
            </div>
          ))}
        </div>

        {totalActive > 0 && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-[#1E2636] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Pipeline Completion</span>
              <span className="font-mono tabular-nums">
                {submittedTotal} / {totalActive} submitted ({Math.round((submittedTotal / totalActive) * 100)}%)
              </span>
            </div>
            <div className="h-1.5 w-full bg-slate-200 dark:bg-[#1E2636] rounded-full overflow-hidden flex">
              <div
                className="bg-emerald-500 h-full transition-all duration-300"
                style={{ width: `${(submittedTotal / totalActive) * 100}%` }}
              />
              <div
                className="bg-blue-500 h-full transition-all duration-300"
                style={{ width: `${(counts.packet_ready / totalActive) * 100}%` }}
              />
              <div
                className="bg-amber-500 h-full transition-all duration-300"
                style={{ width: `${(counts.queued / totalActive) * 100}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Filter Tabs + Table/Map Switcher + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Table vs Google Maps Toggle */}
          <div
            role="group"
            aria-label="Tracker display mode"
            className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B]"
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'map'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Google Map
            </button>
          </div>

          {viewMode === 'table' && (
            <div className="inline-flex flex-wrap items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B]">
              <button
                type="button"
                onClick={() => setStageFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  stageFilter === 'all'
                    ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                All ({jobs.length})
              </button>
              {ALL_STATUSES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    stageFilter === st
                      ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {STATUS_LABELS[st]} ({counts[st]})
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, role, notes..."
            className="w-60 pl-8 pr-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Google Maps Pipeline View OR Pipeline Ledger Table */}
      <div key={viewMode} className="animate-panel-reveal">
      {viewMode === 'map' ? (
        <InternshipMapPanel
          jobs={search.trim() ? filtered : jobs}
          defaultScope="queue_and_applied"
          contextLabel="Tracked Queue & Applied Internships Map"
          onOpenWorkbench={onOpenWorkbench}
          onUpdateStatus={onUpdateStatus}
        />
      ) : (
      <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#232B3B] bg-slate-50/70 dark:bg-[#0E121B] text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-3">Role &amp; Company</th>
                <th className="py-2.5 px-3">Work Mode &amp; Location</th>
                <th className="py-2.5 px-3 w-36">Stage</th>
                <th className="py-2.5 px-3 w-32">Applied Date</th>
                <th className="py-2.5 px-3">Notes</th>
                <th className="py-2.5 pl-3 pr-4 text-right w-36">Packet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1C2333] text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No tracked applications match this view.
                  </td>
                </tr>
              ) : (
                filtered.map((job) => (
                  <tr
                    key={job.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#171E2C] transition-colors"
                  >
                    <td className="py-3 pl-4 pr-3 align-middle">
                      <button
                        type="button"
                        onClick={() => onOpenWorkbench(job.id)}
                        className="text-left block group cursor-pointer"
                      >
                        <span className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                          {job.title}
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {job.company} <span aria-hidden="true">·</span>{' '}
                          <span className="font-mono tabular-nums">{job.matchScore}% Fit</span>
                        </span>
                      </button>
                    </td>
                    <td className="py-3 px-3 align-middle text-xs text-slate-600 dark:text-slate-300">
                      <span>{WORK_MODE_LABELS[job.workMode]}</span>
                      <span className="text-slate-400 mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span>{job.location}</span>
                    </td>
                    <td className="py-3 px-3 align-middle">
                      <select
                        aria-label={`Stage for ${job.title}`}
                        value={job.status}
                        onChange={(e) => onUpdateStatus(job.id, e.target.value as JobStatus)}
                        className="px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
                      >
                        {ALL_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 align-middle font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatAppliedDate(job.appliedAt)}
                    </td>
                    <td className="py-3 px-3 align-middle max-w-xs">
                      {editingNoteId === job.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={noteValue}
                            onChange={(e) => setNoteValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitNote(job.id);
                              if (e.key === 'Escape') setEditingNoteId(null);
                            }}
                            className="flex-1 px-2 py-1 text-xs rounded bg-white dark:bg-[#0B0E14] border border-blue-500 text-slate-900 dark:text-slate-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitNote(job.id)}
                            className="text-xs font-medium text-blue-600 dark:text-blue-400 cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(job.id);
                            setNoteValue(job.notes || '');
                          }}
                          className="text-left text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 truncate max-w-[240px] block cursor-pointer"
                        >
                          {job.notes || 'Add note...'}
                        </button>
                      )}
                    </td>
                    <td className="py-3 pl-3 pr-4 align-middle text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(job.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          {job.hasPacket ? 'Resume' : 'Tailor'}
                        </button>
                        {job.applyUrl && (
                          <a
                            href={job.applyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Open external application portal"
                            className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}
      </div>
    </div>
  );
};
