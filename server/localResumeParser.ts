export interface ParsedResumeShape {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: string[];
  summary: string;
  skills: string[];
  experience: Array<{
    company: string;
    role: string;
    location: string;
    dates: string;
    bullets: string[];
  }>;
  projects: Array<{
    name: string;
    tech: string;
    description: string;
    bullets: string[];
  }>;
  education: Array<{
    school: string;
    degree: string;
    dates: string;
    details: string;
  }>;
  rawText: string;
}

type SectionKind = 'header' | 'summary' | 'skills' | 'experience' | 'projects' | 'education';

const SECTION_PATTERNS: Array<{ kind: SectionKind; regex: RegExp }> = [
  { kind: 'summary', regex: /^(?:professional\s+)?(?:summary|profile|about(?:\s+me)?|objective)\s*:?$/i },
  { kind: 'skills', regex: /^(?:technical\s+)?(?:skills|core\s+competencies|technologies|tech\s+stack)\s*:?$/i },
  { kind: 'experience', regex: /^(?:work\s+|professional\s+)?(?:experience|employment(?:\s+history)?|career\s+history)\s*:?$/i },
  { kind: 'projects', regex: /^(?:selected\s+|key\s+|personal\s+)?projects\s*:?$/i },
  { kind: 'education', regex: /^education(?:\s+&\s+certifications)?\s*:?$/i },
];

