import { describe, expect, test } from 'bun:test';
import { enforceBodies } from '../src/budget.ts';
import { selectRules } from '../src/selector.ts';
import type { Config, RuleEntry } from '../src/types.ts';

const DEFAULT_CONFIG: Config = {
  enabled: true,
  catalogByteBudget: 4096,
  bodyByteBudget: 8192,
  perRuleByteCap: 2048,
  maxSelectedRules: 10,
  stickyTurns: 3,
  maxFilesScanned: 100,
  maxScanDepth: 8,
  planAgents: [],
  debug: false,
  logPath: '/tmp/opencode-rules-catalog.log',
};

function rule(id: string, metadata: RuleEntry['metadata'], bodyBytes = 100, body = `body:${id}`): RuleEntry {
  const relPath = `${id}.md`;

  return {
    scope: 'project',
    filePath: `/workspace/project/.claude/rules/${relPath}`,
    realPath: `/workspace/project/.claude/rules/${relPath}`,
    relPath,
    namespace: 'project',
    id: `project:${id}`,
    metadata,
    body,
    bodyBytes,
    contentHash: `hash:${id}`,
    mtimeMs: 1,
  };
}

function select(overrides: {
  entries: RuleEntry[];
  promptText?: string;
  cwd?: string;
  mentionedFiles?: string[];
  projectRoot?: string | null;
  stickyRuleIds?: Map<string, number>;
  config?: Config;
}) {
  return selectRules({
    catalog: { entries: overrides.entries },
    promptText: overrides.promptText ?? '',
    cwd: overrides.cwd ?? '.',
    mentionedFiles: overrides.mentionedFiles ?? [],
    projectRoot: overrides.projectRoot ?? null,
    stickyRuleIds: overrides.stickyRuleIds ?? new Map<string, number>(),
    config: overrides.config ?? DEFAULT_CONFIG,
  });
}

function selectedIds(result: ReturnType<typeof select>): string[] {
  return result.selected.map((selection) => selection.entry.id);
}

function catalogOnlyIds(result: ReturnType<typeof select>): string[] {
  return result.catalogOnly.map((entry) => entry.id);
}

function numberedRules(prefix: string, count: number, metadata: RuleEntry['metadata'], bodyBytes = 100, body = `body:${prefix}`): RuleEntry[] {
  return Array.from({ length: count }, (_, index) => rule(`${prefix}-${String(index + 1).padStart(2, '0')}`, metadata, bodyBytes + index, body));
}

