import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import createPlugin from '../index.js'
import { createAgentStash } from '../src/agent-stash.js'
import { createHooks, type HookDeps } from '../src/hooks.js'
import { createStickyStore } from '../src/state.js'
import type { Config } from '../src/types.js'

const CONFIG_PATH = fileURLToPath(new URL('../opencode-rules-catalog.json', import.meta.url))
const LOG_PATH = '/tmp/opencode-rules-catalog-disable-test.log'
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
  logPath: LOG_PATH,
}
const ENV_KEYS = [
  'OPENCODE_RULES_CATALOG_DISABLE',
  'OPENCODE_RULES_CATALOG_ENABLED',
  'OPENCODE_RULES_CATALOG_DEBUG',
  'OPENCODE_RULES_CATALOG_LOG_PATH',
] as const

function snapshotEnv(): Map<string, string | undefined> {
  const snapshot = new Map<string, string | undefined>()
  for (const key of ENV_KEYS) {
    snapshot.set(key, process.env[key])
  }
  return snapshot
}

function restoreEnv(snapshot: Map<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    const previous = snapshot.get(key)
    if (previous === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = previous
    }
  }
}

function clearEnv(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key]
  }
}

function snapshotConfig(): string | null {
  return existsSync(CONFIG_PATH) ? readFileSync(CONFIG_PATH, 'utf8') : null
}

function restoreConfig(snapshot: string | null): void {
  if (snapshot === null) {
    if (existsSync(CONFIG_PATH)) {
      unlinkSync(CONFIG_PATH)
    }
    return
  }

  writeFileSync(CONFIG_PATH, snapshot)
}

function writeSiblingConfig(config: Partial<Config>): void {
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2))
}

describe('plugin disable behavior', () => {
  test('entry factory returns empty hooks for env disable, sibling config disable, and env precedence', async () => {
    const envSnapshot = snapshotEnv()
    const configSnapshot = snapshotConfig()
    const baselineLog = 'baseline log line\n'
    writeFileSync(LOG_PATH, baselineLog)

    try {
      clearEnv()
      process.env.OPENCODE_RULES_CATALOG_DISABLE = '1'
      process.env.OPENCODE_RULES_CATALOG_DEBUG = '1'
      process.env.OPENCODE_RULES_CATALOG_LOG_PATH = LOG_PATH
      writeSiblingConfig({ enabled: true, debug: true, logPath: LOG_PATH })
      const envDisabledHooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })

      expect(Object.keys(envDisabledHooks)).toEqual([])
      expect(readFileSync(LOG_PATH, 'utf8')).toBe(baselineLog)

      clearEnv()
      writeSiblingConfig({ enabled: false, debug: true, logPath: LOG_PATH })
      const configDisabledHooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })

      expect(Object.keys(configDisabledHooks)).toEqual([])
      expect(readFileSync(LOG_PATH, 'utf8')).toBe(baselineLog)

      clearEnv()
      process.env.OPENCODE_RULES_CATALOG_DISABLE = '1'
      writeSiblingConfig({ enabled: true, debug: true, logPath: LOG_PATH })
      const precedenceHooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })

      expect(Object.keys(precedenceHooks)).toEqual([])
      expect(readFileSync(LOG_PATH, 'utf8')).toBe(baselineLog)
    } finally {
      restoreConfig(configSnapshot)
      restoreEnv(envSnapshot)
      if (existsSync(LOG_PATH)) {
        unlinkSync(LOG_PATH)
      }
    }
  })

  test('disabled hook dependency setup is safe and leaves transform output unchanged', async () => {
    const logs: string[] = []
    let scanCalled = false
    const deps: HookDeps = {
      config: { ...BASE_CONFIG, enabled: false, debug: true },
      logger: { log(line: string): void { logs.push(line) } },
      agentStash: createAgentStash(),
      stickyStore: createStickyStore(),
      scanRules: async () => {
        scanCalled = true
        return []
      },
      findProjectRoot: () => '/workspace/project',
      homeDir: '/home/user',
      cwd: '/workspace/project',
      promptCache: new Map<string, string>(),
    }
    deps.agentStash.set('session-disabled', 'Sisyphus')
    const hooks = createHooks(deps)
    const transformOutput = { system: ['existing system'] }
    const chatOutput = { temperature: 0.2 }
    const toolArgs = { value: 'kept' }
    const toolOutput = { args: toolArgs }

    hooks['chat.params']({ sessionID: 'session-disabled', agent: 'Sisyphus', message: 'ignored' }, chatOutput)
    await hooks['experimental.chat.system.transform']({ sessionID: 'session-disabled', model: null }, transformOutput)
    await hooks['tool.execute.before']({ tool: 'shell', sessionID: 'session-disabled' }, toolOutput)

    expect(transformOutput.system).toEqual(['existing system'])
    expect(chatOutput).toEqual({ temperature: 0.2 })
    expect(toolOutput.args).toBe(toolArgs)
    expect(scanCalled).toBe(false)
    expect(logs).toEqual(['disabled=true'])
  })
})
