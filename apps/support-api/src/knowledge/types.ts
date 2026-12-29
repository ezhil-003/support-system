import type { TicketCategory } from '@support-system/contracts';

export type TrustTier = 'unverified' | 'machine-confirmed' | 'human-reviewed';
export type ConceptStatus = 'draft' | 'stable' | 'deprecated';
export type KnowledgeStrategy = 'full' | 'index';

export interface KnowledgeConcept {
  id: string;
  title: string;
  description: string;
  type: string;
  tags: string[];
  category: TicketCategory;
  status: ConceptStatus;
  staleAfter?: string;
  isStale: boolean;
  trust: TrustTier;
  body: string;
  links: string[];
  tokens: number;
  extraFrontmatter: Record<string, unknown>;
}

export interface BundleIssue {
  level: 'error' | 'warn';
  file: string;
  message: string;
}

export interface KnowledgeBundle {
  dir: string;
  okfVersion?: string;
  concepts: KnowledgeConcept[];
  activeConcepts: KnowledgeConcept[];
  totalTokens: number;
  issues: BundleIssue[];
}
