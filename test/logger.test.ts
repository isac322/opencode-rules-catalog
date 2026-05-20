import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLogger } from '../src/logger.ts'
import type { Config } from '../src/types.ts'

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    enabled: true,
    catalogByteBudget: 1,
    bodyByteBudget: 1,
    perRuleByteCap: 1,
    maxSelectedRules: 1,
    stickyTurns: 1,
    maxFilesScanned: 1,
    maxScanDepth: 1,
    planAgents: [],
    debug: false,
    logPath: '/tmp/opencode-rules-catalog-test.log',
    ...overrides,
  }
}

test('debug false is a no-op and does not create the file', () => {
  const logPath = '/tmp/clog-test.log'

  rmSync(logPath, { force: true })

  const logger = createLogger(makeConfig({ debug: false, logPath }))
  logger.log('ignored line')

  expect(existsSync(logPath)).toBe(false)
})

test('debug true appends pid-prefixed lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'logger-append-'))
  const logPath = join(dir, 'app.log')

  try {
    const logger = createLogger(makeConfig({ debug: true, logPath }))

    logger.log('first line')
    logger.log('second line')

    const contents = readFileSync(logPath, 'utf8')
    const lines = contents.trimEnd().split('\n')

    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe(`[${process.pid}] first line`)
    expect(lines[1]).toBe(`[${process.pid}] second line`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('oversized logs are truncated to the tail before appending', () => {
  const dir = mkdtempSync(join(tmpdir(), 'logger-cap-'))
  const logPath = join(dir, 'app.log')

  try {
    const prefix = 'start-marker\n'
    const padding = 'x'.repeat(10 * 1024 * 1024 + 128 - prefix.length - 'end-marker\n'.length)
    writeFileSync(logPath, `${prefix}${padding}end-marker\n`)

    const logger = createLogger(makeConfig({ debug: true, logPath }))
    logger.log('after-cap')

    const contents = readFileSync(logPath, 'utf8')

    expect(contents.includes('start-marker')).toBe(false)
    expect(contents.includes('end-marker')).toBe(true)
    expect(contents.endsWith(`[${process.pid}] after-cap\n`)).toBe(true)
    expect(Buffer.byteLength(contents)).toBeLessThanOrEqual(1 * 1024 * 1024 + 128)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('unwritable or invalid paths do not throw', () => {
  const logger = createLogger(makeConfig({ debug: true, logPath: '/tmp/no-such-dir/logger.log' }))

  expect(() => logger.log('still safe')).not.toThrow()
})
