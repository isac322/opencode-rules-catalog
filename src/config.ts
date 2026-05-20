import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Config } from './types.js'

const CONFIG_FILE_URL = new URL('../opencode-rules-catalog.json', import.meta.url)

export const DEFAULT_CONFIG: Config = {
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
}

type PartialConfig = Partial<Config>

export function loadConfig(): Config {
  const fileConfig = readSiblingConfig()
  const merged = mergeConfig(DEFAULT_CONFIG, fileConfig)
  return applyEnvOverrides(merged)
}

function readSiblingConfig(): PartialConfig {
  const filePath = fileURLToPath(CONFIG_FILE_URL)

  if (!existsSync(filePath)) {
    return {}
  }

  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
    return coerceConfig(parsed)
  } catch {
    return {}
  }
}

function mergeConfig(base: Config, overrides: PartialConfig): Config {
  return {
    enabled: readBoolean(overrides.enabled, base.enabled),
    catalogByteBudget: readNumber(overrides.catalogByteBudget, base.catalogByteBudget),
    bodyByteBudget: readNumber(overrides.bodyByteBudget, base.bodyByteBudget),
    perRuleByteCap: readNumber(overrides.perRuleByteCap, base.perRuleByteCap),
    maxSelectedRules: readNumber(overrides.maxSelectedRules, base.maxSelectedRules),
    stickyTurns: readNumber(overrides.stickyTurns, base.stickyTurns),
    maxFilesScanned: readNumber(overrides.maxFilesScanned, base.maxFilesScanned),
    maxScanDepth: readNumber(overrides.maxScanDepth, base.maxScanDepth),
    planAgents: readStringArray(overrides.planAgents, base.planAgents),
    debug: readBoolean(overrides.debug, base.debug),
    logPath: readString(overrides.logPath, base.logPath),
  }
}

function applyEnvOverrides(config: Config): Config {
  return mergeConfig(config, {
    enabled: envEnabled(),
    catalogByteBudget: envNumber('OPENCODE_RULES_CATALOG_CATALOG_BUDGET'),
    bodyByteBudget: envNumber('OPENCODE_RULES_CATALOG_BODY_BUDGET'),
    perRuleByteCap: envNumber('OPENCODE_RULES_CATALOG_PER_RULE_CAP'),
    maxSelectedRules: envNumber('OPENCODE_RULES_CATALOG_MAX_RULES'),
    stickyTurns: envNumber('OPENCODE_RULES_CATALOG_STICKY_TURNS'),
    maxFilesScanned: envNumber('OPENCODE_RULES_CATALOG_MAX_FILES_SCANNED'),
    maxScanDepth: envNumber('OPENCODE_RULES_CATALOG_MAX_SCAN_DEPTH'),
    planAgents: envStringArray('OPENCODE_RULES_CATALOG_PLAN_AGENTS'),
    debug: envBoolean('OPENCODE_RULES_CATALOG_DEBUG'),
    logPath: envString('OPENCODE_RULES_CATALOG_LOG_PATH'),
  })
}

function envEnabled(): boolean | undefined {
  if (process.env.OPENCODE_RULES_CATALOG_DISABLE === '1') {
    return false
  }

  return envBoolean('OPENCODE_RULES_CATALOG_ENABLED')
}

function coerceConfig(input: unknown): PartialConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {}
  }

  const record = input as Record<string, unknown>

  return {
    enabled: maybeBoolean(record.enabled),
    catalogByteBudget: maybeNumber(record.catalogByteBudget),
    bodyByteBudget: maybeNumber(record.bodyByteBudget),
    perRuleByteCap: maybeNumber(record.perRuleByteCap),
    maxSelectedRules: maybeNumber(record.maxSelectedRules),
    stickyTurns: maybeNumber(record.stickyTurns),
    maxFilesScanned: maybeNumber(record.maxFilesScanned),
    maxScanDepth: maybeNumber(record.maxScanDepth),
    planAgents: maybeStringArray(record.planAgents),
    debug: maybeBoolean(record.debug),
    logPath: maybeString(record.logPath),
  }
}

function envBoolean(name: string): boolean | undefined {
  const value = process.env[name]
  if (value === undefined) {
    return undefined
  }

  if (name === 'OPENCODE_RULES_CATALOG_ENABLED' && value === '0') {
    return false
  }

  if (value === '1' || value === 'true') {
    return true
  }

  if (value === '0' || value === 'false') {
    return false
  }

  return undefined
}

function envNumber(name: string): number | undefined {
  return maybeNumber(process.env[name])
}

function envString(name: string): string | undefined {
  const value = process.env[name]
  return value && value.trim().length > 0 ? value : undefined
}

function envStringArray(name: string): string[] | undefined {
  const value = process.env[name]
  if (!value) {
    return undefined
  }

  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)

  return entries.length > 0 ? entries : undefined
}

function maybeNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value
  }

  if (typeof value === 'string' && /^[0-9]+$/.test(value)) {
    return Number(value)
  }

  return undefined
}

function readNumber(value: number | undefined, fallback: number): number {
  return value ?? fallback
}

function maybeBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') {
    return value
  }

  if (typeof value === 'string') {
    return envBooleanFromValue(value)
  }

  return undefined
}

function readBoolean(value: boolean | undefined, fallback: boolean): boolean {
  return value ?? fallback
}

function maybeString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

function readString(value: string | undefined, fallback: string): string {
  return value ?? fallback
}

function maybeStringArray(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const entries = value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    return entries.length > 0 ? entries : undefined
  }

  if (typeof value === 'string') {
    return envStringArrayFromValue(value)
  }

  return undefined
}

function readStringArray(value: string[] | undefined, fallback: string[]): string[] {
  return [...(value ?? fallback)]
}

function envBooleanFromValue(value: string): boolean | undefined {
  if (value === '1' || value === 'true') {
    return true
  }

  if (value === '0' || value === 'false') {
    return false
  }

  return undefined
}

function envStringArrayFromValue(value: string): string[] | undefined {
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)

  return entries.length > 0 ? entries : undefined
}
