import type { Config } from './types.ts'

export interface AgentStash {
  set(sessionID: string, agent: string): void
  get(sessionID: string): string | undefined
  clear(sessionID: string): void
  __debugSize(): number
}

export function createAgentStash(opts?: { maxSessions?: number }): AgentStash {
  return new AgentStashImpl(opts?.maxSessions ?? 500)
}

export function isPlanAgent(agentName: string, config: Pick<Config, 'planAgents'>): boolean {
  try {
    if (typeof agentName !== 'string') {
      return false
    }

    const planAgents = (config as { planAgents?: unknown }).planAgents
    return Array.isArray(planAgents) && planAgents.includes(agentName)
  } catch {
    return false
  }
}

export function getEffectiveAgent(
  sessionID: string | undefined,
  stash: AgentStash,
  config: Pick<Config, 'planAgents'>,
): { agent: string; fallback: boolean } {
  try {
    if (sessionID === undefined) {
      return { agent: '', fallback: false }
    }

    const stashedAgent = stash.get(sessionID)
    if (stashedAgent === undefined) {
      return { agent: getFallbackAgent(config), fallback: true }
    }

    return { agent: stashedAgent, fallback: false }
  } catch {
    if (sessionID === undefined) {
      return { agent: '', fallback: false }
    }

    return { agent: getFallbackAgent(config), fallback: true }
  }
}

class AgentStashImpl implements AgentStash {
  private readonly sessions = new Map<string, string>()

  constructor(private readonly maxSessions: number) {}

  set(sessionID: string, agent: string): void {
    try {
      if (this.sessions.has(sessionID)) {
        this.sessions.delete(sessionID)
        this.sessions.set(sessionID, agent)
        return
      }

      this.evictIfNeededForInsert()
      this.sessions.set(sessionID, agent)
    } catch {
      return
    }
  }

  get(sessionID: string): string | undefined {
    try {
      return this.sessions.get(sessionID)
    } catch {
      return undefined
    }
  }

  clear(sessionID: string): void {
    try {
      this.sessions.delete(sessionID)
    } catch {
      return
    }
  }

  __debugSize(): number {
    try {
      return this.sessions.size
    } catch {
      return 0
    }
  }

  private evictIfNeededForInsert(): void {
    if (this.maxSessions <= 0) {
      return
    }

    while (this.sessions.size >= this.maxSessions) {
      const oldestSession = this.sessions.keys().next().value as string | undefined
      if (oldestSession === undefined) {
        return
      }

      this.sessions.delete(oldestSession)
    }
  }
}

function getFallbackAgent(config: Pick<Config, 'planAgents'>): string {
  try {
    const planAgents = (config as { planAgents?: unknown }).planAgents

    if (Array.isArray(planAgents) && typeof planAgents[0] === 'string' && planAgents[0].length > 0) {
      return planAgents[0]
    }

    return 'Sisyphus'
  } catch {
    return 'Sisyphus'
  }
}
