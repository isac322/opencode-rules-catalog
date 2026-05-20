import { describe, expect, test } from 'bun:test'
import createPlugin from '../index.js'

const HOOK_KEYS = ['chat.params', 'experimental.chat.system.transform', 'tool.execute.before'] as const

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name]
    return
  }

  process.env[name] = value
}

describe('entry factory', () => {
  test('returns exactly the flat hook map when enabled', async () => {
    const previousDisable = process.env.OPENCODE_RULES_CATALOG_DISABLE
    const previousEnabled = process.env.OPENCODE_RULES_CATALOG_ENABLED

    delete process.env.OPENCODE_RULES_CATALOG_DISABLE
    process.env.OPENCODE_RULES_CATALOG_ENABLED = 'true'

    try {
      const hooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })

      expect(Object.keys(hooks).sort()).toEqual([...HOOK_KEYS].sort())
      for (const key of HOOK_KEYS) {
        expect(typeof hooks[key]).toBe('function')
      }
    } finally {
      restoreEnv('OPENCODE_RULES_CATALOG_DISABLE', previousDisable)
      restoreEnv('OPENCODE_RULES_CATALOG_ENABLED', previousEnabled)
    }
  })

  test('disable flag returns an empty hook object', async () => {
    const previousDisable = process.env.OPENCODE_RULES_CATALOG_DISABLE

    process.env.OPENCODE_RULES_CATALOG_DISABLE = '1'

    try {
      const hooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })

      expect(Object.keys(hooks).length).toBe(0)
    } finally {
      restoreEnv('OPENCODE_RULES_CATALOG_DISABLE', previousDisable)
    }
  })

  test('disabled config returns an empty hook object', async () => {
    const previousDisable = process.env.OPENCODE_RULES_CATALOG_DISABLE
    const previousEnabled = process.env.OPENCODE_RULES_CATALOG_ENABLED

    delete process.env.OPENCODE_RULES_CATALOG_DISABLE
    process.env.OPENCODE_RULES_CATALOG_ENABLED = 'false'

    try {
      const hooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })

      expect(Object.keys(hooks).length).toBe(0)
    } finally {
      restoreEnv('OPENCODE_RULES_CATALOG_DISABLE', previousDisable)
      restoreEnv('OPENCODE_RULES_CATALOG_ENABLED', previousEnabled)
    }
  })
})
