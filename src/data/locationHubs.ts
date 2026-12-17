import type { EducationStage, ExperienceLevel, JobApplication } from '../types';

export type LocationHubProvider = 'github' | 'yc' | 'builtin';

export interface LocationHubDefinition {
  id: string;
  name: string;
  shortName: string;
  provider: LocationHubProvider;
  providerLabel: string;
  city: string;
  state: string;
  stateAbbr: string;
  regionSummary: string;
  metroAliases: string[];
  canonicalUrl: string;
  supportsRadius: boolean;
  internshipFocused: boolean;
  sourceLabel: string;
  isDynamic?: boolean;
}

export interface ResolvedLocationHub extends LocationHubDefinition {
  resolvedUrl: string;
  effectiveRadiusMiles: number;
  matched: boolean;
  matchReason: string;
}

export const YC_WORK_AT_A_STARTUP_URL =
  'https://www.workatastartup.com/companies?demographic=any&hasEquity=any&hasSalary=any&industry=any&interviewProcess=any&layout=list-compact&sortBy=created_desc&tab=any&usVisaNotRequired=any';

export const CORE_LOCATION_HUBS: LocationHubDefinition[] = [
  {
    id: 'github-summer2027',
    name: 'Summer 2027 Internships',
    shortName: 'Summer 2027 GH',
    provider: 'github',
    providerLabel: 'GitHub',
    city: 'Nationwide',
    state: 'USA & Remote',
    stateAbbr: 'US',
    regionSummary: 'vanshb03 curated Summer 2027 SWE & tech internship index',
    metroAliases: [],
    canonicalUrl: 'https://github.com/vanshb03/Summer2027-Internships',
    supportsRadius: false,
    internshipFocused: true,
    sourceLabel: 'Summer 2027 GitHub',
  },
  {
    id: 'yc-internships',
    name: 'YC Work at a Startup',
    shortName: 'YC Startup',
    provider: 'yc',
    providerLabel: 'Y Combinator',
    city: 'Nationwide',
    state: 'SF · NYC · Remote',
    stateAbbr: 'YC',
    regionSummary: 'YC internships & customizable startup filters (sign in on site first)',
    metroAliases: ['san francisco', 'new york', 'bay area', 'sf', 'nyc'],
    canonicalUrl: YC_WORK_AT_A_STARTUP_URL,
    supportsRadius: false,
    internshipFocused: true,
    sourceLabel: 'YC Work at a Startup',
  },
  {
    id: 'builtin-austin',
    name: 'Built In Austin',
    shortName: 'Austin',
    provider: 'builtin',
    providerLabel: 'Built In',
    city: 'Austin',
    state: 'Texas',
    stateAbbr: 'TX',
    regionSummary: 'Austin, Round Rock, Cedar Park & Central TX tech',
    metroAliases: ['austin', 'round rock', 'cedar park', 'pflugerville', 'georgetown', 'san marcos', 'atx'],
    canonicalUrl: 'https://www.builtinaustin.com/jobs',
    supportsRadius: false,
    internshipFocused: false,
    sourceLabel: 'Built In Austin',
  },
  {
    id: 'builtin-seattle',
    name: 'Built In Seattle',
    shortName: 'Seattle',
    provider: 'builtin',
    providerLabel: 'Built In',
    city: 'Seattle',
    state: 'Washington',
    stateAbbr: 'WA',
    regionSummary: 'Seattle, Bellevue, Redmond & Puget Sound tech',
    metroAliases: ['seattle', 'bellevue', 'kirkland', 'redmond', 'renton', 'bothell', 'issaquah', 'everett', 'tacoma'],
    canonicalUrl: 'https://builtin.com/jobs?city=Seattle&state=Washington&country=USA&searcharea=25mi',
    supportsRadius: true,
    internshipFocused: false,
    sourceLabel: 'Built In Seattle',
  },
  {
    id: 'builtin-nyc',
    name: 'Built In New York',
    shortName: 'New York',
    provider: 'builtin',
    providerLabel: 'Built In',
    city: 'New York',
    state: 'New York',
    stateAbbr: 'NY',
    regionSummary: 'Manhattan, Brooklyn, Jersey City & Tri-State tech',
    metroAliases: ['new york', 'nyc', 'manhattan', 'brooklyn', 'queens', 'jersey city', 'hoboken', 'newark', 'white plains', 'stamford'],
    canonicalUrl: 'https://builtin.com/jobs?city=New+York&state=New+York&country=USA&searcharea=25mi',
    supportsRadius: true,
    internshipFocused: false,
    sourceLabel: 'Built In New York',
  },
  {
    id: 'builtin-sf',
    name: 'Built In San Francisco',
    shortName: 'San Francisco',
    provider: 'builtin',
    providerLabel: 'Built In',
    city: 'San Francisco',
    state: 'California',
    stateAbbr: 'CA',
    regionSummary: 'San Francisco, Peninsula, South Bay & East Bay',
    metroAliases: [
      'san francisco',
      'sf',
      'bay area',
      'oakland',
      'berkeley',
      'emeryville',
      'south san francisco',
      'san mateo',
      'redwood city',
      'menlo park',
      'palo alto',
      'mountain view',
      'sunnyvale',
      'santa clara',
      'cupertino',
      'san jose',
    ],
    canonicalUrl: 'https://builtin.com/jobs?city=San+Francisco&state=California&country=USA&searcharea=25mi',
    supportsRadius: true,
    internshipFocused: false,
    sourceLabel: 'Built In San Francisco',
  },
  {
    id: 'builtin-dfw',
    name: 'Built In Dallas–Fort Worth',
    shortName: 'Dallas–FW',
    provider: 'builtin',
    providerLabel: 'Built In',
    city: 'Dallas',
    state: 'Texas',
    stateAbbr: 'TX',
    regionSummary: 'Dallas, Fort Worth, Plano, Irving & Frisco corridor',
    metroAliases: [
      'dallas',
      'fort worth',
      'dallas-fort worth',
      'dfw',
      'plano',
      'irving',
      'richardson',
      'frisco',
      'arlington',
      'addison',
      'grapevine',
      'garland',
      'mckinney',
      'las colinas',
    ],
    canonicalUrl: 'https://builtin.com/jobs/dallas-fort-worth',
    supportsRadius: false,
    internshipFocused: false,
    sourceLabel: 'Built In DFW',
  },
];

