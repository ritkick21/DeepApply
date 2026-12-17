import {
  detectRequiredEducation,
  isJobWithinEducationScope,
  type EducationStage,
  type RequiredEducation,
} from './atsScoring.ts';
import {
  findLocationHubById,
  type ResolvedLocationHub,
} from '../src/data/locationHubs.ts';

export type ExperienceLevel = 'internship' | 'entry' | 'mid' | 'senior' | 'staff';

export interface PublicJobCandidate {
  title: string;
  company: string;
  location: string;
  workMode: 'remote' | 'hybrid' | 'onsite';
  experienceLevel: ExperienceLevel;
  requiredEducation: RequiredEducation;
  locationMatchNote: string;
  salaryRange: string;
  applyUrl: string;
  sourceLabel: string;
  postedDate: string;
  description: string;
  requiredSkills: string[];
  matchScore: number;
}

export function classifyExperienceLevel(title: string, description = ''): ExperienceLevel {
  const t = title.toLowerCase();
  const headDesc = description.toLowerCase().slice(0, 600);

  if (
    /\b(intern|internship|co-op|coop|student\s+researcher|university\s+intern|summer\s+20\d{2}\s+intern|fall\s+20\d{2}\s+intern|spring\s+20\d{2}\s+intern|winter\s+20\d{2}\s+intern)\b/i.test(
      t
    ) ||
    /\b(internship|co-op\s+program|currently\s+enrolled\s+in\s+a\s+(?:bachelor|master|phd))\b/i.test(
      headDesc
    )
  ) {
    return 'internship';
  }
  if (
    /\b(new\s+grad|university\s+grad|entry[\s-]level|early\s+career|junior|jr\.?|associate\s+engineer|engineer\s+i\b|developer\s+i\b|l3\b|ic1\b)\b/i.test(
      t
    )
  ) {
    return 'entry';
  }
  if (
    /\b(staff|principal|distinguished|fellow|architect|director|vp\b|vice\s+president|head\s+of|engineering\s+manager|tech\s+lead|team\s+lead)\b/i.test(
      t
    )
  ) {
    return 'staff';
  }
  if (/\b(senior|sr\.?|lead\b|iii\b|l5\b|ic4\b)\b/i.test(t)) {
    return 'senior';
  }
  return 'mid';
}

export interface PublicBoardResult {
  jobs: PublicJobCandidate[];
  sources: Array<{ url: string; title?: string }>;
}

