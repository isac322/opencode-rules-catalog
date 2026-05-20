import path from 'node:path';
import { matchAny } from './glob.ts';
import type { Catalog, Config, RuleEntry } from './types.ts';

export interface SelectionInput {
  catalog: Catalog;
  promptText: string;
  cwd: string;
  mentionedFiles: string[];
  projectRoot: string | null;
  stickyRuleIds: Map<string, number>;
  config: Config;
}

export interface SelectionResult {
  selected: { entry: RuleEntry; reason: string; score: number }[];
  catalogOnly: RuleEntry[];
}

interface SourcePath {
  candidates: string[];
  mentioned: boolean;
}

interface Candidate {
  entry: RuleEntry;
  reason: string;
  score: number;
  alwaysApply: boolean;
}

const TOKEN_PATTERN = /[\p{L}\p{N}_-]+/gu;
const STICKY_PATH_PREFIX = 'path:';

export function selectRules(input: SelectionInput): SelectionResult {
  try {
    const promptTokens = tokenize(input.promptText);
    const sourcePaths = buildSourcePaths(input.cwd, input.mentionedFiles, input.projectRoot);
    const candidates = input.catalog.entries.map((entry) => scoreEntry(entry, promptTokens, sourcePaths, input.stickyRuleIds));
    const selectedCandidates = selectCandidateSet(candidates, input.config.maxSelectedRules);
    const selectedIds = new Set(selectedCandidates.map((candidate) => candidate.entry.id));

    return {
      selected: selectedCandidates.map((candidate) => ({
        entry: candidate.entry,
        reason: candidate.reason,
        score: candidate.score,
      })),
      catalogOnly: input.catalog.entries.filter((entry) => !selectedIds.has(entry.id)),
    };
  } catch {
    return { selected: [], catalogOnly: input.catalog.entries };
  }
}

function scoreEntry(entry: RuleEntry, promptTokens: Set<string>, sourcePaths: SourcePath[], stickyRuleIds: Map<string, number>): Candidate {
  if (entry.metadata.alwaysApply === true) {
    return { entry, reason: 'alwaysApply', score: 999, alwaysApply: true };
  }

  let score = 0;
  const reasons: string[] = [];
  const paths = entry.metadata.paths ?? [];
  let hasPathMatch = false;
  let hasMentionedMatch = false;

  if (paths.length > 0) {
    for (const sourcePath of sourcePaths) {
      const matched = sourcePath.candidates.some((candidatePath) => matchAny(paths, candidatePath));

      if (matched) {
        score += 5;
        hasPathMatch = true;

        if (sourcePath.mentioned) {
          score += 3;
          hasMentionedMatch = true;
        }
      }
    }
  }

  if (hasPathMatch) {
    reasons.push('paths');
  }

  if (hasMentionedMatch) {
    reasons.push('mentioned');
  }

  for (const keyword of entry.metadata.keywords ?? []) {
    const normalizedKeyword = keyword.toLowerCase();

    if (promptTokens.has(normalizedKeyword)) {
      score += 2;
      reasons.push(`keyword:${normalizedKeyword}`);
    }
  }

  const descriptionTokens = tokenize(entry.metadata.description ?? '');
  let descriptionMatches = 0;

  for (const token of descriptionTokens) {
    if (promptTokens.has(token)) {
      descriptionMatches += 1;
    }
  }

  if (descriptionMatches > 0) {
    score += descriptionMatches;
    reasons.push('description');
  }

  if (hasStickyMatch(entry, stickyRuleIds)) {
    score += 1;
    reasons.push('sticky');
  }

  return { entry, reason: reasons.join(','), score, alwaysApply: false };
}

function selectCandidateSet(candidates: Candidate[], maxSelectedRules: number): Candidate[] {
  const cap = Math.max(0, maxSelectedRules);
  const sorted = candidates
    .filter((candidate) => candidate.alwaysApply || candidate.score > 0)
    .sort(compareCandidates);
  const selected: Candidate[] = [];
  let countedSelected = 0;

  for (const candidate of sorted) {
    if (candidate.alwaysApply) {
      selected.push(candidate);
      continue;
    }

    if (countedSelected < cap) {
      selected.push(candidate);
      countedSelected += 1;
    }
  }

  return selected;
}

function compareCandidates(left: Candidate, right: Candidate): number {
  const scoreOrder = right.score - left.score;

  if (scoreOrder !== 0) {
    return scoreOrder;
  }

  const byteOrder = left.entry.bodyBytes - right.entry.bodyBytes;

  if (byteOrder !== 0) {
    return byteOrder;
  }

  return left.entry.id < right.entry.id ? -1 : left.entry.id > right.entry.id ? 1 : 0;
}

function buildSourcePaths(cwd: string, mentionedFiles: string[], projectRoot: string | null): SourcePath[] {
  return [
    { candidates: normalizeSourcePath(cwd, projectRoot), mentioned: false },
    ...mentionedFiles.map((mentionedFile) => ({
      candidates: normalizeSourcePath(mentionedFile, projectRoot),
      mentioned: true,
    })),
  ];
}

function normalizeSourcePath(sourcePath: string, projectRoot: string | null): string[] {
  const original = toPosixPath(sourcePath);

  if (projectRoot !== null) {
    const relativePath = path.relative(projectRoot, sourcePath);

    if (isInsideProject(relativePath)) {
      return [toPosixPath(relativePath) || '.'];
    }
  }

  const baseName = path.parse(original).base;

  if (baseName.length > 0 && baseName !== original) {
    return [baseName, original];
  }

  return [original];
}

function isInsideProject(relativePath: string): boolean {
  return relativePath === '' || (!relativePath.startsWith('..') && path.parse(relativePath).root === '');
}

function toPosixPath(value: string): string {
  return value.split('\\').join('/');
}

function hasStickyMatch(entry: RuleEntry, stickyRuleIds: Map<string, number>): boolean {
  if (stickyRuleIds.has(entry.id)) {
    return true;
  }

  const paths = entry.metadata.paths ?? [];
  if (paths.length === 0) {
    return false;
  }

  for (const stickyRuleId of stickyRuleIds.keys()) {
    const stickyPath = parseStickyPath(stickyRuleId);
    if (stickyPath !== null && matchAny(paths, stickyPath)) {
      return true;
    }
  }

  return false;
}

function parseStickyPath(stickyRuleId: string): string | null {
  if (!stickyRuleId.startsWith(STICKY_PATH_PREFIX)) {
    return null;
  }

  const stickyPath = stickyRuleId.slice(STICKY_PATH_PREFIX.length);
  return stickyPath.length > 0 ? stickyPath : null;
}

function tokenize(value: string): Set<string> {
  const tokens = new Set<string>();
  for (const match of value.toLowerCase().matchAll(TOKEN_PATTERN)) {
    tokens.add(match[0]);
  }

  return tokens;
}
