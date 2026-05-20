import { expect, test } from 'bun:test'
import { createStickyStore } from '../src/state.js'

test('bump adds rule ids to the sticky set', () => {
  const store = createStickyStore()

  store.bumpRule('ses1', 'rule-a', 3)

  expect(store.getStickyIds('ses1')).toEqual(new Set(['rule-a']))
})

test('tick decrements turns and removes expired rules', () => {
  const store = createStickyStore()

  store.bumpRule('ses1', 'rule-a', 2)
  store.tickSession('ses1')

  expect(store.getStickyIds('ses1')).toEqual(new Set(['rule-a']))

  store.tickSession('ses1')

  expect(store.getStickyIds('ses1')).toEqual(new Set())
  expect(store.__debugSize()).toBe(0)
})

test('tick on a missing session is a no-op', () => {
  const store = createStickyStore()

  expect(() => store.tickSession('missing')).not.toThrow()
  expect(store.__debugSize()).toBe(0)
})

test('clearSession removes the full session state', () => {
  const store = createStickyStore()

  store.bumpRule('ses1', 'rule-a', 3)
  store.bumpRule('ses1', 'rule-b', 2)
  store.clearSession('ses1')

  expect(store.getStickyIds('ses1')).toEqual(new Set())
  expect(store.__debugSize()).toBe(0)
})

test('multiple rules tick independently', () => {
  const store = createStickyStore()

  store.bumpRule('ses1', 'rule-a', 1)
  store.bumpRule('ses1', 'rule-b', 2)

  store.tickSession('ses1')
  expect(store.getStickyIds('ses1')).toEqual(new Set(['rule-b']))

  store.tickSession('ses1')
  expect(store.getStickyIds('ses1')).toEqual(new Set())
})

test('bump with non-positive turns is a no-op', () => {
  const store = createStickyStore()

  store.bumpRule('ses1', 'rule-a', 0)
  store.bumpRule('ses2', 'rule-b', -1)

  expect(store.__debugSize()).toBe(0)
  expect(store.getStickyIds('ses1')).toEqual(new Set())
  expect(store.getStickyIds('ses2')).toEqual(new Set())
})

test('LRU eviction removes the oldest session first', () => {
  const store = createStickyStore({ maxSessions: 3 })

  store.bumpRule('ses1', 'rule-a', 1)
  store.bumpRule('ses2', 'rule-a', 1)
  store.bumpRule('ses3', 'rule-a', 1)
  store.bumpRule('ses4', 'rule-a', 1)

  expect(store.getStickyIds('ses1')).toEqual(new Set())
  expect(store.getStickyIds('ses2')).toEqual(new Set(['rule-a']))
  expect(store.getStickyIds('ses3')).toEqual(new Set(['rule-a']))
  expect(store.getStickyIds('ses4')).toEqual(new Set(['rule-a']))
  expect(store.__debugSize()).toBe(3)
})

test('touching a session moves it to the most recent position', () => {
  const store = createStickyStore({ maxSessions: 3 })

  store.bumpRule('ses1', 'rule-a', 1)
  store.bumpRule('ses2', 'rule-a', 1)
  store.bumpRule('ses3', 'rule-a', 1)
  store.bumpRule('ses1', 'rule-b', 2)
  store.bumpRule('ses4', 'rule-a', 1)

  expect(store.getStickyIds('ses1')).toEqual(new Set(['rule-a', 'rule-b']))
  expect(store.getStickyIds('ses2')).toEqual(new Set())
  expect(store.getStickyIds('ses3')).toEqual(new Set(['rule-a']))
  expect(store.getStickyIds('ses4')).toEqual(new Set(['rule-a']))
})

test('missing sessions return an empty sticky set', () => {
  const store = createStickyStore()

  expect(store.getStickyIds('missing')).toEqual(new Set())
})

test('bumping the same rule overwrites the remaining turns', () => {
  const store = createStickyStore()

  store.bumpRule('ses1', 'rule-a', 3)
  store.tickSession('ses1')
  store.bumpRule('ses1', 'rule-a', 5)

  for (let index = 0; index < 4; index += 1) {
    store.tickSession('ses1')
  }

  expect(store.getStickyIds('ses1')).toEqual(new Set(['rule-a']))

  store.tickSession('ses1')

  expect(store.getStickyIds('ses1')).toEqual(new Set())
})