describe('selectRules', () => {
  test('alwaysApply alone forces inclusion with score 999', () => {
    const always = rule('always', { alwaysApply: true });
    const normal = rule('normal', {});
    const result = select({ entries: [always, normal] });

    expect(selectedIds(result)).toEqual(['project:always']);
    expect(result.selected[0]?.score).toBe(999);
    expect(result.selected[0]?.reason).toBe('alwaysApply');
    expect(catalogOnlyIds(result)).toEqual(['project:normal']);
  });

  test('five alwaysApply rules are forced before twelve capped non-always rules', () => {
    const alwaysRules = numberedRules('always', 5, { alwaysApply: true }, 10);
    const matchedRules = numberedRules('matched', 15, { keywords: ['forced'] }, 100);
    const result = select({
      entries: [...alwaysRules, ...matchedRules],
      promptText: 'forced',
      config: { ...DEFAULT_CONFIG, maxSelectedRules: 12 },
    });

    expect(selectedIds(result)).toEqual([
      'project:always-01',
      'project:always-02',
      'project:always-03',
      'project:always-04',
      'project:always-05',
      'project:matched-01',
      'project:matched-02',
      'project:matched-03',
      'project:matched-04',
      'project:matched-05',
      'project:matched-06',
      'project:matched-07',
      'project:matched-08',
      'project:matched-09',
      'project:matched-10',
      'project:matched-11',
      'project:matched-12',
    ]);
    expect(catalogOnlyIds(result)).toEqual(['project:matched-13', 'project:matched-14', 'project:matched-15']);
  });

  test('paths match cwd src/api/users.ts and add five points', () => {
    const pathRule = rule('path', { paths: ['src/api/**/*.ts'] });
    const result = select({ entries: [pathRule], cwd: 'src/api/users.ts' });

    expect(selectedIds(result)).toEqual(['project:path']);
    expect(result.selected[0]?.score).toBe(5);
    expect(result.selected[0]?.reason).toBe('paths');
  });

  test('mentionedFiles src/api/users.ts path match adds the mentioned bonus', () => {
    const mentionedRule = rule('mentioned', { paths: ['src/api/**/*.ts'] });
    const result = select({ entries: [mentionedRule], cwd: 'docs/readme.md', mentionedFiles: ['src/api/users.ts'] });

    expect(selectedIds(result)).toEqual(['project:mentioned']);
    expect(result.selected[0]?.score).toBe(8);
    expect(result.selected[0]?.reason).toBe('paths,mentioned');
  });

  test('keyword helm prompt selects the helm rule', () => {
    const helmRule = rule('helm', { keywords: ['helm'] });
    const terraformRule = rule('terraform', { keywords: ['terraform'] });
    const result = select({ entries: [terraformRule, helmRule], promptText: 'Fix the helm release values' });

    expect(selectedIds(result)).toEqual(['project:helm']);
    expect(result.selected[0]?.score).toBe(2);
    expect(result.selected[0]?.reason).toBe('keyword:helm');
    expect(catalogOnlyIds(result)).toEqual(['project:terraform']);
  });

  test('keyword match adds two points', () => {
    const keywordRule = rule('keyword', { keywords: ['refactor'] });
    const result = select({ entries: [keywordRule], promptText: 'Please refactor the module' });

    expect(selectedIds(result)).toEqual(['project:keyword']);
    expect(result.selected[0]?.score).toBe(2);
    expect(result.selected[0]?.reason).toBe('keyword:refactor');
  });

  test('description token overlap adds one point per overlapping token', () => {
    const descriptionRule = rule('description', { description: 'Database transaction safety' });
    const result = select({ entries: [descriptionRule], promptText: 'Check transaction' });

    expect(selectedIds(result)).toEqual(['project:description']);
    expect(result.selected[0]?.score).toBe(1);
    expect(result.selected[0]?.reason).toBe('description');
  });

  test('Unicode Korean description overlap adds one point', () => {
    const descriptionRule = rule('unicode-description', { description: '데이터베이스' });
    const result = select({ entries: [descriptionRule], promptText: '데이터베이스 연결을 점검해줘' });

    expect(selectedIds(result)).toEqual(['project:unicode-description']);
    expect(result.selected[0]?.score).toBe(1);
    expect(result.selected[0]?.reason).toBe('description');
  });

  test('sticky previous turn adds one point to another signal', () => {
    const stickyRule = rule('sticky', { keywords: ['alpha'] });
    const result = select({ entries: [stickyRule], promptText: 'alpha', stickyRuleIds: new Map([['project:sticky', 7]]) });

    expect(selectedIds(result)).toEqual(['project:sticky']);
    expect(result.selected[0]?.score).toBe(3);
    expect(result.selected[0]?.reason).toBe('keyword:alpha,sticky');
  });

  test('sticky bonus alone selects a rule with score one', () => {
    const stickyRule = rule('sticky', {});
    const result = select({ entries: [stickyRule], stickyRuleIds: new Map([['project:sticky', 7]]) });

    expect(selectedIds(result)).toEqual(['project:sticky']);
    expect(result.selected[0]?.score).toBe(1);
    expect(result.selected[0]?.reason).toBe('sticky');
  });

  test('maxSelectedRules 3 caps non-always rules without counting alwaysApply', () => {
    const alwaysRules = [rule('always-a', { alwaysApply: true }, 20), rule('always-b', { alwaysApply: true }, 21)];
    const matchedRules = numberedRules('normal', 4, { keywords: ['alpha'] }, 100);
    const result = select({
      entries: [...alwaysRules, ...matchedRules],
      promptText: 'alpha',
      config: { ...DEFAULT_CONFIG, maxSelectedRules: 3 },
    });

    expect(selectedIds(result)).toEqual([
      'project:always-a',
      'project:always-b',
      'project:normal-01',
      'project:normal-02',
      'project:normal-03',
    ]);
    expect(catalogOnlyIds(result)).toEqual(['project:normal-04']);
  });

  test('empty prompt selects only alwaysApply rules', () => {
    const alwaysA = rule('always-a', { alwaysApply: true }, 20);
    const alwaysB = rule('always-b', { alwaysApply: true }, 21);
    const keywordRule = rule('keyword', { keywords: ['alpha'] });
    const descriptionRule = rule('description', { description: 'Database transaction safety' });
    const pathRule = rule('path', { paths: ['src/api/**/*.ts'] });
    const result = select({ entries: [keywordRule, alwaysB, descriptionRule, alwaysA, pathRule], cwd: 'docs/readme.md', promptText: '' });

    expect(selectedIds(result)).toEqual(['project:always-a', 'project:always-b']);
    expect(catalogOnlyIds(result)).toEqual(['project:keyword', 'project:description', 'project:path']);
  });

  test('score zero non-always rules remain catalogOnly', () => {
    const unmatched = rule('unmatched', { keywords: ['missing'] });
    const result = select({ entries: [unmatched], promptText: 'present' });

    expect(result.selected).toHaveLength(0);
    expect(catalogOnlyIds(result)).toEqual(['project:unmatched']);
  });

  test('score ties sort by bodyBytes ascending and then id ascending', () => {
    const large = rule('z-large', { keywords: ['tie'] }, 300, 'large body');
    const secondSmall = rule('b-small', { keywords: ['tie'] }, 50, 'small body b');
    const firstSmall = rule('a-small', { keywords: ['tie'] }, 50, 'small body a');
    const result = select({ entries: [large, secondSmall, firstSmall], promptText: 'tie' });

    expect(selectedIds(result)).toEqual(['project:a-small', 'project:b-small', 'project:z-large']);
    expect(result.selected.map((selection) => selection.entry.bodyBytes)).toEqual([50, 50, 300]);
    expect(result.selected.map((selection) => selection.score)).toEqual([2, 2, 2]);
  });

  test('cwd inside projectRoot is converted to a project-relative POSIX path', () => {
    const cwdRule = rule('cwd', { paths: ['src/app'] });
    const result = select({ entries: [cwdRule], cwd: '/workspace/project/src/app', projectRoot: '/workspace/project' });

    expect(selectedIds(result)).toEqual(['project:cwd']);
    expect(result.selected[0]?.score).toBe(5);
  });

  test('multiple keyword hits accumulate two points each', () => {
    const keywordRule = rule('multi', { keywords: ['refactor', 'typescript', 'missing'] });
    const result = select({ entries: [keywordRule], promptText: 'Refactor TypeScript carefully' });

    expect(selectedIds(result)).toEqual(['project:multi']);
    expect(result.selected[0]?.score).toBe(4);
    expect(result.selected[0]?.reason).toBe('keyword:refactor,keyword:typescript');
  });

  test('Unicode keywords and descriptions match prompt tokens', () => {
    const nonAsciiRule = rule('unicode', { keywords: ['修正'], description: '安全' });
    const result = select({ entries: [nonAsciiRule], promptText: '修正 安全' });

    expect(selectedIds(result)).toEqual(['project:unicode']);
    expect(result.selected[0]?.score).toBe(3);
    expect(result.selected[0]?.reason).toBe('keyword:修正,description');
  });

  test('path-derived sticky ids score rules whose path patterns match the path', () => {
    const pathRule = rule('sticky-path', { paths: ['src/**/*.ts'] });
    const result = select({ entries: [pathRule], stickyRuleIds: new Map([['path:src/db/users.ts', 1]]) });

    expect(selectedIds(result)).toEqual(['project:sticky-path']);
    expect(result.selected[0]?.score).toBe(1);
    expect(result.selected[0]?.reason).toBe('sticky');
  });

  test('thirty selected rules stay ordered for downstream body-budget drops', () => {
    const body = 'x'.repeat(100);
    const criticalRules = numberedRules('critical', 10, { keywords: ['budget', 'critical'] }, 100, body);
    const standardRules = numberedRules('standard', 10, { keywords: ['budget'] }, 100, body);
    const backgroundRules = numberedRules('background', 10, { description: 'budget' }, 100, body);
    const result = select({
      entries: [...backgroundRules.toReversed(), ...standardRules.toReversed(), ...criticalRules.toReversed()],
      promptText: 'budget critical',
      config: { ...DEFAULT_CONFIG, maxSelectedRules: 30 },
    });
    const budgeted = enforceBodies({ selected: result.selected, perRuleCap: 100, totalBudget: 1200 });

    expect(selectedIds(result)).toEqual([
      'project:critical-01',
      'project:critical-02',
      'project:critical-03',
      'project:critical-04',
      'project:critical-05',
      'project:critical-06',
      'project:critical-07',
      'project:critical-08',
      'project:critical-09',
      'project:critical-10',
      'project:standard-01',
      'project:standard-02',
      'project:standard-03',
      'project:standard-04',
      'project:standard-05',
      'project:standard-06',
      'project:standard-07',
      'project:standard-08',
      'project:standard-09',
      'project:standard-10',
      'project:background-01',
      'project:background-02',
      'project:background-03',
      'project:background-04',
      'project:background-05',
      'project:background-06',
      'project:background-07',
      'project:background-08',
      'project:background-09',
      'project:background-10',
    ]);
    expect(budgeted.kept.map((item) => item.entry.id)).toEqual([
      'project:critical-01',
      'project:critical-02',
      'project:critical-03',
      'project:critical-04',
      'project:critical-05',
      'project:critical-06',
      'project:critical-07',
      'project:critical-08',
      'project:critical-09',
      'project:critical-10',
      'project:standard-01',
      'project:standard-02',
    ]);
    expect(budgeted.dropped.map((item) => item.entry.id)).toEqual([
      'project:standard-03',
      'project:standard-04',
      'project:standard-05',
      'project:standard-06',
      'project:standard-07',
      'project:standard-08',
      'project:standard-09',
      'project:standard-10',
      'project:background-01',
      'project:background-02',
      'project:background-03',
      'project:background-04',
      'project:background-05',
      'project:background-06',
      'project:background-07',
      'project:background-08',
      'project:background-09',
      'project:background-10',
    ]);
    expect(budgeted.dropped.map((item) => item.reason)).toEqual([
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
      'totalBudget',
    ]);
  });

  test('repeated identical inputs return deterministic selected and catalogOnly id arrays', () => {
    const entries = [
      rule('unmatched', { keywords: ['terraform'] }, 70),
      rule('sticky', {}, 90),
      rule('korean', { description: '데이터베이스' }, 80),
      rule('helm', { keywords: ['helm'] }, 75),
      rule('api', { paths: ['src/api/**/*.ts'] }, 60),
      rule('always', { alwaysApply: true }, 50),
    ];
    const stickyRuleIds = new Map([['project:sticky', 1]]);
    const run = () => select({
      entries,
      promptText: 'helm 데이터베이스 점검',
      cwd: 'src/api/users.ts',
      mentionedFiles: ['docs/readme.md'],
      stickyRuleIds,
      config: { ...DEFAULT_CONFIG, maxSelectedRules: 10 },
    });

    const first = run();
    const second = run();
    const third = run();

    expect([selectedIds(first), selectedIds(second), selectedIds(third)]).toEqual([
      ['project:always', 'project:api', 'project:helm', 'project:korean', 'project:sticky'],
      ['project:always', 'project:api', 'project:helm', 'project:korean', 'project:sticky'],
      ['project:always', 'project:api', 'project:helm', 'project:korean', 'project:sticky'],
    ]);
    expect([catalogOnlyIds(first), catalogOnlyIds(second), catalogOnlyIds(third)]).toEqual([
      ['project:unmatched'],
      ['project:unmatched'],
      ['project:unmatched'],
    ]);
  });
});