// Metro proximity table mapping desired hub cities to neighboring municipalities with approximate distance in miles
const METRO_RINGS: Record<string, Array<{ city: string; miles: number }>> = {
  'san francisco': [
    { city: 'south san francisco', miles: 10 },
    { city: 'oakland', miles: 12 },
    { city: 'berkeley', miles: 14 },
    { city: 'emeryville', miles: 11 },
    { city: 'daly city', miles: 8 },
    { city: 'san mateo', miles: 20 },
    { city: 'redwood city', miles: 27 },
    { city: 'menlo park', miles: 30 },
    { city: 'palo alto', miles: 33 },
    { city: 'mountain view', miles: 38 },
    { city: 'sunnyvale', miles: 42 },
    { city: 'santa clara', miles: 45 },
    { city: 'cupertino', miles: 46 },
    { city: 'san jose', miles: 48 },
    { city: 'bay area', miles: 15 },
    { city: 'sf', miles: 0 },
  ],
  seattle: [
    { city: 'bellevue', miles: 10 },
    { city: 'kirkland', miles: 12 },
    { city: 'redmond', miles: 16 },
    { city: 'renton', miles: 13 },
    { city: 'bothell', miles: 18 },
    { city: 'issaquah', miles: 17 },
    { city: 'everett', miles: 28 },
    { city: 'tacoma', miles: 34 },
  ],
  'new york': [
    { city: 'nyc', miles: 0 },
    { city: 'manhattan', miles: 0 },
    { city: 'brooklyn', miles: 6 },
    { city: 'queens', miles: 10 },
    { city: 'jersey city', miles: 5 },
    { city: 'hoboken', miles: 4 },
    { city: 'newark', miles: 14 },
    { city: 'white plains', miles: 28 },
    { city: 'stamford', miles: 38 },
  ],
  austin: [
    { city: 'round rock', miles: 19 },
    { city: 'cedar park', miles: 20 },
    { city: 'pflugerville', miles: 17 },
    { city: 'georgetown', miles: 28 },
    { city: 'san marcos', miles: 32 },
  ],
  dallas: [
    { city: 'dfw', miles: 0 },
    { city: 'dallas-fort worth', miles: 0 },
    { city: 'irving', miles: 12 },
    { city: 'las colinas', miles: 13 },
    { city: 'addison', miles: 14 },
    { city: 'richardson', miles: 15 },
    { city: 'garland', miles: 16 },
    { city: 'plano', miles: 20 },
    { city: 'arlington', miles: 21 },
    { city: 'grapevine', miles: 22 },
    { city: 'frisco', miles: 28 },
    { city: 'fort worth', miles: 32 },
    { city: 'mckinney', miles: 33 },
  ],
  'fort worth': [
    { city: 'dfw', miles: 0 },
    { city: 'dallas-fort worth', miles: 0 },
    { city: 'arlington', miles: 14 },
    { city: 'grapevine', miles: 23 },
    { city: 'irving', miles: 25 },
    { city: 'dallas', miles: 32 },
    { city: 'plano', miles: 45 },
    { city: 'frisco', miles: 48 },
  ],
  boston: [
    { city: 'cambridge', miles: 4 },
    { city: 'somerville', miles: 5 },
    { city: 'brookline', miles: 5 },
    { city: 'waltham', miles: 12 },
    { city: 'newton', miles: 10 },
    { city: 'burlington', miles: 18 },
    { city: 'quincy', miles: 10 },
    { city: 'worcester', miles: 47 },
  ],
  'los angeles': [
    { city: 'santa monica', miles: 15 },
    { city: 'culver city', miles: 11 },
    { city: 'beverly hills', miles: 11 },
    { city: 'burbank', miles: 12 },
    { city: 'pasadena', miles: 11 },
    { city: 'el segundo', miles: 16 },
    { city: 'playa vista', miles: 14 },
    { city: 'glendale', miles: 10 },
    { city: 'irvine', miles: 40 },
    { city: 'costa mesa', miles: 41 },
    { city: 'la', miles: 0 },
  ],
  chicago: [
    { city: 'evanston', miles: 14 },
    { city: 'oak park', miles: 10 },
    { city: 'skokie', miles: 15 },
    { city: 'schaumburg', miles: 31 },
    { city: 'naperville', miles: 33 },
    { city: 'oak brook', miles: 19 },
  ],
  denver: [
    { city: 'aurora', miles: 10 },
    { city: 'lakewood', miles: 8 },
    { city: 'englewood', miles: 9 },
    { city: 'broomfield', miles: 18 },
    { city: 'boulder', miles: 29 },
    { city: 'golden', miles: 16 },
  ],
  washington: [
    { city: 'arlington', miles: 5 },
    { city: 'alexandria', miles: 8 },
    { city: 'bethesda', miles: 9 },
    { city: 'tysons', miles: 14 },
    { city: 'mclean', miles: 12 },
    { city: 'reston', miles: 22 },
    { city: 'silver spring', miles: 9 },
    { city: 'dc', miles: 0 },
  ],
  atlanta: [
    { city: 'decatur', miles: 7 },
    { city: 'sandy springs', miles: 15 },
    { city: 'marietta', miles: 20 },
    { city: 'alpharetta', miles: 26 },
    { city: 'roswell', miles: 22 },
  ],
  'san jose': [
    { city: 'santa clara', miles: 5 },
    { city: 'sunnyvale', miles: 10 },
    { city: 'cupertino', miles: 10 },
    { city: 'mountain view', miles: 14 },
    { city: 'palo alto', miles: 18 },
    { city: 'menlo park', miles: 22 },
    { city: 'fremont', miles: 18 },
    { city: 'san francisco', miles: 48 },
    { city: 'bay area', miles: 15 },
  ],
  toronto: [
    { city: 'mississauga', miles: 18 },
    { city: 'markham', miles: 19 },
    { city: 'north york', miles: 10 },
    { city: 'vaughan', miles: 20 },
    { city: 'oakville', miles: 25 },
    { city: 'waterloo', miles: 68 },
  ],
  london: [
    { city: 'canary wharf', miles: 5 },
    { city: 'shoreditch', miles: 3 },
    { city: 'reading', miles: 40 },
    { city: 'cambridge', miles: 55 },
    { city: 'oxford', miles: 58 },
  ],
};

const KNOWN_SKILLS = [
  'Python', 'TypeScript', 'JavaScript', 'React', 'Next.js', 'Node.js', 'Go', 'Rust',
  'Java', 'C++', 'C#', 'Kotlin', 'Swift', 'Ruby', 'SQL', 'PostgreSQL', 'MySQL',
  'MongoDB', 'Redis', 'Kafka', 'Spark', 'Flink', 'PyTorch', 'TensorFlow', 'JAX',
  'CUDA', 'LLM', 'RAG', 'Machine Learning', 'Deep Learning', 'NLP', 'Computer Vision',
  'Kubernetes', 'Docker', 'AWS', 'GCP', 'Azure', 'Terraform', 'GraphQL', 'REST',
  'gRPC', 'FastAPI', 'Django', 'Distributed Systems', 'MLOps', 'Airflow', 'dbt',
  'Snowflake', 'Databricks', 'Tailwind CSS', 'Vue', 'Angular', 'Linux', 'CI/CD',
];

const GREENHOUSE_BOARDS: Array<{ slug: string; company: string }> = [
  { slug: 'anthropic', company: 'Anthropic' },
  { slug: 'stripe', company: 'Stripe' },
  { slug: 'databricks', company: 'Databricks' },
  { slug: 'figma', company: 'Figma' },
  { slug: 'cloudflare', company: 'Cloudflare' },
  { slug: 'discord', company: 'Discord' },
  { slug: 'airbnb', company: 'Airbnb' },
  { slug: 'scaleai', company: 'Scale AI' },
  { slug: 'roblox', company: 'Roblox' },
  { slug: 'coinbase', company: 'Coinbase' },
  { slug: 'datadog', company: 'Datadog' },
  { slug: 'duolingo', company: 'Duolingo' },
  { slug: 'pinterest', company: 'Pinterest' },
  { slug: 'samsara', company: 'Samsara' },
  { slug: 'verkada', company: 'Verkada' },
  { slug: 'ramp', company: 'Ramp' },
];

