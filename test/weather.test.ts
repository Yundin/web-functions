import { ok } from 'node:assert'
import { describe, it } from 'node:test'

import { parseEnvironment } from '../src/config.ts'
import { buildRegistry, dispatchFunction } from '../src/registry.ts'
import type { Config } from '../src/config.ts'

const feeds = { feeds: [{ name: 'новости', url: 'https://example.com/rss', aliases: [] }], news: { limit: 5 } }

function makeConfig (envOverrides: Record<string, string | undefined> = {}): Config {
  return { env: parseEnvironment({ WEATHER_DEFAULT_CITY: 'Ереван', ...envOverrides }), file: feeds }
}

/** Open-meteo forecast fixture: wind already in m/s because of wind_speed_unit=ms */
const FORECAST_FIXTURE = {
  current: {
    temperature_2m: 12.4,
    apparent_temperature: 10.1,
    weather_code: 2,
    wind_speed_10m: 1.81,
    relative_humidity_2m: 61.5
  },
  daily: {
    time: ['2026-12-01', '2026-12-02'],
    temperature_2m_max: [15.2, 14.8],
    temperature_2m_min: [9.3, 8.1],
    weather_code: [3, 61],
    precipitation_probability_max: [10, 60]
  }
}

describe('get_weather with a mocked open-meteo', () => {
  it('answers in Russian, wind in m/s, today summary for days=1', async () => {
    const registry = buildRegistry(makeConfig())
    const definition = registry.definitions.find(def => def.name === 'get_weather')
    ok(definition !== undefined)

    const requestedUrls: string[] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input)
      requestedUrls.push(url)
      if (url.startsWith('https://geocoding-api.open-meteo.com/')) {
        ok(url.includes(encodeURIComponent('Ереван'))) // cyrillic urlencode (D1)
        return Response.json({ results: [{ latitude: 40.18, longitude: 44.5, name: 'Ереван', country: 'Армения', timezone: 'Asia/Yerevan' }] })
      }
      ok(url.includes('wind_speed_unit=ms')) // D1: m/s, not km/h
      return Response.json(FORECAST_FIXTURE)
    }) as typeof fetch
    try {
      const answer = await definition.handler({ config: makeConfig() }, {})
      ok(answer.startsWith('Ереван: Сейчас +12°, ощущается как +10°, переменная облачность, ветер 1,8 м/с, влажность 62%.'))
      ok(answer.includes('Сегодня: +9°…+15°, облачно')) // days=1: only today, no 20% probability line
      ok(!answer.includes('Завтра'))
    } finally {
      globalThis.fetch = original
    }
  })

  it('days=2 includes tomorrow with precipitation probability', async () => {
    const registry = buildRegistry(makeConfig())
    const definition = registry.definitions.find(def => def.name === 'get_weather')
    ok(definition !== undefined)
    const original = globalThis.fetch
    globalThis.fetch = (async () => Response.json(FORECAST_FIXTURE)) as typeof fetch
    try {
      const answer = await definition.handler({ config: makeConfig() }, { days: 2 })
      ok(answer.includes('Завтра: +8°…+15°, небольшой дождь (вероятность осадков 60%)'))
    } finally {
      globalThis.fetch = original
    }
  })

  it('unknown city => R3 text via dispatch', async () => {
    const registry = buildRegistry(makeConfig())
    const original = globalThis.fetch
    globalThis.fetch = (async () => Response.json({ results: [] })) as typeof fetch
    try {
      const result = dispatchFunction(registry, 'get_weather', { city: 'Хрензнаетгде' })
      ok(result instanceof Promise)
      const { ok: okFlag, response } = await result
      ok(okFlag === true)
      ok(response.includes('Не смогла найти такой город'))
    } finally {
      globalThis.fetch = original
    }
  })
})
