import {
  EMPTY_AUTOFILL_VAULT,
  type AutofillVault,
  type ContextualAnswerCategory,
  type ContextualAutofillEntry,
  type CustomAutofillAnswer,
  type LearnedAnswerInput,
} from '../types';

export type PromotableVaultTarget =
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'address'
  | 'city'
  | 'state'
  | 'zip'
  | 'country'
  | 'location_combined'
  | 'linkedinUrl'
  | 'githubUrl'
  | 'portfolioUrl'
  | 'school'
  | 'degree'
  | 'major'
  | 'gpa'
  | 'graduationDate'
  | 'startDate'
  | 'workAuthorized'
  | 'requiresSponsorship'
  | 'authorized_without_sponsorship'
  | 'sponsorship_nuanced'
  | 'willingToRelocate'
  | 'eeoGender'
  | 'eeoEthnicity'
  | 'eeoVeteran'
  | 'eeoDisability'
  | null;

export interface QuestionClassification {
  category: ContextualAnswerCategory;
  vaultTarget: PromotableVaultTarget;
  nuancedWording: boolean;
}

export interface LearnedVaultResult {
  nextVault: AutofillVault;
  promotedFields: string[];
  addedContextual: ContextualAutofillEntry[];
  addedCustomCount: number;
}

export interface CategoryTrendSummary {
  category: ContextualAnswerCategory;
  distinctAnswers: string[];
  hasVariation: boolean;
  entries: ContextualAutofillEntry[];
}

