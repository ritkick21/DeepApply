export type EducationStage =
  | 'bs_undergrad'
  | 'high_school'
  | 'bs_grad'
  | 'ms_student_or_grad'
  | 'phd'
  | 'any';

export type RequiredEducation = 'high_school' | 'bachelors' | 'masters' | 'phd' | 'any';

export type ExperienceLevel = 'internship' | 'entry' | 'mid' | 'senior' | 'staff';

export type JuiceboxTier = 'strong' | 'potential' | 'weak';

export interface JuiceboxCriterion {
  name: string;
  weight: number;
  score: number;
  status: 'pass' | 'partial' | 'gap';
  explanation: string;
}

export interface JobOwlCategoryMatch {
  matched: string[];
  missing: string[];
}

export interface JakeSkillGroups {
  languages: string[];
  frameworks: string[];
  developerTools: string[];
  libraries: string[];
}

export interface AtsAudit {
  baselineScore: number;
  tailoredScore: number;
  juiceboxTier: JuiceboxTier;
  criteriaBreakdown: JuiceboxCriterion[];
  keywordCategories: {
    mustHaveTech: JobOwlCategoryMatch;
    toolsAndSystems: JobOwlCategoryMatch;
    domainConcepts: JobOwlCategoryMatch;
    roleAndOutcomes: JobOwlCategoryMatch;
  };
  skillGroups: JakeSkillGroups;
}

export interface ResumeLike {
  fullName?: string;
  headline?: string;
  summary?: string;
  skills?: string[];
  experience?: Array<{
    company?: string;
    role?: string;
    location?: string;
    dates?: string;
    bullets?: string[];
  }>;
  projects?: Array<{
    name?: string;
    tech?: string;
    description?: string;
    bullets?: string[];
  }>;
  education?: Array<{
    school?: string;
    degree?: string;
    dates?: string;
    details?: string;
  }>;
  rawText?: string;
}

export interface JobLike {
  title: string;
  company?: string;
  location?: string;
  workMode?: 'remote' | 'hybrid' | 'onsite';
  experienceLevel?: ExperienceLevel;
  requiredEducation?: RequiredEducation;
  locationMatchNote?: string;
  description?: string;
  requiredSkills?: string[];
}

// --- 1. Education Scope Detection & Eligibility Guard ---

