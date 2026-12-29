import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, posix, relative, resolve, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  TICKET_CATEGORIES,
  type TicketCategory,
} from '@support-system/contracts';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import { estimateTokens } from './tokens.js';
import type {
  BundleIssue,
  ConceptStatus,
  KnowledgeBundle,
  KnowledgeConcept,
  TrustTier,
} from './types.js';

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const ISO_OFFSET_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const MARKDOWN_LINK_REGEX = /\]\(([^)\s]+?\.md)(?:#[^)]*)?\)/g;

/** Every other type, unknown ones included, is for agents only. */
const CUSTOMER_TYPES = new Set(['Help Article', 'Reference']);
const AGENT_TYPES = new Set([
  'Skill',
  'Playbook',
  'Policy',
  'Style Guide',
  'Reply Template',
]);

const RESERVED_FILENAMES = new Set(['index.md', 'log.md']);
const VALID_CATEGORIES = new Set<string>(TICKET_CATEGORIES);
const VALID_STATUSES = new Set<string>(['draft', 'stable', 'deprecated']);

const actorEntrySchema = z
  .object({
    by: z.string().trim().min(1),
    at: z.string().trim().min(1),
  })
  .loose();

const rawFrontmatterSchema = z
  .object({
    type: z.string().trim().min(1).optional(),
    title: z.string().trim().min(1).optional(),
    description: z.string().trim().min(1).optional(),
    tags: z.array(z.string().trim().min(1)).optional(),
    status: z.string().trim().optional(),
    audience: z.enum(['customer', 'agent']).optional(),
    stale_after: z.string().trim().optional(),
    generated: actorEntrySchema.optional(),
    verified: z.union([actorEntrySchema, z.array(actorEntrySchema)]).optional(),
  })
  .loose();

const KNOWN_FRONTMATTER_KEYS = new Set([
  'type',
  'title',
  'description',
  'tags',
  'status',
  'audience',
  'stale_after',
  'generated',
  'verified',
]);

function walkMarkdownFiles(dir: string): string[] {
  const results: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdownFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(fullPath);
    }
  }

  return results;
}

function toPosixRelative(rootDir: string, filePath: string): string {
  return relative(rootDir, filePath).split(sep).join(posix.sep);
}

function parseMarkdownLinks(body: string): string[] {
  const links: string[] = [];
  for (const match of body.matchAll(MARKDOWN_LINK_REGEX)) {
    const rawTarget = match[1];
    if (
      !rawTarget ||
      rawTarget.startsWith('http://') ||
      rawTarget.startsWith('https://')
    ) {
      continue;
    }
    const normalized = rawTarget.replace(/^\/+/, '').replace(/\.md$/, '');
    if (normalized.length > 0 && !links.includes(normalized)) {
      links.push(normalized);
    }
  }
  return links;
}

function deriveTrustTier(
  verified:
    | { by: string; at: string }
    | Array<{ by: string; at: string }>
    | undefined,
): TrustTier {
  if (!verified) return 'unverified';
  const list = Array.isArray(verified) ? verified : [verified];
  if (list.length === 0) return 'unverified';
  if (list.some((entry) => entry.by.startsWith('human:'))) {
    return 'human-reviewed';
  }
  return 'machine-confirmed';
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/).length;
}

function validateIsoTimestamp(
  value: string,
  field: string,
  relFile: string,
  issues: BundleIssue[],
): boolean {
  if (!ISO_OFFSET_REGEX.test(value) || Number.isNaN(Date.parse(value))) {
    issues.push({
      level: 'error',
      file: relFile,
      message: `${field} must be a valid ISO-8601 timestamp with timezone offset`,
    });
    return false;
  }
  return true;
}

