import { expect, test } from 'bun:test'
import { SENTINEL_BEGIN, SENTINEL_END } from '../src/types.ts'
import { containsSentinel, removeSentinelBlocks, wrapWithSentinel } from '../src/sentinel.ts'

test('wrapWithSentinel wraps payload with the shared markers', () => {
  expect(wrapWithSentinel('payload')).toBe(`${SENTINEL_BEGIN}\npayload\n${SENTINEL_END}`)
})

test('containsSentinel detects the begin marker only', () => {
  expect(containsSentinel(['plain', wrapWithSentinel('payload')])).toBe(true)
  expect(containsSentinel(['plain', 'still plain'])).toBe(false)
})

test('removeSentinelBlocks removes single, consecutive, and malformed blocks', () => {
  const system = [
    'keep-1',
    wrapWithSentinel('payload-1'),
    wrapWithSentinel('payload-2'),
    'keep-2',
    SENTINEL_BEGIN,
    'dangling payload',
    'keep-3',
  ]

  expect(removeSentinelBlocks(system)).toEqual(['keep-1', 'keep-2'])
  expect(system).toEqual([
    'keep-1',
    wrapWithSentinel('payload-1'),
    wrapWithSentinel('payload-2'),
    'keep-2',
    SENTINEL_BEGIN,
    'dangling payload',
    'keep-3',
  ])
})
