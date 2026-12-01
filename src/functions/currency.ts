import { z } from 'zod'

import { fetchBuffer, fetchJson, type FetchLike, trimSentences } from '../util.ts'

const TIMEOUT_MS = 8000

const argumentsType = z.object({
  codes: z.array(z.string().trim().toUpperCase()).optional()
}).strict()

const DEFAULT_CODES = ['USD', 'EUR']

export const CURRENCY_NAMES: Record<string, string> = {
  USD: 'Доллар',
  EUR: 'Евро',
  GBP: 'Фунт стерлингов',
  CNY: 'Юань',
  JPY: 'Иена',
  CHF: 'Франк',
  TRY: 'Турецкая лира',
  KZT: 'Тенге',
  UAH: 'Гривна',
  PLN: 'Злотый',
  AMD: 'Армянский драм',
  AZN: 'Азербайджанский манат',
  GEL: 'Грузинская лари',
  BYN: 'Белорусский рубль',
  RSD: 'Сербский динар'
}

const PRIMARY_URL = 'https://www.cbr-xml-daily.ru/daily_json.js' // D1: bare domain gives 301 — always www
const FALLBACK_URL = 'https://www.cbr.ru/scripts/XML_daily.asp'

/** primary (cbr-xml-daily JSON) shape */
interface DailyJson {
  Valute?: Record<string, { Nominal?: number; Value?: number; Previous?: number }>
}

/** fallback (CBR XML) shape — one <Valute> block per currency */
export interface XmlValute {
  CharCode: string
  Nominal: string
  Value: string
}

export interface RateInfo {
  code: string
  /** rouble rate per one unit of currency */
  rate: number
  /** yesterday's rate — only available from the primary source */
  previous?: number
}

/** Parses the official CBR XML (windows-1251, decimal comma). */
export function parseXmlRates (xml: string): RateInfo[] {
  const rates: RateInfo[] = []
  const blockRe = /<Valute[^>]*>([\s\S]*?)<\/Valute>/g
  for (const block of xml.match(blockRe) ?? []) {
    const charCode = /<CharCode>([A-Z]{3})<\/CharCode>/.exec(block)?.[1]
    const nominal = /<Nominal>([\d.]+)<\/Nominal>/.exec(block)?.[1]
    const value = /<Value>([\d.,]+)<\/Value>/.exec(block)?.[1]
    if (charCode === undefined || nominal === undefined || value === undefined) continue
    const rate = Number.parseFloat(value.replace(',', '.')) / Number.parseFloat(nominal)
    if (!Number.isFinite(rate)) continue
    rates.push({ code: charCode, rate })
  }
  return rates
}

/**
 * The CBR XML is windows-1251. We fetch raw bytes and decode ourselves (no
 * dependency on the Content-Type charset). Numbers and tags are pure ASCII,
 * so even a partially unknown byte would not hurt the values.
 */
export function decodeWindows1251 (bytes: Uint8Array): string {
  let result = ''
  for (const code of bytes) {
    if (code >= 0xC0 && code <= 0xFF) result += String.fromCharCode(0x0410 + (code - 0xC0))
    else if (code === 0xA8) result += 'Ё'
    else if (code === 0xB8) result += 'ё'
    else result += String.fromCharCode(code)
  }
  return result
}

export function formatRate (rate: number): string {
  return rate.toFixed(2).replace('.', ',')
}

export function formatRates (rates: RateInfo[]): string {
  return rates.map(rate => {
    const name = CURRENCY_NAMES[rate.code] ?? rate.code
    if (rate.previous !== undefined) {
      const direction = rate.rate > rate.previous ? 'вырос' : rate.rate < rate.previous ? 'упал' : 'не изменился'
      return `${name}: ${formatRate(rate.rate)} ₽ (вчера ${formatRate(rate.previous)}, ${direction}).`
    }
    return `${name}: ${formatRate(rate.rate)} ₽.`
  }).join(' ')
}

export interface CurrencyDeps {
  fetch: FetchLike
}

export async function getCurrencyRates (deps: CurrencyDeps, rawArguments: unknown): Promise<string> {
  const { codes: codesArg } = argumentsType.parse(rawArguments ?? {})
  const requested = codesArg !== undefined && codesArg.length > 0 ? codesArg : DEFAULT_CODES

  let rates: RateInfo[] = []
  try {
    // Primary: unofficial JSON mirror (unstable — hence the timeout and fallback, D1/D7)
    const data = await fetchJson<DailyJson>(deps.fetch, PRIMARY_URL, { timeoutMs: TIMEOUT_MS })
    rates = requested
      .map(code => {
        const valute = data.Valute?.[code]
        if (valute?.Value === undefined) return undefined
        const nominal = valute.Nominal !== undefined && valute.Nominal > 0 ? valute.Nominal : 1
        const info: RateInfo = { code, rate: valute.Value / nominal }
        if (valute.Previous !== undefined) info.previous = valute.Previous / nominal
        return info
      })
      .filter((rate): rate is RateInfo => rate !== undefined)
  } catch {
    // Fallback: official CBR XML (stable; no "yesterday" field — answer without comparison, D1)
    try {
      const bytes = await fetchBuffer(deps.fetch, FALLBACK_URL, { timeoutMs: TIMEOUT_MS })
      const allRates = parseXmlRates(decodeWindows1251(bytes))
      const byCode = new Map(allRates.map(rate => [rate.code, rate]))
      rates = requested
        .map(code => byCode.get(code))
        .filter((rate): rate is RateInfo => rate !== undefined)
    } catch {
      // both sources down: the handler itself degrades to the R3 text
      return 'Не смогла узнать курсы валют, попробуйте позже.'
    }
  }

  if (rates.length === 0) {
    return 'Не смогла узнать курсы валют, попробуйте позже.'
  }
  const missing = requested.filter(code => !rates.some(rate => rate.code === code))
  const answer = formatRates(rates)
  return trimSentences(missing.length > 0 ? `${answer} По ${missing.join(', ')} данных нет.` : answer, 900)
}