// Additional US metros that automatically synthesize Built In search hubs when saved in Preferred Locations
const EXTRA_US_METROS: Array<{
  slug: string;
  city: string;
  state: string;
  stateAbbr: string;
  aliases: string[];
}> = [
  { slug: 'boston', city: 'Boston', state: 'Massachusetts', stateAbbr: 'MA', aliases: ['boston', 'cambridge', 'somerville', 'waltham'] },
  { slug: 'chicago', city: 'Chicago', state: 'Illinois', stateAbbr: 'IL', aliases: ['chicago', 'evanston', 'naperville'] },
  { slug: 'los-angeles', city: 'Los Angeles', state: 'California', stateAbbr: 'CA', aliases: ['los angeles', 'santa monica', 'culver city', 'pasadena', 'irvine', 'playa vista'] },
  { slug: 'denver', city: 'Denver', state: 'Colorado', stateAbbr: 'CO', aliases: ['denver', 'boulder', 'aurora', 'broomfield'] },
  { slug: 'atlanta', city: 'Atlanta', state: 'Georgia', stateAbbr: 'GA', aliases: ['atlanta', 'alpharetta', 'marietta', 'sandy springs'] },
  { slug: 'washington-dc', city: 'Washington', state: 'District of Columbia', stateAbbr: 'DC', aliases: ['washington', 'washington dc', 'arlington', 'reston', 'bethesda', 'tysons', 'mclean'] },
  { slug: 'houston', city: 'Houston', state: 'Texas', stateAbbr: 'TX', aliases: ['houston', 'the woodlands', 'sugar land'] },
  { slug: 'miami', city: 'Miami', state: 'Florida', stateAbbr: 'FL', aliases: ['miami', 'fort lauderdale', 'boca raton'] },
  { slug: 'philadelphia', city: 'Philadelphia', state: 'Pennsylvania', stateAbbr: 'PA', aliases: ['philadelphia', 'philly', 'conshohocken'] },
  { slug: 'san-diego', city: 'San Diego', state: 'California', stateAbbr: 'CA', aliases: ['san diego', 'la jolla', 'carlsbad'] },
  { slug: 'raleigh', city: 'Raleigh', state: 'North Carolina', stateAbbr: 'NC', aliases: ['raleigh', 'durham', 'chapel hill', 'cary'] },
  { slug: 'phoenix', city: 'Phoenix', state: 'Arizona', stateAbbr: 'AZ', aliases: ['phoenix', 'scottsdale', 'tempe', 'chandler'] },
  { slug: 'minneapolis', city: 'Minneapolis', state: 'Minnesota', stateAbbr: 'MN', aliases: ['minneapolis', 'st paul', 'saint paul'] },
  { slug: 'portland', city: 'Portland', state: 'Oregon', stateAbbr: 'OR', aliases: ['portland', 'beaverton', 'hillsboro'] },
  { slug: 'salt-lake-city', city: 'Salt Lake City', state: 'Utah', stateAbbr: 'UT', aliases: ['salt lake city', 'lehi', 'draper', 'provo'] },
];

