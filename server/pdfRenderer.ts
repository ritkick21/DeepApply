import PDFDocument from 'pdfkit';
import {
  categorizeSkillsClient,
  generateCoverLetterLatex,
  generateJakeLatex,
  parseEducationDetails,
} from '../src/lib/jakeLatex.ts';
import type { BaseResume, JakeSkillGroups } from '../src/types.ts';

export type PdfRenderEngine = 'latex' | 'pdfkit_fallback';

export interface RenderedPdfResult {
  base64: string;
  fileName: string;
  engine: PdfRenderEngine;
  pageCount: number;
  byteLength: number;
  texSource: string;
}

const LATEX_ONLINE_ENDPOINTS = [
  {
    name: 'ytotech',
    url: 'https://latex.ytotech.com/builds/sync',
    timeoutMs: 14000,
  },
] as const;

function safeSlug(str: string, fallback: string): string {
  const cleaned = String(str || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  return cleaned || fallback;
}

function cleanDisplayText(raw: string): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/→/g, '->')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function estimatePdfPageCount(buf: Buffer): number {
  const latin = buf.toString('latin1');
  const matches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches && matches.length > 0 ? matches.length : 1;
}

function isValidPdfBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 1500) return false;
  const head = buf.subarray(0, 8).toString('ascii');
  if (!head.startsWith('%PDF-')) return false;
  const tail = buf.subarray(Math.max(0, buf.length - 128)).toString('ascii');
  return tail.includes('%%EOF');
}

async function tryCompileLatexRemote(texSource: string): Promise<Buffer | null> {
  for (const endpoint of LATEX_ONLINE_ENDPOINTS) {
    try {
      const res = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/pdf',
          'User-Agent': 'DeepApply-LaTeX-Compiler/1.0',
        },
        body: JSON.stringify({
          compiler: 'pdflatex',
          resources: [
            {
              main: true,
              content: texSource,
            },
          ],
        }),
        signal: AbortSignal.timeout(endpoint.timeoutMs),
      });

      if (!res.ok) continue;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('json') || contentType.includes('html') || contentType.includes('text')) {
        continue;
      }

      const arrBuf = await res.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      if (isValidPdfBuffer(buf)) {
        return buf;
      }
    } catch {
      // Fall through cleanly to local exact-metric PDFKit engine
    }
  }
  return null;
}

/**
 * Renders an authentic US-Letter Jake's Resume PDF using PDFKit's exact Adobe AFM
 * Times-Roman / Times-Bold / Times-Italic metrics.
 * Guarantees zero text overlap, crisp horizontal section rules, clean bullet circles,
 * clickable mailto/URL links, automatic single-page density tuning, and zero clipped text.
 */
