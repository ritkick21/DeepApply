import type { BaseResume } from '../types';

export function resumeToMarkdown(resume: BaseResume): string {
  const lines: string[] = [];
  if (resume.fullName) lines.push(`# ${resume.fullName}`);
  if (resume.headline) lines.push(`**${resume.headline}**`);

  const contact = [resume.location, resume.email, resume.phone, ...(resume.links || [])]
    .filter(Boolean)
    .join(' | ');
  if (contact) lines.push(contact);

  if (resume.summary) {
    lines.push('', '## Summary', resume.summary);
  }

  if (resume.skills.length > 0) {
    lines.push('', '## Technical Skills', resume.skills.join(', '));
  }

  if (resume.experience.length > 0) {
    lines.push('', '## Experience');
    for (const exp of resume.experience) {
      lines.push(
        '',
        `### ${exp.role} — ${exp.company}`,
        `*${[exp.location, exp.dates].filter(Boolean).join(' · ')}*`
      );
      for (const b of exp.bullets) {
        lines.push(`- ${b}`);
      }
    }
  }

  if (resume.projects.length > 0) {
    lines.push('', '## Projects');
    for (const proj of resume.projects) {
      lines.push('', `### ${proj.name}${proj.tech ? ` (${proj.tech})` : ''}`);
      if (proj.description) lines.push(proj.description);
      for (const b of proj.bullets) {
        lines.push(`- ${b}`);
      }
    }
  }

  if (resume.education.length > 0) {
    lines.push('', '## Education');
    for (const ed of resume.education) {
      lines.push(
        `- **${ed.degree}**, ${ed.school}${ed.dates ? ` (${ed.dates})` : ''}${ed.details ? ` — ${ed.details}` : ''}`
      );
    }
  }

  return lines.join('\n').trim() + '\n';
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
