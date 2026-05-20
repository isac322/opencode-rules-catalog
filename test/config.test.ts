import { expect, test } from 'bun:test'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadConfig, DEFAULT_CONFIG } from '../src/config.ts'

const CONFIG_PATH = fileURLToPath(new URL('../opencode-rules-catalog.json', import.meta.url))
const ENV_KEYS = [
  'OPENCODE_RULES_CATALOG_DISABLE',
  'OPENCODE_RULES_CATALOG_ENABLED',
  'OPENCODE_RULES_CATALOG_CATALOG_BUDGET',
  'OPENCODE_RULES_CATALOG_BODY_BUDGET',
  'OPENCODE_RULES_CATALOG_PER_RULE_CAP',
  'OPENCODE_RULES_CATALOG_MAX_RULES',
  'OPENCODE_RULES_CATALOG_STICKY_TURNS',
  'OPENCODE_RULES_CATALOG_MAX_FILES_SCANNED',
  'OPENCODE_RULES_CATALOG_MAX_SCAN_DEPTH',
  'OPENCODE_RULES_CATALOG_PLAN_AGENTS',
  'OPENCODE_RULES_CATALOG_DEBUG',
  'OPENCODE_RULES_CATALOG_LOG_PATH',
] as const

const originalEnv = new Map<string, string | undefined>()
let originalConfig: string | undefined

function snapshotState() {
  for (const key of ENV_KEYS) {
    if (!originalEnv.has(key)) {
      originalEnv.set(key, process.env[key])
    }
  }

  if (originalConfig === undefined) {
    originalConfig = existsSync(CONFIG_PATH) ? readFileSync(CONFIG_PATH, 'utf8') : undefined
  }
}

function restoreState() {
  for (const key of ENV_KEYS) {
    const previous = originalEnv.get(key)
    if (previous === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = previous
    }
  }

  if (originalConfig === undefined) {
    if (existsSync(CONFIG_PATH)) {
      unlinkSync(CONFIG_PATH)
    }
  } else {
    writeFileSync(CONFIG_PATH, originalConfig)
  }
}

test('returns defaults when no sibling config exists', () => {
  snapshotState()
  try {
    const config = loadConfig()

    expect(config).toEqual(DEFAULT_CONFIG)
  } finally {
    restoreState()
  }
})

test('loads sibling config and lets env overrides win', () => {
  snapshotState()
  try {
    writeFileSync(
      CONFIG_PATH,
      JSON.stringify(
        {
          enabled: true,
          catalogByteBudget: 1234,
          bodyByteBudget: 2345,
          perRuleByteCap: 3456,
          maxSelectedRules: 9,
          stickyTurns: 7,
          maxFilesScanned: 111,
          maxScanDepth: 8,
          planAgents: ['FileAgent'],
          debug: false,
          logPath: '/tmp/from-file.log',
        },
        null,
        2,
      ),
    )

    process.env.OPENCODE_RULES_CATALOG_DISABLE = '1'
    process.env.OPENCODE_RULES_CATALOG_CATALOG_BUDGET = '4096'
    process.env.OPENCODE_RULES_CATALOG_BODY_BUDGET = '8192'
    process.env.OPENCODE_RULES_CATALOG_PER_RULE_CAP = '9000'
    process.env.OPENCODE_RULES_CATALOG_MAX_RULES = '10'
    process.env.OPENCODE_RULES_CATALOG_STICKY_TURNS = '4'
    process.env.OPENCODE_RULES_CATALOG_MAX_FILES_SCANNED = '222'
    process.env.OPENCODE_RULES_CATALOG_MAX_SCAN_DEPTH = '6'
    process.env.OPENCODE_RULES_CATALOG_PLAN_AGENTS = 'EnvOne, EnvTwo'
    process.env.OPENCODE_RULES_CATALOG_DEBUG = '1'
    process.env.OPENCODE_RULES_CATALOG_LOG_PATH = '/tmp/from-env.log'

    const config = loadConfig()

    expect(config.enabled).toBe(false)
    expect(config.catalogByteBudget).toBe(4096)
    expect(config.bodyByteBudget).toBe(8192)
    expect(config.perRuleByteCap).toBe(9000)
    expect(config.maxSelectedRules).toBe(10)
    expect(config.stickyTurns).toBe(4)
    expect(config.maxFilesScanned).toBe(222)
    expect(config.maxScanDepth).toBe(6)
    expect(config.planAgents).toEqual(['EnvOne', 'EnvTwo'])
    expect(config.debug).toBe(true)
    expect(config.logPath).toBe('/tmp/from-env.log')
  } finally {
    restoreState()
  }
})

test('falls back to defaults for broken sibling JSON', () => {
  snapshotState()
  try {
    writeFileSync(CONFIG_PATH, '{broken json')

    const config = loadConfig()

    expect(config.enabled).toBe(true)
    expect(config.catalogByteBudget).toBe(4096)
    expect(config.logPath).toBe('/tmp/opencode-rules-catalog.log')
  } finally {
    restoreState()
  }
})
