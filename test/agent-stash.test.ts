import { expect, test } from 'bun:test'
import { createAgentStash, getEffectiveAgent, isPlanAgent } from '../src/agent-stash.ts'

const config = {
  planAgents: ['Sisyphus', 'Hephaestus', 'Prometheus', 'Metis', 'Momus', 'Sisyphus-Junior'],
}

test('set then get returns the agent', () => {
  const stash = createAgentStash()

  stash.set('ses1', 'Sisyphus')

  expect(stash.get('ses1')).toBe('Sisyphus')
})

test('clear then get returns undefined', () => {
  const stash = createAgentStash()

  stash.set('ses1', 'Sisyphus')
  stash.clear('ses1')

  expect(stash.get('ses1')).toBe(undefined)
})

test('isPlanAgent matches exact plan agents only', () => {
  expect(isPlanAgent('Sisyphus', config)).toBe(true)
  expect(isPlanAgent('explore', config)).toBe(false)
  expect(isPlanAgent('', config)).toBe(false)
  expect(isPlanAgent('UNKNOWN_AGENT', config)).toBe(false)
  expect(isPlanAgent('Sisyphus', { planAgents: [] })).toBe(false)
})

test('getEffectiveAgent returns catalog-only when sessionID is undefined', () => {
  const stash = createAgentStash()

  expect(getEffectiveAgent(undefined, stash, config)).toEqual({ agent: '', fallback: false })
})

test('getEffectiveAgent falls back to the first plan agent when stash is empty', () => {
  const stash = createAgentStash()

  expect(getEffectiveAgent('ses1', stash, config)).toEqual({ agent: 'Sisyphus', fallback: true })
})

test('getEffectiveAgent returns a stashed plan agent without fallback', () => {
  const stash = createAgentStash()

  stash.set('ses1', 'Sisyphus')

  expect(getEffectiveAgent('ses1', stash, config)).toEqual({ agent: 'Sisyphus', fallback: false })
})

test('getEffectiveAgent returns a stashed non-plan agent without fallback', () => {
  const stash = createAgentStash()

  stash.set('ses2', 'explore')

  expect(getEffectiveAgent('ses2', stash, config)).toEqual({ agent: 'explore', fallback: false })
  expect(isPlanAgent('explore', config)).toBe(false)
})

test('LRU eviction removes the oldest session first', () => {
  const stash = createAgentStash({ maxSessions: 2 })

  stash.set('ses1', 'A')
  stash.set('ses2', 'B')
  stash.set('ses3', 'C')

  expect(stash.get('ses1')).toBe(undefined)
  expect(stash.get('ses2')).toBe('B')
  expect(stash.get('ses3')).toBe('C')
  expect(stash.__debugSize()).toBe(2)
})

test('touching an existing session keeps it most recent', () => {
  const stash = createAgentStash({ maxSessions: 2 })

  stash.set('ses1', 'A')
  stash.set('ses2', 'B')
  stash.set('ses1', 'A2')
  stash.set('ses3', 'C')

  expect(stash.get('ses1')).toBe('A2')
  expect(stash.get('ses2')).toBe(undefined)
  expect(stash.get('ses3')).toBe('C')
})

test('setting the same session overwrites the stored agent and keeps one entry', () => {
  const stash = createAgentStash()

  stash.set('ses1', 'A')
  stash.set('ses1', 'B')

  expect(stash.get('ses1')).toBe('B')
  expect(stash.__debugSize()).toBe(1)
})

test('get on a missing session returns undefined', () => {
  const stash = createAgentStash()

  expect(stash.get('missing')).toBe(undefined)
})

test('getEffectiveAgent falls back to Sisyphus when planAgents is empty', () => {
  const stash = createAgentStash()

  expect(getEffectiveAgent('ses1', stash, { planAgents: [] })).toEqual({ agent: 'Sisyphus', fallback: true })
})
