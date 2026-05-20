import os from 'node:os'
import path from 'node:path'
import { getEffectiveAgent, isPlanAgent, type AgentStash } from './agent-stash.js'
import { buildCatalog as buildCatalogImpl } from './catalog.js'
import { enforceBodies as enforceBodiesImpl, enforceCatalog as enforceCatalogImpl } from './budget.js'
import { findProjectRoot as findProjectRootImpl } from './root-finder.js'
import { scanRules as scanRulesImpl } from './scanner.js'
import { selectRules as selectRulesImpl } from './selector.js'
import { containsSentinel, removeSentinelBlocks, wrapWithSentinel } from './sentinel.js'
import type { Config, RuleEntry } from './types.js'
import type { StickyStore } from './state.js'

const STICKY_PATH_PREFIX = 'path:'
const TEXT_KEYS = ['text', 'content', 'message', 'prompt', 'parts'] as const
const FILE_PATH_KEYS = ['filePath', 'file_path', 'path'] as const
const FILE_PATH_COLLECTION_KEYS = ['filePaths', 'file_paths', 'paths', 'files', 'edits'] as const
const AT_MENTION_PATTERN = /(?:^|[\s([{<])@([^\s"'`),\]}<>]+)/g
const PATH_TOKEN_PATTERN = /(?:^|[\s([{<])([^@\s"'`),\]}<>]*\/[^@\s"'`),\]}<>]*\.[A-Za-z0-9]{1,16})(?=$|[\s"'),\]}<>.?!:;])/g

export interface ChatParamsInput {
  sessionID: string
  agent: string
  messageID?: string
  model?: unknown
  message?: unknown
  prompt?: unknown
  parts?: unknown
  content?: unknown
  text?: unknown
}

export interface ChatParamsOutput {
  temperature?: number
  topP?: number
  options?: Record<string, unknown>
}

export interface HookDeps {
  config: Config
  logger: { log(line: string): void }
  agentStash: AgentStash
  stickyStore: StickyStore
  scanRules?: typeof scanRulesImpl
  buildCatalog?: typeof buildCatalogImpl
  selectRules?: typeof selectRulesImpl
  enforceBodies?: typeof enforceBodiesImpl
  enforceCatalog?: typeof enforceCatalogImpl
  findProjectRoot?: typeof findProjectRootImpl
  homeDir?: string
  cwd?: string
  promptCache?: Map<string, string>
}

export interface Hooks {
  'chat.params': (input: ChatParamsInput, output: ChatParamsOutput) => Promise<void> | void
  'experimental.chat.system.transform': (
    input: { sessionID?: string; model: unknown },
    output: { system: string[] },
  ) => Promise<void> | void
  'tool.execute.before': (
    input: { tool: string; sessionID?: string; callID?: string },
    output: { args: unknown },
  ) => Promise<void> | void
}

export function createHooks(deps: HookDeps): Hooks {
  return {
    'chat.params'(input): void {
      try {
        deps.agentStash.set(input.sessionID, input.agent)
        const promptText = extractPromptText(input)
        if (promptText.length > 0) {
          deps.promptCache?.set(input.sessionID, promptText)
        }
      } catch (error) {
        safeLog(deps, `error hook=chat.params message=${errorMessage(error)}`)
      }
    },

    async 'experimental.chat.system.transform'(input, output): Promise<void> {
      try {
        if (deps.config.enabled === false) {
          if (deps.config.debug) {
            safeLog(deps, 'disabled=true')
          }
          return
        }

        const sessionID = input.sessionID
        let agent = ''
        const catalogOnly = sessionID === undefined

        if (catalogOnly) {
          safeLog(deps, 'sessionID=undefined catalog_only=true')
        } else {
          const effectiveAgent = getEffectiveAgent(sessionID, deps.agentStash, deps.config)
          agent = effectiveAgent.agent

          if (effectiveAgent.fallback) {
            safeLog(deps, `fallback=true sessionID=${sessionID}`)
          } else if (isPlanAgent(agent, deps.config)) {
            safeLog(deps, `agent=${agent} plan`)
          } else {
            safeLog(deps, `agent=${agent} not_plan skip`)
            return
          }
        }

        const cwd = deps.cwd ?? process.cwd()
        const homeDir = deps.homeDir ?? os.homedir()
        const projectRoot = await Promise.resolve((deps.findProjectRoot ?? findProjectRootImpl)(cwd))
        const rawFiles = await (deps.scanRules ?? scanRulesImpl)(projectRoot, homeDir, {
          maxScanDepth: deps.config.maxScanDepth,
          maxFilesScanned: deps.config.maxFilesScanned,
        })
        const catalog = (deps.buildCatalog ?? buildCatalogImpl)(rawFiles, projectRoot, homeDir)
        const promptText = sessionID === undefined ? '' : deps.promptCache?.get(sessionID) ?? ''
        const selected = catalogOnly
          ? []
          : (deps.selectRules ?? selectRulesImpl)({
              catalog,
              promptText,
              cwd,
              mentionedFiles: extractMentionedFiles(promptText),
              projectRoot,
              stickyRuleIds: stickyMap(deps.stickyStore.getStickyIds(sessionID)),
              config: deps.config,
            }).selected

        const catalogResult = (deps.enforceCatalog ?? enforceCatalogImpl)(catalog, deps.config.catalogByteBudget)
        const catalogLines = catalogResult.lines
        const bodyEnforced = (deps.enforceBodies ?? enforceBodiesImpl)({
          selected,
          perRuleCap: deps.config.perRuleByteCap,
          totalBudget: deps.config.bodyByteBudget,
        })
        const bodySections = bodyEnforced.kept.map(formatBodySection)
        const catalogBytes = byteLength(catalogLines.join('\n'))
        const bodyBytes = byteLength(bodySections.join('\n\n'))
        const payload = composePayload(catalogLines, bodySections, catalogOnly)
        const wrapped = wrapWithSentinel(payload)

        if (containsSentinel(output.system)) {
          const nextSystem = removeSentinelBlocks(output.system)
          output.system.length = 0
          for (const systemEntry of nextSystem) {
            output.system.push(systemEntry)
          }
        }

        output.system.push(wrapped)

        if (!catalogOnly) {
          deps.stickyStore.tickSession(sessionID)
          for (const selection of selected) {
            deps.stickyStore.bumpRule(sessionID, selection.entry.id, deps.config.stickyTurns)
          }
        }

        safeLog(
          deps,
          `CATALOG_INJECTED rules=${bodyEnforced.kept.length} bytes=${byteLength(wrapped)} turn sessionID=${sessionID ?? 'undefined'} agent=${agent} catalog_size=${catalogBytes} body_size=${bodyBytes} selected=[${selected.map((selection) => selection.entry.id).join(',')}]`,
        )
      } catch (error) {
        safeLog(deps, `error hook=experimental.chat.system.transform message=${errorMessage(error)}`)
      }
    },

    async 'tool.execute.before'(input, output): Promise<void> {
      try {
        if (!isFileTool(input.tool)) {
          return
        }

        const filePaths = extractFilePaths(output.args)
        if (filePaths.length === 0) {
          return
        }

        const cwd = deps.cwd ?? process.cwd()
        const projectRoot = await Promise.resolve((deps.findProjectRoot ?? findProjectRootImpl)(cwd))
        const relPaths = filePaths.map((filePath) => relativeToProject(filePath, cwd, projectRoot))
        const uniqueRelPaths = uniqueStrings(relPaths)

        if (input.sessionID !== undefined) {
          for (const relPath of uniqueRelPaths) {
            deps.stickyStore.bumpRule(input.sessionID, stickyPathRuleId(relPath), deps.config.stickyTurns)
          }
        }

        safeLog(deps, `tool=${input.tool} sessionID=${input.sessionID ?? 'undefined'} files=[${uniqueRelPaths.join(',')}]`)
      } catch (error) {
        safeLog(deps, `error hook=tool.execute.before message=${errorMessage(error)}`)
      }
    },
  }
}

function stickyMap(ids: Set<string>): Map<string, number> {
  const map = new Map<string, number>()
  for (const id of ids) {
    map.set(id, 1)
  }
  return map
}

function formatBodySection(item: { entry: RuleEntry; body: string }): string {
  return `### ${item.entry.id} (${item.entry.scope})\n${item.body}`
}

function composePayload(catalogLines: string[], bodySections: string[], catalogOnly: boolean): string {
  const sections = ['## .claude/rules catalog', catalogLines.join('\n')]

  if (!catalogOnly) {
    sections.push('## Selected rule bodies')
    sections.push(bodySections.join('\n\n'))
  }

  return sections.join('\n\n')
}

function isFileTool(tool: string): boolean {
  const normalized = tool.toLowerCase()
  return normalized === 'read' || normalized === 'write' || normalized === 'edit' || normalized === 'multiedit'
}

function toPosixPath(value: string): string {
  return value.split('\\').join('/')
}

function extractPromptText(input: ChatParamsInput): string {
  const chunks: string[] = []

  appendText(input.message, chunks, 0)
  appendText(input.prompt, chunks, 0)
  appendText(input.parts, chunks, 0)
  appendText(input.content, chunks, 0)
  appendText(input.text, chunks, 0)

  return chunks.join('\n').trim()
}

function appendText(value: unknown, chunks: string[], depth: number): void {
  if (depth > 6 || value === null || value === undefined) {
    return
  }

  if (typeof value === 'string') {
    if (value.length > 0) {
      chunks.push(value)
    }
    return
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      appendText(item, chunks, depth + 1)
    }
    return
  }

  if (!isRecord(value)) {
    return
  }

  for (const key of TEXT_KEYS) {
    appendText(value[key], chunks, depth + 1)
  }
}

function extractMentionedFiles(promptText: string): string[] {
  const mentionedFiles: string[] = []
  collectRegexPaths(promptText, AT_MENTION_PATTERN, mentionedFiles)
  collectRegexPaths(promptText, PATH_TOKEN_PATTERN, mentionedFiles)
  return uniqueStrings(mentionedFiles)
}

function collectRegexPaths(promptText: string, pattern: RegExp, paths: string[]): void {
  pattern.lastIndex = 0
  for (const match of promptText.matchAll(pattern)) {
    const candidate = match[1]
    if (candidate !== undefined) {
      const normalized = normalizeMentionedPath(candidate)
      if (normalized !== null) {
        paths.push(normalized)
      }
    }
  }
}

function normalizeMentionedPath(candidate: string): string | null {
  const trimmed = candidate.replace(/[.,;:!?]+$/, '')
  if (trimmed.length === 0 || trimmed.includes('://')) {
    return null
  }

  return toPosixPath(trimmed)
}

function extractFilePaths(args: unknown): string[] {
  const filePaths: string[] = []
  appendFilePaths(args, filePaths, 0)
  return uniqueStrings(filePaths)
}

function appendFilePaths(value: unknown, filePaths: string[], depth: number): void {
  if (depth > 5 || value === null || value === undefined) {
    return
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      appendFilePaths(item, filePaths, depth + 1)
    }
    return
  }

  if (!isRecord(value)) {
    return
  }

  for (const key of FILE_PATH_KEYS) {
    const pathValue = value[key]
    if (typeof pathValue === 'string' && pathValue.length > 0) {
      filePaths.push(pathValue)
    }
  }

  for (const key of FILE_PATH_COLLECTION_KEYS) {
    appendFilePaths(value[key], filePaths, depth + 1)
  }
}

function relativeToProject(filePath: string, cwd: string, projectRoot: string): string {
  const absolutePath = isAbsolutePath(filePath) ? filePath : path.resolve(cwd, filePath)
  const relativePath = path.relative(projectRoot, absolutePath)
  if (relativePath === '' || (!relativePath.startsWith('..') && path.parse(relativePath).root === '')) {
    return toPosixPath(relativePath || '.')
  }

  return toPosixPath(filePath)
}

function isAbsolutePath(value: string): boolean {
  return path.parse(value).root !== ''
}

function stickyPathRuleId(relPath: string): string {
  return `${STICKY_PATH_PREFIX}${relPath}`
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>()
  const unique: string[] = []

  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value)
      unique.push(value)
    }
  }

  return unique
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function byteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8')
}

function safeLog(deps: HookDeps, line: string): void {
  try {
    deps.logger.log(line)
  } catch {
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
