import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanRules } from '../src/scanner.js';

const tempRoots = new Set<string>();

afterEach(() => {
  for (const directory of tempRoots) {
    fs.rmSync(directory, { recursive: true, force: true });
  }

  tempRoots.clear();
});

function makeTempRoot(prefix: string): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.add(directory);
  return directory;
}

function makeRulesDir(root: string): string {
  const rulesDir = path.join(root, '.claude', 'rules');
  fs.mkdirSync(rulesDir, { recursive: true });
  return rulesDir;
}

function fileNames(result: Awaited<ReturnType<typeof scanRules>>): string[] {
  return result.map((ruleFile) => ruleFile.filePath).sort();
}

describe('scanRules', () => {
  test('returns an empty array for empty rules directories', async () => {
    const root = makeTempRoot('crc-scanner-empty-');
    makeRulesDir(root);

    await expect(scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 })).resolves.toEqual([]);
  });

  test('recursively discovers .md and .mdc files and ignores .txt files', async () => {
    const root = makeTempRoot('crc-scanner-recursive-');
    const rulesDir = makeRulesDir(root);

    fs.writeFileSync(path.join(rulesDir, 'a.md'), '# a');
    fs.writeFileSync(path.join(rulesDir, 'ignored.txt'), 'ignore me');
    fs.mkdirSync(path.join(rulesDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(rulesDir, 'sub', 'b.mdc'), '# b');

    const result = await scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toHaveLength(2);
    expect(fileNames(result)).toEqual([
      path.join(rulesDir, 'a.md'),
      path.join(rulesDir, 'sub', 'b.mdc'),
    ]);
    expect(result.every((ruleFile) => !ruleFile.filePath.endsWith('ignored.txt'))).toBe(true);
  });

  test('skips hidden files and directories', async () => {
    const root = makeTempRoot('crc-scanner-hidden-');
    const rulesDir = makeRulesDir(root);

    fs.writeFileSync(path.join(rulesDir, '.foo.md'), '# hidden');
    fs.mkdirSync(path.join(rulesDir, '.hidden'), { recursive: true });
    fs.writeFileSync(path.join(rulesDir, '.hidden', 'nested.md'), '# nested hidden');
    fs.writeFileSync(path.join(rulesDir, 'visible.md'), '# visible');

    const result = await scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(fileNames(result)).toEqual([path.join(rulesDir, 'visible.md')]);
  });

  test('deduplicates files reached through symlinks', async () => {
    const root = makeTempRoot('crc-scanner-symlink-dedupe-');
    const rulesDir = makeRulesDir(root);
    const target = path.join(rulesDir, 'target.md');
    fs.writeFileSync(target, '# target');
    fs.symlinkSync(target, path.join(rulesDir, 'first.md'));
    fs.symlinkSync(target, path.join(rulesDir, 'second.md'));

    const result = await scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toHaveLength(1);
    expect(result[0]?.realPath).toBe(target);
  });

  test('does not hang on a symlink cycle', async () => {
    const root = makeTempRoot('crc-scanner-cycle-');
    const rulesDir = makeRulesDir(root);
    fs.writeFileSync(path.join(rulesDir, 'root.md'), '# root');
    fs.symlinkSync(rulesDir, path.join(rulesDir, 'self'));

    const result = await scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toHaveLength(1);
    expect(result[0]?.filePath).toBe(path.join(rulesDir, 'root.md'));
  });

  test('stops after the file cap is reached', async () => {
    const root = makeTempRoot('crc-scanner-cap-');
    const rulesDir = makeRulesDir(root);

    for (let index = 0; index < 600; index += 1) {
      fs.writeFileSync(path.join(rulesDir, `rule-${index}.md`), `# ${index}`);
    }

    const result = await scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toHaveLength(500);
  });

  test('respects the maximum scan depth', async () => {
    const root = makeTempRoot('crc-scanner-depth-');
    const rulesDir = makeRulesDir(root);
    let currentDir = rulesDir;

    for (let depth = 0; depth <= 6; depth += 1) {
      fs.writeFileSync(path.join(currentDir, `depth-${depth}.md`), `# ${depth}`);

      if (depth < 6) {
        currentDir = path.join(currentDir, `dir-${depth + 1}`);
        fs.mkdirSync(currentDir, { recursive: true });
      }
    }

    const result = await scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result.some((ruleFile) => ruleFile.filePath.endsWith('depth-6.md'))).toBe(false);
    expect(result.some((ruleFile) => ruleFile.filePath.endsWith('depth-5.md'))).toBe(true);
  });

  test('silently skips missing and inaccessible paths', async () => {
    const root = makeTempRoot('crc-scanner-errors-');
    const rulesDir = makeRulesDir(root);
    const allowedFile = path.join(rulesDir, 'allowed.md');
    const deniedDir = path.join(rulesDir, 'denied');

    fs.writeFileSync(allowedFile, '# allowed');
    fs.mkdirSync(deniedDir, { recursive: true });
    fs.writeFileSync(path.join(deniedDir, 'blocked.md'), '# blocked');
    fs.chmodSync(deniedDir, 0o000);

    try {
      const result = await scanRules(path.join(root, 'missing-project'), root, { maxScanDepth: 5, maxFilesScanned: 500 });

      expect(result.some((ruleFile) => ruleFile.filePath === allowedFile)).toBe(true);
    } finally {
      fs.chmodSync(deniedDir, 0o755);
    }
  });

  test('silently skips ENOTDIR when the rules path is a file', async () => {
    const root = makeTempRoot('crc-scanner-enotdir-');
    const rulesDir = path.join(root, '.claude');
    fs.mkdirSync(rulesDir, { recursive: true });
    fs.writeFileSync(path.join(rulesDir, 'rules'), 'not a directory');

    const homeDir = makeTempRoot('crc-scanner-enotdir-home-');
    const homeRulesDir = makeRulesDir(homeDir);
    const homeFile = path.join(homeRulesDir, 'home.md');
    fs.writeFileSync(homeFile, '# home');

    const result = await scanRules(root, homeDir, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toHaveLength(1);
    expect(result[0]?.scope).toBe('user');
    expect(result[0]?.filePath).toBe(homeFile);
  });

  test('skips files that are not valid UTF-8', async () => {
    const root = makeTempRoot('crc-scanner-utf8-');
    const rulesDir = makeRulesDir(root);
    const binaryFile = path.join(rulesDir, 'binary.md');

    fs.writeFileSync(binaryFile, Buffer.from([0x66, 0x6f, 0x80, 0x6f]));

    const result = await scanRules(root, root, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toEqual([]);
  });

  test('scans only the user rules when projectRoot is null', async () => {
    const homeDir = makeTempRoot('crc-scanner-user-only-');
    const userRulesDir = makeRulesDir(homeDir);
    const userFile = path.join(userRulesDir, 'user.md');
    fs.writeFileSync(userFile, '# user');

    const result = await scanRules(null, homeDir, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toHaveLength(1);
    expect(result[0]?.scope).toBe('user');
    expect(result[0]?.filePath).toBe(userFile);
  });

  test('scans only the project rules when user rules do not exist', async () => {
    const projectRoot = makeTempRoot('crc-scanner-project-only-');
    const projectRulesDir = makeRulesDir(projectRoot);
    const projectFile = path.join(projectRulesDir, 'project.md');
    fs.writeFileSync(projectFile, '# project');
    const homeDir = makeTempRoot('crc-scanner-home-empty-');

    const result = await scanRules(projectRoot, homeDir, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result).toHaveLength(1);
    expect(result[0]?.scope).toBe('project');
    expect(result[0]?.filePath).toBe(projectFile);
  });

  test('merges project and user rules without touching the real home directory', async () => {
    const projectRoot = makeTempRoot('crc-scanner-merged-project-');
    const homeDir = makeTempRoot('crc-scanner-merged-home-');
    const projectRulesDir = makeRulesDir(projectRoot);
    const userRulesDir = makeRulesDir(homeDir);
    const projectFile = path.join(projectRulesDir, 'project.md');
    const userFile = path.join(userRulesDir, 'user.mdc');

    fs.writeFileSync(projectFile, '# project');
    fs.writeFileSync(userFile, '# user');

    const result = await scanRules(projectRoot, homeDir, { maxScanDepth: 5, maxFilesScanned: 500 });

    expect(result.map((ruleFile) => ({ scope: ruleFile.scope, filePath: ruleFile.filePath }))).toEqual([
      { scope: 'project', filePath: projectFile },
      { scope: 'user', filePath: userFile },
    ]);
  });
});
