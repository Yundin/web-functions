import { ok } from 'node:assert'
import { describe, it } from 'node:test'

import { parseEnvironment } from '../src/config.ts'
import { buildRegistry, dispatchFunction } from '../src/registry.ts'
import { TimeoutError } from '../src/util.ts'
import type { Config } from '../src/config.ts'

const feeds = { feeds: [{ name: 'новости', url: 'https://example.com/rss', aliases: [] }], news: { limit: 5 } }

function makeConfig (envOverrides: Record<string, string | undefined> = {}): Config {
  return { env: parseEnvironment({ WEATHER_DEFAULT_CITY: 'Ереван', ...envOverrides }), file: feeds }
}

describe('R3: dispatch never throws, always {ok:true, response:string}', () => {
  it('timeout of an external API => human-readable text, not an exception', async () => {
    const registry = buildRegistry(makeConfig())
    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      throw new TimeoutError('https://api.open-meteo.com/v1/forecast', 8000)
    }) as typeof fetch
    try {
      const result = await dispatchFunction(registry, 'get_weather', { city: 'Ереван' })
      ok(result.ok === true)
      ok(result.response.includes('Сервис данных не отвечает'))
      ok(typeof result.response === 'string' && result.response.length > 0)
    } finally {
      globalThis.fetch = original
    }
  })

  it('HTTP 500 from an external API => human-readable text', async () => {
    const registry = buildRegistry(makeConfig())
    const { HttpStatusError } = await import('../src/util.ts')
    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      throw new HttpStatusError('https://ru.wikipedia.org/api/rest_v1/page/summary/x', 500)
    }) as typeof fetch
    try {
      const result = await dispatchFunction(registry, 'get_wikipedia', { query: 'Тбилиси' })
      ok(result.ok === true)
      ok(result.response.includes('Источник данных сейчас недоступен'))
    } finally {
      globalThis.fetch = original
    }
  })

  it('unexpected throw => generic Russian text', async () => {
    const registry = buildRegistry(makeConfig())
    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      throw new RangeError('something weird')
    }) as typeof fetch
    try {
      const result = await dispatchFunction(registry, 'get_currency_rates', { codes: ['USD'] })
      ok(result.ok === true)
      ok(result.response.includes('Не смогла узнать'))
    } finally {
      globalThis.fetch = original
    }
  })

  it('bad arguments from the LLM => human-readable text (not 5xx)', async () => {
    const registry = buildRegistry(makeConfig())
    const result = await dispatchFunction(registry, 'get_wikipedia', {}) // query required
    ok(result.ok === true)
    ok(result.response.includes('Не поняла параметры'))
  })

  it('unknown function => not ok (processor never calls those)', async () => {
    const registry = buildRegistry(makeConfig())
    const result = await dispatchFunction(registry, 'set_light_state', {})
    ok(result.ok === false)
  })
})
