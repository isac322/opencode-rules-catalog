import path from 'node:path';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';

export interface RawRuleFile {
  scope: 'project' | 'user';
  filePath: string;
  realPath: string;
  content: string;
  mtimeMs: number;
}

type ScanConfig = {
  maxScanDepth: number;
  maxFilesScanned: number;
};

type CacheEntry = {
  mtimeMs: number;
  content: string;
};

type ScanState = {
  results: RawRuleFile[];
  visitedRealPaths: Set<string>;
  stopped: boolean;
};

const ruleFileCache = new Map<string, CacheEntry>();

function isRuleFileName(fileName: string): boolean {
  return fileName.endsWith('.md') || fileName.endsWith('.mdc');
}

function shouldSkipError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;

    if (code === 'ENOENT' || code === 'EACCES' || code === 'ENOTDIR') {
      return true;
    }
  }

  if (!(error instanceof Error)) {
    return false;
  }

  return error.name === 'ENOENT' || error.name === 'EACCES' || error.name === 'ENOTDIR';
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

async function readUtf8File(filePath: string): Promise<string | null> {
  try {
    const fileBytes = await readFile(filePath);

    return utf8Decoder.decode(fileBytes);
  } catch {
    return null;
  }
}

async function scanDirectory(
  directoryPath: string,
  scope: RawRuleFile['scope'],
  depth: number,
  config: ScanConfig,
  state: ScanState,
): Promise<void> {
  if (state.stopped) {
    return;
  }

  let entries;
  try {
    entries = await readdir(directoryPath, { withFileTypes: true });
  } catch (error) {
    if (shouldSkipError(error)) {
      return;
    }

    return;
  }

  for (const entry of entries) {
    if (state.stopped) {
      return;
    }

    if (entry.name.startsWith('.')) {
      continue;
    }

    const entryPath = path.join(directoryPath, entry.name);

    let entryRealPath: string;
    try {
      entryRealPath = await realpath(entryPath);
    } catch (error) {
      if (shouldSkipError(error)) {
        continue;
      }

      continue;
    }

    if (state.visitedRealPaths.has(entryRealPath)) {
      continue;
    }

    state.visitedRealPaths.add(entryRealPath);

    let entryStat;
    try {
      entryStat = await stat(entryRealPath);
    } catch (error) {
      if (shouldSkipError(error)) {
        continue;
      }

      continue;
    }

    if (entryStat.isDirectory()) {
      if (depth < config.maxScanDepth) {
        await scanDirectory(entryRealPath, scope, depth + 1, config, state);
      }

      continue;
    }

    if (!isRuleFileName(entry.name)) {
      continue;
    }

    let content: string | undefined;
    const cached = ruleFileCache.get(entryRealPath);
    if (cached !== undefined && cached.mtimeMs === entryStat.mtimeMs) {
      content = cached.content;
    } else {
      const decoded = await readUtf8File(entryRealPath);

      if (decoded === null) {
        continue;
      }

      content = decoded;

      ruleFileCache.set(entryRealPath, {
        mtimeMs: entryStat.mtimeMs,
        content,
      });
    }

    state.results.push({
      scope,
      filePath: entryPath,
      realPath: entryRealPath,
      content,
      mtimeMs: entryStat.mtimeMs,
    });

    if (state.results.length >= config.maxFilesScanned) {
      state.stopped = true;
      return;
    }
  }
}

async function scanCandidate(
  directoryPath: string,
  scope: RawRuleFile['scope'],
  config: ScanConfig,
  state: ScanState,
): Promise<void> {
  await scanDirectory(directoryPath, scope, 0, config, state);
}

export async function scanRules(
  projectRoot: string | null,
  homeDir: string,
  config: ScanConfig,
): Promise<RawRuleFile[]> {
  try {
    const normalizedConfig: ScanConfig = {
      maxScanDepth: config.maxScanDepth ?? 5,
      maxFilesScanned: config.maxFilesScanned ?? 500,
    };

    const state: ScanState = {
      results: [],
      visitedRealPaths: new Set<string>(),
      stopped: false,
    };

    const projectRulesDir = projectRoot === null ? null : path.join(projectRoot, '.claude', 'rules');
    const userRulesDir = path.join(homeDir, '.claude', 'rules');

    if (projectRulesDir !== null) {
      await scanCandidate(projectRulesDir, 'project', normalizedConfig, state);
    }

    if (!state.stopped) {
      await scanCandidate(userRulesDir, 'user', normalizedConfig, state);
    }

    return state.results;
  } catch {
    return [];
  }
}