export function buildBuiltInCityUrl(city: string, state: string, radiusMiles: number): string {
  const safeRadius = radiusMiles > 0 ? Math.min(100, Math.max(5, Math.round(radiusMiles))) : 25;
  const params = new URLSearchParams({
    city,
    state,
    country: 'USA',
    searcharea: `${safeRadius}mi`,
  });
  return `https://builtin.com/jobs?${params.toString()}`;
}

export function resolveLocationHubs(params: {
  preferredLocations: string[];
  locationLeniencyMiles: number;
  experienceLevels?: ExperienceLevel[];
  educationStage?: EducationStage;
}): ResolvedLocationHub[] {
  const {
    preferredLocations,
    locationLeniencyMiles,
    experienceLevels = [],
    educationStage = 'any',
  } = params;

  const effectiveRadius = locationLeniencyMiles > 0 ? locationLeniencyMiles : 25;
  const normalizedPrefs = preferredLocations
    .map((loc) => loc.trim())
    .filter(Boolean)
    .map((raw) => ({
      raw,
      lower: raw.toLowerCase(),
      cityPart: raw.split(',')[0].trim().toLowerCase(),
    }));

  const wantsInternships =
    experienceLevels.includes('internship') ||
    educationStage === 'bs_undergrad' ||
    experienceLevels.length === 0;

  const resolvedCore: ResolvedLocationHub[] = CORE_LOCATION_HUBS.map((hub) => {
    const resolvedUrl = hub.supportsRadius
      ? buildBuiltInCityUrl(hub.city, hub.state, effectiveRadius)
      : hub.canonicalUrl;

    let matched = false;
    let matchReason = '';

    if (hub.internshipFocused) {
      if (wantsInternships) {
        matched = true;
        matchReason =
          hub.provider === 'github'
            ? 'Matched · Summer 2027 Internship Scope'
            : 'Matched · Startup Internship Scope';
      }
    } else {
      for (const pref of normalizedPrefs) {
        const directHit =
          pref.cityPart === hub.city.toLowerCase() ||
          hub.metroAliases.some(
            (alias) => pref.cityPart === alias || pref.lower.includes(alias) || alias.includes(pref.cityPart)
          );
        if (directHit) {
          matched = true;
          matchReason =
            locationLeniencyMiles > 0
              ? `Matched · ${pref.raw} · ±${locationLeniencyMiles} mi`
              : `Matched · ${pref.raw}`;
          break;
        }
      }
    }

    return {
      ...hub,
      resolvedUrl,
      effectiveRadiusMiles: effectiveRadius,
      matched,
      matchReason,
    };
  });

  // Synthesize adaptive Built In hubs for any saved US metro not covered by the 5 core Built In hubs
  const coreAliases = new Set(
    CORE_LOCATION_HUBS.filter((h) => h.provider === 'builtin').flatMap((h) => h.metroAliases)
  );
  const dynamicHubs: ResolvedLocationHub[] = [];
  const addedExtraSlugs = new Set<string>();

  for (const pref of normalizedPrefs) {
    if (coreAliases.has(pref.cityPart)) continue;
    const extra = EXTRA_US_METROS.find(
      (m) =>
        m.aliases.includes(pref.cityPart) ||
        m.aliases.some((alias) => pref.lower.includes(alias))
    );
    if (!extra || addedExtraSlugs.has(extra.slug)) continue;
    addedExtraSlugs.add(extra.slug);

    const url = buildBuiltInCityUrl(extra.city, extra.state, effectiveRadius);
    dynamicHubs.push({
      id: `builtin-${extra.slug}`,
      name: `Built In ${extra.city}`,
      shortName: extra.city,
      provider: 'builtin',
      providerLabel: 'Built In',
      city: extra.city,
      state: extra.state,
      stateAbbr: extra.stateAbbr,
      regionSummary: `${extra.city}, ${extra.stateAbbr} metro tech companies`,
      metroAliases: extra.aliases,
      canonicalUrl: url,
      resolvedUrl: url,
      supportsRadius: true,
      internshipFocused: false,
      sourceLabel: `Built In ${extra.city}`,
      isDynamic: true,
      effectiveRadiusMiles: effectiveRadius,
      matched: true,
      matchReason:
        locationLeniencyMiles > 0
          ? `Auto-hub · ${pref.raw} · ±${locationLeniencyMiles} mi`
          : `Auto-hub · ${pref.raw}`,
    });
  }

  const all = [...resolvedCore, ...dynamicHubs];
  // Matched hubs prioritized first while preserving natural ordering inside each group
  return [
    ...all.filter((h) => h.matched),
    ...all.filter((h) => !h.matched),
  ];
}

