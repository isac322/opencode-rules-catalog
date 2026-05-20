import { describe, expect, test } from 'bun:test';
import { enforceBodies, enforceCatalog, truncateBody } from '../src/budget.ts';
import type { Catalog, RuleEntry } from '../src/types.ts';

const KIB = 1024;
const PER_RULE_CAP = 8 * KIB;
const BODY_BUDGET = 24 * KIB;
const CATALOG_BUDGET = 4 * KIB;
const TRUNCATION_SUFFIX = ' …[truncated]';

function makeEntry(id: string, body: string, metadata: RuleEntry['metadata'] = {}, scope: RuleEntry['scope'] = 'project'): RuleEntry {
  return {
    scope,
    filePath: `/workspace/project/.claude/rules/${id}.md`,
    realPath: `/workspace/project/.claude/rules/${id}.md`,
    relPath: `${id}.md`,
    namespace: scope,
    id: `${scope}:${id}`,
    metadata,
    body,
    bodyBytes: Buffer.byteLength(body, 'utf8'),
    contentHash: `hash:${id}`,
    mtimeMs: 1,
  };
}

function selectedEntry(entry: RuleEntry, score: number, reason = '') {
  return { entry, score, reason };
}

function byteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

function repeatToMinimumBytes(seed: string, minimumBytes: number): string {
  return seed.repeat(Math.ceil(minimumBytes / byteLength(seed)));
}

function expectUtf8SafeWithinCap(value: string, maxBytes: number): void {
  expect(byteLength(value)).toBeLessThanOrEqual(maxBytes);
  expect(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(value, 'utf8'))).toBe(value);
  expect(value.includes('\uFFFD')).toBe(false);
}

function totalBodyBytes(items: { body: string }[]): number {
  return items.reduce((total, item) => total + byteLength(item.body), 0);
}

describe('truncateBody', () => {
  test('keeps ASCII bodies exactly at the cap without truncation', () => {
    const result = truncateBody('abcde', 5);

    expect(result).toEqual({ body: 'abcde', truncated: false });
    expectUtf8SafeWithinCap(result.body, 5);
  });

  test('returns an empty body when maxBytes is zero for non-empty input', () => {
    const result = truncateBody('abc', 0);

    expect(result).toEqual({ body: '', truncated: true });
    expectUtf8SafeWithinCap(result.body, 0);
  });

  test('returns an empty body unchanged when input is already empty', () => {
    const result = truncateBody('', 0);

    expect(result).toEqual({ body: '', truncated: false });
    expectUtf8SafeWithinCap(result.body, 0);
  });

  test('truncates on UTF-8 codepoint boundaries and keeps the suffix bytes valid', () => {
    const result = truncateBody('가나다라마바사아자차', 12);

    expect(result.truncated).toBe(true);
    expect(byteLength(result.body)).toBe(12);
    expect(result.body).toBe(' …[truncat');
    expectUtf8SafeWithinCap(result.body, 12);
  });

  test('keeps the suffix marker when per-rule truncation applies', () => {
    const result = truncateBody('abcdefghijklmnopqrstuvwxyz1234', 25);

    expect(result).toEqual({ body: 'abcdefghij …[truncated]', truncated: true });
    expectUtf8SafeWithinCap(result.body, 25);
  });

  test('caps a 100KB ASCII body at the 8192-byte per-rule budget', () => {
    const result = truncateBody('a'.repeat(100 * KIB), PER_RULE_CAP);

    expect(result.truncated).toBe(true);
    expect(byteLength(result.body)).toBe(PER_RULE_CAP);
    expect(result.body.endsWith(TRUNCATION_SUFFIX)).toBe(true);
    expectUtf8SafeWithinCap(result.body, PER_RULE_CAP);
  });

  test('caps a 50KB Korean and ASCII mixed body without corrupting UTF-8', () => {
    const body = repeatToMinimumBytes('가나다라마바사아자차 ASCII 123\n', 50 * KIB);
    const result = truncateBody(body, PER_RULE_CAP);

    expect(result.truncated).toBe(true);
    expect(result.body.endsWith(TRUNCATION_SUFFIX)).toBe(true);
    expectUtf8SafeWithinCap(result.body, PER_RULE_CAP);
  });

  test('truncates a 50KB single-line body without relying on newlines', () => {
    const body = repeatToMinimumBytes('single-line-body-', 50 * KIB);
    const result = truncateBody(body, PER_RULE_CAP);

    expect(result.truncated).toBe(true);
    expect(result.body.includes('\n')).toBe(false);
    expect(result.body.endsWith(TRUNCATION_SUFFIX)).toBe(true);
    expectUtf8SafeWithinCap(result.body, PER_RULE_CAP);
  });
});

