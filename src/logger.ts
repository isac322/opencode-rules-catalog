import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import type { Config } from './types.ts'

export interface Logger {
  log(line: string): void
}

const MAX_LOG_BYTES = 10 * 1024 * 1024
const TRUNCATED_LOG_BYTES = 1 * 1024 * 1024

function capLogFile(logPath: string): void {
  let size: number

  try {
    size = statSync(logPath).size
  } catch {
    return
  }

  if (size <= MAX_LOG_BYTES) {
    return
  }

  const tail = readFileSync(logPath).subarray(Math.max(0, size - TRUNCATED_LOG_BYTES))
  writeFileSync(logPath, tail)
}

export function createLogger(config: Config): Logger {
  if (!config.debug) {
    return {
      log() {},
    }
  }

  return {
    log(line: string): void {
      const entry = `[${process.pid}] ${line}\n`

      try {
        capLogFile(config.logPath)
      } catch {
      }

      try {
        appendFileSync(config.logPath, entry)
      } catch {
      }

      try {
        capLogFile(config.logPath)
      } catch {
      }
    },
  }
}
