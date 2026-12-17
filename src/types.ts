export type WorkMode = 'remote' | 'hybrid' | 'onsite';

export type ExperienceLevel = 'internship' | 'entry' | 'mid' | 'senior' | 'staff';

export type EducationStage =
  | 'bs_undergrad'
  | 'high_school'
  | 'bs_grad'
  | 'ms_student_or_grad'
  | 'phd'
  | 'any';

export type RequiredEducation = 'high_school' | 'bachelors' | 'masters' | 'phd' | 'any';

export type JuiceboxTier = 'strong' | 'potential' | 'weak';

export type JobStatus =
  | 'discovered'
  | 'queued'
  | 'packet_ready'
  | 'applied'
  | 'interview'
  | 'offer'
  | 'archived';

export type AppView = 'feed' | 'workbench' | 'queue' | 'tracker' | 'profile';

export interface ResumeExperience {
  company: string;
  role: string;
  location: string;
  dates: string;
  bullets: string[];
}

export interface ResumeProject {
  name: string;
  tech: string;
  description: string;
  bullets: string[];
}

export interface ResumeEducation {
  school: string;
  degree: string;
  dates: string;
  details: string;
}

export interface BaseResume {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: string[];
  summary: string;
  skills: string[];
  experience: ResumeExperience[];
  projects: ResumeProject[];
  education: ResumeEducation[];
  rawText: string;
}

export interface CustomAutofillAnswer {
  label: string;
  answer: string;
}

export type ContextualAnswerCategory =
  | 'personal_identity'
  | 'location'
  | 'work_authorization'
  | 'sponsorship'
  | 'relocation'
  | 'compensation'
  | 'education'
  | 'eeo'
  | 'experience'
  | 'logistics'
  | 'other';

export interface ContextualAutofillEntry {
  question: string;
  answer: string;
  category: ContextualAnswerCategory;
  company: string;
  jobTitle: string;
  jobLocation: string;
  workMode: string;
  timestamp: string;
}

export interface LearnedAnswerInput {
  label: string;
  answer: string;
  company?: string;
  jobTitle?: string;
  jobLocation?: string;
  workMode?: string;
  fieldType?: string;
  url?: string;
}