function buildJakeResumePdfKitBuffer(
  resume: BaseResume,
  providedGroups?: JakeSkillGroups,
  compact = false
): Promise<{ buffer: Buffer; pageCount: number }> {
  return new Promise((resolve, reject) => {
    const MARGIN_X = 36; // Exact 0.50in left/right margin
    const MARGIN_TOP = compact ? 32 : 36; // Exact 0.50in top margin (0.44in if forced 1-page compact)
    const MARGIN_BOTTOM = compact ? 32 : 36; // Exact 0.50in bottom margin
    const PAGE_W = 612;
    const PAGE_H = 792;
    const CONTENT_W = PAGE_W - MARGIN_X * 2;
    const MAX_Y = PAGE_H - MARGIN_BOTTOM;

    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_X, right: MARGIN_X },
      autoFirstPage: true,
      bufferPages: true,
      info: {
        Title: `${cleanDisplayText(resume.fullName || 'Candidate')} - Resume`,
        Author: cleanDisplayText(resume.fullName || 'Candidate'),
        Creator: 'DeepApply Jake Resume Engine',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const range = doc.bufferedPageRange();
      resolve({ buffer, pageCount: Math.max(1, range.count) });
    });

    const fontBody = compact ? 9.1 : 9.6;
    const fontSub = compact ? 9.4 : 10;
    const fontSec = compact ? 10.2 : 10.8;
    const lineGap = compact ? 1.1 : 1.7;
    const secTopGap = compact ? 6 : 9;
    const entryGap = compact ? 3.5 : 5.5;

    let y = MARGIN_TOP;

    const ensureSpace = (neededHeight: number) => {
      if (y + neededHeight > MAX_Y) {
        doc.addPage();
        y = MARGIN_TOP;
      }
    };

    // Draw a two-column Jake subheading row with strict collision prevention
    const drawSplitRow = (
      leftText: string,
      rightText: string,
      leftFont: 'Times-Bold' | 'Times-Italic' | 'Times-Roman',
      rightFont: 'Times-Roman' | 'Times-Italic' | 'Times-Bold',
      size: number,
      leftIndent = 0
    ) => {
      const cleanLeft = cleanDisplayText(leftText);
      const cleanRight = cleanDisplayText(rightText);

      let rightW = 0;
      if (cleanRight) {
        doc.font(rightFont).fontSize(size);
        rightW = Math.min(CONTENT_W * 0.42, doc.widthOfString(cleanRight) + 2);
      }

      const leftMaxW = Math.max(
        140,
        CONTENT_W - leftIndent - (cleanRight ? rightW + 14 : 0)
      );

      doc.font(leftFont).fontSize(size);
      const leftH = cleanLeft
        ? doc.heightOfString(cleanLeft, { width: leftMaxW, lineGap: 0.8 })
        : size * 1.15;
      doc.font(rightFont).fontSize(size);
      const rightH = cleanRight
        ? doc.heightOfString(cleanRight, { width: rightW + 4, align: 'right', lineGap: 0.8 })
        : 0;

      const rowH = Math.max(leftH, rightH, size * 1.15);
      ensureSpace(rowH + 2);

      if (cleanLeft) {
        doc
          .font(leftFont)
          .fontSize(size)
          .fillColor('#000000')
          .text(cleanLeft, MARGIN_X + leftIndent, y, {
            width: leftMaxW,
            lineGap: 0.8,
            continued: false,
          });
      }
      if (cleanRight) {
        doc
          .font(rightFont)
          .fontSize(size)
          .fillColor('#000000')
          .text(cleanRight, PAGE_W - MARGIN_X - rightW - 2, y, {
            width: rightW + 2,
            align: 'right',
            lineGap: 0.8,
          });
      }

      y += rowH + (compact ? 0.8 : 1.4);
    };

    const drawSectionHeader = (title: string) => {
      ensureSpace(34);
      y += secTopGap;
      doc
        .font('Times-Bold')
        .fontSize(fontSec)
        .fillColor('#000000')
        .text(title.toUpperCase(), MARGIN_X, y, { width: CONTENT_W, characterSpacing: 0.5 });
      y += fontSec + 2.2;
      doc
        .save()
        .lineWidth(0.65)
        .strokeColor('#000000')
        .moveTo(MARGIN_X, y)
        .lineTo(PAGE_W - MARGIN_X, y)
        .stroke()
        .restore();
      y += compact ? 4.5 : 6;
    };

    const drawBullet = (rawBullet: string) => {
      const clean = cleanDisplayText(rawBullet).replace(/^[-*]\s*/, '');
      if (!clean) return;
      const bulletX = MARGIN_X + 18; // 0.25in bullet marker indent
      const textX = MARGIN_X + 26; // 0.36in bullet text indent (within 0.25-0.50in range)
      const textW = CONTENT_W - 26;

      doc.font('Times-Roman').fontSize(fontBody);
      const h = doc.heightOfString(clean, { width: textW, lineGap });
      ensureSpace(h + 2);

      // Crisp filled vector circle bullet (renders identically in every PDF viewer)
      doc
        .save()
        .fillColor('#000000')
        .circle(bulletX, y + fontBody * 0.44, 1.55)
        .fill()
        .restore();

      doc
        .font('Times-Roman')
        .fontSize(fontBody)
        .fillColor('#000000')
        .text(clean, textX, y, { width: textW, lineGap });

      y += h + (compact ? 1.4 : 2.1);
    };

    // --- HEADER ---
    const fullName = cleanDisplayText(resume.fullName || 'Candidate Resume');
    doc
      .font('Times-Bold')
      .fontSize(compact ? 18.5 : 20)
      .fillColor('#000000')
      .text(fullName, MARGIN_X, y, { width: CONTENT_W, align: 'center' });
    y += compact ? 21 : 23;

    // Contact row with clickable links
    type ContactSeg = { label: string; link?: string };
    const contactSegs: ContactSeg[] = [];
    if (resume.phone) contactSegs.push({ label: cleanDisplayText(resume.phone) });
    if (resume.email) {
      const e = cleanDisplayText(resume.email);
      contactSegs.push({ label: e, link: `mailto:${e}` });
    }
    for (const rawLink of resume.links || []) {
      const cleaned = cleanDisplayText(rawLink);
      if (!cleaned) continue;
      const href = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
      const label = cleaned.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
      contactSegs.push({ label, link: href });
    }
    if (contactSegs.length === 0 && resume.location) {
      contactSegs.push({ label: cleanDisplayText(resume.location) });
    }

    if (contactSegs.length > 0) {
      const sep = '  |  ';
      const contactFontSize = compact ? 8.8 : 9.2;
      doc.font('Times-Roman').fontSize(contactFontSize);
      const totalContactW =
        contactSegs.reduce((sum, seg) => sum + doc.widthOfString(seg.label), 0) +
        Math.max(0, contactSegs.length - 1) * doc.widthOfString(sep);

      if (totalContactW <= CONTENT_W) {
        let cx = MARGIN_X + (CONTENT_W - totalContactW) / 2;
        contactSegs.forEach((seg, idx) => {
          const w = doc.widthOfString(seg.label);
          doc
            .font('Times-Roman')
            .fontSize(contactFontSize)
            .fillColor('#000000')
            .text(seg.label, cx, y, {
              width: w + 2,
              lineBreak: false,
              underline: Boolean(seg.link),
              link: seg.link,
            });
          cx += w;
          if (idx < contactSegs.length - 1) {
            const sw = doc.widthOfString(sep);
            doc.text(sep, cx, y, { width: sw + 2, lineBreak: false });
            cx += sw;
          }
        });
        y += contactFontSize + 4;
      } else {
        const joined = contactSegs.map((s) => s.label).join('  |  ');
        const h = doc.heightOfString(joined, { width: CONTENT_W, align: 'center' });
        doc.text(joined, MARGIN_X, y, { width: CONTENT_W, align: 'center' });
        y += h + 3;
      }
    }

    // --- 1. EDUCATION ---
    if (Array.isArray(resume.education) && resume.education.length > 0) {
      drawSectionHeader('Education');
      for (const ed of resume.education) {
        const parsed = parseEducationDetails(ed.details || '', ed.degree || '');
        const baseDegree = cleanDisplayText(parsed.cleanDegree || '');
        const gpaClean = cleanDisplayText(parsed.gpa || '');
        const degreeLine = gpaClean
          ? baseDegree
            ? `${baseDegree} (${gpaClean})`
            : gpaClean
          : baseDegree;

        drawSplitRow(ed.school || 'University', parsed.location, 'Times-Bold', 'Times-Roman', fontSub, 4);
        drawSplitRow(degreeLine, ed.dates || '', 'Times-Italic', 'Times-Italic', fontBody, 4);

        if (parsed.subLines.length > 0) {
          const indentX = MARGIN_X + 4;
          const maxW = CONTENT_W - 4;
          for (const sub of parsed.subLines) {
            const labelStr = sub.label ? `${cleanDisplayText(sub.label)}: ` : '';
            const valStr = cleanDisplayText(sub.value);
            if (!valStr) continue;
            doc.font('Times-Roman').fontSize(fontBody);
            const estH = doc.heightOfString(`${labelStr}${valStr}`, { width: maxW, lineGap });
            ensureSpace(estH + 3);
            const startY = y;
            if (labelStr) {
              doc
                .font('Times-Bold')
                .fontSize(fontBody)
                .fillColor('#000000')
                .text(labelStr, indentX, startY, { width: maxW, continued: true, lineGap })
                .font('Times-Roman')
                .fontSize(fontBody)
                .text(valStr, { continued: false });
            } else {
              doc
                .font('Times-Roman')
                .fontSize(fontBody)
                .fillColor('#000000')
                .text(valStr, indentX, startY, { width: maxW, lineGap });
            }
            y = Math.max(doc.y + 1.5, startY + fontBody + 2);
          }
        }
        y += entryGap * 0.7;
      }
    }

    // --- 2. EXPERIENCE ---
    if (Array.isArray(resume.experience) && resume.experience.length > 0) {
      drawSectionHeader('Experience');
      for (const exp of resume.experience) {
        ensureSpace(36);
        drawSplitRow(exp.role || 'Software Engineer', exp.dates || '', 'Times-Bold', 'Times-Roman', fontSub, 4);
        drawSplitRow(exp.company || 'Company', exp.location || '', 'Times-Italic', 'Times-Italic', fontBody, 4);
        y += 1.5;
        for (const bullet of (exp.bullets || []).filter((b) => b && b.trim())) {
          drawBullet(bullet);
        }
        y += entryGap;
      }
    }

    // --- 3. PROJECTS ---
    if (Array.isArray(resume.projects) && resume.projects.length > 0) {
      drawSectionHeader('Projects');
      for (const proj of resume.projects) {
        ensureSpace(32);
        const name = cleanDisplayText(proj.name || 'Project');
        const tech = cleanDisplayText(proj.tech || '');
        const indentX = MARGIN_X + 4;
        const maxW = CONTENT_W - 4;

        // Calculate exact wrapped height for bold name + italic tech stack
        const combinedLine = tech ? `${name} | ${tech}` : name;
        doc.font('Times-Bold').fontSize(fontSub);
        const estimatedH = doc.heightOfString(combinedLine, { width: maxW, lineGap: 0.8 });
        ensureSpace(estimatedH + 14);

        const startY = y;
        doc
          .font('Times-Bold')
          .fontSize(fontSub)
          .fillColor('#000000')
          .text(name, indentX, startY, { width: maxW, continued: Boolean(tech), lineGap: 0.8 });
        if (tech) {
          doc
            .font('Times-Roman')
            .fontSize(fontBody)
            .text('  |  ', { continued: true })
            .font('Times-Italic')
            .fontSize(fontBody)
            .text(tech, { continued: false });
        }
        y = Math.max(doc.y + 1.8, startY + fontSub + 2.5);

        const bullets =
          Array.isArray(proj.bullets) && proj.bullets.filter((b) => b && b.trim()).length > 0
            ? proj.bullets.filter((b) => b && b.trim())
            : proj.description
            ? [proj.description]
            : [];
        for (const bullet of bullets) {
          drawBullet(bullet);
        }
        y += entryGap;
      }
    }

    // --- 4. TECHNICAL SKILLS ---
    const groups = providedGroups || categorizeSkillsClient(resume.skills || []);
    const skillRows: Array<{ label: string; items: string[] }> = [
      { label: 'Languages', items: groups.languages || [] },
      { label: 'Frameworks', items: groups.frameworks || [] },
      { label: 'Developer Tools', items: groups.developerTools || [] },
      { label: 'Libraries', items: groups.libraries || [] },
    ].filter((r) => r.items.length > 0);

    if (skillRows.length > 0) {
      drawSectionHeader('Technical Skills');
      for (const row of skillRows) {
        const labelStr = `${row.label}: `;
        const valuesStr = cleanDisplayText(row.items.join(', '));
        const indentX = MARGIN_X + 6;
        const maxW = CONTENT_W - 6;

        doc.font('Times-Roman').fontSize(fontBody);
        const estH = doc.heightOfString(`${labelStr}${valuesStr}`, { width: maxW, lineGap });
        ensureSpace(estH + 3);

        const startY = y;
        doc
          .font('Times-Bold')
          .fontSize(fontBody)
          .fillColor('#000000')
          .text(labelStr, indentX, startY, { width: maxW, continued: true, lineGap })
          .font('Times-Roman')
          .fontSize(fontBody)
          .text(valuesStr, { continued: false });
        y = Math.max(doc.y + 1.8, startY + fontBody + 2.5);
      }
    }

    doc.end();
  });
}

