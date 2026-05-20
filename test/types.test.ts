import { describe, expect, test } from 'bun:test';
import { SENTINEL_BEGIN, SENTINEL_END } from '../src/types.js';
import type { Catalog, Config, RuleEntry, RuleMetadata, SessionState } from '../src/types.js';

describe('types module', () => {
  test('exports the runtime sentinels', () => {
    expect(SENTINEL_BEGIN).toBe('<!-- opencode-rules-catalog v1 BEGIN -->');
    expect(SENTINEL_END).toBe('<!-- opencode-rules-catalog v1 END -->');
    expect(SENTINEL_BEGIN).not.toBe(SENTINEL_END);
  });

  test('supports the plan type contracts', () => {
    const metadata: RuleMetadata = {
      description: 'sample rule',
      paths: ['.claude/rules/**/*.md'],
      alwaysApply: true,
      keywords: ['sample'],
    };

    const entry: RuleEntry = {
      scope: 'project',
      filePath: '/workspace/.claude/rules/sample.md',
      realPath: '/workspace/.claude/rules/sample.md',
      relPath: '.claude/rules/sample.md',
      namespace: 'project',
      id: 'project:.claude/rules/sample.md',
      metadata,
      body: '# sample',
      bodyBytes: 9,
      contentHash: '0123456789abcdef',
      mtimeMs: 1234,
    };

    const catalog: Catalog = { entries: [entry] };

    const config: Config = {
      enabled: true,
      catalogByteBudget: 4096,
      bodyByteBudget: 24576,
      perRuleByteCap: 8192,
      maxSelectedRules: 12,
      stickyTurns: 3,
      maxFilesScanned: 500,
      maxScanDepth: 5,
      planAgents: ['Sisyphus', 'Hephaestus', 'Prometheus', 'Metis', 'Momus', 'Sisyphus-Junior'],
      debug: false,
      logPath: '/tmp/opencode-rules-catalog.log',
    };

    const sessionState: SessionState = {
      sessionID: 'session-1',
      agent: 'Sisyphus',
      stickyRuleIds: new Map<string, number>([['project:.claude/rules/sample.md', 2]]),
      lastTurn: 1,
      lastInjectedSentinel: SENTINEL_BEGIN,
    };

    expect(catalog.entries[0]?.id).toBe(entry.id);
    expect(config.planAgents).toHaveLength(6);
    expect(sessionState.stickyRuleIds.get(entry.id)).toBe(2);
  });
});
