import { describe, expect, test } from 'bun:test'
import { createAgentStash } from '../src/agent-stash.js'
import { createHooks, type HookDeps } from '../src/hooks.js'
import { createStickyStore } from '../src/state.js'
import { SENTINEL_BEGIN } from '../src/types.js'
import type { Catalog, Config, RuleEntry } from '../src/types.js'

const BASE_CONFIG: Config = {
  enabled: true,
  catalogByteBudget: 4096,
  bodyByteBudget: 8192,
  perRuleByteCap: 2048,
  maxSelectedRules: 10,
  stickyTurns: 3,
  maxFilesScanned: 100,
  maxScanDepth: 8,
  planAgents: ['Sisyphus', 'Sisyphus-Junior'],
  debug: false,
  logPath: '/tmp/opencode-rules-catalog-idempotency.log',
}

function createRule(id: string, body: string, description: string): RuleEntry {
  return {
    scope: 'project',
    filePath: `/workspace/project/.claude/rules/${id}.md`,
    realPath: `/workspace/project/.claude/rules/${id}.md`,
    relPath: `${id}.md`,
    namespace: 'project',
    id: `project:${id}.md`,
    metadata: { description },
    body,
    bodyBytes: Buffer.byteLength(body, 'utf8'),
    contentHash: `hash:${id}`,
    mtimeMs: 1,
  }
}

function createDeps(entries: RuleEntry[], selectedEntry: RuleEntry, overrides: Partial<HookDeps> = {}): HookDeps {
  const catalog: Catalog = { entries }

  return {
    config: BASE_CONFIG,
    logger: { log() {} },
    agentStash: createAgentStash(),
    stickyStore: createStickyStore(),
    scanRules: async () => [],
    buildCatalog: () => catalog,
    selectRules: () => ({
      selected: [{ entry: selectedEntry, reason: 'test', score: 100 }],
      catalogOnly: [],
    }),
    enforceBodies: (input) => ({
      kept: input.selected.map((selection) => ({ ...selection, body: selection.entry.body, truncated: false })),
      dropped: [],
    }),
    enforceCatalog: (inputCatalog) => ({
      lines: inputCatalog.entries.map((entry) => `- ${entry.id}: ${entry.metadata.description ?? ''}`),
      truncated: false,
    }),
    findProjectRoot: () => '/workspace/project',
    homeDir: '/home/user',
    cwd: '/workspace/project',
    promptCache: new Map<string, string>(),
    ...overrides,
  }
}

function countBeginSentinels(system: string[]): number {
  return system.reduce((count, entry) => count + entry.split(SENTINEL_BEGIN).length - 1, 0)
}

function sentinelBlock(system: string[]): string {
  const block = system.find((entry) => entry.includes(SENTINEL_BEGIN))
  expect(block !== undefined).toBe(true)
  return block ?? ''
}

