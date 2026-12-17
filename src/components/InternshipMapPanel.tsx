import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { geocodeLocationsApi, type GeocodedLocationResult } from '../lib/api';
import {
  STATUS_LABELS,
  WORK_MODE_LABELS,
  type JobApplication,
  type JobStatus,
} from '../types';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

export type MapStageScope = 'queue_and_applied' | 'queued_only' | 'applied_only' | 'all_active';

interface InternshipMapPanelProps {
  jobs: JobApplication[];
  defaultScope?: MapStageScope;
  contextLabel?: string;
  onOpenWorkbench: (jobId: string) => void;
  onUpdateStatus: (jobId: string, status: JobStatus) => Promise<void>;
  onGoToFeed?: () => void;
}

interface CityPinGroup {
  key: string;
  cityLabel: string;
  lat: number;
  lng: number;
  jobs: JobApplication[];
  dominantStatus: JobStatus;
}

const PIPELINE_STATUSES: JobStatus[] = [
  'queued',
  'packet_ready',
  'applied',
  'interview',
  'offer',
];

const ALL_STAGE_OPTIONS: JobStatus[] = [
  'discovered',
  'queued',
  'packet_ready',
  'applied',
  'interview',
  'offer',
  'archived',
];

const STAGE_PIN_META: Record<
  JobStatus,
  { bg: string; border: string; text: string; dot: string; label: string }
> = {
  queued: {
    bg: 'bg-amber-600',
    border: 'border-amber-200',
    text: 'text-amber-600 dark:text-amber-400',
    dot: 'bg-amber-500',
    label: 'Queued',
  },
  packet_ready: {
    bg: 'bg-blue-600',
    border: 'border-blue-200',
    text: 'text-blue-600 dark:text-blue-400',
    dot: 'bg-blue-500',
    label: 'Packet Ready',
  },
  applied: {
    bg: 'bg-emerald-600',
    border: 'border-emerald-200',
    text: 'text-emerald-600 dark:text-emerald-400',
    dot: 'bg-emerald-500',
    label: 'Applied',
  },
  interview: {
    bg: 'bg-violet-600',
    border: 'border-violet-200',
    text: 'text-violet-600 dark:text-violet-400',
    dot: 'bg-violet-500',
    label: 'Interview',
  },
  offer: {
    bg: 'bg-teal-600',
    border: 'border-teal-200',
    text: 'text-teal-600 dark:text-teal-400',
    dot: 'bg-teal-500',
    label: 'Offer',
  },
  discovered: {
    bg: 'bg-slate-600',
    border: 'border-slate-200',
    text: 'text-slate-600 dark:text-slate-400',
    dot: 'bg-slate-400',
    label: 'Discovered',
  },
  archived: {
    bg: 'bg-slate-500',
    border: 'border-slate-200',
    text: 'text-slate-500',
    dot: 'bg-slate-400',
    label: 'Archived',
  },
};

function isInternshipRole(job: JobApplication): boolean {
  if (job.experienceLevel === 'internship') return true;
  return /\b(intern|internship|co-op|coop|student\s+researcher|summer\s+20\d{2})\b/i.test(
    job.title
  );
}

function isPureRemoteLocation(job: JobApplication): boolean {
  const loc = (job.location || '').trim().toLowerCase();
  if (!loc) return true;
  if (
    /^(remote|anywhere|distributed|worldwide|global|unspecified|n\/a|united states \(remote\)|us - remote)$/i.test(
      loc
    )
  ) {
    return true;
  }
  if (job.workMode === 'remote' && /^remote\b/i.test(loc) && !/,/.test(loc)) {
    return true;
  }
  return false;
}

function pickDominantStatus(jobs: JobApplication[]): JobStatus {
  const priority: JobStatus[] = ['offer', 'interview', 'applied', 'packet_ready', 'queued', 'discovered', 'archived'];
  for (const st of priority) {
    if (jobs.some((j) => j.status === st)) return st;
  }
  return jobs[0]?.status ?? 'queued';
}

