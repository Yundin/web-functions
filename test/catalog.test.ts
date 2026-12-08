import { deepStrictEqual, doesNotThrow, notStrictEqual, ok, throws } from 'node:assert'
import { describe, it } from 'node:test'

import { parseConfigFile, parseEnvironment } from '../src/config.ts'
import { buildRegistry, resolveSearchEngine } from '../src/registry.ts'
import type { Config } from '../src/config.ts'

const feeds = parseConfigFile({
  feeds: [{ name: 'новости', url: 'https://example.com/rss', aliases: [] }],
  news: { limit: 5 }
})

function makeConfig (envOverrides: Record<string, string | undefined>): Config {
  return {
    env: parseEnvironment({ WEATHER_DEFAULT_CITY: 'Ереван', ...envOverrides }),
    file: feeds
  }
}

describe('config validation (D5)', () => {
  it('empty WEATHER_DEFAULT_CITY is rejected', () => {
    throws(() => parseEnvironment({ WEATHER_DEFAULT_CITY: '' }), /Too small/i)
  })
  it('missing WEATHER_DEFAULT_CITY is rejected', () => {
    throws(() => parseEnvironment({}))
  })
  it('whitespace-only WEATHER_DEFAULT_CITY is rejected', () => {
    throws(() => parseEnvironment({ WEATHER_DEFAULT_CITY: '   ' }))
  })
  it('a normal city parses', () => {
    ok(parseEnvironment({ WEATHER_DEFAULT_CITY: 'Ереван' }).WEATHER_DEFAULT_CITY === 'Ереван')
  })
  it('WEB_SEARCH_ENGINE accepts only known engines', () => {
    throws(() => parseEnvironment({ WEATHER_DEFAULT_CITY: 'X', WEB_SEARCH_ENGINE: 'ddg' }))
    ok(parseEnvironment({ WEATHER_DEFAULT_CITY: 'X', WEB_SEARCH_ENGINE: 'brave' }).WEB_SEARCH_ENGINE === 'brave')
  })
})

describe('dynamic catalog (D2/D3): web_search only when the engine is configured', () => {
  it('no engine => no web_search', () => {
    const registry = buildRegistry(makeConfig({}))
    ok(!('web_search' in registry.catalog))
    ok(registry.searchEngine === undefined)
    deepStrictEqual(
      Object.keys(registry.catalog).sort(),
      ['get_currency_rates', 'get_news', 'get_weather', 'get_wikipedia']
    )
  })
  it('empty feeds => no get_news (feeds are optional since 08.12.2026)', () => {
    const emptyFeedsConfig: Config = {
      env: parseEnvironment({ WEATHER_DEFAULT_CITY: 'Ереван' }),
      file: { feeds: [], news: { limit: 5 } }
    }
    const registry = buildRegistry(emptyFeedsConfig)
    ok(!('get_news' in registry.catalog))
    deepStrictEqual(
      Object.keys(registry.catalog).sort(),
      ['get_currency_rates', 'get_weather', 'get_wikipedia']
    )
  })
  it('engine chosen but no key => no web_search', () => {
    ok(resolveSearchEngine(makeConfig({ WEB_SEARCH_ENGINE: 'brave' })) === undefined)
    ok(resolveSearchEngine(makeConfig({ WEB_SEARCH_ENGINE: 'openrouter', OPENAI_API_KEY: 'k' })) === undefined)
  })
  it('brave engine with key => web_search present', () => {
    const registry = buildRegistry(makeConfig({ WEB_SEARCH_ENGINE: 'brave', BRAVE_API_KEY: 'test-key' }))
    ok('web_search' in registry.catalog)
    ok(registry.searchEngine === 'brave')
  })
  it('openrouter engine with base/key/model => web_search present', () => {
    const env = {
      WEB_SEARCH_ENGINE: 'openrouter',
      OPENAI_BASE_URL: 'https://openrouter.ai/api/v1',
      OPENAI_API_KEY: 'test-key',
      WEB_SEARCH_MODEL: 'test-model'
    }
    const registry = buildRegistry(makeConfig(env))
    ok('web_search' in registry.catalog)
    ok(registry.searchEngine === 'openrouter')
  })
  it('openrouter model falls back to OPENAI_MODEL', () => {
    const config = makeConfig({
      WEB_SEARCH_ENGINE: 'openrouter',
      OPENAI_BASE_URL: 'https://openrouter.ai/api/v1',
      OPENAI_API_KEY: 'test-key',
      OPENAI_MODEL: 'fallback-model'
    })
    ok(resolveSearchEngine(config) === 'openrouter')
  })
})

describe('catalog shape (processor contract)', () => {
  it('every entry has arguments/description/hasResponse=true', () => {
    const registry = buildRegistry(makeConfig({}))
    for (const [name, entry] of Object.entries(registry.catalog)) {
      notStrictEqual(entry.arguments, undefined, name)
      ok(typeof entry.description === 'string' && entry.description.length > 10, name)
      ok(entry.hasResponse === true, name)
    }
  })
  it('descriptions carry examples and are in Russian', () => {
    const registry = buildRegistry(makeConfig({}))
    const weatherEntry = registry.catalog['get_weather']
    ok(weatherEntry !== undefined)
    ok(weatherEntry.description.includes('Тбилиси'))
    doesNotThrow(() => parseConfigFile(feeds))
  })
})