function buildCoverLetterPdfKitBuffer(
  resume: BaseResume,
  company: string,
  title: string,
  coverLetter: string
): Promise<{ buffer: Buffer; pageCount: number }> {
  return new Promise((resolve, reject) => {
    const MARGIN_X = 60;
    const MARGIN_Y = 56;
    const CONTENT_W = 612 - MARGIN_X * 2;

    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: MARGIN_Y, bottom: MARGIN_Y, left: MARGIN_X, right: MARGIN_X },
      bufferPages: true,
      info: {
        Title: `${cleanDisplayText(resume.fullName || 'Candidate')} - Cover Letter (${cleanDisplayText(company)})`,
        Author: cleanDisplayText(resume.fullName || 'Candidate'),
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const range = doc.bufferedPageRange();
      resolve({ buffer, pageCount: Math.max(1, range.count) });
    });

    doc
      .font('Times-Bold')
      .fontSize(16)
      .fillColor('#000000')
      .text(cleanDisplayText(resume.fullName || 'Candidate'), MARGIN_X, MARGIN_Y, {
        width: CONTENT_W,
      });

    const subContact = [resume.email, resume.phone, resume.location]
      .map(cleanDisplayText)
      .filter(Boolean)
      .join('  |  ');
    if (subContact) {
      doc
        .moveDown(0.2)
        .font('Times-Roman')
        .fontSize(9.5)
        .fillColor('#333333')
        .text(subContact, { width: CONTENT_W });
    }

    const ruleY = doc.y + 8;
    doc
      .save()
      .lineWidth(0.6)
      .strokeColor('#000000')
      .moveTo(MARGIN_X, ruleY)
      .lineTo(612 - MARGIN_X, ruleY)
      .stroke()
      .restore();

    doc.y = ruleY + 18;

    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text(
        `Re: ${cleanDisplayText(title || 'Application')} - ${cleanDisplayText(company || 'Hiring Team')}`,
        { width: CONTENT_W }
      );

    doc.moveDown(1.0);

    const paragraphs = String(coverLetter || '')
      .split(/\n\s*\n/)
      .map((p) => cleanDisplayText(p))
      .filter(Boolean);

    for (const para of paragraphs) {
      doc
        .font('Times-Roman')
        .fontSize(10.5)
        .fillColor('#111111')
        .text(para, { width: CONTENT_W, lineGap: 3.5, align: 'left' });
      doc.moveDown(0.8);
    }

    doc.end();
  });
}