const MapBoundsController: React.FC<{
  groups: CityPinGroup[];
  selectedGroup: CityPinGroup | null;
}> = ({ groups, selectedGroup }) => {
  const map = useMap();
  const lastBoundsKeyRef = useRef('');

  const boundsKey = useMemo(
    () => groups.map((g) => `${g.lat.toFixed(3)},${g.lng.toFixed(3)}`).join('|'),
    [groups]
  );

  useEffect(() => {
    if (!map || groups.length === 0 || !boundsKey) return;
    if (lastBoundsKeyRef.current === boundsKey) return;
    lastBoundsKeyRef.current = boundsKey;

    if (groups.length === 1) {
      map.panTo({ lat: groups[0].lat, lng: groups[0].lng });
      map.setZoom(10);
      return;
    }

    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const g of groups) {
      if (g.lat > north) north = g.lat;
      if (g.lat < south) south = g.lat;
      if (g.lng > east) east = g.lng;
      if (g.lng < west) west = g.lng;
    }
    map.fitBounds({ north, south, east, west }, 64);
  }, [map, groups, boundsKey]);

  const selectedKey = selectedGroup ? `${selectedGroup.key}:${selectedGroup.lat}:${selectedGroup.lng}` : '';
  useEffect(() => {
    if (!map || !selectedGroup) return;
    map.panTo({ lat: selectedGroup.lat, lng: selectedGroup.lng });
    const currentZoom = map.getZoom() ?? 4;
    if (currentZoom < 8) {
      map.setZoom(9);
    }
  }, [map, selectedKey]);

  return null;
};

interface CityMarkerProps {
  group: CityPinGroup;
  isSelected: boolean;
  onSelect: (key: string) => void;
  onClose: () => void;
  onOpenWorkbench: (jobId: string) => void;
  onUpdateStatus: (jobId: string, status: JobStatus) => Promise<void>;
}

