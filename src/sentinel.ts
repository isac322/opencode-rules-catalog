import { SENTINEL_BEGIN, SENTINEL_END } from './types.js'

export function wrapWithSentinel(payload: string): string {
  return `${SENTINEL_BEGIN}\n${payload}\n${SENTINEL_END}`
}

export function containsSentinel(system: string[]): boolean {
  return system.some((entry) => entry.includes(SENTINEL_BEGIN))
}

export function removeSentinelBlocks(system: string[]): string[] {
  const filtered: string[] = []
  let inSentinelBlock = false

  for (const entry of system) {
    if (inSentinelBlock) {
      if (entry.includes(SENTINEL_END)) {
        inSentinelBlock = false
      }

      continue
    }

    if (entry.includes(SENTINEL_BEGIN)) {
      inSentinelBlock = !entry.includes(SENTINEL_END)
      continue
    }

    filtered.push(entry)
  }

  return filtered
}
