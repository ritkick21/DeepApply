import React, { useState } from 'react';
import { ChevronDown, RotateCcw, Zap } from 'lucide-react';
import {
  formatUsdCompact,
  type SessionUsageState,
} from '../lib/usageTracker';
import type { ApiUsageFeature } from '../types';

interface SidebarUsagePanelProps {
  economyMode: boolean;
  onToggleEconomyMode: (enabled: boolean) => void;
  usage: SessionUsageState;
  onResetUsage: () => void;
}

const FEATURE_ROWS: Array<{ key: ApiUsageFeature; label: string }> = [
  { key: 'free_discovery', label: 'Free Board Syncs' },
  { key: 'ai_search_discovery', label: 'AI Web Searches' },
  { key: 'resume_tailor', label: 'Resume Tailoring' },
  { key: 'job_import', label: 'Job Imports' },
  { key: 'resume_parse', label: 'Resume Parses' },
  { key: 'maps_geocode', label: 'Maps Geocodes' },
];

function formatTokenCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

export const SidebarUsagePanel: React.FC<SidebarUsagePanelProps> = ({
  economyMode,
  onToggleEconomyMode,
  usage,
  onResetUsage,
}) => {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const hasActivity =
    usage.totalCalls > 0 ||
    usage.totalEstimatedCostUsd > 0 ||
    usage.totalSavedCostUsd > 0;

  return (
    <div className="px-3 py-3 border-t border-slate-200 dark:border-[#232B3B] bg-slate-50/70 dark:bg-[#0B0E14]/60 space-y-2.5">
      {/* Economy Mode Toggle */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
            <Zap
              className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                economyMode
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            />
            Economy Mode
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={economyMode}
            aria-label="Toggle Economy Mode"
            onClick={() => onToggleEconomyMode(!economyMode)}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              economyMode
                ? 'bg-emerald-600 border-emerald-600'
                : 'bg-slate-300 dark:bg-[#232B3B] border-slate-300 dark:border-[#2E384D]'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform duration-150 ${
                economyMode ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
          {economyMode
            ? 'Free boards first · compact prompts'
            : 'AI search first · full prompt context'}
        </p>
      </div>

      {/* Session API Usage Meter */}
      <div className="pt-2 border-t border-slate-200/80 dark:border-[#1E2636] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Session API Usage
          </span>
          {hasActivity && (
            <button
              type="button"
              onClick={onResetUsage}
              title="Reset session usage counters"
              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Reset
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded border border-slate-200/80 dark:border-[#1E2636] bg-white dark:bg-[#121721] px-2 py-1.5">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Est. Spend</div>
            <div className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {formatUsdCompact(usage.totalEstimatedCostUsd)}
            </div>
          </div>
          <div className="rounded border border-slate-200/80 dark:border-[#1E2636] bg-white dark:bg-[#121721] px-2 py-1.5">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Saved</div>
            <div className="text-xs font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
              {formatUsdCompact(usage.totalSavedCostUsd)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDetailsOpen((prev) => !prev)}
          aria-expanded={detailsOpen}
          className="w-full flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
        >
          <span>
            {detailsOpen ? 'Hide breakdown' : 'Usage details'}
            {usage.totalCalls > 0 && (
              <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {' '}
                · {usage.totalCalls} {usage.totalCalls === 1 ? 'call' : 'calls'}
              </span>
            )}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${
              detailsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {detailsOpen && (
          <div className="animate-panel-reveal pt-1.5 space-y-1 border-t border-slate-200/70 dark:border-[#1E2636]">
            {FEATURE_ROWS.map((row) => {
              const bucket = usage.byFeature[row.key];
              return (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-2 text-[11px]"
                >
                  <span className="text-slate-600 dark:text-slate-400 truncate">
                    {row.label}
                  </span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                    {bucket.calls} ·{' '}
                    <span
                      className={
                        bucket.estimatedCostUsd === 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-800 dark:text-slate-200'
                      }
                    >
                      {bucket.estimatedCostUsd === 0
                        ? '$0'
                        : formatUsdCompact(bucket.estimatedCostUsd)}
                    </span>
                  </span>
                </div>
              );
            })}
            {(usage.totalInputTokens > 0 || usage.totalOutputTokens > 0) && (
              <div className="pt-1 mt-1 border-t border-slate-200/70 dark:border-[#1E2636] flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                <span>Tokens</span>
                <span>
                  {formatTokenCount(usage.totalInputTokens)} in /{' '}
                  {formatTokenCount(usage.totalOutputTokens)} out
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
