import { deepStrictEqual, ok } from 'node:assert'
import { describe, it } from 'node:test'

import {
  decodeWindows1251,
  formatRates,
  parseXmlRates
} from '../src/functions/currency.ts'
import { parseEnvironment } from '../src/config.ts'
import { buildRegistry } from '../src/registry.ts'
import type { Config } from '../src/config.ts'

const encoder = new TextEncoder()

/** Encodes a string as REAL windows-1251 bytes (TextEncoder only does utf-8). */
function encodeCp1251 (text: string): Uint8Array {
  const bytes: number[] = []
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x80) bytes.push(code)
    else if (code >= 0x0410 && code <= 0x044F) bytes.push(0xC0 + (code - 0x0410))
    else if (code === 0x0401) bytes.push(0xA8) // Ё
    else if (code === 0x0451) bytes.push(0xB8) // ё
    else bytes.push(0x3F) // ?
  }
  return Uint8Array.from(bytes)
}

const PRIMARY_FIXTURE = {
  Date: '2026-12-01T11:30:00+03:00',
  Valute: {
    USD: { Nominal: 1, Value: 78.4526, Previous: 78.1001 },
    EUR: { Nominal: 1, Value: 91.2043, Previous: 91.5512 },
    TRY: { Nominal: 10, Value: 190.5512, Previous: 191.1 }
  }
}

// official CBR XML: windows-1251, decimal comma, Nominal=10 for TRY
const XML_FIXTURE = `<ValCurs Date="01.12.2026" name="Official exchange rate">
<Valute ID="R01235">
  <NumCode>840</NumCode>
  <CharCode>USD</CharCode>
  <Nominal>1</Nominal>
  <Name>Доллар США</Name>
  <Value>78,4526</Value>
</Valute>
<Valute ID="R01239">
  <NumCode>978</NumCode>
  <CharCode>EUR</CharCode>
  <Nominal>1</Nominal>
  <Name>Евро</Name>
  <Value>91,2043</Value>
</Valute>
<Valute ID="R01700">
  <NumCode>949</NumCode>
  <CharCode>TRY</CharCode>
  <Nominal>10</Nominal>
  <Name>Турецкая лира</Name>
  <Value>190,5512</Value>
</Valute>
</ValCurs>`

const feeds = { feeds: [{ name: 'новости', url: 'https://example.com/rss', aliases: [] }], news: { limit: 5 } }
function makeConfig (): Config {
  return { env: parseEnvironment({ WEATHER_DEFAULT_CITY: 'Ереван' }), file: feeds }
}

function withFetchMock (mock: (url: string) => Promise<Response>, run: () => Promise<void>): Promise<void> {
  const original = globalThis.fetch
  globalThis.fetch = ((input: unknown) => mock(String(input))) as typeof fetch
  return run().finally(() => {
    globalThis.fetch = original
  })
}

function ratesDefinition () {
  const registry = buildRegistry(makeConfig())
  const definition = registry.definitions.find(def => def.name === 'get_currency_rates')
  ok(definition !== undefined)
  return definition
}

describe('currency: primary JSON (cbr-xml-daily)', () => {
  it('renders Russian decimal comma with yesterday comparison', async () => {
    await withFetchMock(async url => {
      ok(url.startsWith('https://www.cbr-xml-daily.ru/daily_json.js')) // D1: always www
      return Response.json(PRIMARY_FIXTURE)
    }, async () => {
      const answer = await ratesDefinition().handler({ config: makeConfig() }, { codes: ['USD', 'EUR', 'TRY'] })
      ok(answer.includes('Доллар: 78,45 ₽ (вчера 78,10, вырос).'))
      ok(answer.includes('Евро: 91,20 ₽ (вчера 91,55, упал).'))
      ok(answer.includes('Турецкая лира: 19,06 ₽ (вчера 19,11, упал).')) // Nominal=10
    })
  })
})

describe('currency: fallback XML (windows-1251, decimal comma)', () => {
  it('decodes cp1251 bytes to proper Cyrillic', () => {
    ok(decodeWindows1251(encodeCp1251('Доллар США')) === 'Доллар США')
    ok(decodeWindows1251(encodeCp1251('Ёё A1')) === 'Ёё A1')
  })

  it('parses comma decimals and Nominal into per-unit rates', () => {
    deepStrictEqual(
      parseXmlRates(decodeWindows1251(encodeCp1251(XML_FIXTURE))),
      [
        { code: 'USD', rate: 78.4526 },
        { code: 'EUR', rate: 91.2043 },
        { code: 'TRY', rate: 19.05512 }
      ]
    )
  })

  it('fallback answers have no "yesterday" comparison', async () => {
    await withFetchMock(async url => {
      if (url.includes('cbr-xml-daily.ru')) throw new Error('primary down')
      return new Response(encodeCp1251(XML_FIXTURE), { status: 200 })
    }, async () => {
      const answer = await ratesDefinition().handler({ config: makeConfig() }, { codes: ['USD'] })
      ok(answer === 'Доллар: 78,45 ₽.')
    })
  })

  it('missing codes are marked', async () => {
    await withFetchMock(async url => {
      if (url.includes('cbr-xml-daily.ru')) throw new Error('primary down')
      return new Response(encodeCp1251(XML_FIXTURE), { status: 200 })
    }, async () => {
      const answer = await ratesDefinition().handler({ config: makeConfig() }, { codes: ['USD', 'GBP'] })
      ok(answer.includes('Доллар: 78,45 ₽.'))
      ok(answer.includes('По GBP данных нет'))
    })
  })

  it('both sources down => R3 text, not an exception', async () => {
    await withFetchMock(async () => {
      throw new Error('everything down')
    }, async () => {
      const answer = await ratesDefinition().handler({ config: makeConfig() }, { codes: ['USD'] })
      ok(answer.includes('Не смогла узнать курсы валют'))
    })
  })
})