export async function renderJakeResumePdf(params: {
  resume: BaseResume;
  skillGroups?: JakeSkillGroups;
  texSource?: string;
  forceFallback?: boolean;
  maxPages?: 1 | 2;
}): Promise<RenderedPdfResult> {
  const maxPages = params.maxPages === 1 ? 1 : 2;
  const texSource =
    params.texSource && params.texSource.trim().length > 40
      ? params.texSource
      : generateJakeLatex(params.resume, params.skillGroups);
  const fileName = `${safeSlug(params.resume.fullName, 'Candidate')}_Resume.pdf`;

  if (!params.forceFallback) {
    const latexBuf = await tryCompileLatexRemote(texSource);
    if (latexBuf) {
      return {
        base64: latexBuf.toString('base64'),
        fileName,
        engine: 'latex',
        pageCount: estimatePdfPageCount(latexBuf),
        byteLength: latexBuf.length,
        texSource,
      };
    }
  }

  // Exact-metric PDFKit Jake's Resume fallback — only compacts if exceeding the target maxPages (1 when JD mandates 1 page, otherwise 2)
  let built = await buildJakeResumePdfKitBuffer(params.resume, params.skillGroups, false);
  if (built.pageCount > maxPages) {
    const compacted = await buildJakeResumePdfKitBuffer(params.resume, params.skillGroups, true);
    if (compacted.pageCount <= built.pageCount) {
      built = compacted;
    }
  }

  return {
    base64: built.buffer.toString('base64'),
    fileName,
    engine: 'pdfkit_fallback',
    pageCount: built.pageCount,
    byteLength: built.buffer.length,
    texSource,
  };
}