describe('enforceBodies', () => {
  test('drops low-score entries once the total budget is exhausted', () => {
    const entries = [10, 8, 6, 4, 2].map((score) => selectedEntry(makeEntry(`rule-${score}`, 'a'.repeat(PER_RULE_CAP)), score));
    const result = enforceBodies({ selected: entries, perRuleCap: PER_RULE_CAP, totalBudget: BODY_BUDGET });

    expect(result.kept.map((item) => item.score)).toEqual([10, 8, 6]);
    expect(result.dropped.map((item) => item.score)).toEqual([4, 2]);
    expect(result.dropped.every((item) => item.reason === 'totalBudget')).toBe(true);
    expect(totalBodyBytes(result.kept)).toBeLessThanOrEqual(BODY_BUDGET);
    for (const item of result.kept) {
      expectUtf8SafeWithinCap(item.body, PER_RULE_CAP);
    }
  });

  test('preserves four 5KB alwaysApply bodies within the 24KB body budget', () => {
    const entries = [1, 2, 3, 4].map((index) =>
      selectedEntry(makeEntry(`always-small-${index}`, 'a'.repeat(5 * KIB), { alwaysApply: true }), index, 'alwaysApply'),
    );
    const result = enforceBodies({ selected: entries, perRuleCap: PER_RULE_CAP, totalBudget: BODY_BUDGET });

    expect(result.kept).toHaveLength(4);
    expect(result.dropped).toHaveLength(0);
    expect(result.kept.map((item) => item.entry.id)).toEqual([
      'project:always-small-1',
      'project:always-small-2',
      'project:always-small-3',
      'project:always-small-4',
    ]);
    expect(result.kept.every((item) => item.truncated === false)).toBe(true);
    expect(totalBodyBytes(result.kept)).toBe(20 * KIB);
    for (const item of result.kept) {
      expectUtf8SafeWithinCap(item.body, PER_RULE_CAP);
    }
  });

  test('preserves four 10KB alwaysApply entries but truncates bodies under the 24KB budget', () => {
    const entries = [1, 2, 3, 4].map((index) =>
      selectedEntry(makeEntry(`always-large-${index}`, '가'.repeat(10 * KIB), { alwaysApply: true }), index, 'alwaysApply'),
    );
    const result = enforceBodies({ selected: entries, perRuleCap: PER_RULE_CAP, totalBudget: BODY_BUDGET });

    expect(result.kept).toHaveLength(4);
    expect(result.dropped).toHaveLength(0);
    expect(result.kept.map((item) => item.entry.id)).toEqual([
      'project:always-large-1',
      'project:always-large-2',
      'project:always-large-3',
      'project:always-large-4',
    ]);
    expect(result.kept.every((item) => item.truncated === true)).toBe(true);
    expect(totalBodyBytes(result.kept)).toBeLessThanOrEqual(BODY_BUDGET);
    for (const item of result.kept) {
      expectUtf8SafeWithinCap(item.body, PER_RULE_CAP);
    }
  });
});

describe('enforceCatalog', () => {
  test('returns all lines when they fit within the budget', () => {
    const catalog: Catalog = {
      entries: [
        makeEntry('alpha', 'body-a', { description: 'Alpha' }),
        makeEntry('beta', 'body-b', { description: 'Beta' }, 'user'),
      ],
    };
    const expectedLines = ['- project:alpha (project, 6B): Alpha', '- user:beta (user, 6B): Beta'];
    const maxBytes = Buffer.byteLength(expectedLines.join('\n'), 'utf8');

    expect(enforceCatalog(catalog, maxBytes)).toEqual({ lines: expectedLines, truncated: false });
  });

  test('returns a subset when the byte budget is too small', () => {
    const catalog: Catalog = {
      entries: [
        makeEntry('alpha', 'body-a', { description: 'Alpha' }),
        makeEntry('beta', 'body-b', { description: 'Beta' }, 'user'),
      ],
    };

    expect(enforceCatalog(catalog, Buffer.byteLength('- project:alpha (project, 6B): Alpha', 'utf8'))).toEqual({
      lines: ['- project:alpha (project, 6B): Alpha'],
      truncated: true,
    });
  });

  test('keeps catalog output within 4096 bytes and marks truncation for catalogs above 5KB', () => {
    const entries = Array.from({ length: 100 }, (_, index) =>
      makeEntry(`catalog-${String(index).padStart(3, '0')}`, 'body', {
        description: `Budget catalog description ${index} ${'x'.repeat(80)}`,
      }),
    );
    const catalog: Catalog = { entries };
    const fullText = entries
      .map((entry) => `- ${entry.id} (${entry.scope}, ${entry.bodyBytes}B): ${entry.metadata.description ?? ''}`)
      .join('\n');
    const result = enforceCatalog(catalog, CATALOG_BUDGET);
    const resultText = result.lines.join('\n');

    expect(byteLength(fullText) > 5 * KIB).toBe(true);
    expect(byteLength(resultText)).toBeLessThanOrEqual(CATALOG_BUDGET);
    expect(result.truncated).toBe(true);
    expect(result.lines.length > 0).toBe(true);
  });
});