export interface AutofillVault {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  school: string;
  degree: string;
  major: string;
  gpa: string;
  graduationDate: string;
  workAuthorized: boolean;
  requiresSponsorship: boolean;
  startDate: string;
  willingToRelocate: boolean;
  eeoGender: string;
  eeoEthnicity: string;
  eeoVeteran: string;
  eeoDisability: string;
  customAnswers: CustomAutofillAnswer[];
  contextualAnswers?: ContextualAutofillEntry[];
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  targetRoles: string[];
  workModes: WorkMode[];
  experienceLevels?: ExperienceLevel[];
  educationStage?: EducationStage;
  autofillVault?: AutofillVault;
  preferredLocations: string[];
  locationLeniencyMiles: number;
  theme: 'dark' | 'light';
  baseResume: BaseResume;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JobApplication {
  id: string;
  uid: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  experienceLevel?: ExperienceLevel;
  requiredEducation?: RequiredEducation;
  locationMatchNote: string;
  salaryRange: string;
  applyUrl: string;
  sourceLabel: string;
  postedDate: string;
  description: string;
  requiredSkills: string[];
  matchScore: number;
  status: JobStatus;
  hasPacket: boolean;
  notes: string;
  appliedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ResumeDiffHighlight {
  section: string;
  original: string;
  tailored: string;
  reason: string;
}

export interface ScreeningQA {
  question: string;
  answer: string;
}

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
  skillGroups?: JakeSkillGroups;
}

export interface TailoredPacket {
  jobId: string;
  uid: string;
  tailoredResume: BaseResume;
  matchedSkills: string[];
  missingSkills: string[];
  diffHighlights: ResumeDiffHighlight[];
  coverLetter: string;
  screeningQA: ScreeningQA[];
  tailorSummary: string;
  atsAudit?: AtsAudit;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DiscoveredJobCandidate {
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  experienceLevel?: ExperienceLevel;
  requiredEducation?: RequiredEducation;
  locationMatchNote: string;
  salaryRange: string;
  applyUrl: string;
  sourceLabel: string;
  postedDate: string;
  description: string;
  requiredSkills: string[];
  matchScore: number;
}

export interface GroundedSource {
  url: string;
  title?: string;
}

export type DiscoveryMode = 'free' | 'ai_search';

export type ApiUsageFeature =
  | 'free_discovery'
  | 'ai_search_discovery'
  | 'resume_tailor'
  | 'job_import'
  | 'resume_parse'
  | 'maps_geocode';

export interface ApiUsageRecord {
  feature: ApiUsageFeature;
  modelUsed: string;
  inputTokens: number;
  outputTokens: number;
  searchGrounded: boolean;
  estimatedCostUsd: number;
  savedCostUsd: number;
  count?: number;
}

export const EMPTY_BASE_RESUME: BaseResume = {
  fullName: '',
  headline: '',
  email: '',
  phone: '',
  location: '',
  links: [],
  summary: '',
  skills: [],
  experience: [],
  projects: [],
  education: [],
  rawText: '',
};

export const EMPTY_AUTOFILL_VAULT: AutofillVault = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  state: '',
  zip: '',
  country: 'United States',
  linkedinUrl: '',
  githubUrl: '',
  portfolioUrl: '',
  school: '',
  degree: 'Bachelor of Science',
  major: 'Computer Science',
  gpa: '',
  graduationDate: '',
  workAuthorized: true,
  requiresSponsorship: false,
  startDate: 'Summer 2027',
  willingToRelocate: true,
  eeoGender: 'Decline to answer',
  eeoEthnicity: 'Decline to answer',
  eeoVeteran: 'Decline to answer',
  eeoDisability: 'Decline to answer',
  customAnswers: [
    { label: 'How did you hear about this role?', answer: 'Company Careers Page' },
    { label: 'Are you 18 years of age or older?', answer: 'Yes' },
  ],
  contextualAnswers: [],
};

export const STATUS_LABELS: Record<JobStatus, string> = {
  discovered: 'Discovered',
  queued: 'Queued',
  packet_ready: 'Packet Ready',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  archived: 'Archived',
};

export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
};

export const EXPERIENCE_LEVEL_ORDER: ExperienceLevel[] = [
  'internship',
  'entry',
  'mid',
  'senior',
  'staff',
];

export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
  internship: 'Internship',
  entry: 'New Grad',
  mid: 'Mid-Level',
  senior: 'Senior',
  staff: 'Staff / Lead',
};

export const EDUCATION_STAGE_ORDER: EducationStage[] = [
  'bs_undergrad',
  'bs_grad',
  'ms_student_or_grad',
  'phd',
  'high_school',
  'any',
];

export const EDUCATION_STAGE_LABELS: Record<EducationStage, string> = {
  bs_undergrad: 'Pursuing BS / BA (Undergrad)',
  bs_grad: "Bachelor's Graduate",
  ms_student_or_grad: "Master's Student / Grad",
  phd: 'PhD / Doctorate',
  high_school: 'High School',
  any: 'Any Degree Scope',
};

export const EDUCATION_STAGE_SHORT: Record<EducationStage, string> = {
  bs_undergrad: 'BS Undergrad',
  bs_grad: 'BS Grad',
  ms_student_or_grad: "Master's",
  phd: 'PhD',
  high_school: 'High School',
  any: 'All Degrees',
};

export const LENIENCY_OPTIONS = [
  { miles: 0, label: 'Exact city only' },
  { miles: 15, label: '±15 mi (immediate metro)' },
  { miles: 30, label: '±30 mi (commuter belt)' },
  { miles: 50, label: '±50 mi (greater metro)' },
  { miles: 75, label: '±75 mi (regional hubs)' },
];