export async function renderCoverLetterPdf(params: {
  resume: BaseResume;
  company: string;
  title: string;
  coverLetter: string;
  texSource?: string;
  forceFallback?: boolean;
}): Promise<RenderedPdfResult> {
  const texSource =
    params.texSource && params.texSource.trim().length > 40
      ? params.texSource
      : generateCoverLetterLatex(params.resume, params.company, params.title, params.coverLetter);

  const fileName = `${safeSlug(params.resume.fullName, 'Candidate')}_${safeSlug(
    params.company,
    'Role'
  )}_Cover_Letter.pdf`;

  if (!params.forceFallback) {
    const latexBuf = await tryCompileLatexRemote(texSource);
    if (latexBuf) {
      return {
        base64: latexBuf.toString('base64'),
        fileName,
        engine: 'latex',
        pageCount: estimatePdfPageCount(latexBuf),
        byteLength: latexBuf.length,
        texSource,
      };
    }
  }

  const built = await buildCoverLetterPdfKitBuffer(
    params.resume,
    params.company,
    params.title,
    params.coverLetter
  );
  return {
    base64: built.buffer.toString('base64'),
    fileName,
    engine: 'pdfkit_fallback',
    pageCount: built.pageCount,
    byteLength: built.buffer.length,
    texSource,
  };
}