function parseRootIndex(rootDir: string): {
  okfVersion?: string;
  indexedIds: Set<string>;
} {
  const indexPath = resolve(rootDir, 'index.md');
  const indexedIds = new Set<string>();
  if (!existsSync(indexPath)) {
    return { indexedIds };
  }

  const raw = readFileSync(indexPath, 'utf8');
  let okfVersion: string | undefined;
  let body = raw;

  const match = FRONTMATTER_REGEX.exec(raw);
  if (match) {
    try {
      const fm = parseYaml(match[1] ?? '') as Record<string, unknown> | null;
      if (fm && typeof fm.okf_version === 'string') {
        okfVersion = fm.okf_version;
      }
    } catch {
      // Ignore malformed index frontmatter; concept files still load.
    }
    body = match[2] ?? '';
  }

  for (const id of parseMarkdownLinks(body)) {
    indexedIds.add(id);
  }

  return { okfVersion, indexedIds };
}

export function loadBundle(
  dir: string,
  options?: { now?: Date; budgetTokens?: number },
): Result<KnowledgeBundle, AppError> {
  const rootDir = resolve(dir);
  if (!existsSync(rootDir) || !statSync(rootDir).isDirectory()) {
    return err(
      AppErrors.internal(`Knowledge directory does not exist: ${rootDir}`),
    );
  }

  const now = options?.now ?? new Date();
  const issues: BundleIssue[] = [];
  const concepts: KnowledgeConcept[] = [];
  const { okfVersion, indexedIds } = parseRootIndex(rootDir);

  const files = walkMarkdownFiles(rootDir);

  for (const filePath of files) {
    const fileName = basename(filePath);
    if (RESERVED_FILENAMES.has(fileName)) {
      continue;
    }

    const relFile = toPosixRelative(rootDir, filePath);
    const id = relFile.replace(/\.md$/, '');
    const firstSegment = relFile.split('/')[0] ?? '';

    if (!VALID_CATEGORIES.has(firstSegment)) {
      issues.push({
        level: 'error',
        file: relFile,
        message: `Top-level directory "${firstSegment}" must be one of: ${TICKET_CATEGORIES.join(', ')}`,
      });
      continue;
    }
    const category = firstSegment as TicketCategory;

    const rawContent = readFileSync(filePath, 'utf8');
    const fmMatch = FRONTMATTER_REGEX.exec(rawContent);
    if (!fmMatch) {
      issues.push({
        level: 'error',
        file: relFile,
        message: 'Missing YAML frontmatter block (--- ... ---)',
      });
      continue;
    }

    let parsedYaml: unknown;
    try {
      parsedYaml = parseYaml(fmMatch[1] ?? '');
    } catch (cause) {
      issues.push({
        level: 'error',
        file: relFile,
        message: `Invalid YAML frontmatter: ${cause instanceof Error ? cause.message : String(cause)}`,
      });
      continue;
    }

    const parsedFm = rawFrontmatterSchema.safeParse(parsedYaml);
    if (!parsedFm.success) {
      issues.push({
        level: 'error',
        file: relFile,
        message: `Invalid frontmatter fields: ${parsedFm.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
      });
      continue;
    }

    const fm = parsedFm.data;
    if (!fm.type) {
      issues.push({
        level: 'error',
        file: relFile,
        message: 'Frontmatter requires a non-empty "type" field (OKF §11)',
      });
      continue;
    }

    if (!CUSTOMER_TYPES.has(fm.type) && !AGENT_TYPES.has(fm.type)) {
      issues.push({
        level: 'warn',
        file: relFile,
        message: `Unknown concept type "${fm.type}": only agents will see it`,
      });
    }

    const fallbackTitle = basename(id)
      .replaceAll('-', ' ')
      .replace(/^\w/, (c) => c.toUpperCase());
    if (!fm.title) {
      issues.push({
        level: 'error',
        file: relFile,
        message: 'Frontmatter requires a non-empty "title" field',
      });
    }
    if (!fm.description) {
      issues.push({
        level: 'error',
        file: relFile,
        message: 'Frontmatter requires a non-empty "description" field',
      });
    }
    if (!fm.tags || fm.tags.length === 0) {
      issues.push({
        level: 'error',
        file: relFile,
        message: 'Frontmatter requires at least one tag in "tags"',
      });
    }

    let status: ConceptStatus = 'stable';
    if (fm.status !== undefined) {
      if (!VALID_STATUSES.has(fm.status)) {
        issues.push({
          level: 'error',
          file: relFile,
          message: `Invalid status "${fm.status}" (allowed: draft, stable, deprecated)`,
        });
        continue;
      }
      status = fm.status as ConceptStatus;
    }

    let isStale = false;
    if (fm.stale_after !== undefined) {
      if (
        validateIsoTimestamp(fm.stale_after, 'stale_after', relFile, issues)
      ) {
        isStale = Date.parse(fm.stale_after) <= now.getTime();
      }
    }

    if (fm.generated) {
      validateIsoTimestamp(fm.generated.at, 'generated.at', relFile, issues);
    }

    if (fm.verified) {
      const verifiedList = Array.isArray(fm.verified)
        ? fm.verified
        : [fm.verified];
      for (const entry of verifiedList) {
        validateIsoTimestamp(entry.at, 'verified.at', relFile, issues);
      }
    }

    const body = (fmMatch[2] ?? '').trim();
    const wordCount = countWords(body);
    if (wordCount > 450) {
      issues.push({
        level: 'warn',
        file: relFile,
        message: `Body has ${wordCount} words (recommended <= 450 words)`,
      });
    }

    const links = parseMarkdownLinks(body);
    const extraFrontmatter: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fm)) {
      if (!KNOWN_FRONTMATTER_KEYS.has(k)) {
        extraFrontmatter[k] = v;
      }
    }

    const title = fm.title ?? fallbackTitle;
    const description = fm.description ?? '';
    const tokens = estimateTokens(`${title}\n${description}\n${body}`);

    concepts.push({
      id,
      title,
      description,
      type: fm.type,
      // Frontmatter can narrow the audience, never widen it.
      audience:
        CUSTOMER_TYPES.has(fm.type) && fm.audience !== 'agent'
          ? 'customer'
          : 'agent',
      tags: fm.tags ?? [],
      category,
      status,
      staleAfter: fm.stale_after,
      isStale,
      trust: deriveTrustTier(fm.verified),
      body,
      links,
      tokens,
      extraFrontmatter,
    });
  }

  concepts.sort((a, b) => a.id.localeCompare(b.id));

  const conceptIdSet = new Set(concepts.map((c) => c.id));
  for (const concept of concepts) {
    for (const linkId of concept.links) {
      if (!conceptIdSet.has(linkId)) {
        issues.push({
          level: 'warn',
          file: `${concept.id}.md`,
          message: `Broken bundle-relative link target: "${linkId}"`,
        });
      }
    }
    if (indexedIds.size > 0 && !indexedIds.has(concept.id)) {
      issues.push({
        level: 'warn',
        file: `${concept.id}.md`,
        message: 'Concept is not listed in root index.md',
      });
    }
  }

  const stable = concepts.filter((c) => c.status === 'stable');
  const activeConcepts = stable.filter((c) => c.audience === 'customer');
  const agentConcepts = stable.filter((c) => c.audience === 'agent');
  const totalTokens = activeConcepts.reduce((sum, c) => sum + c.tokens, 0);

  if (
    options?.budgetTokens !== undefined &&
    totalTokens > options.budgetTokens
  ) {
    issues.push({
      level: 'warn',
      file: 'index.md',
      message: `Active bundle estimated tokens (${totalTokens}) exceed budget (${options.budgetTokens}); index strategy will be used`,
    });
  }

  return ok({
    dir: rootDir,
    okfVersion,
    concepts,
    activeConcepts,
    agentConcepts,
    totalTokens,
    issues,
  });
}