describe('plugin idempotency', () => {
  test('same session and same input transformed twice keeps one begin sentinel', async () => {
    const selectedEntry = createRule('selected', 'body:selected', 'Selected rule')
    const deps = createDeps([selectedEntry], selectedEntry)
    deps.agentStash.set('session-idempotent', 'Sisyphus')
    const hooks = createHooks(deps)
    const output = { system: ['operator system', '<!-- different-plugin BEGIN -->keep<!-- different-plugin END -->'] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'session-idempotent', model: null }, output)
    await hooks['experimental.chat.system.transform']({ sessionID: 'session-idempotent', model: null }, output)

    const [operatorSystem, differentPluginBlock] = output.system
    expect(countBeginSentinels(output.system)).toBe(1)
    expect(operatorSystem).toBe('operator system')
    expect(differentPluginBlock).toBe('<!-- different-plugin BEGIN -->keep<!-- different-plugin END -->')
  })

  test('different sessions render independent selected bodies without corrupting each other', async () => {
    const alphaEntry = createRule('alpha', 'body:alpha-selected', 'Alpha catalog entry')
    const betaEntry = createRule('beta', 'body:beta-selected', 'Beta catalog entry')
    const deps = createDeps([alphaEntry, betaEntry], alphaEntry)
    deps.selectRules = (input) => {
      const selectedEntry = input.promptText.includes('beta') ? betaEntry : alphaEntry
      return { selected: [{ entry: selectedEntry, reason: 'prompt', score: 100 }], catalogOnly: [] }
    }
    deps.agentStash.set('session-alpha', 'Sisyphus')
    deps.agentStash.set('session-beta', 'Sisyphus')
    deps.promptCache?.set('session-alpha', 'please apply alpha')
    deps.promptCache?.set('session-beta', 'please apply beta')
    const hooks = createHooks(deps)
    const alphaOutput = { system: ['alpha-existing'] }
    const betaOutput = { system: ['beta-existing'] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'session-alpha', model: null }, alphaOutput)
    await hooks['experimental.chat.system.transform']({ sessionID: 'session-beta', model: null }, betaOutput)

    const alphaBlock = sentinelBlock(alphaOutput.system)
    const betaBlock = sentinelBlock(betaOutput.system)
    const [alphaExisting] = alphaOutput.system
    const [betaExisting] = betaOutput.system
    expect(countBeginSentinels(alphaOutput.system)).toBe(1)
    expect(countBeginSentinels(betaOutput.system)).toBe(1)
    expect(alphaExisting).toBe('alpha-existing')
    expect(betaExisting).toBe('beta-existing')
    expect(alphaBlock.includes('body:alpha-selected')).toBe(true)
    expect(alphaBlock.includes('body:beta-selected')).toBe(false)
    expect(betaBlock.includes('body:beta-selected')).toBe(true)
    expect(betaBlock.includes('body:alpha-selected')).toBe(false)
  })

  test('sentinel block content is deterministic for repeated renders', async () => {
    const selectedEntry = createRule('deterministic', 'body:deterministic', 'Deterministic rule')
    const deps = createDeps([selectedEntry], selectedEntry)
    deps.agentStash.set('session-deterministic', 'Sisyphus')
    const hooks = createHooks(deps)
    const firstOutput = { system: ['first'] }
    const secondOutput = { system: ['second'] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'session-deterministic', model: null }, firstOutput)
    await hooks['experimental.chat.system.transform']({ sessionID: 'session-deterministic', model: null }, secondOutput)

    expect(sentinelBlock(secondOutput.system)).toBe(sentinelBlock(firstOutput.system))
  })

  test('second registered transform replaces an existing catalog sentinel block', async () => {
    const firstEntry = createRule('first-registration', 'body:first-registration', 'First registration')
    const secondEntry = createRule('second-registration', 'body:second-registration', 'Second registration')
    const firstDeps = createDeps([firstEntry], firstEntry)
    const secondDeps = createDeps([secondEntry], secondEntry)
    firstDeps.agentStash.set('session-double-registration', 'Sisyphus')
    secondDeps.agentStash.set('session-double-registration', 'Sisyphus')
    const firstHooks = createHooks(firstDeps)
    const secondHooks = createHooks(secondDeps)
    const output = { system: ['operator system'] }

    await firstHooks['experimental.chat.system.transform']({ sessionID: 'session-double-registration', model: null }, output)
    const firstBlock = sentinelBlock(output.system)
    await secondHooks['experimental.chat.system.transform']({ sessionID: 'session-double-registration', model: null }, output)
    const secondBlock = sentinelBlock(output.system)
    const [operatorSystem] = output.system

    expect(countBeginSentinels(output.system)).toBe(1)
    expect(output.system).toHaveLength(2)
    expect(operatorSystem).toBe('operator system')
    expect(secondBlock.includes('body:first-registration')).toBe(false)
    expect(secondBlock.includes('body:second-registration')).toBe(true)
    expect(secondBlock).not.toBe(firstBlock)
  })
})
