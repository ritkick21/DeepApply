import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, CheckCircle2, FileText, Globe, Layers, Loader2, MapPin } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

export const AuthGate: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="h-14 border-b border-[#232B3B] px-6 lg:px-10 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          DeepApply
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <span className="whitespace-nowrap shrink-0">Live Discovery</span>
          <span className="whitespace-nowrap shrink-0">Location Leniency</span>
          <span className="whitespace-nowrap shrink-0">AI Resume Tailor</span>
          <span className="whitespace-nowrap shrink-0">Cloud Tracker</span>
        </nav>
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={loading}
          className="px-4 py-1.5 text-sm font-medium rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          {loading ? 'Signing in...' : 'Sign in'}
        </button>
      </header>

      {/* Main split hero inspired by Deep-ML technical workspace */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-10 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <p className="text-xs font-mono text-blue-400 tracking-wide">
            Automated Career Pipeline
          </p>
          <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-50 leading-[1.12]">
            Find matching roles, tailor every resume, and track applications in one workspace.
          </h1>
          <p className="text-base text-slate-400 leading-relaxed max-w-xl">
            Search live remote and nearby in-person openings within your preferred distance radius, batch-generate factually grounded resumes and screening answers, and sync your pipeline across devices.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="inline-flex items-center gap-2.5 px-5 py-2.5 text-sm font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowRight className="w-4 h-4" />
              )}
              Continue with Google
            </button>
            <span className="text-xs text-slate-500">
              Private cloud sync via Firebase Auth &amp; Firestore
            </span>
          </div>

          {error && (
            <p className="text-sm text-rose-400 bg-rose-950/30 border border-rose-900/60 rounded-md px-3.5 py-2.5">
              {error}
            </p>
          )}

          <div className="pt-6 border-t border-[#232B3B] grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                <MapPin className="w-4 h-4 text-blue-400 shrink-0" />
                <span>Flexible Radius</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Combine remote search with desired cities plus ±15 to ±75 mile leniency.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Grounded Tailoring</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Upload PDF or text once. Inspect inline bullet diffs and export clean PDFs.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                <Layers className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Batch Apply Queue</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Prepare cover letters, Q&amp;A, and portal links across multiple roles at once.
              </p>
            </div>
          </div>
        </div>

        {/* Workspace Preview Table (Deep-ML problem catalog motif) */}
        <div className="lg:col-span-6">
          <div className="bg-[#121721] border border-[#232B3B] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#232B3B] flex items-center justify-between text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <Globe className="w-3.5 h-3.5 text-blue-400" />
                <span className="font-medium text-slate-200">Live Role Catalog</span>
              </div>
              <span className="font-mono tabular-nums text-slate-500">Remote · Bay Area ±30 mi</span>
            </div>

            <div className="divide-y divide-[#1D2433] text-sm">
              {[
                {
                  idx: '01',
                  role: 'Senior Machine Learning Engineer',
                  company: 'Anthropic',
                  loc: 'San Francisco, CA · Exact',
                  fit: '94%',
                  fitColor: 'text-emerald-400',
                  stage: 'Packet Ready',
                  stageColor: 'text-blue-400',
                },
                {
                  idx: '02',
                  role: 'Applied AI Systems Engineer',
                  company: 'Scale AI',
                  loc: 'Mountain View, CA · +28 mi',
                  fit: '89%',
                  fitColor: 'text-emerald-400',
                  stage: 'Applied',
                  stageColor: 'text-emerald-400',
                },
                {
                  idx: '03',
                  role: 'Full-Stack Staff Engineer',
                  company: 'Linear',
                  loc: 'Remote · US / EU',
                  fit: '86%',
                  fitColor: 'text-emerald-400',
                  stage: 'Queued',
                  stageColor: 'text-amber-400',
                },
                {
                  idx: '04',
                  role: 'Inference Infrastructure Engineer',
                  company: 'Modal',
                  loc: 'New York, NY · Hybrid',
                  fit: '78%',
                  fitColor: 'text-amber-400',
                  stage: 'Discovered',
                  stageColor: 'text-slate-400',
                },
              ].map((row) => (
                <div
                  key={row.idx}
                  className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#171E2C] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono tabular-nums text-xs text-slate-500 w-5 shrink-0">
                      {row.idx}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-slate-100 truncate">{row.role}</p>
                      <p className="text-xs text-slate-400 truncate">
                        {row.company} <span aria-hidden="true">·</span> {row.loc}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-5 shrink-0 text-xs">
                    <span className={`font-mono tabular-nums font-medium ${row.fitColor}`}>
                      {row.fit}
                    </span>
                    <span className={`w-24 text-right font-medium ${row.stageColor}`}>
                      {row.stage}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="px-4 py-3 bg-[#0E121B] border-t border-[#232B3B] flex items-center justify-between text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Zero fabricated bullets · Inline diff verification
              </span>
              <span className="font-mono tabular-nums text-slate-500">PDF + Markdown</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