const CityMarker: React.FC<CityMarkerProps> = ({
  group,
  isSelected,
  onSelect,
  onClose,
  onOpenWorkbench,
  onUpdateStatus,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const meta = STAGE_PIN_META[group.dominantStatus] ?? STAGE_PIN_META.queued;
  const count = group.jobs.length;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: group.lat, lng: group.lng }}
        title={`${group.cityLabel} (${count} ${count === 1 ? 'role' : 'roles'})`}
        zIndex={isSelected ? 50 : 10}
        onClick={() => onSelect(group.key)}
      >
        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border-2 shadow-md transition-transform cursor-pointer select-none ${meta.bg} ${meta.border} text-white ${
            isSelected ? 'scale-110 ring-2 ring-white/80' : 'hover:scale-105'
          }`}
        >
          <span className="font-mono tabular-nums text-xs font-bold leading-none">
            {count}
          </span>
          <span className="text-[11px] font-semibold leading-none whitespace-nowrap max-w-[110px] truncate">
            {group.cityLabel.split(',')[0]}
          </span>
        </div>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={340}
          onCloseClick={onClose}
        >
          <div className="p-1 text-slate-900 min-w-[260px] max-w-[310px] space-y-2.5">
            <div className="border-b border-slate-200 pb-2">
              <p className="text-xs font-semibold text-slate-900">{group.cityLabel}</p>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                {group.jobs.length} {group.jobs.length === 1 ? 'application' : 'applications'} in this area
              </p>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
              {group.jobs.map((job) => (
                <div
                  key={job.id}
                  className="border border-slate-200 rounded-md p-2 bg-slate-50/70 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 leading-snug truncate">
                        {job.title}
                      </p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {job.company} · <span className="font-mono tabular-nums">{job.matchScore}%</span>
                      </p>
                    </div>
                    {job.applyUrl && (
                      <a
                        href={job.applyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${job.company} portal`}
                        className="p-1 text-slate-500 hover:text-blue-600 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <select
                      aria-label={`Update status for ${job.title}`}
                      value={job.status}
                      onChange={(e) => onUpdateStatus(job.id, e.target.value as JobStatus)}
                      className="px-1.5 py-0.5 text-[11px] rounded border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-500"
                    >
                      {ALL_STAGE_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => onOpenWorkbench(job.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded bg-blue-600 text-white hover:bg-blue-500 whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      Workbench
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const InternshipMapPanel: React.FC<InternshipMapPanelProps> = ({
  jobs,
  defaultScope = 'queue_and_applied',
  contextLabel = 'Queued & Applied Internships Map',
  onOpenWorkbench,
  onUpdateStatus,
  onGoToFeed,
}) => {
  const [scope, setScope] = useState<MapStageScope>(defaultScope);
  const [internshipsOnly, setInternshipsOnly] = useState(false);
  const [geocodedLookup, setGeocodedLookup] = useState<
    Record<string, GeocodedLocationResult | null>
  >({});
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);

  const attemptedLocationsRef = useRef<Record<string, boolean>>({});
  const inFlightKeyRef = useRef<string | null>(null);

  const scopedJobs = useMemo(() => {
    return jobs.filter((job) => {
      if (internshipsOnly && !isInternshipRole(job)) return false;
      if (scope === 'queue_and_applied') {
        return PIPELINE_STATUSES.includes(job.status);
      }
      if (scope === 'queued_only') {
        return job.status === 'queued' || job.status === 'packet_ready';
      }
      if (scope === 'applied_only') {
        return job.status === 'applied' || job.status === 'interview' || job.status === 'offer';
      }
      return job.status !== 'archived';
    });
  }, [jobs, scope, internshipsOnly]);

  const { physicalJobs, remoteJobs } = useMemo(() => {
    const physical: JobApplication[] = [];
    const remote: JobApplication[] = [];
    for (const job of scopedJobs) {
      if (isPureRemoteLocation(job)) {
        remote.push(job);
      } else {
        physical.push(job);
      }
    }
    return { physicalJobs: physical, remoteJobs: remote };
  }, [scopedJobs]);

  const pendingLocationsKey = useMemo(() => {
    const missing: string[] = [];
    const seen: Record<string, boolean> = {};
    for (const job of physicalJobs) {
      const loc = job.location.trim();
      if (!loc || seen[loc] || attemptedLocationsRef.current[loc]) continue;
      seen[loc] = true;
      missing.push(loc);
    }
    missing.sort();
    return missing.join('\u0001');
  }, [physicalJobs, geocodedLookup]);

  const runGeocodeBatch = useCallback(async (locations: string[]) => {
    if (locations.length === 0) return;
    const key = locations.join('\u0001');
    if (inFlightKeyRef.current === key) return;
    inFlightKeyRef.current = key;
    setGeocoding(true);
    setGeocodeError(null);

    try {
      const response = await geocodeLocationsApi(locations);
      for (const loc of locations) {
        attemptedLocationsRef.current[loc] = true;
      }
      setGeocodedLookup((prev) => ({
        ...prev,
        ...(response.results || {}),
      }));
    } catch (err) {
      // Mark attempted to prevent infinite retry loops; user can click Retry manually
      for (const loc of locations) {
        attemptedLocationsRef.current[loc] = true;
      }
      setGeocodeError(
        err instanceof Error
          ? err.message
          : 'Unable to locate one or more cities. Please check your network or Maps API configuration.'
      );
    } finally {
      inFlightKeyRef.current = null;
      setGeocoding(false);
    }
  }, []);

  useEffect(() => {
    if (!pendingLocationsKey || !MAPS_API_KEY) return;
    const batch = pendingLocationsKey.split('\u0001').filter(Boolean);
    void runGeocodeBatch(batch);
  }, [pendingLocationsKey, runGeocodeBatch]);

  const handleRetryGeocode = () => {
    const retryLocs: string[] = [];
    const seen: Record<string, boolean> = {};
    for (const job of physicalJobs) {
      const loc = job.location.trim();
      if (!loc || seen[loc]) continue;
      if (!geocodedLookup[loc]) {
        seen[loc] = true;
        delete attemptedLocationsRef.current[loc];
        retryLocs.push(loc);
      }
    }
    if (retryLocs.length > 0) {
      void runGeocodeBatch(retryLocs);
    }
  };

  const { cityGroups, unmappedPhysicalJobs } = useMemo(() => {
    const groupsByCoord: Record<string, CityPinGroup> = {};
    const unmapped: JobApplication[] = [];

    for (const job of physicalJobs) {
      const locKey = job.location.trim();
      const geo = geocodedLookup[locKey];
      if (!geo) {
        if (attemptedLocationsRef.current[locKey]) {
          unmapped.push(job);
        }
        continue;
      }
      // Cluster roles resolving to the exact same city/metro coordinates (~1km grid)
      const coordKey = `${geo.lat.toFixed(2)},${geo.lng.toFixed(2)}`;
      if (!groupsByCoord[coordKey]) {
        groupsByCoord[coordKey] = {
          key: coordKey,
          cityLabel: geo.formattedAddress.replace(/, USA$/, '').replace(/, United States$/, ''),
          lat: geo.lat,
          lng: geo.lng,
          jobs: [],
          dominantStatus: job.status,
        };
      }
      groupsByCoord[coordKey].jobs.push(job);
    }

    const list = Object.values(groupsByCoord)
      .map((g) => ({
        ...g,
        dominantStatus: pickDominantStatus(g.jobs),
      }))
      .sort((a, b) => b.jobs.length - a.jobs.length || a.cityLabel.localeCompare(b.cityLabel));

    return { cityGroups: list, unmappedPhysicalJobs: unmapped };
  }, [physicalJobs, geocodedLookup]);

  const selectedGroup = useMemo(
    () => cityGroups.find((g) => g.key === selectedGroupKey) ?? null,
    [cityGroups, selectedGroupKey]
  );

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {
      queued: 0,
      packet_ready: 0,
      applied: 0,
      interview: 0,
      offer: 0,
    };
    for (const j of scopedJobs) {
      if (j.status in counts) counts[j.status] += 1;
    }
    return counts;
  }, [scopedJobs]);

  if (!MAPS_API_KEY) {
    return (
      <div className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg p-8 text-center space-y-2">
        <AlertCircle className="w-6 h-6 text-amber-500 mx-auto" />
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Google Maps key is not configured
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Enable Google Maps Platform in the workspace settings to plot your queued and applied internships interactively.
        </p>
      </div>
    );
  }

  return (
    <section className="bg-white dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B] rounded-lg overflow-hidden">
      {/* Map Controls & Semantic Legend Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-[#232B3B] bg-slate-50/70 dark:bg-[#0E121B] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-blue-500 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {contextLabel}
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
              · {cityGroups.length} {cityGroups.length === 1 ? 'city' : 'cities'} · {scopedJobs.length}{' '}
              {scopedJobs.length === 1 ? 'role' : 'roles'}
            </span>
            {geocoding && (
              <span className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 whitespace-nowrap">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Locating cities...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Stage Scope Switcher */}
            <div
              role="group"
              aria-label="Filter mapped internships by stage"
              className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-[#121721] border border-slate-200 dark:border-[#232B3B]"
            >
              {(
                [
                  { id: 'queue_and_applied', label: 'Queue & Applied' },
                  { id: 'queued_only', label: 'Queued / Ready' },
                  { id: 'applied_only', label: 'Applied+' },
                  { id: 'all_active', label: 'All Active' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setScope(opt.id);
                    setSelectedGroupKey(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    scope === opt.id
                      ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              aria-pressed={internshipsOnly}
              onClick={() => setInternshipsOnly((prev) => !prev)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                internshipsOnly
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-white dark:bg-[#121721] border-slate-200 dark:border-[#232B3B] text-slate-700 dark:text-slate-300 hover:border-blue-500'
              }`}
            >
              Internships Only
            </button>
          </div>
        </div>

        {/* Explicit Pin Color Legend (Accessible Text + Color Pairing) */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {PIPELINE_STATUSES.map((st) => {
              const meta = STAGE_PIN_META[st];
              return (
                <span key={st} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className={`w-2.5 h-2.5 rounded-sm ${meta.dot}`} aria-hidden="true" />
                  <span>{meta.label}</span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    ({stageCounts[st] || 0})
                  </span>
                </span>
              );
            })}
          </div>

          {geocodeError && (
            <div className="inline-flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <span>{geocodeError}</span>
              <button
                type="button"
                onClick={handleRetryGeocode}
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Interactive Google Map + City & Remote Companion Rail */}
      {scopedJobs.length === 0 ? (
        <div className="py-14 px-6 text-center space-y-2">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No {internshipsOnly ? 'internships' : 'applications'} in this stage view yet.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Queue roles from your Job Feed (including Summer 2027 GitHub, Y Combinator, and Built In hubs) or switch the stage filter above to plot them on Google Maps.
          </p>
          {onGoToFeed && (
            <div className="pt-2">
              <button
                type="button"
                onClick={onGoToFeed}
                className="px-3.5 py-2 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer"
              >
                Browse Job Feed &amp; Hubs
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Interactive Google Maps Canvas (Explicit Height - CF2) */}
          <div className="lg:col-span-8 xl:col-span-9 h-[520px] w-full relative border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#232B3B]">
            <APIProvider
              apiKey={MAPS_API_KEY}
              libraries={['marker']}
              language="en"
              region="US"
            >
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                defaultCenter={{ lat: 39.8283, lng: -98.5795 }}
                defaultZoom={4}
                gestureHandling="greedy"
                mapTypeControl={false}
                streetViewControl={false}
                fullscreenControl={true}
                className="w-full h-full"
                onClick={() => setSelectedGroupKey(null)}
              >
                <MapBoundsController groups={cityGroups} selectedGroup={selectedGroup} />
                {cityGroups.map((group) => (
                  <CityMarker
                    key={group.key}
                    group={group}
                    isSelected={selectedGroupKey === group.key}
                    onSelect={(k) => setSelectedGroupKey(k)}
                    onClose={() => setSelectedGroupKey(null)}
                    onOpenWorkbench={onOpenWorkbench}
                    onUpdateStatus={onUpdateStatus}
                  />
                ))}
              </GoogleMap>
            </APIProvider>
          </div>

          {/* Right Companion Rail: Mapped Cities + Remote Internships */}
          <aside className="lg:col-span-4 xl:col-span-3 h-[520px] overflow-y-auto divide-y divide-slate-200 dark:divide-[#1E2636] bg-white dark:bg-[#121721]">
            {/* Mapped Cities Directory */}
            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Mapped Locations
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {cityGroups.length}
                </span>
              </div>

              {cityGroups.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  {geocoding
                    ? 'Resolving coordinates via Google Maps Geocoding...'
                    : 'No physical city addresses resolved in this filter.'}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {cityGroups.map((group) => {
                    const active = selectedGroupKey === group.key;
                    const meta = STAGE_PIN_META[group.dominantStatus] ?? STAGE_PIN_META.queued;
                    return (
                      <button
                        key={group.key}
                        type="button"
                        onClick={() => setSelectedGroupKey(group.key)}
                        className={`w-full text-left px-2.5 py-2 rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-400 dark:border-blue-600'
                            : 'bg-slate-50/70 dark:bg-[#0E121B] border-slate-200 dark:border-[#1E2636] hover:border-slate-300 dark:hover:border-[#2E3950]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {group.cityLabel}
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                            <span className={`w-2 h-2 rounded-sm ${meta.dot}`} aria-hidden="true" />
                            {group.jobs.length}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {group.jobs
                            .slice(0, 3)
                            .map((j) => j.company)
                            .join(' · ')}
                          {group.jobs.length > 3 ? ` +${group.jobs.length - 3}` : ''}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Remote Internships Companion List */}
            {remoteJobs.length > 0 && (
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <Globe className="w-3.5 h-3.5 text-emerald-500" />
                    Remote Roles
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {remoteJobs.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {remoteJobs.map((job) => (
                    <div
                      key={job.id}
                      className="px-2.5 py-2 rounded-md border border-slate-200 dark:border-[#1E2636] bg-slate-50/60 dark:bg-[#0E121B] space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(job.id)}
                          className="text-left min-w-0 group cursor-pointer"
                        >
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate">
                            {job.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {job.company} · {STATUS_LABELS[job.status]}
                          </p>
                        </button>
                        {job.applyUrl && (
                          <a
                            href={job.applyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${job.company} listing`}
                            className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 shrink-0"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Unmapped Location Strings Fallback */}
            {unmappedPhysicalJobs.length > 0 && (
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Other / Broad Locations
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {unmappedPhysicalJobs.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {unmappedPhysicalJobs.map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => onOpenWorkbench(job.id)}
                      className="w-full text-left px-2.5 py-2 rounded-md border border-slate-200 dark:border-[#1E2636] hover:border-blue-500 transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {job.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {job.company} · {WORK_MODE_LABELS[job.workMode]} · {job.location}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  );
};