export function stripHtmlToText(html: string): string {
  return html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|br|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractSkillsFromText(text: string): string[] {
  const lower = text.toLowerCase();
  const matched: string[] = [];
  for (const skill of KNOWN_SKILLS) {
    const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = /^[a-z0-9\s]+$/.test(skill.toLowerCase())
      ? new RegExp(`\\b${escaped}\\b`, 'i')
      : new RegExp(escaped, 'i');
    if (regex.test(lower)) {
      matched.push(skill);
    }
    if (matched.length >= 12) break;
  }
  return matched;
}

function computeSkillMatchScore(
  requiredSkills: string[],
  baseSkills: string[],
  titleScore: number
): number {
  const baseLower = new Set(baseSkills.map((s) => s.toLowerCase().trim()).filter(Boolean));
  if (baseLower.size === 0 || requiredSkills.length === 0) {
    return Math.min(92, Math.max(62, 65 + Math.round(titleScore * 18)));
  }
  let overlap = 0;
  for (const req of requiredSkills) {
    const rl = req.toLowerCase();
    if (baseLower.has(rl) || Array.from(baseLower).some((b) => b.includes(rl) || rl.includes(b))) {
      overlap++;
    }
  }
  const ratio = overlap / Math.max(1, Math.min(requiredSkills.length, 8));
  return Math.min(97, Math.max(48, Math.round(52 + ratio * 38 + titleScore * 8)));
}

function evaluateLocationMatch(
  jobLocation: string,
  preferredLocations: string[],
  leniencyMiles: number
): { matched: boolean; workMode: 'remote' | 'hybrid' | 'onsite'; note: string } {
  const locLower = jobLocation.toLowerCase();
  const isRemote = /\bremote\b|\banywhere\b|\bdistributed\b|\bworldwide\b/i.test(locLower);
  const isHybrid = /\bhybrid\b/i.test(locLower);

  if (isRemote && !isHybrid) {
    return { matched: true, workMode: 'remote', note: 'Remote eligible' };
  }

  const detectedMode: 'remote' | 'hybrid' | 'onsite' = isHybrid ? 'hybrid' : 'onsite';

  if (preferredLocations.length === 0) {
    return {
      matched: true,
      workMode: detectedMode,
      note: isHybrid ? 'Hybrid location' : 'On-site location',
    };
  }

  for (const pref of preferredLocations) {
    const prefCity = pref.split(',')[0].trim().toLowerCase();
    if (!prefCity) continue;

    if (locLower.includes(prefCity)) {
      return {
        matched: true,
        workMode: detectedMode,
        note: `Exact match (${pref})`,
      };
    }

    if (leniencyMiles > 0) {
      const ring = METRO_RINGS[prefCity] || [];
      for (const neighbor of ring) {
        if (neighbor.miles <= leniencyMiles && locLower.includes(neighbor.city)) {
          return {
            matched: true,
            workMode: detectedMode,
            note:
              neighbor.miles === 0
                ? `Exact match (${pref})`
                : `Within ±${leniencyMiles} mi of ${pref} (~${neighbor.miles} mi)`,
          };
        }
      }
    }
  }

  if (isRemote) {
    return { matched: true, workMode: 'remote', note: 'Remote eligible' };
  }

  return { matched: false, workMode: detectedMode, note: '' };
}

function scoreTitleRelevance(title: string, description: string, queryTerms: string[]): number {
  const tLower = title.toLowerCase();
  const dLower = description.toLowerCase().slice(0, 1200);
  if (queryTerms.length === 0) return 0.5;
  let hits = 0;
  for (const term of queryTerms) {
    if (tLower.includes(term)) hits += 2;
    else if (dLower.includes(term)) hits += 0.6;
  }
  return Math.min(1, hits / Math.max(2, queryTerms.length * 1.4));
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5000): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'DeepApply/1.0' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchTextWithTimeout(url: string, timeoutMs = 6500): Promise<string> {
  const res = await fetch(url, {
    headers: {
      Accept: 'text/html,text/plain,application/xhtml+xml,*/*',
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// --- Live Parser 1: vanshb03/Summer2027-Internships GitHub README ---

interface ParsedGithubRow {
  company: string;
  role: string;
  locations: string[];
  applyUrl: string;
  postedDate: string;
}

let cachedSummer2027Rows: { fetchedAt: number; rows: ParsedGithubRow[] } | null = null;
const SUMMER2027_CACHE_TTL_MS = 10 * 60 * 1000;

function extractFirstHref(cellHtml: string): string {
  // Prefer direct ATS / company links over helper badge links when multiple <a> tags exist
  const matches = Array.from(cellHtml.matchAll(/href=["']([^"']+)["']/gi)).map((m) => m[1]);
  const mdLinks = Array.from(cellHtml.matchAll(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi)).map((m) => m[1]);
  const all = [...matches, ...mdLinks].filter((u) => /^https?:\/\//i.test(u));
  if (all.length === 0) return '';
  const direct = all.find(
    (u) => !/simplify\.jobs\/p\//i.test(u) && !/github\.com\/vanshb03/i.test(u)
  );
  return direct || all[0];
}

function cleanCellText(raw: string): string {
  return stripHtmlToText(
    raw
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLocationCell(raw: string): string[] {
  // Strip <summary>...</summary> wrappers so multi-location <details> reveals all cities
  const unwrapped = raw
    .replace(/<summary>[\s\S]*?<\/summary>/gi, '')
    .replace(/<\/?details>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n');

  const lines = stripHtmlToText(unwrapped)
    .split(/\n|;|\|/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 2 && !/^\d+\s+locations?$/i.test(s));

  return lines.length > 0 ? Array.from(new Set(lines)) : ['United States'];
}

function parseSummer2027Readme(markdown: string): ParsedGithubRow[] {
  const rows: ParsedGithubRow[] = [];
  let lastCompany = '';

  // Format A: HTML <table> rows (common in Simplify / vanshb03 repos)
  const trMatches = markdown.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trMatches) {
    if (/<th\b/i.test(tr)) continue;
    const cells = Array.from(tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) => m[1]);
    if (cells.length < 4) continue;
    const linkCell = cells[3] || '';
    if (linkCell.includes('🔒') || /closed/i.test(cleanCellText(linkCell))) continue;

    let company = cleanCellText(cells[0] || '');
    if (!company || company === '↳' || /^↳/.test(company)) {
      company = lastCompany;
    } else {
      company = company.replace(/[🔥🛂🇺🇸🎓]/g, '').trim();
      lastCompany = company;
    }
    const role = cleanCellText(cells[1] || '').replace(/[🔥🛂🇺🇸🎓]/g, '').trim();
    const locations = parseLocationCell(cells[2] || '');
    const applyUrl = extractFirstHref(linkCell) || extractFirstHref(cells[0] || '');
    const postedDate = cleanCellText(cells[4] || '') || 'Active';

    if (company && role && applyUrl) {
      rows.push({ company, role, locations, applyUrl, postedDate });
    }
  }

  // Format B: Standard Markdown pipe tables (| Company | Role | Location | Application | Age |)
  if (rows.length === 0) {
    const lines = markdown.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
      if (/^\|\s*:?-{2,}/.test(trimmed)) continue;
      const parts = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (parts.length < 4) continue;
      const firstLower = cleanCellText(parts[0]).toLowerCase();
      if (firstLower === 'company' || firstLower === 'name') continue;
      const linkCell = parts[3] || '';
      if (linkCell.includes('🔒')) continue;

      let company = cleanCellText(parts[0]);
      if (!company || company === '↳' || /^↳/.test(company)) {
        company = lastCompany;
      } else {
        company = company.replace(/[🔥🛂🇺🇸🎓]/g, '').trim();
        lastCompany = company;
      }
      const role = cleanCellText(parts[1]).replace(/[🔥🛂🇺🇸🎓]/g, '').trim();
      const locations = parseLocationCell(parts[2]);
      const applyUrl = extractFirstHref(linkCell) || extractFirstHref(parts[0]);
      const postedDate = cleanCellText(parts[4] || '') || 'Active';

      if (company && role && applyUrl) {
        rows.push({ company, role, locations, applyUrl, postedDate });
      }
    }
  }

  return rows;
}

export async function fetchSummer2027GithubInternships(params: {
  targetRoles: string[];
  workModes: Array<'remote' | 'hybrid' | 'onsite'>;
  preferredLocations: string[];
  locationLeniencyMiles: number;
  educationStage?: EducationStage;
  customQuery?: string;
  baseSkills?: string[];
  maxResults?: number;
}): Promise<PublicBoardResult> {
  const {
    targetRoles,
    workModes,
    preferredLocations,
    locationLeniencyMiles,
    educationStage = 'any',
    customQuery = '',
    baseSkills = [],
    maxResults = 14,
  } = params;

  const repoUrl = 'https://github.com/vanshb03/Summer2027-Internships';
  const rawUrls = [
    'https://raw.githubusercontent.com/vanshb03/Summer2027-Internships/dev/README.md',
    'https://raw.githubusercontent.com/vanshb03/Summer2027-Internships/main/README.md',
  ];

  let parsedRows: ParsedGithubRow[] = [];
  if (
    cachedSummer2027Rows &&
    Date.now() - cachedSummer2027Rows.fetchedAt < SUMMER2027_CACHE_TTL_MS
  ) {
    parsedRows = cachedSummer2027Rows.rows;
  } else {
    for (const rawUrl of rawUrls) {
      try {
        const md = await fetchTextWithTimeout(rawUrl, 6000);
        const rows = parseSummer2027Readme(md);
        if (rows.length > 0) {
          parsedRows = rows;
          cachedSummer2027Rows = { fetchedAt: Date.now(), rows };
          break;
        }
      } catch {
        // Try next branch
      }
    }
  }

  if (parsedRows.length === 0) {
    return { jobs: [], sources: [] };
  }

  const allowedModes = new Set(workModes.length > 0 ? workModes : ['remote', 'hybrid', 'onsite']);
  const stopWords = new Set(['and', 'or', 'the', 'for', 'of', 'in', 'at', 'with', 'summer', '2027', 'intern', 'internship']);
  const queryTerms = Array.from(
    new Set(
      [customQuery, ...targetRoles]
        .join(' ')
        .toLowerCase()
        .split(/[^a-z0-9+#]+/)
        .filter((w) => w.length >= 2 && !stopWords.has(w))
    )
  ).slice(0, 12);

  const scored: Array<PublicJobCandidate & { _rank: number }> = [];

  for (let idx = 0; idx < parsedRows.length; idx++) {
    const row = parsedRows[idx];
    const reqEdu = detectRequiredEducation(row.role, '');
    const scopeCheck = isJobWithinEducationScope({
      title: row.role,
      description: `Summer 2027 Internship at ${row.company}. Role: ${row.role}. Locations: ${row.locations.join(', ')}.`,
      experienceLevel: 'internship',
      requiredEducation: reqEdu,
      educationStage,
      explicitExperienceLevels: ['internship'],
    });
    if (!scopeCheck.eligible) continue;

    // Pick best matching location among multi-location rows
    let chosenLoc = row.locations[0] || 'United States';
    let bestLocEval = evaluateLocationMatch(chosenLoc, preferredLocations, locationLeniencyMiles);
    for (const locOption of row.locations) {
      const ev = evaluateLocationMatch(locOption, preferredLocations, locationLeniencyMiles);
      if (ev.matched && allowedModes.has(ev.workMode)) {
        chosenLoc = locOption;
        bestLocEval = ev;
        break;
      }
    }

    const locationMatched = bestLocEval.matched && allowedModes.has(bestLocEval.workMode);
    // If the user has saved locations, prefer matched locations strongly, but keep high-relevance nationwide roles as fallback if strict pool is thin
    const titleScore = scoreTitleRelevance(row.role, `${row.company} ${row.role}`, queryTerms);
    if (customQuery.trim() && titleScore < 0.15 && !row.company.toLowerCase().includes(customQuery.trim().toLowerCase())) {
      continue;
    }

    const skills = extractSkillsFromText(`${row.role} ${row.company}`);
    const matchScore = computeSkillMatchScore(skills, baseSkills, Math.max(0.45, titleScore));
    const recencyBoost = Math.max(0, 20 - idx * 0.15);

    const displayLocation =
      row.locations.length > 1 && !locationMatched
        ? `${chosenLoc} (+${row.locations.length - 1} more)`
        : chosenLoc;

    scored.push({
      title: row.role.slice(0, 200),
      company: row.company.slice(0, 160),
      location: displayLocation.slice(0, 160),
      workMode: bestLocEval.workMode,
      experienceLevel: 'internship',
      requiredEducation: reqEdu,
      locationMatchNote: locationMatched
        ? bestLocEval.note
        : `Summer 2027 index (${row.locations.slice(0, 2).join(' / ')})`,
      salaryRange: '',
      applyUrl: row.applyUrl.slice(0, 1000),
      sourceLabel: 'Summer 2027 GitHub',
      postedDate: row.postedDate.slice(0, 40) || 'Active',
      description: `Summer 2027 Internship opening at ${row.company} for ${row.role}. Listed locations: ${row.locations.join(', ')}. Sourced live from vanshb03/Summer2027-Internships.`,
      requiredSkills: skills.length > 0 ? skills : ['Software Engineering', 'Internship'],
      matchScore,
      _rank: (locationMatched ? 100 : 10) + titleScore * 45 + matchScore * 0.35 + recencyBoost,
    });
  }

  scored.sort((a, b) => b._rank - a._rank);

  // If preferredLocations were provided and we have enough location-matched roles, prefer them first
  const seen = new Set<string>();
  const finalJobs: PublicJobCandidate[] = [];
  for (const item of scored) {
    const key = `${item.company.toLowerCase()}::${item.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { _rank: _unused, ...clean } = item;
    finalJobs.push(clean);
    if (finalJobs.length >= maxResults) break;
  }

  return {
    jobs: finalJobs,
    sources: [
      {
        url: repoUrl,
        title: 'vanshb03/Summer2027-Internships (GitHub)',
      },
    ],
  };
}

// --- Live Parser 2: Built In & Y Combinator JSON-LD / HTML Extraction ---

function extractJsonLdJobPostings(html: string): Array<Record<string, unknown>> {
  const postings: Array<Record<string, unknown>> = [];
  const scripts = Array.from(
    html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
  );

  const collect = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) collect(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const typeVal = obj['@type'];
    if (
      typeVal === 'JobPosting' ||
      (Array.isArray(typeVal) && typeVal.includes('JobPosting'))
    ) {
      postings.push(obj);
      return;
    }
    if (Array.isArray(obj['@graph'])) collect(obj['@graph']);
    if (Array.isArray(obj.itemListElement)) {
      for (const el of obj.itemListElement) {
        if (el && typeof el === 'object') {
          const item = (el as Record<string, unknown>).item ?? el;
          collect(item);
        }
      }
    }
  };

  for (const m of scripts) {
    try {
      const parsed = JSON.parse(m[1].trim());
      collect(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return postings;
}

async function fetchHubHtmlJobs(params: {
  hub: ResolvedLocationHub;
  queryTerms: string[];
  allowedModes: Set<'remote' | 'hybrid' | 'onsite'>;
  allowedLevels: Set<ExperienceLevel>;
  experienceLevels: ExperienceLevel[];
  educationStage: EducationStage;
  baseSkills: string[];
}): Promise<Array<PublicJobCandidate & { _rank: number }>> {
  const {
    hub,
    queryTerms,
    allowedModes,
    allowedLevels,
    experienceLevels,
    educationStage,
    baseSkills,
  } = params;

  const results: Array<PublicJobCandidate & { _rank: number }> = [];

  try {
    const html = await fetchTextWithTimeout(hub.resolvedUrl, 6000);
    const jsonLdJobs = extractJsonLdJobPostings(html);

    for (const item of jsonLdJobs.slice(0, 30)) {
      const title = String(item.title || '').trim();
      const org = item.hiringOrganization as { name?: string } | undefined;
      const company = String(org?.name || '').trim();
      const applyUrl = String(item.url || hub.resolvedUrl).trim();
      if (!title || !company) continue;

      const rawDesc = stripHtmlToText(String(item.description || '')).slice(0, 6000);
      const expLevel = hub.internshipFocused
        ? 'internship'
        : classifyExperienceLevel(title, rawDesc);
      if (allowedLevels.size > 0 && !allowedLevels.has(expLevel)) continue;

      const reqEdu = detectRequiredEducation(title, rawDesc);
      const scopeCheck = isJobWithinEducationScope({
        title,
        description: rawDesc,
        experienceLevel: expLevel,
        requiredEducation: reqEdu,
        educationStage,
        explicitExperienceLevels: experienceLevels,
      });
      if (!scopeCheck.eligible) continue;

      const jobLoc = item.jobLocation as
        | { address?: { addressLocality?: string; addressRegion?: string } }
        | Array<{ address?: { addressLocality?: string; addressRegion?: string } }>
        | undefined;
      const firstAddr = Array.isArray(jobLoc) ? jobLoc[0]?.address : jobLoc?.address;
      const locParts = [firstAddr?.addressLocality, firstAddr?.addressRegion].filter(Boolean);
      const isRemote =
        String(item.jobLocationType || '').toUpperCase() === 'TELECOMMUTE' ||
        /\bremote\b/i.test(locParts.join(', '));
      const locStr =
        locParts.length > 0
          ? locParts.join(', ')
          : isRemote
          ? 'Remote'
          : hub.city !== 'Nationwide'
          ? `${hub.city}, ${hub.stateAbbr}`
          : 'United States';

      const workMode: 'remote' | 'hybrid' | 'onsite' = isRemote
        ? 'remote'
        : /\bhybrid\b/i.test(rawDesc.slice(0, 500))
        ? 'hybrid'
        : 'onsite';
      if (!allowedModes.has(workMode)) continue;

      const titleScore = scoreTitleRelevance(title, rawDesc, queryTerms);
      const skills = extractSkillsFromText(`${title}\n${rawDesc}`);
      const matchScore = computeSkillMatchScore(skills, baseSkills, Math.max(0.4, titleScore));

      results.push({
        title: title.slice(0, 200),
        company: company.slice(0, 160),
        location: locStr.slice(0, 160),
        workMode,
        experienceLevel: expLevel,
        requiredEducation: reqEdu,
        locationMatchNote:
          workMode === 'remote'
            ? `Remote eligible · ${hub.name}`
            : `Hub match (${hub.name})`,
        salaryRange: '',
        applyUrl: applyUrl.startsWith('http') ? applyUrl.slice(0, 1000) : hub.resolvedUrl,
        sourceLabel: hub.sourceLabel,
        postedDate: String(item.datePosted || 'Active').slice(0, 10),
        description: rawDesc || `${title} at ${company} (${locStr}). Discovered via ${hub.name}.`,
        requiredSkills: skills,
        matchScore,
        _rank: 95 + titleScore * 50 + matchScore * 0.4,
      });
    }
  } catch {
    // Hub HTML may rate-limit or render client-side; caller falls back cleanly to metro boards / Gemini Search
  }

  return results;
}

export async function discoverFromPublicJobBoards(params: {
  targetRoles: string[];
  workModes: Array<'remote' | 'hybrid' | 'onsite'>;
  experienceLevels?: ExperienceLevel[];
  educationStage?: EducationStage;
  preferredLocations: string[];
  locationLeniencyMiles: number;
  customQuery?: string;
  baseSkills?: string[];
  hubId?: string;
}): Promise<PublicBoardResult> {
  const {
    targetRoles,
    workModes,
    experienceLevels = [],
    educationStage = 'any',
    preferredLocations,
    locationLeniencyMiles,
    customQuery = '',
    baseSkills = [],
    hubId,
  } = params;

  const focusedHub = hubId ? findLocationHubById(hubId, locationLeniencyMiles) : null;

  // Dedicated Summer 2027 GitHub hub request: return direct README matches first
  if (focusedHub?.provider === 'github') {
    const ghResult = await fetchSummer2027GithubInternships({
      targetRoles,
      workModes,
      preferredLocations,
      locationLeniencyMiles,
      educationStage,
      customQuery,
      baseSkills,
      maxResults: 14,
    });
    if (ghResult.jobs.length > 0) {
      return ghResult;
    }
  }

  const effectiveLocations =
    focusedHub && focusedHub.city !== 'Nationwide'
      ? [`${focusedHub.city}, ${focusedHub.stateAbbr}`]
      : preferredLocations;
  const effectiveLeniency =
    focusedHub && focusedHub.city !== 'Nationwide'
      ? Math.max(25, locationLeniencyMiles)
      : locationLeniencyMiles;

  const effectiveLevels: ExperienceLevel[] =
    focusedHub?.internshipFocused && experienceLevels.length === 0
      ? ['internship']
      : experienceLevels;

  const allowedModes = new Set<'remote' | 'hybrid' | 'onsite'>(
    workModes.length > 0 ? workModes : ['remote', 'hybrid', 'onsite']
  );
  const allowedLevels = new Set<ExperienceLevel>(effectiveLevels);
  const lookingForIntern = allowedLevels.has('internship') || Boolean(focusedHub?.internshipFocused);
  const primarySearchPhrase = (customQuery.trim() || targetRoles[0] || 'software engineer').trim();

  const stopWords = new Set(['and', 'or', 'the', 'for', 'of', 'in', 'at', 'with', 'senior', 'sr', 'jr', 'staff', 'lead']);
  const queryTerms = Array.from(
    new Set(
      [customQuery, ...targetRoles, ...(lookingForIntern ? ['intern', 'engineering', 'software'] : [])]
        .join(' ')
        .toLowerCase()
        .split(/[^a-z0-9+#]+/)
        .filter((w) => w.length >= 2 && !stopWords.has(w))
    )
  ).slice(0, 14);

  const candidates: Array<PublicJobCandidate & { _rank: number }> = [];
  const sources: Array<{ url: string; title?: string }> = [];

  const tasks: Array<Promise<void>> = [];

  // 0. If a specific Built In or YC hub is requested, query its live page JSON-LD first
  if (focusedHub && (focusedHub.provider === 'builtin' || focusedHub.provider === 'yc')) {
    tasks.push(
      fetchHubHtmlJobs({
        hub: focusedHub,
        queryTerms,
        allowedModes,
        allowedLevels,
        experienceLevels: effectiveLevels,
        educationStage,
        baseSkills,
      }).then((hubJobs) => {
        if (hubJobs.length > 0) {
          sources.push({ url: focusedHub.resolvedUrl, title: focusedHub.name });
          candidates.push(...hubJobs);
        }
      })
    );
  }

  // 0b. Blend Summer 2027 GitHub internships into general discovery when internship scope is active
  if (!focusedHub && (lookingForIntern || effectiveLevels.length === 0)) {
    tasks.push(
      fetchSummer2027GithubInternships({
        targetRoles,
        workModes,
        preferredLocations: effectiveLocations,
        locationLeniencyMiles: effectiveLeniency,
        educationStage,
        customQuery,
        baseSkills,
        maxResults: 6,
      })
        .then((res) => {
          if (res.jobs.length > 0) {
            sources.push(...res.sources);
            for (const j of res.jobs) {
              candidates.push({ ...j, _rank: 72 + j.matchScore * 0.4 });
            }
          }
        })
        .catch(() => {})
    );
  }

  // 1. Remotive (Remote jobs) — skip when targeting a specific physical Built In city unless remote is wanted
  if (allowedModes.has('remote') && (!focusedHub || focusedHub.city === 'Nationwide')) {
    const remotiveQuery = lookingForIntern
      ? 'intern'
      : primarySearchPhrase.split(/\s+/).slice(0, 2).join(' ');
    const remotiveUrl = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(
      remotiveQuery
    )}&limit=30`;
    tasks.push(
      fetchJsonWithTimeout(remotiveUrl)
        .then((raw) => {
          const data = raw as { jobs?: Array<Record<string, unknown>> };
          if (!Array.isArray(data?.jobs)) return;
          sources.push({ url: 'https://remotive.com', title: 'Remotive Remote Jobs' });
          for (const item of data.jobs) {
            const title = String(item.title || '').trim();
            const company = String(item.company_name || '').trim();
            const applyUrl = String(item.url || '').trim();
            if (!title || !company || !applyUrl) continue;
            const plainDesc = stripHtmlToText(String(item.description || '')).slice(0, 6000);
            const expLevel = classifyExperienceLevel(title, plainDesc);
            if (allowedLevels.size > 0 && !allowedLevels.has(expLevel)) continue;
            const reqEdu = detectRequiredEducation(title, plainDesc);
            const scopeCheck = isJobWithinEducationScope({
              title,
              description: plainDesc,
              experienceLevel: expLevel,
              requiredEducation: reqEdu,
              educationStage,
              explicitExperienceLevels: effectiveLevels,
            });
            if (!scopeCheck.eligible) continue;

            const titleScore = scoreTitleRelevance(title, plainDesc, queryTerms);
            if (titleScore < (lookingForIntern ? 0.15 : 0.25)) continue;
            const tags = Array.isArray(item.tags) ? item.tags.map(String) : [];
            const skills = Array.from(
              new Set([...tags.slice(0, 6), ...extractSkillsFromText(`${title}\n${plainDesc}`)])
            ).slice(0, 12);
            const matchScore = computeSkillMatchScore(skills, baseSkills, titleScore);
            const loc = String(item.candidate_required_location || 'Remote');
            candidates.push({
              title: title.slice(0, 200),
              company: company.slice(0, 160),
              location: loc.slice(0, 160),
              workMode: 'remote',
              experienceLevel: expLevel,
              requiredEducation: reqEdu,
              locationMatchNote: 'Remote eligible',
              salaryRange: String(item.salary || '').slice(0, 100),
              applyUrl: applyUrl.slice(0, 1000),
              sourceLabel: 'Remotive',
              postedDate: String(item.publication_date || 'Active').slice(0, 10),
              description: plainDesc,
              requiredSkills: skills,
              matchScore,
              _rank: titleScore * 55 + matchScore * 0.45,
            });
          }
        })
        .catch(() => {})
    );

    // 2. Himalayas (Remote jobs)
    tasks.push(
      fetchJsonWithTimeout('https://himalayas.app/jobs/api?limit=35')
        .then((raw) => {
          const data = raw as { jobs?: Array<Record<string, unknown>> };
          if (!Array.isArray(data?.jobs)) return;
          sources.push({ url: 'https://himalayas.app/jobs', title: 'Himalayas Remote Jobs' });
          for (const item of data.jobs) {
            const title = String(item.title || '').trim();
            const company = String(item.companyName || '').trim();
            const applyUrl = String(item.applicationLink || item.guid || '').trim();
            if (!title || !company || !applyUrl) continue;
            const plainDesc = stripHtmlToText(String(item.description || item.excerpt || '')).slice(0, 6000);
            const expLevel = classifyExperienceLevel(title, plainDesc);
            if (allowedLevels.size > 0 && !allowedLevels.has(expLevel)) continue;
            const reqEdu = detectRequiredEducation(title, plainDesc);
            const scopeCheck = isJobWithinEducationScope({
              title,
              description: plainDesc,
              experienceLevel: expLevel,
              requiredEducation: reqEdu,
              educationStage,
              explicitExperienceLevels: effectiveLevels,
            });
            if (!scopeCheck.eligible) continue;

            const titleScore = scoreTitleRelevance(title, plainDesc, queryTerms);
            if (titleScore < (lookingForIntern ? 0.15 : 0.25)) continue;
            const skills = extractSkillsFromText(`${title}\n${plainDesc}`);
            const matchScore = computeSkillMatchScore(skills, baseSkills, titleScore);
            const locArr = Array.isArray(item.locationRestrictions) ? item.locationRestrictions.map(String) : [];
            const loc = locArr.length > 0 ? `Remote (${locArr.slice(0, 2).join(', ')})` : 'Remote';
            const minSal = Number(item.minSalary || 0);
            const maxSal = Number(item.maxSalary || 0);
            const salaryRange =
              minSal > 0 && maxSal > 0
                ? `$${Math.round(minSal / 1000)}k - $${Math.round(maxSal / 1000)}k`
                : '';
            candidates.push({
              title: title.slice(0, 200),
              company: company.slice(0, 160),
              location: loc.slice(0, 160),
              workMode: 'remote',
              experienceLevel: expLevel,
              requiredEducation: reqEdu,
              locationMatchNote: 'Remote eligible',
              salaryRange,
              applyUrl: applyUrl.slice(0, 1000),
              sourceLabel: 'Himalayas',
              postedDate: 'Active',
              description: plainDesc,
              requiredSkills: skills,
              matchScore,
              _rank: titleScore * 55 + matchScore * 0.45,
            });
          }
        })
        .catch(() => {})
    );
  }

  // 3. Greenhouse Public Company Career Boards (In-Person, Hybrid, and Remote)
  for (const board of GREENHOUSE_BOARDS) {
    const ghUrl = `https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs?content=true`;
    tasks.push(
      fetchJsonWithTimeout(ghUrl, 4500)
        .then((raw) => {
          const data = raw as { jobs?: Array<Record<string, unknown>> };
          if (!Array.isArray(data?.jobs)) return;
          let matchedFromBoard = 0;
          for (const item of data.jobs) {
            if (matchedFromBoard >= 4) break;
            const title = String(item.title || '').trim();
            const applyUrl = String(item.absolute_url || '').trim();
            const locObj = item.location as { name?: string } | undefined;
            const locName = String(locObj?.name || '').trim();
            if (!title || !applyUrl || !locName) continue;

            const locEval = evaluateLocationMatch(locName, effectiveLocations, effectiveLeniency);
            if (!locEval.matched || !allowedModes.has(locEval.workMode)) continue;
            // If a specific physical city hub was requested, skip pure-remote Greenhouse jobs
            if (focusedHub && focusedHub.city !== 'Nationwide' && locEval.workMode === 'remote') {
              continue;
            }

            const plainDesc = stripHtmlToText(String(item.content || '')).slice(0, 6000);
            const expLevel = classifyExperienceLevel(title, plainDesc);
            if (allowedLevels.size > 0 && !allowedLevels.has(expLevel)) continue;
            const reqEdu = detectRequiredEducation(title, plainDesc);
            const scopeCheck = isJobWithinEducationScope({
              title,
              description: plainDesc,
              experienceLevel: expLevel,
              requiredEducation: reqEdu,
              educationStage,
              explicitExperienceLevels: effectiveLevels,
            });
            if (!scopeCheck.eligible) continue;

            const titleScore = scoreTitleRelevance(title, plainDesc, queryTerms);
            if (titleScore < (lookingForIntern ? 0.12 : 0.3)) continue;

            const skills = extractSkillsFromText(`${title}\n${plainDesc}`);
            const matchScore = computeSkillMatchScore(skills, baseSkills, titleScore);

            candidates.push({
              title: title.slice(0, 200),
              company: board.company,
              location: locName.slice(0, 160),
              workMode: locEval.workMode,
              experienceLevel: expLevel,
              requiredEducation: reqEdu,
              locationMatchNote: locEval.note,
              salaryRange: '',
              applyUrl: applyUrl.slice(0, 1000),
              sourceLabel: 'Greenhouse',
              postedDate: String(item.updated_at || 'Active').slice(0, 10),
              description: plainDesc || `${title} at ${board.company} (${locName}).`,
              requiredSkills: skills,
              matchScore,
              _rank: titleScore * 60 + matchScore * 0.45,
            });
            matchedFromBoard++;
          }
          if (matchedFromBoard > 0) {
            sources.push({
              url: `https://boards.greenhouse.io/${board.slug}`,
              title: `${board.company} Careers (Greenhouse)`,
            });
          }
        })
        .catch(() => {})
    );
  }

  await Promise.all(tasks);

  // Deduplicate and pick diverse top 12 listings (max 2 per company for variety)
  candidates.sort((a, b) => b._rank - a._rank);
  const seenUrls = new Set<string>();
  const companyCount = new Map<string, number>();
  const selected: PublicJobCandidate[] = [];

  for (const c of candidates) {
    const key = c.applyUrl.toLowerCase();
    if (seenUrls.has(key)) continue;
    const compKey = c.company.toLowerCase();
    const count = companyCount.get(compKey) || 0;
    if (count >= 2) continue;

    seenUrls.add(key);
    companyCount.set(compKey, count + 1);
    const { _rank: _unused, ...clean } = c;
    selected.push(clean);
    if (selected.length >= 12) break;
  }

  return { jobs: selected, sources: sources.slice(0, 10) };
}
