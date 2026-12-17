import type { BaseResume, JakeSkillGroups } from '../types';

const LANG_SET = new Set([
  'python', 'java', 'c', 'c++', 'c/c++', 'c#', 'typescript', 'javascript', 'go', 'rust',
  'sql', 'kotlin', 'swift', 'ruby', 'scala', 'r', 'html', 'css', 'html/css', 'bash',
  'shell', 'matlab', 'php', 'sql (postgres)', 'sql (postgresql)', 'verilog', 'assembly',
]);

const LIB_SET = new Set([
  'pandas', 'numpy', 'matplotlib', 'scipy', 'scikit-learn', 'sklearn', 'opencv',
  'hugging face', 'transformers', 'sqlalchemy', 'prisma', 'drizzle', 'redux',
  'tanstack query', 'd3.js', 'three.js', 'seaborn', 'keras', 'nltk', 'spacy',
]);

const TOOL_SET = new Set([
  'git', 'docker', 'kubernetes', 'aws', 'gcp', 'google cloud platform', 'azure',
  'postgresql', 'postgres', 'mysql', 'mongodb', 'redis', 'kafka', 'spark', 'flink',
  'airflow', 'terraform', 'linux', 'ci/cd', 'github actions', 'jenkins', 'travisci',
  'datadog', 'prometheus', 'grafana', 'snowflake', 'databricks', 'firebase', 'supabase',
  'celery', 'nginx', 'cuda', 'maven', 'gradle', 'webpack', 'vite', 'vs code',
  'visual studio', 'pycharm', 'intellij', 'eclipse', 'postman', 'jira', 'figma',
]);

export function categorizeSkillsClient(skills: string[]): JakeSkillGroups {
  const groups: JakeSkillGroups = {
    languages: [],
    frameworks: [],
    developerTools: [],
    libraries: [],
  };
  const seen = new Set<string>();

  for (const raw of skills || []) {
    const clean = raw.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    if (LANG_SET.has(lower) || /^(c\/c\+\+|sql\s*\(.*\))$/i.test(clean)) {
      groups.languages.push(clean);
    } else if (LIB_SET.has(lower) || /(numpy|pandas|matplotlib|scipy|scikit|opencv|seaborn)/i.test(lower)) {
      groups.libraries.push(clean);
    } else if (
      TOOL_SET.has(lower) ||
      /(git|docker|kube|aws|gcp|azure|cloud|postgres|mysql|mongo|redis|kafka|linux|ci\/cd|firebase|terraform)/i.test(
        lower
      )
    ) {
      groups.developerTools.push(clean);
    } else {
      groups.frameworks.push(clean);
    }
  }

  return groups;
}

export function escapeLatex(text: string): string {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2022/g, '-')
    .replace(/[–—]/g, '--')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/→/g, '->')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/</g, '\\textless{}')
    .replace(/>/g, '\\textgreater{}')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeLatexUrl(url: string): string {
  return String(url || '')
    .trim()
    .replace(/%/g, '\\%')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_')
    .replace(/ /g, '%20');
}

function normalizeUrl(link: string): { href: string; label: string } {
  const clean = link.trim();
  const href = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  const label = clean.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return { href, label };
}

export function detectJdRequiresOnePage(description: string): boolean {
  const raw = String(description || '');
  if (!raw) return false;
  return (
    /\b(1[\s-]?page|one[\s-]?page|single[\s-]?page)\s+(resume|cv|maximum|max|limit|only)\b/i.test(
      raw
    ) ||
    /\b(limit(?:ed)?\s+to\s+(?:a\s+)?(?:1|one)\s+page|must\s+be\s+(?:1|one)\s+page|strictly\s+(?:1|one)\s+page|no\s+more\s+than\s+(?:1|one)\s+page)\b/i.test(
      raw.toLowerCase()
    )
  );
}

export interface ParsedEducationSubLine {
  label?: string;
  value: string;
}

export interface ParsedEducationDetails {
  cleanDegree: string;
  location: string;
  gpa: string;
  subLines: ParsedEducationSubLine[];
}

const EDU_LABEL_PATTERN =
  /^(Relevant\s+Coursework|Selected\s+Coursework|Key\s+Coursework|Coursework|Courses|Honors(?:\s*(?:&|and)\s*Awards)?|Awards|Activities(?:\s*(?:&|and)\s*Societies)?|Societies|Organizations|Leadership|Clubs|Thesis|Concentration|Minor|Research)\s*:\s*(.+)$/i;

