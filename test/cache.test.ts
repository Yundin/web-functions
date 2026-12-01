import { deepStrictEqual, ok } from 'node:assert'
import { describe, it } from 'node:test'

import { PermanentCache, TtlCache } from '../src/cache.ts'

describe('TtlCache', () => {
  it('returns values before expiry and drops them after', (t) => {
    t.mock.timers.enable({ apis: ['Date'] })
    const cache = new TtlCache(60_000)
    cache.set('k', 'v')
    ok(cache.get('k') === 'v')

    t.mock.timers.tick(59_000)
    ok(cache.get('k') === 'v')

    t.mock.timers.tick(2_000) // past expiry
    ok(cache.get('k') === undefined)
  })

  it('ttl <= 0 disables storage', () => {
    const cache = new TtlCache(0)
    cache.set('k', 'v')
    ok(cache.get('k') === undefined)
    ok(cache.size === 0)
  })

  it('prunes expired entries on set', (t) => {
    t.mock.timers.enable({ apis: ['Date'] })
    const cache = new TtlCache(10_000)
    cache.set('a', '1')
    t.mock.timers.tick(20_000)
    cache.set('b', '2')
    ok(cache.size === 1)
    ok(cache.get('a') === undefined)
    ok(cache.get('b') === '2')
  })
})

describe('PermanentCache (geocoding, D5)', () => {
  it('never expires', (t) => {
    t.mock.timers.enable({ apis: ['Date'] })
    const cache = new PermanentCache()
    cache.set('москва', '{"latitude":55}')
    t.mock.timers.tick(365 * 24 * 3600 * 1000)
    deepStrictEqual(cache.get('москва'), '{"latitude":55}')
  })
})