function detectSection(line: string): SectionKind | null {
  const cleaned = line.replace(/^#+\s*/, '').replace(/[*_]/g, '').trim();
  if (cleaned.length > 48) return null;
  for (const { kind, regex } of SECTION_PATTERNS) {
    if (regex.test(cleaned)) return kind;
  }
  return null;
}

function isBulletLine(line: string): boolean {
  return /^\s*(?:[-•*–—]|\d+\.)\s+/.test(line);
}

function stripBullet(line: string): string {
  return line.replace(/^\s*(?:[-•*–—]|\d+\.)\s+/, '').trim();
}

export function parseResumeLocally(rawText: string): ParsedResumeShape {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n').map((l) => l.trim());

  const buckets: Record<SectionKind, string[]> = {
    header: [],
    summary: [],
    skills: [],
    experience: [],
    projects: [],
    education: [],
  };

  let current: SectionKind = 'header';
  for (const line of lines) {
    if (!line) {
      buckets[current].push('');
      continue;
    }
    const nextSection = detectSection(line);
    if (nextSection) {
      current = nextSection;
      continue;
    }
    buckets[current].push(line);
  }

  // Extract contact metadata across header (or whole text fallback)
  const headerText = buckets.header.join('\n');
  const emailMatch = (headerText || normalized).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = (headerText || normalized).match(
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/
  );
  const linkMatches = Array.from(
    new Set(
      (headerText || normalized).match(
        /(?:https?:\/\/)?(?:www\.)?(?:github\.com|linkedin\.com|gitlab\.com|[\w-]+\.(?:dev|io|ai|me))\/[^\s|,)]+/gi
      ) || []
    )
  ).slice(0, 10);

  const headerLines = buckets.header.filter(Boolean);
  const fullName = (headerLines[0] || '')
    .replace(/^#+\s*/, '')
    .replace(/[*_]/g, '')
    .slice(0, 120);

  let headline = '';
  let location = '';
  for (let i = 1; i < headerLines.length; i++) {
    const l = headerLines[i].replace(/[*_]/g, '');
    if (l.includes('@') || /github\.com|linkedin\.com|http/i.test(l) || /\d{3}[\s.-]\d{4}/.test(l)) {
      const parts = l.split(/[|·•]/).map((p) => p.trim());
      for (const p of parts) {
        if (!p.includes('@') && !/github|linkedin|http|\d{3}/i.test(p) && p.includes(',')) {
          location = p.slice(0, 160);
          break;
        }
      }
      continue;
    }
    if (!headline) {
      headline = l.slice(0, 200);
    } else if (!location && l.includes(',')) {
      location = l.slice(0, 160);
    }
  }

  const summary = buckets.summary
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2500);

  const skillsRaw = buckets.skills
    .filter(Boolean)
    .map((l) => l.replace(/^[A-Za-z\s/&]+:\s*/, ''))
    .join(', ');
  const skills = Array.from(
    new Set(
      skillsRaw
        .split(/[,|•·;\n]+/)
        .map((s) => s.replace(/^[-*]\s*/, '').trim())
        .filter((s) => s.length >= 1 && s.length <= 60)
    )
  ).slice(0, 80);

  // Parse experience blocks
  const experience: ParsedResumeShape['experience'] = [];
  let activeExp: ParsedResumeShape['experience'][number] | null = null;
  for (const line of buckets.experience) {
    if (!line) continue;
    if (isBulletLine(line)) {
      if (!activeExp) {
        activeExp = { company: 'Experience', role: '', location: '', dates: '', bullets: [] };
        experience.push(activeExp);
      }
      const b = stripBullet(line).slice(0, 400);
      if (b && activeExp.bullets.length < 10) activeExp.bullets.push(b);
    } else {
      const cleanLine = line.replace(/^#+\s*/, '').replace(/[*_]/g, '').trim();
      const pipeParts = cleanLine.split(/\s*[|]\s*/).map((p) => p.trim());
      if (pipeParts.length >= 2) {
        activeExp = {
          role: pipeParts[0].slice(0, 120),
          company: pipeParts[1].slice(0, 120),
          location: (pipeParts[2] || '').slice(0, 120),
          dates: (pipeParts[3] || (pipeParts.length === 3 ? pipeParts[2] : '')).slice(0, 80),
          bullets: [],
        };
        if (pipeParts.length === 3 && /\d{4}|present/i.test(pipeParts[2])) {
          activeExp.location = '';
          activeExp.dates = pipeParts[2].slice(0, 80);
        }
        experience.push(activeExp);
      } else {
        const dashParts = cleanLine.split(/\s+[—–-]\s+/);
        activeExp = {
          role: (dashParts[0] || cleanLine).slice(0, 120),
          company: (dashParts[1] || '').slice(0, 120),
          location: '',
          dates: (dashParts[2] || '').slice(0, 80),
          bullets: [],
        };
        experience.push(activeExp);
      }
    }
  }

  // Parse projects
  const projects: ParsedResumeShape['projects'] = [];
  let activeProj: ParsedResumeShape['projects'][number] | null = null;
  for (const line of buckets.projects) {
    if (!line) continue;
    if (isBulletLine(line)) {
      if (!activeProj) {
        activeProj = { name: 'Project', tech: '', description: '', bullets: [] };
        projects.push(activeProj);
      }
      const b = stripBullet(line).slice(0, 400);
      if (b && activeProj.bullets.length < 8) activeProj.bullets.push(b);
    } else {
      const cleanLine = line.replace(/^#+\s*/, '').replace(/[*_]/g, '').trim();
      const parenMatch = cleanLine.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      if (parenMatch) {
        activeProj = {
          name: parenMatch[1].trim().slice(0, 120),
          tech: parenMatch[2].trim().slice(0, 180),
          description: '',
          bullets: [],
        };
      } else {
        activeProj = {
          name: cleanLine.slice(0, 120),
          tech: '',
          description: '',
          bullets: [],
        };
      }
      projects.push(activeProj);
    }
  }

  // Parse education
  const education: ParsedResumeShape['education'] = [];
  for (const line of buckets.education) {
    if (!line) continue;
    const cleanLine = stripBullet(line).replace(/^#+\s*/, '').replace(/[*_]/g, '').trim();
    const parts = cleanLine.split(/\s*[|]\s*/).map((p) => p.trim());
    if (parts.length >= 2) {
      education.push({
        degree: parts[0].slice(0, 150),
        school: parts[1].slice(0, 150),
        dates: (parts[2] || '').slice(0, 80),
        details: (parts[3] || '').slice(0, 300),
      });
    } else {
      education.push({
        school: cleanLine.slice(0, 150),
        degree: '',
        dates: '',
        details: '',
      });
    }
  }

  return {
    fullName: fullName || 'Candidate',
    headline,
    email: emailMatch ? emailMatch[0].slice(0, 200) : '',
    phone: phoneMatch ? phoneMatch[0].slice(0, 60) : '',
    location,
    links: linkMatches,
    summary,
    skills,
    experience: experience.slice(0, 20),
    projects: projects.slice(0, 15),
    education: education.slice(0, 10),
    rawText: normalized.slice(0, 25000),
  };
}