const INLINE_EDU_LABEL_SPLIT =
  /(?:,\s*|\s+-\s+|\s+[–—]\s+)(?=(?:Relevant\s+Coursework|Selected\s+Coursework|Key\s+Coursework|Coursework|Courses|Honors(?:\s*(?:&|and)\s*Awards)?|Awards|Activities(?:\s*(?:&|and)\s*Societies)?|Societies|Organizations|Leadership|Clubs|Thesis|Concentration|Research)\s*:)/gi;

const NON_LOCATION_HINTS =
  /\b(course|coursework|gpa|dean|honor|award|minor|major|thesis|club|society|president|scholar|cum\s+laude|list|concentration|track|certificate|fellow|research)\b/i;

function normalizeEduLabel(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const lower = cleaned.toLowerCase();
  if (lower === 'relevant coursework' || lower === 'selected coursework' || lower === 'key coursework') {
    return 'Relevant Coursework';
  }
  if (lower === 'coursework' || lower === 'courses') {
    return 'Coursework';
  }
  return cleaned
    .split(' ')
    .map((w) => (w === '&' || w.toLowerCase() === 'and' ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

export function parseEducationDetails(details: string, degree = ''): ParsedEducationDetails {
  let cleanDegree = String(degree || '').trim();
  const rawSegments: string[] = [];

  // Peel any labeled coursework/honors clauses that may have been appended to the degree string
  if (cleanDegree) {
    const degreeMarked = cleanDegree.replace(INLINE_EDU_LABEL_SPLIT, ' | ');
    const degreeParts = degreeMarked
      .split(/[·|;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (degreeParts.length > 1) {
      const keptDegreeParts: string[] = [];
      for (const part of degreeParts) {
        if (EDU_LABEL_PATTERN.test(part) || /^(?:cumulative\s+|major\s+)?gpa\b/i.test(part)) {
          rawSegments.push(part);
        } else {
          keptDegreeParts.push(part);
        }
      }
      if (keptDegreeParts.length > 0) {
        cleanDegree = keptDegreeParts.join(', ');
      }
    }
  }

  const normalizedDetails = String(details || '')
    .trim()
    .replace(INLINE_EDU_LABEL_SPLIT, ' | ');

  if (normalizedDetails) {
    for (const part of normalizedDetails.split(/[·|;\n]+/)) {
      const trimmed = part.trim();
      if (trimmed) rawSegments.push(trimmed);
    }
  }

  let location = '';
  let gpa = '';
  const subLines: ParsedEducationSubLine[] = [];
  const seenValues = new Set<string>();

  for (const seg of rawSegments) {
    const dedupeKey = seg.toLowerCase();
    if (seenValues.has(dedupeKey)) continue;
    seenValues.add(dedupeKey);

    const labelMatch = seg.match(EDU_LABEL_PATTERN);
    if (labelMatch) {
      subLines.push({
        label: normalizeEduLabel(labelMatch[1]),
        value: labelMatch[2].trim(),
      });
      continue;
    }

    if (
      !gpa &&
      seg.length <= 36 &&
      (/^(?:cumulative\s+|major\s+)?gpa\b/i.test(seg) ||
        /^\d\.\d{1,2}\s*\/\s*4(?:\.0{1,2})?$/i.test(seg))
    ) {
      gpa = /^gpa\b/i.test(seg) || /gpa/i.test(seg) ? seg : `GPA: ${seg}`;
      continue;
    }

    if (
      !location &&
      seg.length <= 34 &&
      !NON_LOCATION_HINTS.test(seg) &&
      /^[A-Za-z0-9 .'-]+,\s*[A-Za-z .'-]{2,20}$/.test(seg)
    ) {
      location = seg;
      continue;
    }

    subLines.push({ value: seg });
  }

  return { cleanDegree, location, gpa, subLines };
}

export function generateJakeLatex(
  resume: BaseResume,
  explicitSkillGroups?: JakeSkillGroups
): string {
  const groups = explicitSkillGroups ?? categorizeSkillsClient(resume.skills || []);

  const contactItems: string[] = [];
  if (resume.phone) {
    contactItems.push(escapeLatex(resume.phone));
  }
  if (resume.email) {
    const safeEmail = escapeLatex(resume.email);
    contactItems.push(`\\href{mailto:${escapeLatexUrl(resume.email)}}{\\underline{${safeEmail}}}`);
  }
  for (const link of resume.links || []) {
    if (!link.trim()) continue;
    const { href, label } = normalizeUrl(link);
    contactItems.push(`\\href{${escapeLatexUrl(href)}}{\\underline{${escapeLatex(label)}}}`);
  }
  if (contactItems.length === 0 && resume.location) {
    contactItems.push(escapeLatex(resume.location));
  }

  const educationBlock =
    (resume.education || []).length > 0
      ? `%-----------EDUCATION-----------
\\section{Education}
  \\resumeSubHeadingListStart
${resume.education
  .map((ed) => {
    const parsed = parseEducationDetails(ed.details || '', ed.degree || '');
    const baseDegree = parsed.cleanDegree || 'Bachelor of Science';
    const degreeText = parsed.gpa ? `${baseDegree} (${parsed.gpa})` : baseDegree;
    const subLinesBlock =
      parsed.subLines.length > 0
        ? `\n      \\begin{itemize}[leftmargin=0in, label={}, itemsep=1pt, topsep=2pt, parsep=0pt]
${parsed.subLines
  .map((sub) =>
    sub.label
      ? `        \\item\\small{\\textbf{${escapeLatex(sub.label)}:} ${escapeLatex(sub.value)}}`
      : `        \\item\\small{${escapeLatex(sub.value)}}`
  )
  .join('\n')}
      \\end{itemize}\\vspace{-5pt}`
        : '';
    return `    \\resumeSubheading
      {${escapeLatex(ed.school || 'University')}}{${escapeLatex(parsed.location)}}
      {${escapeLatex(degreeText)}}{${escapeLatex(ed.dates || '')}}${subLinesBlock}`;
  })
  .join('\n')}
  \\resumeSubHeadingListEnd
`
      : '';

  const experienceBlock =
    (resume.experience || []).length > 0
      ? `%-----------EXPERIENCE-----------
\\section{Experience}
  \\resumeSubHeadingListStart
${resume.experience
  .map((exp) => {
    const bullets = (exp.bullets || []).filter((b) => b && b.trim());
    const bulletLines =
      bullets.length > 0
        ? `      \\resumeItemListStart
${bullets.map((b) => `        \\resumeItem{${escapeLatex(b)}}`).join('\n')}
      \\resumeItemListEnd`
        : '';
    return `    \\resumeSubheading
      {${escapeLatex(exp.role || 'Software Engineer')}}{${escapeLatex(exp.dates || '')}}
      {${escapeLatex(exp.company || 'Company')}}{${escapeLatex(exp.location || '')}}
${bulletLines}`;
  })
  .join('\n\n')}
  \\resumeSubHeadingListEnd
`
      : '';

  const projectsBlock =
    (resume.projects || []).length > 0
      ? `%-----------PROJECTS-----------
\\section{Projects}
  \\resumeSubHeadingListStart
${resume.projects
  .map((proj) => {
    const bullets = (proj.bullets || []).filter((b) => b && b.trim());
    const effectiveBullets =
      bullets.length > 0 ? bullets : proj.description ? [proj.description] : [];
    const titlePart = proj.tech
      ? `\\textbf{${escapeLatex(proj.name || 'Project')}} $|$ \\emph{${escapeLatex(proj.tech)}}`
      : `\\textbf{${escapeLatex(proj.name || 'Project')}}`;
    const bulletLines =
      effectiveBullets.length > 0
        ? `      \\resumeItemListStart
${effectiveBullets.map((b) => `        \\resumeItem{${escapeLatex(b)}}`).join('\n')}
      \\resumeItemListEnd`
        : '';
    return `    \\resumeProjectHeading
      {${titlePart}}{}
${bulletLines}`;
  })
  .join('\n')}
  \\resumeSubHeadingListEnd
`
      : '';

  const skillRows: string[] = [];
  if (groups.languages.length > 0) {
    skillRows.push(`     \\textbf{Languages}{: ${escapeLatex(groups.languages.join(', '))}}`);
  }
  if (groups.frameworks.length > 0) {
    skillRows.push(`     \\textbf{Frameworks}{: ${escapeLatex(groups.frameworks.join(', '))}}`);
  }
  if (groups.developerTools.length > 0) {
    skillRows.push(
      `     \\textbf{Developer Tools}{: ${escapeLatex(groups.developerTools.join(', '))}}`
    );
  }
  if (groups.libraries.length > 0) {
    skillRows.push(`     \\textbf{Libraries}{: ${escapeLatex(groups.libraries.join(', '))}}`);
  }

  const skillsBlock =
    skillRows.length > 0
      ? `%-----------TECHNICAL SKILLS-----------
\\section{Technical Skills}
 \\begin{itemize}[leftmargin=0.15in, label={}]
    \\small{\\item{
${skillRows.join(' \\\\\n')}
    }}
 \\end{itemize}
`
      : '';

  return `%-------------------------
% Resume in LaTeX (Jake's Resume Template)
% Generated by DeepApply
% Based off of: https://github.com/sb2nov/resume & Jake Gutierrez
%------------------------

\\documentclass[letterpaper,11pt]{article}

\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{latexsym}
\\usepackage[letterpaper, margin=0.5in]{geometry}
\\usepackage{titlesec}
\\usepackage{marvosym}
\\usepackage[usenames,dvipsnames]{color}
\\usepackage{verbatim}
\\usepackage{enumitem}
\\usepackage[hidelinks]{hyperref}
\\usepackage{fancyhdr}
\\usepackage[english]{babel}
\\usepackage{tabularx}
\\input{glyphtounicode}

\\pagestyle{fancy}
\\fancyhf{}
\\fancyfoot{}
\\renewcommand{\\headrulewidth}{0pt}
\\renewcommand{\\footrulewidth}{0pt}

\\urlstyle{same}
\\raggedbottom
\\raggedright
\\setlength{\\tabcolsep}{0in}

% Sections formatting
\\titleformat{\\section}{
  \\vspace{-4pt}\\scshape\\raggedright\\large
}{}{0em}{}[\\color{black}\\titlerule \\vspace{-5pt}]

% Ensure that generated pdf is machine readable/ATS parsable
\\pdfgentounicode=1

% Custom commands (0.5in margins + 0.36in bullet text indent within 0.25-0.5in target)
\\newcommand{\\resumeItem}[1]{
  \\item\\small{
    {#1 \\vspace{-1.5pt}}
  }
}

\\newcommand{\\resumeSubheading}[4]{
  \\vspace{-2pt}\\item
    \\begin{tabularx}{0.985\\textwidth}[t]{@{}>{\\raggedright\\arraybackslash}X@{\\hspace{12pt}}r@{}}
      \\textbf{#1} & #2 \\\\
      \\textit{\\small #3} & \\textit{\\small #4} \\\\
    \\end{tabularx}\\vspace{-6pt}
}

\\newcommand{\\resumeProjectHeading}[2]{
    \\item
    \\begin{tabularx}{0.985\\textwidth}[t]{@{}>{\\raggedright\\arraybackslash}X@{\\hspace{12pt}}r@{}}
      \\small #1 & #2 \\\\
    \\end{tabularx}\\vspace{-6pt}
}

\\renewcommand\\labelitemii{$\\vcenter{\\hbox{\\tiny$\\bullet$}}$}

\\newcommand{\\resumeSubHeadingListStart}{\\begin{itemize}[leftmargin=0.08in, label={}]}
\\newcommand{\\resumeSubHeadingListEnd}{\\end{itemize}}
\\newcommand{\\resumeItemListStart}{\\begin{itemize}[leftmargin=0.28in, labelsep=0.08in, itemsep=1.5pt, topsep=2pt, parsep=0pt]}
\\newcommand{\\resumeItemListEnd}{\\end{itemize}\\vspace{-4pt}}

\\begin{document}

%----------HEADING----------
\\begin{center}
    \\textbf{\\Huge \\scshape ${escapeLatex(resume.fullName || 'Your Name')}} \\\\ \\vspace{1pt}
    \\small ${contactItems.join(' $|$ ')}
\\end{center}

${educationBlock}
${experienceBlock}
${projectsBlock}
${skillsBlock}
\\end{document}
`;
}

export function generateCoverLetterLatex(
  resume: BaseResume,
  company: string,
  title: string,
  coverLetter: string
): string {
  const contactItems = [
    resume.email ? escapeLatex(resume.email) : '',
    resume.phone ? escapeLatex(resume.phone) : '',
    resume.location ? escapeLatex(resume.location) : '',
  ].filter(Boolean);

  const paragraphs = String(coverLetter || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => escapeLatex(p));

  const body =
    paragraphs.length > 0
      ? paragraphs.join('\n\n\\vspace{8pt}\n\n')
      : escapeLatex(`Dear Hiring Team at ${company}, I am excited to apply for the ${title} position.`);

  return `\\documentclass[letterpaper,11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[margin=0.85in]{geometry}
\\usepackage[hidelinks]{hyperref}
\\usepackage{parskip}
\\input{glyphtounicode}
\\pdfgentounicode=1
\\pagestyle{empty}

\\begin{document}
\\noindent{\\LARGE \\textbf{${escapeLatex(resume.fullName || 'Candidate')}}} \\\\
\\vspace{2pt}
{\\small ${contactItems.join(' $|$ ')}} \\\\
\\vspace{4pt}
\\rule{\\textwidth}{0.5pt}

\\vspace{14pt}
\\noindent\\textbf{Re: ${escapeLatex(title || 'Application')} -- ${escapeLatex(company || 'Hiring Team')}}

\\vspace{12pt}
${body}

\\end{document}
`;
}

