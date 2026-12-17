import { categorizeSkillsClient } from './jakeLatex';
import type { BaseResume, JakeSkillGroups } from '../types';

// --- Pure-TS Standards-Compliant PDF 1.4 Binary Builder (US-Letter 612x792pt, Standard Times Serif Fonts) ---

function sanitizePdfText(raw: string): string {
  return String(raw || '')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfString(text: string): string {
  return sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

// Accurate approximate width in points for Times-Roman / Times-Bold at given fontSize
function measureTimesWidth(text: string, fontSize: number, bold = false): number {
  const clean = sanitizePdfText(text);
  let units = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ') units += 0.25;
    else if ('ilIjtfr.,;:!|'.includes(ch)) units += 0.28;
    else if ('mwMW@'.includes(ch)) units += 0.82;
    else if (ch >= 'A' && ch <= 'Z') units += 0.67;
    else if (ch >= '0' && ch <= '9') units += 0.5;
    else units += 0.46;
  }
  return units * fontSize * (bold ? 1.05 : 1.0);
}

function wrapLines(text: string, maxWidth: number, fontSize: number, bold = false): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureTimesWidth(candidate, fontSize, bold) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function buildSingleOrMultiPagePdfBase64(pageStreams: string[]): string {
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  // 1: Catalog, 2: Pages (placeholders updated after page objects are added)
  addObj('');
  addObj('');
  // 3: Times-Roman, 4: Times-Bold, 5: Times-Italic
  const fReg = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>');
  const fBold = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>');
  const fItalic = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>');

  const pageIds: number[] = [];
  for (const stream of pageStreams) {
    const contentId = addObj(
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fReg} 0 R /F2 ${fBold} 0 R /F3 ${fItalic} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  // Encode ASCII PDF string to base64 cleanly in both browser and Node
  if (typeof btoa === 'function') {
    return btoa(pdf);
  }
  return Buffer.from(pdf, 'binary').toString('base64');
}

function safeFileSlug(str: string, fallback: string): string {
  const cleaned = String(str || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || fallback;
}

export function generateJakeResumePdfBase64(
  resume: BaseResume,
  providedGroups?: JakeSkillGroups
): { base64: string; fileName: string } {
  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN_X = 36; // 0.5 inch (Jake's Resume margin)
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const BOTTOM_LIMIT = 34;

  const ops: string[] = [];
  let y = PAGE_H - 36;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    font: 'F1' | 'F2' | 'F3',
    size: number
  ) => {
    const escaped = escapePdfString(text);
    if (!escaped) return;
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${escaped}) Tj ET`);
  };

  const drawCentered = (text: string, yPos: number, font: 'F1' | 'F2' | 'F3', size: number) => {
    const w = measureTimesWidth(text, size, font === 'F2');
    const x = Math.max(MARGIN_X, (PAGE_W - w) / 2);
    drawText(text, x, yPos, font, size);
  };

  const drawRightAligned = (
    text: string,
    rightX: number,
    yPos: number,
    font: 'F1' | 'F2' | 'F3',
    size: number
  ) => {
    const w = measureTimesWidth(text, size, font === 'F2');
    drawText(text, Math.max(MARGIN_X, rightX - w), yPos, font, size);
  };

  const drawSectionHeader = (title: string) => {
    if (y < BOTTOM_LIMIT + 36) return;
    y -= 8;
    drawText(title.toUpperCase(), MARGIN_X, y, 'F2', 11);
    y -= 3.5;
    ops.push(
      `0.6 w ${MARGIN_X.toFixed(2)} ${y.toFixed(2)} m ${(PAGE_W - MARGIN_X).toFixed(2)} ${y.toFixed(2)} l S`
    );
    y -= 12;
  };

  const drawBullet = (text: string) => {
    const lines = wrapLines(text, CONTENT_W - 18, 9.5, false);
    for (let i = 0; i < lines.length; i++) {
      if (y < BOTTOM_LIMIT) return;
      if (i === 0) {
        drawText('-', MARGIN_X + 8, y, 'F2', 9.5);
      }
      drawText(lines[i], MARGIN_X + 16, y, 'F1', 9.5);
      y -= 11.4;
    }
  };

  // --- Centered Jake's Header ---
  const displayName = sanitizePdfText(resume.fullName || 'Candidate Resume');
  drawCentered(displayName, y, 'F2', 20);
  y -= 16;

  const contactItems = [
    resume.phone,
    resume.email,
    ...(resume.links || []).map((l) => l.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')),
  ]
    .map((s) => sanitizePdfText(s))
    .filter(Boolean);

  if (contactItems.length > 0) {
    const contactLines = wrapLines(contactItems.join('  |  '), CONTENT_W, 9, false);
    for (const cl of contactLines) {
      drawCentered(cl, y, 'F1', 9);
      y -= 11;
    }
  }

  // --- 1. EDUCATION ---
  if (resume.education && resume.education.length > 0) {
    drawSectionHeader('Education');
    for (const ed of resume.education) {
      if (y < BOTTOM_LIMIT + 18) break;
      const detailsParts = sanitizePdfText(ed.details || '')
        .split(/[·|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const locationRight =
        detailsParts.length > 1 ? detailsParts[detailsParts.length - 1] : '';
      const extraDetails =
        detailsParts.length > 1
          ? detailsParts.slice(0, -1).join(' | ')
          : detailsParts[0] || '';

      drawText(ed.school || '', MARGIN_X, y, 'F2', 10);
      if (locationRight) {
        drawRightAligned(locationRight, PAGE_W - MARGIN_X, y, 'F1', 9.5);
      }
      y -= 12;

      const degreeLine = extraDetails ? `${ed.degree || ''} (${extraDetails})` : ed.degree || '';
      drawText(degreeLine, MARGIN_X, y, 'F3', 9.5);
      if (ed.dates) {
        drawRightAligned(ed.dates, PAGE_W - MARGIN_X, y, 'F3', 9.5);
      }
      y -= 13;
    }
  }

  // --- 2. EXPERIENCE ---
  if (resume.experience && resume.experience.length > 0) {
    drawSectionHeader('Experience');
    for (const exp of resume.experience) {
      if (y < BOTTOM_LIMIT + 24) break;
      drawText(exp.role || '', MARGIN_X, y, 'F2', 10);
      if (exp.dates) {
        drawRightAligned(exp.dates, PAGE_W - MARGIN_X, y, 'F1', 9.5);
      }
      y -= 11.8;

      drawText(exp.company || '', MARGIN_X, y, 'F3', 9.5);
      if (exp.location) {
        drawRightAligned(exp.location, PAGE_W - MARGIN_X, y, 'F3', 9.5);
      }
      y -= 12.2;

      for (const bullet of (exp.bullets || []).filter(Boolean)) {
        drawBullet(bullet);
      }
      y -= 3;
    }
  }

  // --- 3. PROJECTS ---
  if (resume.projects && resume.projects.length > 0) {
    drawSectionHeader('Projects');
    for (const proj of resume.projects) {
      if (y < BOTTOM_LIMIT + 22) break;
      const titleText = proj.name || 'Project';
      drawText(titleText, MARGIN_X, y, 'F2', 10);
      if (proj.tech) {
        const titleW = measureTimesWidth(titleText, 10, true);
        drawText(` | ${proj.tech}`, MARGIN_X + titleW + 2, y, 'F3', 9.5);
      }
      y -= 12.2;

      const bullets =
        proj.bullets && proj.bullets.length > 0
          ? proj.bullets.filter(Boolean)
          : proj.description
          ? [proj.description]
          : [];
      for (const bullet of bullets) {
        drawBullet(bullet);
      }
      y -= 3;
    }
  }

  // --- 4. TECHNICAL SKILLS ---
  const groups = providedGroups || categorizeSkillsClient(resume.skills || []);
  const skillRows: Array<{ label: string; items: string[] }> = [
    { label: 'Languages', items: groups.languages },
    { label: 'Frameworks', items: groups.frameworks },
    { label: 'Developer Tools', items: groups.developerTools },
    { label: 'Libraries', items: groups.libraries },
  ].filter((r) => r.items && r.items.length > 0);

  if (skillRows.length > 0 && y >= BOTTOM_LIMIT + 24) {
    drawSectionHeader('Technical Skills');
    for (const row of skillRows) {
      if (y < BOTTOM_LIMIT) break;
      const prefix = `${row.label}: `;
      const prefixW = measureTimesWidth(prefix, 9.5, true);
      const wrapped = wrapLines(row.items.join(', '), CONTENT_W - prefixW - 4, 9.5, false);
      if (wrapped.length > 0) {
        drawText(prefix, MARGIN_X + 2, y, 'F2', 9.5);
        drawText(wrapped[0], MARGIN_X + 2 + prefixW, y, 'F1', 9.5);
        y -= 11.6;
        for (let i = 1; i < wrapped.length; i++) {
          if (y < BOTTOM_LIMIT) break;
          drawText(wrapped[i], MARGIN_X + 2 + prefixW, y, 'F1', 9.5);
          y -= 11.6;
        }
      }
    }
  }

  const base64 = buildSingleOrMultiPagePdfBase64([ops.join('\n')]);
  const nameSlug = safeFileSlug(resume.fullName, 'Candidate');
  return {
    base64,
    fileName: `${nameSlug}_Resume.pdf`,
  };
}

export function generateCoverLetterPdfBase64(
  resume: BaseResume,
  company: string,
  title: string,
  coverLetter: string
): { base64: string; fileName: string } {
  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN_X = 54;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const BOTTOM_LIMIT = 54;

  const ops: string[] = [];
  let y = PAGE_H - 54;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    font: 'F1' | 'F2' | 'F3',
    size: number
  ) => {
    const escaped = escapePdfString(text);
    if (!escaped) return;
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${escaped}) Tj ET`);
  };

  drawText(resume.fullName || 'Candidate', MARGIN_X, y, 'F2', 16);
  y -= 16;

  const subContact = [resume.email, resume.phone, resume.location].filter(Boolean).join('  |  ');
  if (subContact) {
    drawText(subContact, MARGIN_X, y, 'F1', 9.5);
    y -= 14;
  }

  ops.push(
    `0.5 w ${MARGIN_X.toFixed(2)} ${y.toFixed(2)} m ${(PAGE_W - MARGIN_X).toFixed(2)} ${y.toFixed(2)} l S`
  );
  y -= 24;

  drawText(`Re: ${title} - ${company}`, MARGIN_X, y, 'F2', 10.5);
  y -= 20;

  const paragraphs = String(coverLetter || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const para of paragraphs) {
    const lines = wrapLines(para, CONTENT_W, 10.5, false);
    for (const line of lines) {
      if (y < BOTTOM_LIMIT) break;
      drawText(line, MARGIN_X, y, 'F1', 10.5);
      y -= 15;
    }
    y -= 9;
  }

  const base64 = buildSingleOrMultiPagePdfBase64([ops.join('\n')]);
  const nameSlug = safeFileSlug(resume.fullName, 'Candidate');
  const compSlug = safeFileSlug(company, 'Role');
  return {
    base64,
    fileName: `${nameSlug}_${compSlug}_Cover_Letter.pdf`,
  };
}

export function downloadBase64Pdf(base64: string, fileName: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