export function findLocationHubById(
  hubId: string,
  radiusMiles = 25
): ResolvedLocationHub | null {
  const core = CORE_LOCATION_HUBS.find((h) => h.id === hubId);
  if (core) {
    return {
      ...core,
      resolvedUrl: core.supportsRadius
        ? buildBuiltInCityUrl(core.city, core.state, radiusMiles)
        : core.canonicalUrl,
      effectiveRadiusMiles: radiusMiles > 0 ? radiusMiles : 25,
      matched: true,
      matchReason: '',
    };
  }
  const extraSlug = hubId.replace(/^builtin-/, '');
  const extra = EXTRA_US_METROS.find((m) => m.slug === extraSlug);
  if (!extra) return null;
  const url = buildBuiltInCityUrl(extra.city, extra.state, radiusMiles);
  return {
    id: `builtin-${extra.slug}`,
    name: `Built In ${extra.city}`,
    shortName: extra.city,
    provider: 'builtin',
    providerLabel: 'Built In',
    city: extra.city,
    state: extra.state,
    stateAbbr: extra.stateAbbr,
    regionSummary: `${extra.city}, ${extra.stateAbbr} metro tech companies`,
    metroAliases: extra.aliases,
    canonicalUrl: url,
    resolvedUrl: url,
    supportsRadius: true,
    internshipFocused: false,
    sourceLabel: `Built In ${extra.city}`,
    isDynamic: true,
    effectiveRadiusMiles: radiusMiles > 0 ? radiusMiles : 25,
    matched: true,
    matchReason: '',
  };
}

export function jobMatchesHub(job: Pick<JobApplication, 'sourceLabel' | 'applyUrl' | 'location'>, hub: LocationHubDefinition): boolean {
  const src = (job.sourceLabel || '').toLowerCase();
  const url = (job.applyUrl || '').toLowerCase();
  const loc = (job.location || '').toLowerCase();

  if (hub.provider === 'github') {
    return src.includes('summer 2027') || src.includes('vanshb03') || url.includes('vanshb03/summer2027');
  }
  if (hub.provider === 'yc') {
    return src.includes('yc') || src.includes('y combinator') || url.includes('ycombinator.com') || url.includes('workatastartup.com');
  }
  // Built In city hubs: match explicit Built In sourceLabel OR metro match when source is Built In
  if (src === hub.sourceLabel.toLowerCase()) return true;
  if (
    (src.includes('built in') || src.includes('builtin') || url.includes('builtin')) &&
    (loc.includes(hub.city.toLowerCase()) || hub.metroAliases.some((a) => loc.includes(a)))
  ) {
    return true;
  }
  return false;
}
