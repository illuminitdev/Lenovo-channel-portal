export type Role = 'PARTNER' | 'REVIEWER' | 'ADMIN' | 'SUPER_ADMIN';

export interface ProgrammeSettings {
  programmeName: string;
  contributionPercent: number;
  maxRequestGbp: number;
  defaultAnnualBudget: number;
  pointsPerActivity: number;
  pointsPerApprovedClaim: number;
}

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  partner: { id: number; name: string; code: string; segment: string } | null;
  tenant: { id: number; name: string; slug: string } | null;
}

export interface FileInfo {
  id: number;
  kind: string;
  /** file = uploaded file; link = URL; text = pasted copy (campaign assets only). */
  format: 'file' | 'link' | 'text';
  name: string;
  size: number;
  mime: string;
  url: string | null;
  body: string | null;
  uploadedAt: string;
}

export type EvidenceKind = 'delivery' | 'performance' | 'invoices';

export interface ClaimInfo {
  id: number;
  code: string;
  amount: number | null;
  attested: boolean;
  status: string;
  note: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  paymentRef: string | null;
  paidAt: string | null;
  limit: number;
}

export interface CampaignInfo {
  id: number;
  startedAt: string;
  completedAt: string | null;
  metrics: Record<string, number | string>;
  metricFields: [string, string][];
  actualSpend: number | null;
  resultsReady: boolean;
  assetStatus: string;
  assetVersion: number;
  assetNote: string | null;
  assetsApproved: boolean;
  assets: FileInfo[];
  evidence: Record<EvidenceKind, FileInfo[]>;
  evidenceComplete: boolean;
  claim: ClaimInfo | null;
}

export interface Funding {
  id: number;
  code: string;
  partner: { id: number; name: string; code: string };
  kitId: number | null;
  kit?: {
    id: number;
    slug: string;
    title: string;
    type: string;
    channel: string;
    audience: string;
    prepTime: string;
  } | null;
  title: string;
  quarter: string;
  date: string;
  type: CampaignType;
  objective: string;
  eligibleCost: number;
  amount: number;
  status: string;
  feedback: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  updatedAt: string;
  campaign: CampaignInfo | null;
}

export interface Budget {
  budget: number;
  approved: number;
  pending: number;
  available: number;
}

export interface HistoryEntry {
  id: number;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  createdAt: string;
  by: string;
}

export type CampaignType = 'Webinar' | 'Customer event' | 'Email campaign' | 'Digital campaign';

export interface Kit {
  id: number;
  slug: string;
  code: string;
  title: string;
  type: string;
  description: string;
  audience: string;
  channel: string;
  prepTime: string;
  market: string;
  version: string;
  expiry: string;
  assets: { name: string; detail: string; customisable: boolean; fileId?: string; fileName?: string; fileMime?: string; fileSize?: number }[];
  inUse?: boolean;
  fundingCount?: number;
}

export interface Customisation {
  company: string;
  contactEmail: string;
  cta: string;
  url: string;
}

export interface LearningModule {
  id: number;
  order: number;
  title: string;
  minutes: number;
  body: string;
  checks: string[];
  question: string;
  options: { value: string; label: string }[];
  completed: boolean;
}

export interface Partner {
  id: number;
  code: string;
  name: string;
  contact: string;
  email: string;
  focus: string;
  segment: string;
  owner: string;
  goal: string;
  status: string;
  annualBudget: number;
  points: number;
  pendingBenefits?: number;
}

export interface Report {
  totals: {
    requested: number;
    approved: number;
    kitExports: number;
    launched: number;
    completed: number;
    claimsApproved: number;
    paid: number;
  };
  kitUsage: {
    id: number;
    code: string;
    title: string;
    exports: number;
    lastExportedAt: string;
  }[];
  campaigns: {
    id: number;
    code: string;
    title: string;
    partner: string;
    quarter: string;
    type: string;
    amount: number;
    readiness: number;
    steps: { label: string; done: boolean }[];
    resultsReady: boolean;
    metrics: { label: string; value: number | string | null }[];
    actualSpend: number | null;
    claimStatus: string | null;
    claimAmount: number | null;
    paid: boolean;
  }[];
}

export interface ReviewQueue {
  funding: (Funding & { available: number })[];
  assets: Funding[];
  claims: Funding[];
  payments: Funding[];
  benefits: { id: number; partner: string; benefit: string; note: string; createdAt: string }[];
  points: { id: number; partner: string; kind: string; points: number; reason: string; evidence: string | null; proofFileName?: string | null; createdAt: string }[];
}

export interface BenefitsData {
  quarter: string;
  items: {
    id: number;
    name: string;
    description: string;
    segment: string;
    limitText: string;
    quarterlyLimit: number | null;
    usedThisQuarter: number;
    limitReached: boolean;
    eligible: boolean;
  }[];
  requests: {
    id: number;
    benefit: string;
    partner: string;
    note: string;
    quarter: string;
    status: string;
    decisionNote: string | null;
    scheduledDate: string | null;
    meetingLink: string | null;
    completedAt: string | null;
    createdAt: string;
  }[];
}