export function detectRequiredEducation(title: string, description = ''): RequiredEducation {
  const t = title.toLowerCase();
  const full = `${title}\n${description}`;
  const lines = full.split(/[\n.!?;]+/).map((l) => l.trim().toLowerCase()).filter(Boolean);

  // Explicit title signals first (strongest)
  if (/\b(high\s+school|hs\s+intern)\b/i.test(t) && !/\b(bachelor|bs|ba|undergrad|university|college)\b/i.test(t)) {
    return 'high_school';
  }
  if (/\b(ph\.?d\.?|doctoral|doctorate|postdoc)\b/i.test(t) && !/\b(bachelor|bs|ba|undergrad|ms\b|master)\b/i.test(t)) {
    return 'phd';
  }
  if (
    /\b(master'?s?|m\.?s\.?\b|m\.?eng\.?|mba\b|ms\/phd|m\.s\.\/ph\.d|graduate\s+(?:intern|student|fellow|engineer))\b/i.test(t) &&
    !/\b(bachelor|bs\b|b\.s\.|ba\b|undergrad)\b/i.test(t)
  ) {
    return 'masters';
  }
  if (/\b(undergrad(?:uate)?|bachelor'?s?|bs\/ba|b\.s\.)\b/i.test(t)) {
    return 'bachelors';
  }

  // Sentence-level eligibility inspection in description
  let mentionsMastersOnly = false;
  let mentionsPhdOnly = false;
  let mentionsHighSchoolOnly = false;
  let mentionsBachelors = false;

  for (const line of lines) {
    const hasBachelorsInLine =
      /\b(bachelor'?s?|b\.?s\.?\b|b\.?a\.?\b|undergrad(?:uate)?|4-year\s+degree|four-year\s+degree)\b/i.test(line);
    const hasMastersInLine =
      /\b(master'?s?|m\.?s\.?\b|m\.?eng\.?|mba\b|graduate\s+degree|graduate\s+program|graduate\s+student)\b/i.test(line);
    const hasPhdInLine = /\b(ph\.?d\.?|doctoral|doctorate)\b/i.test(line);
    const hasHighSchoolInLine = /\b(high\s+school\s+(?:student|junior|senior|intern))\b/i.test(line);

    const isRequirementContext =
      /\b(requir|must|currently\s+(?:enrolled|pursuing)|pursuing\s+a|enrolled\s+in|seeking\s+a|working\s+towards|candidate\s+for|minimum\s+qualification|basic\s+qualification|eligibility|degree\s+in)\b/i.test(
        line
      );

    if (hasBachelorsInLine) {
      mentionsBachelors = true;
    }

    if (isRequirementContext && !hasBachelorsInLine) {
      if (hasPhdInLine && !hasMastersInLine) {
        mentionsPhdOnly = true;
      } else if (hasMastersInLine) {
        mentionsMastersOnly = true;
      } else if (hasHighSchoolInLine) {
        mentionsHighSchoolOnly = true;
      }
    }
  }

  if (mentionsHighSchoolOnly && !mentionsBachelors) return 'high_school';
  if (mentionsPhdOnly && !mentionsBachelors) return 'phd';
  if (mentionsMastersOnly && !mentionsBachelors) return 'masters';
  if (mentionsBachelors) return 'bachelors';
  return 'any';
}

function extractMinimumYearsRequired(description: string): number | null {
  const matches = description.matchAll(
    /\b(\d{1,2})\s*\+?\s*(?:to\s*\d{1,2}\s*)?years?\s+(?:of\s+)?(?:professional|industry|relevant|hands-on|software|engineering|work|full[- ]time)\s+experience/gi
  );
  let minYears: number | null = null;
  for (const m of matches) {
    const num = parseInt(m[1], 10);
    if (!Number.isNaN(num) && num >= 1 && num <= 20) {
      if (minYears === null || num < minYears) {
        minYears = num;
      }
    }
  }
  return minYears;
}

export function isJobWithinEducationScope(params: {
  title: string;
  description?: string;
  experienceLevel?: ExperienceLevel;
  requiredEducation?: RequiredEducation;
  educationStage?: EducationStage;
  explicitExperienceLevels?: ExperienceLevel[];
}): { eligible: boolean; reason?: string } {
  const stage = params.educationStage ?? 'any';
  if (stage === 'any') return { eligible: true };

  const reqEdu =
    params.requiredEducation ?? detectRequiredEducation(params.title, params.description || '');
  const expLevel = params.experienceLevel;
  const explicitLevels = params.explicitExperienceLevels ?? [];

  if (stage === 'bs_undergrad') {
    if (reqEdu === 'phd') {
      return { eligible: false, reason: 'Requires PhD / doctoral program' };
    }
    if (reqEdu === 'masters') {
      return { eligible: false, reason: "Restricted to Master's / graduate students" };
    }
    if (reqEdu === 'high_school') {
      return { eligible: false, reason: 'Restricted to high school students' };
    }
    if (
      (expLevel === 'senior' || expLevel === 'staff') &&
      !explicitLevels.includes(expLevel)
    ) {
      return { eligible: false, reason: `Seniority (${expLevel}) exceeds BS undergrad scope` };
    }
    if (expLevel !== 'internship' && expLevel !== 'entry') {
      const minYrs = extractMinimumYearsRequired(params.description || '');
      if (minYrs !== null && minYrs >= 3) {
        return { eligible: false, reason: `Requires ${minYrs}+ years industry experience` };
      }
    }
    return { eligible: true };
  }

  if (stage === 'high_school') {
    if (reqEdu === 'phd' || reqEdu === 'masters' || reqEdu === 'bachelors') {
      return { eligible: false, reason: 'Requires university degree beyond high school' };
    }
    if (expLevel === 'senior' || expLevel === 'staff' || expLevel === 'mid') {
      return { eligible: false, reason: 'Exceeds high school scope' };
    }
    return { eligible: true };
  }

  if (stage === 'bs_grad') {
    if (reqEdu === 'phd') return { eligible: false, reason: 'Requires PhD' };
    if (reqEdu === 'masters') return { eligible: false, reason: "Requires Master's degree" };
    if (reqEdu === 'high_school') return { eligible: false, reason: 'High school only' };
    return { eligible: true };
  }

  if (stage === 'ms_student_or_grad') {
    if (reqEdu === 'phd') return { eligible: false, reason: 'Requires PhD' };
    if (reqEdu === 'high_school') return { eligible: false, reason: 'High school only' };
    return { eligible: true };
  }

  if (stage === 'phd') {
    if (reqEdu === 'high_school') return { eligible: false, reason: 'High school only' };
    return { eligible: true };
  }

  return { eligible: true };
}

// --- 2. JobOwl Categorized Keyword Taxonomy & Semantic Synonyms ---

const LANGUAGES_TAXONOMY = [
  'Python', 'Java', 'C++', 'C', 'C#', 'TypeScript', 'JavaScript', 'Go', 'Rust',
  'SQL', 'Kotlin', 'Swift', 'Ruby', 'Scala', 'R', 'HTML/CSS', 'Bash', 'Shell', 'MATLAB', 'PHP',
];

const FRAMEWORKS_TAXONOMY = [
  'React', 'Next.js', 'Node.js', 'Express', 'FastAPI', 'Flask', 'Django', 'Spring Boot',
  'Angular', 'Vue', 'Svelte', 'Tailwind CSS', 'Material-UI', 'GraphQL', 'gRPC',
  'PyTorch', 'TensorFlow', 'JAX', 'LangChain', 'JUnit', 'Jest', 'Playwright', 'Cypress',
  'Flutter', 'React Native', 'Ruby on Rails', '.NET', 'ASP.NET',
];

const DEVTOOLS_TAXONOMY = [
  'Git', 'Docker', 'Kubernetes', 'AWS', 'GCP', 'Google Cloud Platform', 'Azure',
  'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'Kafka', 'Spark', 'Flink', 'Airflow',
  'Terraform', 'Linux', 'CI/CD', 'GitHub Actions', 'Jenkins', 'Datadog', 'Prometheus',
  'Grafana', 'Snowflake', 'Databricks', 'Firebase', 'Supabase', 'Celery', 'Nginx',
  'CUDA', 'Maven', 'Gradle', 'Webpack', 'Vite', 'Bazel', 'VS Code',
];

const LIBRARIES_TAXONOMY = [
  'pandas', 'NumPy', 'scikit-learn', 'Matplotlib', 'SciPy', 'OpenCV', 'Hugging Face',
  'Transformers', 'SQLAlchemy', 'Prisma', 'Drizzle', 'Redux', 'TanStack Query', 'D3.js',
  'Three.js', 'WebSockets', 'OpenAI API', 'Triton',
];

const DOMAIN_CONCEPTS_TAXONOMY = [
  'Distributed Systems', 'Machine Learning', 'Deep Learning', 'NLP', 'Computer Vision',
  'LLM', 'RAG', 'Fine-Tuning', 'Reinforcement Learning', 'Data Structures', 'Algorithms',
  'REST API', 'Microservices', 'Full-Stack', 'Backend', 'Frontend', 'Systems Design',
  'Cloud Infrastructure', 'MLOps', 'Data Pipelines', 'Streaming', 'Concurrency',
  'Multithreading', 'Networking', 'Security', 'Authentication', 'OAuth', 'Observability',
  'Low Latency', 'Scalability', 'Unit Testing', 'Integration Testing', 'Agile', 'A/B Testing',
  'Database Design', 'Indexing', 'Caching', 'Search', 'Recommendations', 'Computer Graphics',
];

const OUTCOME_SIGNALS_TAXONOMY = [
  'Optimization', 'Performance', 'Reliability', 'Scalability', 'Automation',
  'Deployment', 'Monitoring', 'Code Review', 'Collaboration', 'Architecture',
  'Latency Reduction', 'Throughput', 'Analytics', 'Visualization', 'Production Systems',
  'Testing', 'Debugging', 'API Design', 'Model Evaluation', 'Data Modeling',
];

const SEMANTIC_SYNONYMS: Record<string, string[]> = {
  javascript: ['js', 'ecmascript', 'es6'],
  typescript: ['ts'],
  postgresql: ['postgres', 'psql'],
  kubernetes: ['k8s'],
  'google cloud platform': ['gcp', 'google cloud'],
  gcp: ['google cloud platform', 'google cloud'],
  aws: ['amazon web services', 'ec2', 's3', 'lambda'],
  'machine learning': ['ml', 'statistical modeling', 'predictive modeling'],
  'deep learning': ['neural networks', 'pytorch', 'tensorflow'],
  llm: ['large language model', 'generative ai', 'genai', 'foundation model'],
  'rest api': ['restful', 'rest apis', 'http api', 'web api'],
  'ci/cd': ['continuous integration', 'continuous delivery', 'github actions', 'travisci', 'jenkins'],
  react: ['reactjs', 'react.js'],
  'node.js': ['nodejs', 'node'],
  'next.js': ['nextjs'],
  'c++': ['cpp'],
  'c#': ['csharp'],
  'html/css': ['html', 'css'],
  'unit testing': ['junit', 'jest', 'pytest', 'automated tests'],
  'data pipelines': ['etl', 'airflow', 'spark', 'kafka', 'flink'],
  'distributed systems': ['microservices', 'kafka', 'kubernetes', 'grpc', 'fault tolerance'],
  'full-stack': ['full stack', 'frontend', 'backend'],
  'low latency': ['latency', 'p95', 'p99', 'real-time'],
};

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termPresentInText(term: string, textLower: string): boolean {
  const lower = term.toLowerCase().trim();
  if (!lower) return false;
  if (lower === 'c') {
    return /(?:^|[\s,/(])c(?:$|[\s,/)\.])|\bc\/c\+\+/i.test(textLower);
  }
  const escaped = escapeRegex(lower);
  const regex = /^[a-z0-9\s]+$/.test(lower)
    ? new RegExp(`\\b${escaped}\\b`, 'i')
    : new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return regex.test(textLower);
}

function termMatchedInResume(term: string, resumeLower: string): 'exact' | 'semantic' | 'none' {
  if (termPresentInText(term, resumeLower)) return 'exact';
  const syns = SEMANTIC_SYNONYMS[term.toLowerCase()] || [];
  for (const syn of syns) {
    if (termPresentInText(syn, resumeLower)) return 'semantic';
  }
  return 'none';
}

function flattenResumeText(resume: ResumeLike): string {
  const parts: string[] = [
    resume.fullName || '',
    resume.headline || '',
    resume.summary || '',
    ...(resume.skills || []),
    ...(resume.experience || []).flatMap((e) => [
      e.role || '',
      e.company || '',
      ...(e.bullets || []),
    ]),
    ...(resume.projects || []).flatMap((p) => [
      p.name || '',
      p.tech || '',
      p.description || '',
      ...(p.bullets || []),
    ]),
    ...(resume.education || []).flatMap((ed) => [
      ed.school || '',
      ed.degree || '',
      ed.details || '',
    ]),
  ];
  return parts.join('\n').toLowerCase();
}

export function categorizeSkillsForJake(skills: string[]): JakeSkillGroups {
  const groups: JakeSkillGroups = {
    languages: [],
    frameworks: [],
    developerTools: [],
    libraries: [],
  };

  const langSet = new Set(LANGUAGES_TAXONOMY.map((s) => s.toLowerCase()));
  const fwSet = new Set(FRAMEWORKS_TAXONOMY.map((s) => s.toLowerCase()));
  const toolSet = new Set(DEVTOOLS_TAXONOMY.map((s) => s.toLowerCase()));
  const libSet = new Set(LIBRARIES_TAXONOMY.map((s) => s.toLowerCase()));

  const seen = new Set<string>();
  for (const raw of skills) {
    const clean = raw.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    if (langSet.has(lower) || /^(c\/c\+\+|html|css|sql\s*\(.*\)|matlab|verilog|assembly|elixir|perl)$/i.test(clean)) {
      groups.languages.push(clean);
    } else if (libSet.has(lower) || /(numpy|pandas|matplotlib|scipy|sklearn|scikit|torchvision|opencv|seaborn|keras)/i.test(lower)) {
      groups.libraries.push(clean);
    } else if (fwSet.has(lower) || /(react|next|node|flask|fastapi|django|express|spring|angular|vue|tailwind|pytorch|tensorflow|rails|junit|jest)/i.test(lower)) {
      groups.frameworks.push(clean);
    } else if (toolSet.has(lower) || /(git|docker|kube|aws|gcp|azure|cloud|postgres|mysql|mongo|redis|kafka|linux|ci\/cd|terraform|firebase|vs code|intellij|xcode|jira|figma|postman)/i.test(lower)) {
      groups.developerTools.push(clean);
    } else {
      // Domain/library fallback: place neatly into developerTools or frameworks so nothing is dropped
      groups.frameworks.push(clean);
    }
  }

  return groups;
}

function extractBucketMatches(
  taxonomy: string[],
  jdTextLower: string,
  extraSkills: string[],
  resumeLower: string,
  maxItems = 12
): { matched: string[]; missing: string[]; semanticHits: number; totalFound: number } {
  const found: string[] = [];
  const seen = new Set<string>();

  for (const term of taxonomy) {
    if (termPresentInText(term, jdTextLower) && !seen.has(term.toLowerCase())) {
      seen.add(term.toLowerCase());
      found.push(term);
    }
  }
  for (const extra of extraSkills) {
    const clean = extra.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (!seen.has(lower) && taxonomy.some((t) => t.toLowerCase() === lower)) {
      seen.add(lower);
      found.push(clean);
    }
  }

  const trimmed = found.slice(0, maxItems);
  const matched: string[] = [];
  const missing: string[] = [];
  let semanticHits = 0;

  for (const kw of trimmed) {
    const status = termMatchedInResume(kw, resumeLower);
    if (status === 'exact') {
      matched.push(kw);
    } else if (status === 'semantic') {
      matched.push(kw);
      semanticHits++;
    } else {
      missing.push(kw);
    }
  }

  return { matched, missing, semanticHits, totalFound: trimmed.length };
}

// --- 3. Juicebox Weighted Candidate Evaluation Formula ---

export function evaluateJuiceboxResume(params: {
  resume: ResumeLike;
  job: JobLike;
  educationStage?: EducationStage;
}): {
  score: number;
  juiceboxTier: JuiceboxTier;
  criteriaBreakdown: JuiceboxCriterion[];
  keywordCategories: AtsAudit['keywordCategories'];
  matchedSkills: string[];
  missingSkills: string[];
  skillGroups: JakeSkillGroups;
} {
  const { resume, job, educationStage = 'any' } = params;
  const jdTextLower = `${job.title}\n${(job.requiredSkills || []).join(' ')}\n${job.description || ''}`.toLowerCase();
  const resumeLower = flattenResumeText(resume);
  const reqSkills = job.requiredSkills || [];

  // Bucket 1: Must-Have Tech (Languages + Core Frameworks)
  const mustHaveBucket = extractBucketMatches(
    [...LANGUAGES_TAXONOMY, ...FRAMEWORKS_TAXONOMY],
    jdTextLower,
    reqSkills,
    resumeLower,
    14
  );

  // Include any custom requiredSkills from the JD not in the fixed taxonomy
  const coveredLower = new Set([
    ...mustHaveBucket.matched.map((s) => s.toLowerCase()),
    ...mustHaveBucket.missing.map((s) => s.toLowerCase()),
  ]);
  for (const rs of reqSkills) {
    const clean = rs.trim();
    if (!clean || coveredLower.has(clean.toLowerCase())) continue;
    if (
      DEVTOOLS_TAXONOMY.some((t) => t.toLowerCase() === clean.toLowerCase()) ||
      DOMAIN_CONCEPTS_TAXONOMY.some((t) => t.toLowerCase() === clean.toLowerCase())
    ) {
      continue;
    }
    coveredLower.add(clean.toLowerCase());
    const status = termMatchedInResume(clean, resumeLower);
    if (status !== 'none') mustHaveBucket.matched.push(clean);
    else mustHaveBucket.missing.push(clean);
    mustHaveBucket.totalFound++;
  }

  // Bucket 2: Tools, DBs & Cloud Systems
  const toolsBucket = extractBucketMatches(
    [...DEVTOOLS_TAXONOMY, ...LIBRARIES_TAXONOMY],
    jdTextLower,
    reqSkills,
    resumeLower,
    12
  );

  // Bucket 3: Domain & Engineering Concepts
  const domainBucket = extractBucketMatches(
    DOMAIN_CONCEPTS_TAXONOMY,
    jdTextLower,
    reqSkills,
    resumeLower,
    10
  );

  // Bucket 4: Role Outcomes & Action Signals
  const outcomesBucket = extractBucketMatches(
    OUTCOME_SIGNALS_TAXONOMY,
    jdTextLower,
    [],
    resumeLower,
    8
  );

  // --- Criterion 1: Explicit & Semantic Skills Match (Weight: 35%) ---
  const weightedTotal =
    mustHaveBucket.totalFound * 2.0 +
    toolsBucket.totalFound * 1.4 +
    domainBucket.totalFound * 1.0 +
    outcomesBucket.totalFound * 0.7;

  const weightedMatched =
    (mustHaveBucket.matched.length - mustHaveBucket.semanticHits * 0.2) * 2.0 +
    (toolsBucket.matched.length - toolsBucket.semanticHits * 0.2) * 1.4 +
    (domainBucket.matched.length - domainBucket.semanticHits * 0.2) * 1.0 +
    (outcomesBucket.matched.length - outcomesBucket.semanticHits * 0.2) * 0.7;

  const skillsScore =
    weightedTotal > 0
      ? Math.max(15, Math.min(100, Math.round((weightedMatched / weightedTotal) * 100)))
      : (resume.skills || []).length > 0
      ? 74
      : 40;

  // --- Criterion 2: Role, Title & Project Relevance (Weight: 25%) ---
  const stopWords = new Set(['and', 'or', 'the', 'for', 'of', 'in', 'at', 'to', 'a', 'an', 'with', 'summer', 'fall', 'spring', '2025', '2026', '2027']);
  const titleTokens = job.title
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  const roleSurface = [
    resume.headline || '',
    resume.summary || '',
    ...(resume.experience || []).map((e) => `${e.role || ''} ${(e.bullets || []).join(' ')}`),
    ...(resume.projects || []).map((p) => `${p.name || ''} ${p.tech || ''} ${p.description || ''} ${(p.bullets || []).join(' ')}`),
  ]
    .join(' ')
    .toLowerCase();

  let titleHits = 0;
  for (const tok of titleTokens) {
    if (roleSurface.includes(tok)) titleHits++;
  }
  const tokenRatio = titleTokens.length > 0 ? titleHits / titleTokens.length : 0.65;
  const projectBonus = (resume.projects || []).length > 0 ? 12 : 0;
  const expBonus = (resume.experience || []).length > 0 ? 12 : 0;
  const roleScore = Math.max(
    20,
    Math.min(100, Math.round(tokenRatio * 76 + projectBonus + expBonus))
  );

  // --- Criterion 3: Scope, Seniority & Education Fit (Weight: 20%) ---
  const scopeCheck = isJobWithinEducationScope({
    title: job.title,
    description: job.description,
    experienceLevel: job.experienceLevel,
    requiredEducation: job.requiredEducation,
    educationStage,
  });
  const hasEdu = (resume.education || []).length > 0;
  const scopeScore = scopeCheck.eligible ? (hasEdu ? 96 : 84) : 35;

  // --- Criterion 4: Quantified Impact & ATS Bullet Density (Weight: 10%) ---
  const allBullets = [
    ...(resume.experience || []).flatMap((e) => e.bullets || []),
    ...(resume.projects || []).flatMap((p) => p.bullets || []),
  ].filter((b) => b.trim().length > 10);

  const actionVerbRegex =
    /^(built|developed|architected|designed|engineered|implemented|created|led|optimized|reduced|increased|improved|deployed|automated|launched|scaled|researched|analyzed|migrated|integrated|trained|evaluated|contributed|published|streamlined|accelerated|shipped|refactored|maintained)/i;
  const metricRegex = /(\d+%|\$\d+|\d+\+|\d+x\b|\d+\s*(ms|sec|s\b|k\b|m\b|users|requests|events|lines|downloads|hours|minutes|days|students|printers|teams))/i;

  let strongVerbs = 0;
  let quantified = 0;
  for (const b of allBullets) {
    if (actionVerbRegex.test(b.trim())) strongVerbs++;
    if (metricRegex.test(b)) quantified++;
  }
  const verbRatio = allBullets.length > 0 ? strongVerbs / allBullets.length : 0;
  const metricRatio = allBullets.length > 0 ? quantified / allBullets.length : 0;
  const impactScore =
    allBullets.length > 0
      ? Math.max(25, Math.min(100, Math.round(35 + verbRatio * 35 + Math.min(1, metricRatio * 1.8) * 30)))
      : 30;

  // --- Criterion 5: Location & Work Mode Alignment (Weight: 10%) ---
  const locNote = (job.locationMatchNote || '').toLowerCase();
  const locationScore =
    job.workMode === 'remote' || locNote.includes('exact') || locNote.includes('remote')
      ? 100
      : locNote.includes('within')
      ? 92
      : 82;

  const finalScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        skillsScore * 0.35 +
          roleScore * 0.25 +
          scopeScore * 0.20 +
          impactScore * 0.10 +
          locationScore * 0.10
      )
    )
  );

  const juiceboxTier: JuiceboxTier =
    finalScore >= 75 ? 'strong' : finalScore >= 50 ? 'potential' : 'weak';

  const toStatus = (s: number): 'pass' | 'partial' | 'gap' =>
    s >= 75 ? 'pass' : s >= 50 ? 'partial' : 'gap';

  const totalMatchedCount =
    mustHaveBucket.matched.length +
    toolsBucket.matched.length +
    domainBucket.matched.length +
    outcomesBucket.matched.length;
  const totalKeywordCount =
    mustHaveBucket.totalFound +
    toolsBucket.totalFound +
    domainBucket.totalFound +
    outcomesBucket.totalFound;

  const criteriaBreakdown: JuiceboxCriterion[] = [
    {
      name: 'JobOwl ATS & Semantic Skills',
      weight: 35,
      score: skillsScore,
      status: toStatus(skillsScore),
      explanation:
        totalKeywordCount > 0
          ? `Matched ${totalMatchedCount} of ${totalKeywordCount} categorized JD keywords across tech stack, tools, and domain.`
          : 'Broad technical skill set aligned against posting description.',
    },
    {
      name: 'Role, Title & Project Relevance',
      weight: 25,
      score: roleScore,
      status: toStatus(roleScore),
      explanation:
        titleTokens.length > 0
          ? `Matched ${titleHits}/${titleTokens.length} core role terms across experience roles and technical projects.`
          : 'Experience and projects evaluated against role scope.',
    },
    {
      name: 'Education & Seniority Scope Fit',
      weight: 20,
      score: scopeScore,
      status: toStatus(scopeScore),
      explanation: scopeCheck.eligible
        ? 'Posting degree and seniority level fit your background scope.'
        : scopeCheck.reason || 'Posting scope exceeds your configured background.',
    },
    {
      name: 'Quantified Impact & Action Density',
      weight: 10,
      score: impactScore,
      status: toStatus(impactScore),
      explanation:
        allBullets.length > 0
          ? `${quantified}/${allBullets.length} bullets include metrics; ${strongVerbs}/${allBullets.length} start with action verbs.`
          : 'Add concise action-oriented project or experience bullets.',
    },
    {
      name: 'Location & Work Mode Alignment',
      weight: 10,
      score: locationScore,
      status: toStatus(locationScore),
      explanation: job.locationMatchNote || `${job.workMode || 'remote'} · ${job.location || 'Flexible'}`,
    },
  ];

  const matchedSkills = Array.from(
    new Set([
      ...mustHaveBucket.matched,
      ...toolsBucket.matched,
      ...domainBucket.matched,
      ...outcomesBucket.matched,
    ])
  ).slice(0, 40);

  const missingSkills = Array.from(
    new Set([
      ...mustHaveBucket.missing,
      ...toolsBucket.missing,
      ...domainBucket.missing,
      ...outcomesBucket.missing,
    ])
  ).slice(0, 40);

  return {
    score: finalScore,
    juiceboxTier,
    criteriaBreakdown,
    keywordCategories: {
      mustHaveTech: { matched: mustHaveBucket.matched, missing: mustHaveBucket.missing },
      toolsAndSystems: { matched: toolsBucket.matched, missing: toolsBucket.missing },
      domainConcepts: { matched: domainBucket.matched, missing: domainBucket.missing },
      roleAndOutcomes: { matched: outcomesBucket.matched, missing: outcomesBucket.missing },
    },
    matchedSkills,
    missingSkills,
    skillGroups: categorizeSkillsForJake(resume.skills || []),
  };
}

export function buildCombinedAtsAudit(params: {
  baseResume: ResumeLike;
  tailoredResume: ResumeLike;
  job: JobLike;
  educationStage?: EducationStage;
}): {
  atsAudit: AtsAudit;
  matchedSkills: string[];
  missingSkills: string[];
} {
  const baseline = evaluateJuiceboxResume({
    resume: params.baseResume,
    job: params.job,
    educationStage: params.educationStage,
  });
  const post = evaluateJuiceboxResume({
    resume: params.tailoredResume,
    job: params.job,
    educationStage: params.educationStage,
  });

  return {
    atsAudit: {
      baselineScore: baseline.score,
      tailoredScore: Math.max(baseline.score, post.score),
      juiceboxTier:
        Math.max(baseline.score, post.score) >= 75
          ? 'strong'
          : Math.max(baseline.score, post.score) >= 50
          ? 'potential'
          : 'weak',
      criteriaBreakdown: post.criteriaBreakdown,
      keywordCategories: post.keywordCategories,
      skillGroups: post.skillGroups,
    },
    matchedSkills: post.matchedSkills,
    missingSkills: post.missingSkills,
  };
}
