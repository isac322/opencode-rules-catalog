export interface StickyStore {
  bumpRule(sessionID: string, ruleId: string, turns: number): void
  tickSession(sessionID: string): void
  getStickyIds(sessionID: string): Set<string>
  clearSession(sessionID: string): void
  __debugSize(): number
}

export function createStickyStore(opts?: { maxSessions?: number }): StickyStore {
  return new StickyStoreImpl(opts?.maxSessions ?? 500)
}

class StickyStoreImpl implements StickyStore {
  private readonly sessions = new Map<string, Map<string, number>>()

  constructor(private readonly maxSessions: number) {}

  bumpRule(sessionID: string, ruleId: string, turns: number): void {
    try {
      if (turns <= 0) {
        return
      }

      const existing = this.sessions.get(sessionID)

      if (existing === undefined) {
        this.evictIfNeededForInsert()
        const sessionRules = new Map<string, number>()
        sessionRules.set(ruleId, turns)
        this.sessions.set(sessionID, sessionRules)
        return
      }

      this.sessions.delete(sessionID)
      this.sessions.set(sessionID, existing)
      existing.set(ruleId, turns)
    } catch {
      return
    }
  }

  tickSession(sessionID: string): void {
    try {
      const sessionRules = this.sessions.get(sessionID)
      if (sessionRules === undefined) {
        return
      }

      const updatedRules = new Map<string, number>()

      for (const [ruleId, turnsRemaining] of sessionRules) {
        const nextTurns = turnsRemaining - 1
        if (nextTurns > 0) {
          updatedRules.set(ruleId, nextTurns)
        }
      }

      if (updatedRules.size === 0) {
        this.sessions.delete(sessionID)
        return
      }

      this.sessions.set(sessionID, updatedRules)
    } catch {
      return
    }
  }

  getStickyIds(sessionID: string): Set<string> {
    try {
      const sessionRules = this.sessions.get(sessionID)
      if (sessionRules === undefined) {
        return new Set<string>()
      }

      return new Set(sessionRules.keys())
    } catch {
      return new Set<string>()
    }
  }

  clearSession(sessionID: string): void {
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
      const oldest = this.sessions.keys().next().value as string | undefined
      if (oldest === undefined) {
        return
      }

      this.sessions.delete(oldest)
    }
  }
}
