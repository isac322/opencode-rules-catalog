import { createHash } from 'node:crypto';
import path from 'node:path';
import { parseFrontmatter } from './parser.js';
import type { RawRuleFile } from './scanner.js';
import type { Catalog, RuleEntry, RuleMetadata } from './types.js';

const SCOPE_PRIORITY: Record<RawRuleFile['scope'], number> = {
  project: 0,
  user: 1,
};

export function buildCatalog(rawFiles: RawRuleFile[], projectRoot: string | null, homeDir: string): Catalog {
  const entries: RuleEntry[] = [];

  for (const rawFile of rawFiles) {
    const entry = buildEntry(rawFile, projectRoot, homeDir);

    if (entry !== undefined) {
      entries.push(entry);
    }
  }

  entries.sort(compareRuleEntries);

  return { entries };
}

function buildEntry(rawFile: RawRuleFile, projectRoot: string | null, homeDir: string): RuleEntry | undefined {
  try {
    const baseRoot = rawFile.scope === 'project' ? projectRoot : homeDir;

    if (baseRoot === null) {
      return undefined;
    }

    const rulesRoot = path.join(baseRoot, '.claude', 'rules');
    const relPath = toPosixPath(path.relative(rulesRoot, rawFile.filePath));
    const namespace = rawFile.scope;
    const { metadata: parsedMetadata, body } = parseFrontmatter(rawFile.content);
    const metadata = withFallbackDescription(parsedMetadata, body, relPath);

    return {
      scope: rawFile.scope,
      filePath: rawFile.filePath,
      realPath: rawFile.realPath,
      relPath,
      namespace,
      id: `${namespace}:${relPath}`,
      metadata,
      body,
      bodyBytes: Buffer.byteLength(body, 'utf8'),
      contentHash: createHash('sha256').update(body).digest('hex').slice(0, 16),
      mtimeMs: rawFile.mtimeMs,
    };
  } catch {
    return undefined;
  }
}

function withFallbackDescription(metadata: RuleMetadata, body: string, relPath: string): RuleMetadata {
  if (metadata.description !== undefined || Object.keys(metadata).length > 0) {
    return metadata;
  }

  return {
    ...metadata,
    description: findFirstH1(body) ?? findFirstParagraph(body) ?? fileNameWithoutExtension(relPath),
  };
}

function findFirstH1(body: string): string | undefined {
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('# ')) {
      return line.slice(2).trim();
    }
  }

  return undefined;
}

function findFirstParagraph(body: string): string | undefined {
  const paragraphLines: string[] = [];

  for (const line of body.split(/\r?\n/)) {
    if (line.trim() === '') {
      if (paragraphLines.length > 0) {
        break;
      }

      continue;
    }

    paragraphLines.push(line.trim());
  }

  if (paragraphLines.length === 0) {
    return undefined;
  }

  return truncateCodePoints(paragraphLines.join('\n'), 200);
}

function truncateCodePoints(value: string, maxLength: number): string {
  return Array.from(value).slice(0, maxLength).join('');
}

function fileNameWithoutExtension(relPath: string): string {
  const fileName = relPath.split('/').pop() ?? relPath;
  const extensionIndex = fileName.lastIndexOf('.');

  return extensionIndex <= 0 ? fileName : fileName.slice(0, extensionIndex);
}

function toPosixPath(filePath: string): string {
  return filePath.split('\\').join('/');
}

function compareRuleEntries(left: RuleEntry, right: RuleEntry): number {
  const scopeOrder = SCOPE_PRIORITY[left.scope] - SCOPE_PRIORITY[right.scope];

  if (scopeOrder !== 0) {
    return scopeOrder;
  }

  return left.relPath < right.relPath ? -1 : left.relPath > right.relPath ? 1 : 0;
}