function norm(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseYesNoAnswer(raw: string): boolean | null {
  const s = norm(raw);
  if (!s) return null;
  if (
    /^(yes|y|true|i am|i do|i have|i will|affirmative|authorized|willing)\b/.test(s) ||
    /\byes,\s*/.test(s)
  ) {
    return true;
  }
  if (
    /^(no|n|false|i am not|i do not|i will not|never|not willing|do not require|will not require)\b/.test(
      s
    ) ||
    /\bno,\s*/.test(s)
  ) {
    return false;
  }
  return null;
}

export function classifyQuestionSemantics(rawQuestion: string): QuestionClassification {
  const q = norm(rawQuestion);

  // --- Sponsorship & Work Authorization (Order & Negation-Aware!) ---
  const mentionsSponsor = /\b(sponsor|sponsorship|visa|h-?1b|f-?1|opt|cpt|immigration)\b/.test(q);
  const mentionsAuth =
    /\b(authorized|authorisation|authorization|legally\s+authorized|eligible\s+to\s+work|right\s+to\s+work|work\s+permit|work\s+eligibility)\b/.test(
      q
    );

  // Pattern 1: "authorized to work WITHOUT sponsorship" -> Yes means authorized=true AND requiresSponsorship=false
  if (
    mentionsSponsor &&
    /\bwithout\b.{0,28}\b(sponsor|sponsorship|visa)\b|\bno\s+(need\s+for\s+)?(visa\s+)?sponsorship\b|\bnot\s+requir(e|ing)\s+(visa\s+)?sponsorship\b/.test(
      q
    )
  ) {
    return {
      category: 'sponsorship',
      vaultTarget: 'authorized_without_sponsorship',
      nuancedWording: true,
    };
  }

  // Pattern 2: Nuanced/conditional sponsorship phrasing ("able to work with some sort of sponsor",
  // "if we provide sponsorship", "open to sponsorship", "what type of visa/sponsor")
  if (
    mentionsSponsor &&
    (/\b(able|willing|open|available)\s+to\s+work\s+with\b/.test(q) ||
      /\bsome\s+sort\s+of\s+sponsor\b/.test(q) ||
      /\bwhat\s+(type|kind|sort)\b|\bexplain\b|\bstatus\b|\bwhich\s+visa\b/.test(q))
  ) {
    return {
      category: 'sponsorship',
      vaultTarget: 'sponsorship_nuanced',
      nuancedWording: true,
    };
  }

  // Pattern 3: Standard "will you now or in the future require sponsorship?"
  if (
    mentionsSponsor &&
    /\b(require|need|seeking|request|ask\s+for)\b/.test(q)
  ) {
    return {
      category: 'sponsorship',
      vaultTarget: 'requiresSponsorship',
      nuancedWording: false,
    };
  }

  // Pattern 4: Other sponsorship mention (treat as nuanced so we log it + let Gemini reason on exact wording)
  if (mentionsSponsor) {
    return {
      category: 'sponsorship',
      vaultTarget: 'sponsorship_nuanced',
      nuancedWording: true,
    };
  }

  // Pattern 5: Pure work authorization (no sponsorship keyword)
  if (mentionsAuth) {
    return {
      category: 'work_authorization',
      vaultTarget: 'workAuthorized',
      nuancedWording: false,
    };
  }

  // --- Voluntary EEO & Demographics ---
  if (/\bgender\b|\bsex\b/.test(q) && !/sexual\s+orientation/.test(q)) {
    return { category: 'eeo', vaultTarget: 'eeoGender', nuancedWording: false };
  }
  if (/\brace\b|\bethnic|\bhispanic\b|\blatino\b/.test(q)) {
    return { category: 'eeo', vaultTarget: 'eeoEthnicity', nuancedWording: false };
  }
  if (/\bveteran\b|\bmilitary\b/.test(q)) {
    return { category: 'eeo', vaultTarget: 'eeoVeteran', nuancedWording: false };
  }
  if (/\bdisabilit|\bdisabled\b/.test(q)) {
    return { category: 'eeo', vaultTarget: 'eeoDisability', nuancedWording: false };
  }
  if (/sexual\s+orientation|\blgbtq\b|\bpronouns\b|\btransgender\b/.test(q)) {
    return { category: 'eeo', vaultTarget: null, nuancedWording: false };
  }

  // --- Relocation / On-site / Hybrid / Commute ---
  if (
    /\brelocat/.test(q) ||
    (/\b(willing|able|open|comfortable|plan)\b/.test(q) &&
      /\b(commute|on-?site|in-?person|hybrid|office|work\s+from\s+the\s+office|in\s+office)\b/.test(q))
  ) {
    return { category: 'relocation', vaultTarget: 'willingToRelocate', nuancedWording: true };
  }

  // --- Location Fields ---
  if (/\bstreet\b|\baddress\s*line\s*1\b|^\s*address\s*$/.test(q) && !/email|ip/.test(q)) {
    return { category: 'location', vaultTarget: 'address', nuancedWording: false };
  }
  if (/\bcity\b/.test(q) && !/\bstate\b|\blocation\b|\boffice\b/.test(q)) {
    return { category: 'location', vaultTarget: 'city', nuancedWording: false };
  }
  if (/\bstate\b|\bprovince\b/.test(q) && !/united\s+states|\bstatement\b/.test(q)) {
    return { category: 'location', vaultTarget: 'state', nuancedWording: false };
  }
  if (/\bzip\b|\bpostal\b/.test(q)) {
    return { category: 'location', vaultTarget: 'zip', nuancedWording: false };
  }
  if (/\bcountry\b/.test(q) && !/phone|code|dial|authorized/.test(q)) {
    return { category: 'location', vaultTarget: 'country', nuancedWording: false };
  }
  if (
    /\b(current\s+location|where\s+are\s+you\s+(located|based)|location\s*\(city|city\s*,?\s*state|your\s+location|residence)\b/.test(
      q
    ) ||
    (/^location$/.test(q) && !/office|preferred\s+work/.test(q))
  ) {
    return { category: 'location', vaultTarget: 'location_combined', nuancedWording: false };
  }

  // --- Compensation ---
  if (/\b(salary|compensation|pay\s+expectation|hourly\s+rate|desired\s+pay|total\s+comp)\b/.test(q)) {
    return { category: 'compensation', vaultTarget: null, nuancedWording: true };
  }

  // --- Personal Identity & Links ---
  if (/\bfirst[\s_-]?name\b|\bgiven[\s_-]?name\b/.test(q)) {
    return { category: 'personal_identity', vaultTarget: 'firstName', nuancedWording: false };
  }
  if (/\blast[\s_-]?name\b|\bfamily[\s_-]?name\b|\bsurname\b/.test(q)) {
    return { category: 'personal_identity', vaultTarget: 'lastName', nuancedWording: false };
  }
  if (/\be-?mail\b/.test(q)) {
    return { category: 'personal_identity', vaultTarget: 'email', nuancedWording: false };
  }
  if (/\bphone\b|\bmobile\b|\btelephone\b/.test(q) && !/code|ext|type/.test(q)) {
    return { category: 'personal_identity', vaultTarget: 'phone', nuancedWording: false };
  }
  if (/\blinkedin\b/.test(q)) {
    return { category: 'personal_identity', vaultTarget: 'linkedinUrl', nuancedWording: false };
  }
  if (/\bgithub\b|\bgitlab\b/.test(q)) {
    return { category: 'personal_identity', vaultTarget: 'githubUrl', nuancedWording: false };
  }
  if (/\bportfolio\b|\bpersonal\s*(site|web)|\bwebsite\b/.test(q)) {
    return { category: 'personal_identity', vaultTarget: 'portfolioUrl', nuancedWording: false };
  }

  // --- Education ---
  if (/\bschool\b|\buniversity\b|\bcollege\b|\binstitution\b/.test(q)) {
    return { category: 'education', vaultTarget: 'school', nuancedWording: false };
  }
  if (/\bdegree\b|\beducation\s+level\b/.test(q)) {
    return { category: 'education', vaultTarget: 'degree', nuancedWording: false };
  }
  if (/\bmajor\b|\bdiscipline\b|\bfield\s+of\s+study\b|\bconcentration\b/.test(q)) {
    return { category: 'education', vaultTarget: 'major', nuancedWording: false };
  }
  if (/\bgpa\b|\bgrade\s+point\b/.test(q)) {
    return { category: 'education', vaultTarget: 'gpa', nuancedWording: false };
  }
  if (/\bgraduation\b|\bgrad\s+date\b|\bexpected\s+grad\b/.test(q)) {
    return { category: 'education', vaultTarget: 'graduationDate', nuancedWording: false };
  }

  // --- Logistics & Experience ---
  if (/\bstart\s+date\b|\bearliest\s+start\b|\bwhen\s+can\s+you\s+start\b|\bavailability\b/.test(q)) {
    return { category: 'logistics', vaultTarget: 'startDate', nuancedWording: true };
  }
  if (/\byears\s+of\b|\bexperience\b|\bproficien/.test(q)) {
    return { category: 'experience', vaultTarget: null, nuancedWording: true };
  }

  return { category: 'other', vaultTarget: null, nuancedWording: false };
}

const SAFE_NON_EPHEMERAL_CODE_REGEX =
  /\b(zip|postal|post|country|area|dial|calling|international|phone\s+country)\s*code\b|\b(code\s*sample|source\s*code|coding|codebase|code\s*repo|leetcode|hackerrank|github)\b/i;

const ALWAYS_EPHEMERAL_LABEL_REGEX =
  /\b(one[\s-]?time|otp|2fa|mfa|two[\s-]?factor|multi[\s-]?factor|captcha|recaptcha|hcaptcha|passcode|verification|verify\s+(your\s+)?(email|phone|identity|account)|security\s+pin|auth(?:entication)?\s+token|magic\s+link|password|passphrase|characters?\s+shown|letters?\s+shown|text\s+shown\s+above)\b/i;

const GENERAL_CODE_LABEL_REGEX =
  /\b(code|codes|pin|otp|token|passcode|captcha|digit\s*\d+|enter\s+digit)\b/i;

/**
 * Returns true if a field label/answer looks like an ephemeral verification code,
 * OTP, 2FA/security code, captcha, password, or general one-time code that must
 * NEVER be memorized into the Autofill Vault. Explicitly allows ZIP/Postal/Country/Area codes.
 */
export function isEphemeralCodeAnswer(label: string, answer?: string): boolean {
  const q = String(label || '').trim();
  const a = String(answer || '').trim();
  if (!q) return true;

  if (ALWAYS_EPHEMERAL_LABEL_REGEX.test(q)) {
    return true;
  }
  if (SAFE_NON_EPHEMERAL_CODE_REGEX.test(q)) {
    return false;
  }
  if (GENERAL_CODE_LABEL_REGEX.test(q)) {
    return true;
  }
  // Single-character OTP digit entry or bare short numeric code paired with generic verify/security/digit hint
  if (
    a.length > 0 &&
    /^[a-z0-9]{1,8}$/i.test(a) &&
    /\b(verif|confirm|security|auth|digit|code|pin|otp|token|captcha|check)\b/i.test(q)
  ) {
    return true;
  }
  return false;
}

function splitCityStateCountry(raw: string): { city?: string; state?: string; country?: string } {
  const parts = String(raw || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) {
    return { city: parts[0].slice(0, 100) };
  }
  if (parts.length === 2) {
    return { city: parts[0].slice(0, 100), state: parts[1].slice(0, 80) };
  }
  return {
    city: parts[0].slice(0, 100),
    state: parts[1].slice(0, 80),
    country: parts[2].slice(0, 100),
  };
}

export function analyzeContextualTrends(
  entries: ContextualAutofillEntry[] | undefined
): CategoryTrendSummary[] {
  const list = Array.isArray(entries) ? entries : [];
  const byCategory = new Map<ContextualAnswerCategory, ContextualAutofillEntry[]>();

  for (const entry of list) {
    if (!entry || !entry.question || !entry.answer) continue;
    const cat = entry.category || classifyQuestionSemantics(entry.question).category;
    const bucket = byCategory.get(cat) || [];
    bucket.push(entry);
    byCategory.set(cat, bucket);
  }

  const summaries: CategoryTrendSummary[] = [];
  for (const [category, bucket] of byCategory.entries()) {
    const distinctMap = new Map<string, string>();
    for (const item of bucket) {
      const k = norm(item.answer);
      if (k && !distinctMap.has(k)) {
        distinctMap.set(k, item.answer);
      }
    }
    const distinctAnswers = Array.from(distinctMap.values());
    summaries.push({
      category,
      distinctAnswers,
      hasVariation: distinctAnswers.length > 1,
      entries: bucket.slice(-12),
    });
  }

  return summaries;
}

export function learnAnswersIntoVault(
  currentVault: AutofillVault | undefined,
  incoming: LearnedAnswerInput[]
): LearnedVaultResult {
  const nextVault: AutofillVault = {
    ...EMPTY_AUTOFILL_VAULT,
    ...(currentVault ?? {}),
    customAnswers: Array.isArray(currentVault?.customAnswers)
      ? [...currentVault.customAnswers]
      : [...EMPTY_AUTOFILL_VAULT.customAnswers],
    contextualAnswers: Array.isArray(currentVault?.contextualAnswers)
      ? [...currentVault.contextualAnswers]
      : [],
  };

  const promotedSet = new Set<string>();
  const addedContextual: ContextualAutofillEntry[] = [];
  let addedCustomCount = 0;

  for (const rawItem of incoming) {
    const question = String(rawItem.label || '').trim().slice(0, 200);
    const answer = String(rawItem.answer || '').trim().slice(0, 600);
    if (question.length < 2 || !answer) continue;
    if (isEphemeralCodeAnswer(question, answer)) continue;

    const classification = classifyQuestionSemantics(question);
    const company = String(rawItem.company || '').trim().slice(0, 120);
    const jobTitle = String(rawItem.jobTitle || '').trim().slice(0, 140);
    const jobLocation = String(rawItem.jobLocation || '').trim().slice(0, 120);
    const workMode = String(rawItem.workMode || '').trim().slice(0, 40);
    const timestamp = new Date().toISOString();

    // 1. Append to Contextual Trend Log (preserving differing answers across companies/wordings!)
    const qNorm = norm(question).replace(/[^a-z0-9]+/g, ' ').trim();
    const compNorm = norm(company);
    const ansNorm = norm(answer);

    const existingCtxIdx = (nextVault.contextualAnswers || []).findIndex(
      (e) =>
        norm(e.question).replace(/[^a-z0-9]+/g, ' ').trim() === qNorm &&
        norm(e.company) === compNorm
    );

    const entry: ContextualAutofillEntry = {
      question,
      answer,
      category: classification.category,
      company: company || 'General Portal',
      jobTitle,
      jobLocation,
      workMode,
      timestamp,
    };

    if (existingCtxIdx >= 0) {
      if (norm(nextVault.contextualAnswers![existingCtxIdx].answer) !== ansNorm) {
        nextVault.contextualAnswers![existingCtxIdx] = entry;
        addedContextual.push(entry);
      }
    } else {
      nextVault.contextualAnswers!.push(entry);
      addedContextual.push(entry);
    }

    // Check if this category now has conflicting answers across different companies/roles
    const sameCategoryEntries = (nextVault.contextualAnswers || []).filter(
      (e) => e.category === classification.category
    );
    const distinctCategoryAnswers = new Set(sameCategoryEntries.map((e) => norm(e.answer)));
    const hasCategoryConflict = distinctCategoryAnswers.size > 1;

    // 2. Promote canonical personal fields directly into structured AutofillVault
    const target = classification.vaultTarget;
    if (target === 'eeoGender') {
      if (nextVault.eeoGender !== answer.slice(0, 80)) {
        nextVault.eeoGender = answer.slice(0, 80);
        promotedSet.add('Gender');
      }
    } else if (target === 'eeoEthnicity') {
      if (nextVault.eeoEthnicity !== answer.slice(0, 120)) {
        nextVault.eeoEthnicity = answer.slice(0, 120);
        promotedSet.add('Ethnicity');
      }
    } else if (target === 'eeoVeteran') {
      if (nextVault.eeoVeteran !== answer.slice(0, 80)) {
        nextVault.eeoVeteran = answer.slice(0, 80);
        promotedSet.add('Veteran Status');
      }
    } else if (target === 'eeoDisability') {
      if (nextVault.eeoDisability !== answer.slice(0, 80)) {
        nextVault.eeoDisability = answer.slice(0, 80);
        promotedSet.add('Disability Status');
      }
    } else if (target === 'city') {
      const parsed = splitCityStateCountry(answer);
      if (parsed.city && nextVault.city !== parsed.city) {
        nextVault.city = parsed.city;
        promotedSet.add('City');
      }
      if (parsed.state && nextVault.state !== parsed.state) {
        nextVault.state = parsed.state;
        promotedSet.add('State');
      }
    } else if (target === 'state') {
      if (nextVault.state !== answer.slice(0, 80)) {
        nextVault.state = answer.slice(0, 80);
        promotedSet.add('State');
      }
    } else if (target === 'zip') {
      if (nextVault.zip !== answer.slice(0, 30)) {
        nextVault.zip = answer.slice(0, 30);
        promotedSet.add('ZIP');
      }
    } else if (target === 'country') {
      if (nextVault.country !== answer.slice(0, 100)) {
        nextVault.country = answer.slice(0, 100);
        promotedSet.add('Country');
      }
    } else if (target === 'address') {
      if (nextVault.address !== answer.slice(0, 200)) {
        nextVault.address = answer.slice(0, 200);
        promotedSet.add('Address');
      }
    } else if (target === 'location_combined') {
      const parsed = splitCityStateCountry(answer);
      if (parsed.city && nextVault.city !== parsed.city) {
        nextVault.city = parsed.city;
        promotedSet.add('City');
      }
      if (parsed.state && nextVault.state !== parsed.state) {
        nextVault.state = parsed.state;
        promotedSet.add('State');
      }
      if (parsed.country && nextVault.country !== parsed.country) {
        nextVault.country = parsed.country;
        promotedSet.add('Country');
      }
    } else if (target === 'phone') {
      if (nextVault.phone !== answer.slice(0, 60)) {
        nextVault.phone = answer.slice(0, 60);
        promotedSet.add('Phone');
      }
    } else if (target === 'linkedinUrl' && /linkedin\.com/i.test(answer)) {
      if (nextVault.linkedinUrl !== answer.slice(0, 300)) {
        nextVault.linkedinUrl = answer.slice(0, 300);
        promotedSet.add('LinkedIn');
      }
    } else if (target === 'githubUrl' && /(github|gitlab)\.com/i.test(answer)) {
      if (nextVault.githubUrl !== answer.slice(0, 300)) {
        nextVault.githubUrl = answer.slice(0, 300);
        promotedSet.add('GitHub');
      }
    } else if (target === 'portfolioUrl') {
      if (nextVault.portfolioUrl !== answer.slice(0, 300)) {
        nextVault.portfolioUrl = answer.slice(0, 300);
        promotedSet.add('Portfolio');
      }
    } else if (target === 'school') {
      if (nextVault.school !== answer.slice(0, 160)) {
        nextVault.school = answer.slice(0, 160);
        promotedSet.add('School');
      }
    } else if (target === 'degree') {
      if (nextVault.degree !== answer.slice(0, 120)) {
        nextVault.degree = answer.slice(0, 120);
        promotedSet.add('Degree');
      }
    } else if (target === 'major') {
      if (nextVault.major !== answer.slice(0, 160)) {
        nextVault.major = answer.slice(0, 160);
        promotedSet.add('Major');
      }
    } else if (target === 'gpa') {
      if (nextVault.gpa !== answer.slice(0, 20)) {
        nextVault.gpa = answer.slice(0, 20);
        promotedSet.add('GPA');
      }
    } else if (target === 'graduationDate') {
      if (nextVault.graduationDate !== answer.slice(0, 40)) {
        nextVault.graduationDate = answer.slice(0, 40);
        promotedSet.add('Graduation Date');
      }
    } else if (target === 'startDate' && !hasCategoryConflict) {
      if (nextVault.startDate !== answer.slice(0, 60)) {
        nextVault.startDate = answer.slice(0, 60);
        promotedSet.add('Start Date');
      }
    } else if (target === 'workAuthorized') {
      const yn = parseYesNoAnswer(answer);
      if (yn !== null && nextVault.workAuthorized !== yn) {
        nextVault.workAuthorized = yn;
        promotedSet.add('Work Authorization');
      }
    } else if (target === 'requiresSponsorship') {
      const yn = parseYesNoAnswer(answer);
      if (yn !== null && nextVault.requiresSponsorship !== yn) {
        nextVault.requiresSponsorship = yn;
        promotedSet.add('Sponsorship');
      }
    } else if (target === 'authorized_without_sponsorship') {
      const yn = parseYesNoAnswer(answer);
      if (yn === true) {
        if (!nextVault.workAuthorized) {
          nextVault.workAuthorized = true;
          promotedSet.add('Work Authorization');
        }
        if (nextVault.requiresSponsorship) {
          nextVault.requiresSponsorship = false;
          promotedSet.add('Sponsorship');
        }
      } else if (yn === false) {
        if (!nextVault.requiresSponsorship) {
          nextVault.requiresSponsorship = true;
          promotedSet.add('Sponsorship');
        }
      }
    } else if (target === 'willingToRelocate' && !hasCategoryConflict) {
      const yn = parseYesNoAnswer(answer);
      if (yn !== null && nextVault.willingToRelocate !== yn) {
        nextVault.willingToRelocate = yn;
        promotedSet.add('Relocation');
      }
    }

    // 3. Also maintain flat keepsake customAnswers for unambiguous / non-conflicting labels
    // For conflicting context-dependent categories (relocation, compensation, nuanced sponsorship),
    // keep them ONLY in contextualAnswers so deterministic matching defers to Gemini Trend Reasoning!
    const shouldSkipStaticOverride =
      hasCategoryConflict &&
      (classification.category === 'relocation' ||
        classification.category === 'compensation' ||
        classification.category === 'sponsorship' ||
        classification.category === 'logistics');

    if (!shouldSkipStaticOverride) {
      const customIdx = nextVault.customAnswers.findIndex(
        (e) => norm(e.label).replace(/[^a-z0-9]+/g, ' ').trim() === qNorm
      );
      const cleanCustom: CustomAutofillAnswer = { label: question, answer };
      if (customIdx >= 0) {
        if (nextVault.customAnswers[customIdx].answer !== answer) {
          nextVault.customAnswers[customIdx] = cleanCustom;
          addedCustomCount++;
        }
      } else {
        nextVault.customAnswers.push(cleanCustom);
        addedCustomCount++;
      }
    } else {
      // Remove any stale flat override for this exact conflicting question so Gemini decides by context
      nextVault.customAnswers = nextVault.customAnswers.filter(
        (e) => norm(e.label).replace(/[^a-z0-9]+/g, ' ').trim() !== qNorm
      );
    }
  }

  nextVault.customAnswers = nextVault.customAnswers.slice(-120);
  nextVault.contextualAnswers = (nextVault.contextualAnswers || []).slice(-150);

  return {
    nextVault,
    promotedFields: Array.from(promotedSet),
    addedContextual,
    addedCustomCount,
  };
}

/**
 * Produces a concise, high-signal textual digest of contextual answer history & cross-company
 * variation trends for Gemini's computer-control reasoning prompt.
 */
export function buildContextualTrendPromptBlock(
  contextualAnswers: ContextualAutofillEntry[] | undefined
): string {
  const summaries = analyzeContextualTrends(contextualAnswers);
  if (summaries.length === 0) {
    return 'No prior contextual portal answers logged yet.';
  }

  const lines: string[] = [];
  for (const s of summaries) {
    const header = s.hasVariation
      ? `[CATEGORY: ${s.category.toUpperCase()} — CONTEXT-DEPENDENT VARIATION DETECTED (${s.distinctAnswers.length} different answers across roles)]`
      : `[CATEGORY: ${s.category.toUpperCase()} — Consistent preference]`;
    lines.push(header);
    for (const entry of s.entries.slice(-8)) {
      const ctxParts = [
        entry.company ? `Company: ${entry.company}` : '',
        entry.jobTitle ? `Role: ${entry.jobTitle}` : '',
        entry.jobLocation ? `JobLoc: ${entry.jobLocation}` : '',
        entry.workMode ? `Mode: ${entry.workMode}` : '',
      ].filter(Boolean);
      lines.push(
        `  - Q: "${entry.question}" => A: "${entry.answer}"${ctxParts.length ? ` (${ctxParts.join(' | ')})` : ''}`
      );
    }
  }
  return lines.join('\n').slice(0, 4800);
}
