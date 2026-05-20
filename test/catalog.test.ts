import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import { buildCatalog } from '../src/catalog.ts';
import type { RawRuleFile } from '../src/scanner.ts';

const PROJECT_ROOT = '/workspace/project';
const HOME_DIR = '/home/user';

function rawRule(scope: RawRuleFile['scope'], relPath: string, content: string, mtimeMs = 1): RawRuleFile {
  const root = scope === 'project' ? PROJECT_ROOT : HOME_DIR;
  const filePath = path.join(root, '.claude', 'rules', ...relPath.split('/'));

  return {
    scope,
    filePath,
    realPath: filePath,
    content,
    mtimeMs,
  };
}

describe('buildCatalog', () => {
  test('returns deterministic output for the same input', () => {
    const rawFiles = [
      rawRule('user', 'zeta.md', 'User zeta'),
      rawRule('project', 'beta.md', 'Project beta'),
      rawRule('project', 'alpha.md', 'Project alpha'),
    ];

    const first = JSON.stringify(buildCatalog(rawFiles, PROJECT_ROOT, HOME_DIR));
    const second = JSON.stringify(buildCatalog(rawFiles, PROJECT_ROOT, HOME_DIR));
    const third = JSON.stringify(buildCatalog(rawFiles, PROJECT_ROOT, HOME_DIR));

    expect(first).toBe(second);
    expect(second).toBe(third);
  });

  test('keeps project and user rules with the same relative path as distinct ids', () => {
    const catalog = buildCatalog(
      [rawRule('project', 'git.md', '# Project Git'), rawRule('user', 'git.md', '# User Git')],
      PROJECT_ROOT,
      HOME_DIR,
    );

    expect(catalog.entries).toHaveLength(2);
    expect(catalog.entries.map((entry) => entry.id)).toEqual(['project:git.md', 'user:git.md']);
  });

  test('sorts project entries first and alphabetically within each scope', () => {
    const catalog = buildCatalog(
      [
        rawRule('user', 'z.md', 'user z'),
        rawRule('project', 'b.md', 'project b'),
        rawRule('user', 'a.md', 'user a'),
        rawRule('project', 'a.md', 'project a'),
      ],
      PROJECT_ROOT,
      HOME_DIR,
    );

    expect(catalog.entries.map((entry) => entry.id)).toEqual(['project:a.md', 'project:b.md', 'user:a.md', 'user:z.md']);
  });

  test('uses an H1 fallback description when no frontmatter exists', () => {
    const catalog = buildCatalog([rawRule('project', 'title.md', '# Title\n\nBody')], PROJECT_ROOT, HOME_DIR);

    expect(catalog.entries[0]?.metadata.description).toBe('Title');
  });

  test('changes contentHash when one byte of the body changes', () => {
    const first = buildCatalog([rawRule('project', 'hash.md', 'body a')], PROJECT_ROOT, HOME_DIR);
    const second = buildCatalog([rawRule('project', 'hash.md', 'body b')], PROJECT_ROOT, HOME_DIR);

    expect(first.entries[0]?.contentHash).not.toBe(second.entries[0]?.contentHash);
  });
});
