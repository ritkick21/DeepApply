import React, { useState } from 'react';
import { FileText, Link2, Loader2, X } from 'lucide-react';
import { importJobApi } from '../lib/api';
import type { DiscoveredJobCandidate, UserProfile } from '../types';

interface ImportJobModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  onImported: (candidate: DiscoveredJobCandidate, queueImmediately: boolean) => Promise<void>;
}

export const ImportJobModal: React.FC<ImportJobModalProps> = ({
  open,
  onClose,
  profile,
  onImported,
}) => {
  const [url, setUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [queueImmediately, setQueueImmediately] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() && !rawText.trim()) {
      setError('Enter a job posting URL or paste the job description.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { job } = await importJobApi({
        url: url.trim(),
        rawText: rawText.trim(),
        preferredLocations: profile.preferredLocations,
        locationLeniencyMiles: profile.locationLeniencyMiles,
        baseSkills: profile.baseResume.skills,
      });
      await onImported(job, queueImmediately);
      setUrl('');
      setRawText('');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to import job posting.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4 no-print animate-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-job-title"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg overflow-hidden animate-modal-enter">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232B3B] flex items-center justify-between">
          <div>
            <h2 id="import-job-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Import Job Posting
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Paste a direct career URL, raw job description, or both to normalize and tailor immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1C2434] transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="import-job-url"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <Link2 className="w-3.5 h-3.5 text-slate-400" />
              Application URL (optional if pasting JD)
            </label>
            <input
              id="import-job-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://boards.greenhouse.io/company/jobs/12345"
              className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="import-job-text"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              Job Description Text (optional if URL is public)
            </label>
            <textarea
              id="import-job-text"
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste the full role title, requirements, and responsibilities here..."
              className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-[#232B3B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-500 resize-y"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={queueImmediately}
              onChange={(e) => setQueueImmediately(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
            />
            Add directly to Auto-Apply Queue and open in Tailor Workbench
          </label>

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-md px-3 py-2">
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-[#232B3B]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C2434] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-colors"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {loading ? 'Extracting Role...' : 'Import & Normalize'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
