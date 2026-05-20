import { describe, expect, test } from 'bun:test'
import { createAgentStash } from '../src/agent-stash.ts'
import { createHooks, type HookDeps } from '../src/hooks.ts'
import type { SelectionInput } from '../src/selector.ts'
import { createStickyStore } from '../src/state.ts'
import { SENTINEL_BEGIN, SENTINEL_END } from '../src/types.ts'
import type { Catalog, Config, RuleEntry } from '../src/types.ts'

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
  logPath: '/tmp/opencode-rules-catalog.log',
}

function rule(id: string, metadata: RuleEntry['metadata'] = {}): RuleEntry {
  const body = `body:${id}`
  return {
    scope: 'project',
    filePath: `/workspace/project/.claude/rules/${id}.md`,
    realPath: `/workspace/project/.claude/rules/${id}.md`,
    relPath: `${id}.md`,
    namespace: 'project',
    id: `project:${id}.md`,
    metadata,
    body,
    bodyBytes: Buffer.byteLength(body, 'utf8'),
    contentHash: `hash:${id}`,
    mtimeMs: 1,
  }
}

function makeDeps(overrides: Partial<HookDeps> = {}): { deps: HookDeps; logs: string[]; selectedEntry: RuleEntry } {
  const logs: string[] = []
  const selectedEntry = rule('selected', { alwaysApply: true, description: 'Selected' })
  const catalog: Catalog = {
    entries: [selectedEntry, rule('catalog-only', { description: 'Catalog only' })],
  }
  const deps: HookDeps = {
    config: BASE_CONFIG,
    logger: { log(line: string): void { logs.push(line) } },
    agentStash: createAgentStash(),
    stickyStore: createStickyStore(),
    scanRules: async () => [],
    buildCatalog: () => catalog,
    selectRules: () => ({
      selected: [{ entry: selectedEntry, reason: 'alwaysApply', score: 999 }],
      catalogOnly: [catalog.entries[1]].filter((entry): entry is RuleEntry => entry !== undefined),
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

  return { deps, logs, selectedEntry }
}

function countSentinels(system: string[]): number {
  return system.reduce((count, entry) => count + entry.split(SENTINEL_BEGIN).length - 1, 0)
}

function sentinelBlock(system: string[]): string {
  for (const entry of system) {
    if (entry.includes(SENTINEL_BEGIN)) {
      return entry
    }
  }

  return ''
}

describe('createHooks', () => {
  test('chat.params stashes the agent and prompt text without mutating output', () => {
    const { deps } = makeDeps()
    const hooks = createHooks(deps)
    const output = { temperature: 0.2 }

    hooks['chat.params']({
      sessionID: 'ses-chat',
      agent: 'Sisyphus',
      message: { parts: [{ text: 'Please inspect @src/db/users.ts' }, { content: 'then update docs/readme.md' }] },
    }, output)

    expect(deps.agentStash.get('ses-chat')).toBe('Sisyphus')
    expect(deps.promptCache?.get('ses-chat')).toBe('Please inspect @src/db/users.ts\nthen update docs/readme.md')
    expect(output).toEqual({ temperature: 0.2 })
  })

  test('case 1 transform with no session injects catalog only and skips body selection', async () => {
    const { deps, logs } = makeDeps()
    let selectCalled = false
    deps.selectRules = () => {
      selectCalled = true
      return { selected: [], catalogOnly: [] }
    }
    const hooks = createHooks(deps)
    const output: { system: string[] } = { system: [] }

    await hooks['experimental.chat.system.transform']({ sessionID: undefined, model: null }, output)

    const block = sentinelBlock(output.system)
    expect(output.system).toHaveLength(1)
    expect(block.includes('## .claude/rules catalog')).toBe(true)
    expect(block.includes('project:catalog-only.md')).toBe(true)
    expect(block.includes('## Selected rule bodies')).toBe(false)
    expect(selectCalled).toBe(false)
    expect(logs.some((line) => line.includes('sessionID=undefined catalog_only=true'))).toBe(true)
  })

  test('case 2 transform with session and no stash falls back and injects selected body', async () => {
    const { deps, logs, selectedEntry } = makeDeps()
    const hooks = createHooks(deps)
    const output: { system: string[] } = { system: [] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-fallback', model: null }, output)

    const block = sentinelBlock(output.system)
    expect(output.system).toHaveLength(1)
    expect(block.includes('## Selected rule bodies')).toBe(true)
    expect(block.includes('body:selected')).toBe(true)
    expect(logs.some((line) => line.includes('fallback=true sessionID=ses-fallback'))).toBe(true)
    expect(logs.some((line) => line.includes('agent=Sisyphus'))).toBe(true)
    expect(deps.stickyStore.getStickyIds('ses-fallback')).toEqual(new Set([selectedEntry.id]))
  })

  test('case 3 transform with a stashed plan agent injects selected body normally', async () => {
    const { deps, logs, selectedEntry } = makeDeps()
    deps.agentStash.set('ses-plan', 'Sisyphus-Junior')
    const hooks = createHooks(deps)
    const output = { system: ['existing'] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-plan', model: null }, output)

    const block = sentinelBlock(output.system)
    expect(output.system).toHaveLength(2)
    expect(output.system[0]).toBe('existing')
    expect(block.includes(SENTINEL_BEGIN)).toBe(true)
    expect(block.includes('body:selected')).toBe(true)
    expect(logs.some((line) => line.includes('agent=Sisyphus-Junior plan'))).toBe(true)
    expect(deps.stickyStore.getStickyIds('ses-plan')).toEqual(new Set([selectedEntry.id]))
  })

  test('case 4 transform with a stashed non-plan agent skips and leaves system unchanged', async () => {
    const { deps, logs } = makeDeps()
    deps.agentStash.set('ses-explore', 'explore')
    let selectCalled = false
    deps.selectRules = () => {
      selectCalled = true
      return { selected: [], catalogOnly: [] }
    }
    const hooks = createHooks(deps)
    const output = { system: ['existing'] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-explore', model: null }, output)

    expect(output.system).toEqual(['existing'])
    expect(countSentinels(output.system)).toBe(0)
    expect(selectCalled).toBe(false)
    expect(logs.some((line) => line.includes('agent=explore not_plan skip'))).toBe(true)
  })

  test('chat.params prompt extraction feeds prompt text and mentioned files into selection', async () => {
    const { deps, selectedEntry } = makeDeps()
    let capturedInput: SelectionInput | undefined
    deps.selectRules = (input) => {
      capturedInput = input
      return { selected: [{ entry: selectedEntry, reason: 'alwaysApply', score: 999 }], catalogOnly: [] }
    }
    const hooks = createHooks(deps)

    hooks['chat.params']({
      sessionID: 'ses-prompt',
      agent: 'Sisyphus',
      message: {
        parts: [
          { type: 'text', text: 'Review @src/db/users.ts' },
          { content: ['and compare docs/readme.md before editing.'] },
        ],
      },
    }, {})
    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-prompt', model: null }, { system: [] })

    expect(deps.agentStash.get('ses-prompt')).toBe('Sisyphus')
    expect(capturedInput?.promptText).toBe('Review @src/db/users.ts\nand compare docs/readme.md before editing.')
    expect(capturedInput?.mentionedFiles).toEqual(['src/db/users.ts', 'docs/readme.md'])
  })

  test('transform-before-chat.params race falls back first then uses the stashed plan agent', async () => {
    const { deps, logs, selectedEntry } = makeDeps()
    const capturedInputs: SelectionInput[] = []
    deps.selectRules = (input) => {
      capturedInputs.push(input)
      return { selected: [{ entry: selectedEntry, reason: 'alwaysApply', score: 999 }], catalogOnly: [] }
    }
    const hooks = createHooks(deps)
    const output: { system: string[] } = { system: [] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-race', model: null }, output)
    hooks['chat.params']({
      sessionID: 'ses-race',
      agent: 'Sisyphus-Junior',
      message: { text: 'Review @src/race.ts and docs/race.md' },
    }, {})
    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-race', model: null }, output)

    expect(capturedInputs).toHaveLength(2)
    expect(capturedInputs[0]?.promptText).toBe('')
    expect(capturedInputs[0]?.mentionedFiles).toEqual([])
    expect(capturedInputs[1]?.promptText).toBe('Review @src/race.ts and docs/race.md')
    expect(capturedInputs[1]?.mentionedFiles).toEqual(['src/race.ts', 'docs/race.md'])
    expect(logs.some((line) => line.includes('fallback=true sessionID=ses-race'))).toBe(true)
    expect(logs.some((line) => line.includes('agent=Sisyphus-Junior plan'))).toBe(true)
    expect(countSentinels(output.system)).toBe(1)
  })

  test('DCP system entries stay prefix-preserved and same-session transform is idempotent', async () => {
    const { deps } = makeDeps()
    deps.agentStash.set('ses-dcp', 'Sisyphus')
    const hooks = createHooks(deps)
    const output = { system: ['system-1', 'dcp-result'] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-dcp', model: null }, output)
    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-dcp', model: null }, output)

    expect(output.system).toHaveLength(3)
    expect(output.system[0]).toBe('system-1')
    expect(output.system[1]).toBe('dcp-result')
    expect(output.system[2]?.includes(SENTINEL_BEGIN)).toBe(true)
    expect(output.system[2]?.includes(SENTINEL_END)).toBe(true)
    expect(countSentinels(output.system)).toBe(1)
  })

  test('disabled config makes transform a no-op', async () => {
    const { deps } = makeDeps({ config: { ...BASE_CONFIG, enabled: false, debug: true } })
    deps.agentStash.set('ses-disabled', 'Sisyphus')
    const hooks = createHooks(deps)
    const output = { system: ['existing'] }

    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-disabled', model: null }, output)

    expect(output.system).toEqual(['existing'])
  })

  test('tool.execute.before bumps sticky for read/write/edit/multiedit path-like args', async () => {
    const { deps } = makeDeps()
    const hooks = createHooks(deps)
    const readArgs = { filePath: '/workspace/project/src/read.ts' }
    const writeArgs = { path: 'docs/write.md' }
    const editArgs = { file_path: '/workspace/project/src/edit.ts' }
    const multiEditArgs = {
      edits: [
        { filePath: '/workspace/project/src/multi-a.ts' },
        { path: 'src/multi-b.ts' },
        { files: [{ file_path: '/workspace/project/src/multi-c.ts' }] },
      ],
    }
    const readOutput = { args: readArgs }
    const writeOutput = { args: writeArgs }
    const editOutput = { args: editArgs }
    const multiEditOutput = { args: multiEditArgs }

    await hooks['tool.execute.before']({ tool: 'read', sessionID: 'ses-tool' }, readOutput)
    await hooks['tool.execute.before']({ tool: 'write', sessionID: 'ses-tool' }, writeOutput)
    await hooks['tool.execute.before']({ tool: 'edit', sessionID: 'ses-tool' }, editOutput)
    await hooks['tool.execute.before']({ tool: 'multiedit', sessionID: 'ses-tool' }, multiEditOutput)

    expect(readOutput.args).toBe(readArgs)
    expect(writeOutput.args).toBe(writeArgs)
    expect(editOutput.args).toBe(editArgs)
    expect(multiEditOutput.args).toBe(multiEditArgs)
    expect(deps.stickyStore.getStickyIds('ses-tool')).toEqual(new Set([
      'path:src/read.ts',
      'path:docs/write.md',
      'path:src/edit.ts',
      'path:src/multi-a.ts',
      'path:src/multi-b.ts',
      'path:src/multi-c.ts',
    ]))
  })

  test('tool.execute.before ignores non-file tools and irrelevant file-tool args', async () => {
    const { deps, logs } = makeDeps()
    const hooks = createHooks(deps)
    const nonFileArgs = { filePath: '/workspace/project/src/file.ts' }
    const irrelevantArgs = { text: 'src/ignored.ts', command: 'read docs/ignored.md' }
    const nonFileOutput = { args: nonFileArgs }
    const irrelevantOutput = { args: irrelevantArgs }

    await hooks['tool.execute.before']({ tool: 'explore', sessionID: 'ses-tool' }, nonFileOutput)
    await hooks['tool.execute.before']({ tool: 'read', sessionID: 'ses-tool' }, irrelevantOutput)

    expect(nonFileOutput.args).toBe(nonFileArgs)
    expect(irrelevantOutput.args).toBe(irrelevantArgs)
    expect(deps.stickyStore.getStickyIds('ses-tool')).toEqual(new Set())
    expect(logs).toEqual([])
  })

  test('hooks never throw when an injected dependency rejects', async () => {
    const { deps, logs } = makeDeps({ scanRules: () => Promise.reject(new Error('boom')) })
    deps.agentStash.set('ses-broken', 'Sisyphus')
    const hooks = createHooks(deps)
    const output: { system: string[] } = { system: [] }

    await expect(hooks['experimental.chat.system.transform']({ sessionID: 'ses-broken', model: null }, output)).resolves.toBe(undefined)

    expect(output.system).toEqual([])
    expect(logs.some((line) => line.includes('boom'))).toBe(true)
  })

  test('case 3 transform bumps selected rule ids into sticky state', async () => {
    const { deps, selectedEntry } = makeDeps()
    deps.agentStash.set('ses-sticky', 'Sisyphus')
    const hooks = createHooks(deps)

    await hooks['experimental.chat.system.transform']({ sessionID: 'ses-sticky', model: null }, { system: [] })

    expect(deps.stickyStore.getStickyIds('ses-sticky')).toEqual(new Set([selectedEntry.id]))
  })

  test('catalog-only payload contains catalog header and omits selected body header', async () => {
    const { deps } = makeDeps()
    const hooks = createHooks(deps)
    const output: { system: string[] } = { system: [] }

    await hooks['experimental.chat.system.transform']({ sessionID: undefined, model: null }, output)

    expect(output.system[0]?.includes('## .claude/rules catalog')).toBe(true)
    expect(output.system[0]?.includes('## Selected rule bodies')).toBe(false)
  })
})
