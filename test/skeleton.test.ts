import { expect, test } from 'bun:test'
import createPlugin from '../index.ts'

test('factory returns callable no-op hooks', async () => {
  const hooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })

  expect(Object.keys(hooks).sort()).toEqual([
    'chat.params',
    'experimental.chat.system.transform',
    'tool.execute.before',
  ])
  expect(typeof hooks['experimental.chat.system.transform']).toBe('function')
  expect(typeof hooks['chat.params']).toBe('function')
  expect(typeof hooks['tool.execute.before']).toBe('function')

  const systemInput = { value: 'system' }
  const chatInput = { value: 'chat' }
  const toolInput = { value: 'tool' }
  const systemOutput = { next: 'system' }
  const chatOutput = { next: 'chat' }
  const toolOutput = { next: 'tool' }

  await expect(hooks['experimental.chat.system.transform']?.(systemInput, systemOutput)).resolves.toBe(systemOutput)
  await expect(hooks['chat.params']?.(chatInput, chatOutput)).resolves.toBe(chatOutput)
  await expect(hooks['tool.execute.before']?.(toolInput, toolOutput)).resolves.toBe(toolOutput)

  expect(systemInput).toEqual({ value: 'system' })
  expect(chatInput).toEqual({ value: 'chat' })
  expect(toolInput).toEqual({ value: 'tool' })
  expect(systemOutput).toEqual({ next: 'system' })
  expect(chatOutput).toEqual({ next: 'chat' })
  expect(toolOutput).toEqual({ next: 'tool' })
})

test('disable flag returns an empty hook object', async () => {
  const previous = process.env.OPENCODE_RULES_CATALOG_DISABLE

  process.env.OPENCODE_RULES_CATALOG_DISABLE = '1'

  try {
    const hooks = await createPlugin({ client: null, app: null, $: null, directory: '/tmp' })
    expect(Object.keys(hooks)).toEqual([])
  } finally {
    if (previous === undefined) {
      delete process.env.OPENCODE_RULES_CATALOG_DISABLE
    } else {
      process.env.OPENCODE_RULES_CATALOG_DISABLE = previous
    }
  }
})
