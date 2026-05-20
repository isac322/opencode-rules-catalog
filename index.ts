import { createAgentStash } from './src/agent-stash.js'
import { loadConfig } from './src/config.js'
import { createHooks } from './src/hooks.js'
import type { Hooks } from './src/hooks.js'
import { createLogger } from './src/logger.js'
import { createStickyStore } from './src/state.js'

type HookWithOutput<Input, Output> = (input: Input, output: Output) => Promise<void> | void
type CompatibleHook<Input, Output> = HookWithOutput<Input, Output> & ((input: unknown, output: unknown) => unknown)
type CompatibleHooks = Hooks & {
  [Key in keyof Hooks]: (input: unknown, output: unknown) => unknown
}

function preserveOutput<Input, Output>(hook: HookWithOutput<Input, Output>): CompatibleHook<Input, Output> {
  const wrapped = async (input: Input, output: Output): Promise<void> => {
    await hook(input, output)
    return output as void
  }

  return wrapped as CompatibleHook<Input, Output>
}

export default async function (_ctx: unknown): Promise<CompatibleHooks | Record<string, never>> {
  try {
    if (process.env.OPENCODE_RULES_CATALOG_DISABLE === '1') {
      return {}
    }

    const config = loadConfig()
    if (!config.enabled) {
      return {}
    }

    const logger = createLogger(config)
    const agentStash = createAgentStash()
    const stickyStore = createStickyStore()
    const promptCache = new Map<string, string>()
    const hooks = createHooks({ config, logger, agentStash, stickyStore, promptCache })
    return {
      'chat.params': preserveOutput(hooks['chat.params']),
      'experimental.chat.system.transform': preserveOutput(hooks['experimental.chat.system.transform']),
      'tool.execute.before': preserveOutput(hooks['tool.execute.before']),
    }
  } catch {
    return {}
  }
}
