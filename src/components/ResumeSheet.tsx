import React from 'react';
import { categorizeSkillsClient, parseEducationDetails } from '../lib/jakeLatex';
import type { BaseResume, JakeSkillGroups } from '../types';

interface ResumeSheetProps {
  resume: BaseResume;
  skillGroups?: JakeSkillGroups;
  className?: string;
}

function formatLinkDisplay(link: string): { href: string; label: string } {
  const clean = link.trim();
  const href = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  const label = clean.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return { href, label };
}

export const ResumeSheet: React.FC<ResumeSheetProps> = ({
  resume,
  skillGroups,
  className = '',
}) => {
  const groups = skillGroups ?? categorizeSkillsClient(resume.skills || []);

  const contactItems: Array<{ label: string; href?: string }> = [];
  if (resume.phone) contactItems.push({ label: resume.phone });
  if (resume.email) {
    contactItems.push({ label: resume.email, href: `mailto:${resume.email}` });
  }
  for (const link of resume.links || []) {
    if (!link.trim()) continue;
    contactItems.push(formatLinkDisplay(link));
  }
  if (contactItems.length === 0 && resume.location) {
    contactItems.push({ label: resume.location });
  }

  const hasSkillGroups =
    groups.languages.length > 0 ||
    groups.frameworks.length > 0 ||
    groups.developerTools.length > 0 ||
    groups.libraries.length > 0;

  return (
    <article
      className={`font-jake bg-white text-black px-9 py-9 sm:px-12 sm:py-11 rounded-md border border-slate-200 dark:border-[#232B3B] text-[12.5px] leading-[1.36] ${className}`}
    >
      {/* JAKE'S RESUME HEADING: Centered Huge Bold Small-Caps + Pipe-Separated Links */}
      <header className="text-center mb-3.5">
        <h1 className="text-[26px] font-bold tracking-[0.02em] text-black small-caps leading-tight">
          {resume.fullName || 'Your Name'}
        </h1>
        {contactItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-black mt-1">
            {contactItems.map((item, idx) => (
              <React.Fragment key={`${item.label}-${idx}`}>
                {idx > 0 && (
                  <span aria-hidden="true" className="px-0.5">
                    |
                  </span>
                )}
                {item.href ? (
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-black/70 underline-offset-2 text-black"
                  >
                    {item.label}
                  </a>
                ) : (
                  <span>{item.label}</span>
                )}
              </React.Fragment>
            ))}
          </div>
        )}
      </header>

      {/* EDUCATION (Jake's Template Section 1) */}
      {resume.education.length > 0 && (
        <section className="mb-3 print-avoid-break">
          <h2 className="text-[14px] font-normal small-caps tracking-[0.03em] text-black border-b border-black pb-0.5 mb-1.5">
            Education
          </h2>
          <div className="pl-2.5 space-y-1.5">
            {resume.education.map((ed, i) => {
              const parsed = parseEducationDetails(ed.details || '', ed.degree || '');
              const degreeLine = parsed.gpa
                ? parsed.cleanDegree
                  ? `${parsed.cleanDegree} (${parsed.gpa})`
                  : parsed.gpa
                : parsed.cleanDegree;
              return (
                <div key={`${ed.school}-${i}`} className="print-avoid-break">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-bold text-black min-w-0 break-words">{ed.school}</span>
                    {parsed.location && (
                      <span className="text-[12px] text-black text-right shrink-0">
                        {parsed.location}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between gap-3 italic text-[11.5px] text-black">
                    <span className="min-w-0 break-words">{degreeLine}</span>
                    {ed.dates && <span className="text-right shrink-0">{ed.dates}</span>}
                  </div>
                  {parsed.subLines.length > 0 && (
                    <div className="mt-0.5 space-y-0.5 text-[11.5px] text-black leading-[1.33]">
                      {parsed.subLines.map((sub, si) => (
                        <p key={si} className="break-words">
                          {sub.label ? (
                            <>
                              <span className="font-bold">{sub.label}:</span> {sub.value}
                            </>
                          ) : (
                            sub.value
                          )}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* EXPERIENCE (Jake's Template Section 2) */}
      {resume.experience.length > 0 && (
        <section className="mb-3">
          <h2 className="text-[14px] font-normal small-caps tracking-[0.03em] text-black border-b border-black pb-0.5 mb-1.5">
            Experience
          </h2>
          <div className="pl-2.5 space-y-2.5">
            {resume.experience.map((exp, i) => (
              <div key={`${exp.company}-${i}`} className="print-avoid-break">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-bold text-black">{exp.role}</span>
                  {exp.dates && (
                    <span className="text-[12px] text-black text-right shrink-0">{exp.dates}</span>
                  )}
                </div>
                <div className="flex items-baseline justify-between gap-3 italic text-[11.5px] text-black">
                  <span>{exp.company}</span>
                  {exp.location && (
                    <span className="text-right shrink-0">{exp.location}</span>
                  )}
                </div>
                {exp.bullets.length > 0 && (
                  <ul className="list-disc pl-6 mt-1 space-y-0.5 text-[11.8px] text-black">
                    {exp.bullets
                      .filter((b) => b.trim())
                      .map((b, bi) => (
                        <li key={bi} className="leading-[1.33]">
                          {b}
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* PROJECTS (Jake's Template Section 3) */}
      {resume.projects.length > 0 && (
        <section className="mb-3">
          <h2 className="text-[14px] font-normal small-caps tracking-[0.03em] text-black border-b border-black pb-0.5 mb-1.5">
            Projects
          </h2>
          <div className="pl-2.5 space-y-2">
            {resume.projects.map((proj, i) => {
              const bullets = (proj.bullets || []).filter((b) => b.trim());
              const displayBullets =
                bullets.length > 0 ? bullets : proj.description ? [proj.description] : [];
              return (
                <div key={`${proj.name}-${i}`} className="print-avoid-break">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
                    <div>
                      <span className="font-bold text-black">{proj.name}</span>
                      {proj.tech && (
                        <>
                          <span className="mx-1.5 text-black">|</span>
                          <span className="italic text-black">{proj.tech}</span>
                        </>
                      )}
                    </div>
                  </div>
                  {displayBullets.length > 0 && (
                    <ul className="list-disc pl-6 mt-0.5 space-y-0.5 text-[11.8px] text-black">
                      {displayBullets.map((b, bi) => (
                        <li key={bi} className="leading-[1.33]">
                          {b}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TECHNICAL SKILLS (Jake's Template Section 4: Grouped Rows) */}
      {hasSkillGroups && (
        <section className="print-avoid-break">
          <h2 className="text-[14px] font-normal small-caps tracking-[0.03em] text-black border-b border-black pb-0.5 mb-1.5">
            Technical Skills
          </h2>
          <div className="pl-2.5 space-y-0.5 text-[11.8px] text-black leading-[1.35]">
            {groups.languages.length > 0 && (
              <p>
                <span className="font-bold">Languages:</span> {groups.languages.join(', ')}
              </p>
            )}
            {groups.frameworks.length > 0 && (
              <p>
                <span className="font-bold">Frameworks:</span> {groups.frameworks.join(', ')}
              </p>
            )}
            {groups.developerTools.length > 0 && (
              <p>
                <span className="font-bold">Developer Tools:</span>{' '}
                {groups.developerTools.join(', ')}
              </p>
            )}
            {groups.libraries.length > 0 && (
              <p>
                <span className="font-bold">Libraries:</span> {groups.libraries.join(', ')}
              </p>
            )}
          </div>
        </section>
      )}
    </article>
  );
};
