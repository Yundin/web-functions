import { z } from 'zod'

import { PermanentCache } from '../cache.ts'
import { fetchJson, type FetchLike, trimSentences } from '../util.ts'

const TIMEOUT_MS = 8000

const argumentsType = z.object({
  city: z.string().trim().min(1).optional(),
  days: z.number().int().min(1).max(7).optional()
}).strict()

interface GeoResult {
  latitude: number
  longitude: number
  name: string
  country?: string
}

interface ForecastResponse {
  current?: {
    temperature_2m?: number
    apparent_temperature?: number
    weather_code?: number
    wind_speed_10m?: number
    relative_humidity_2m?: number
  }
  daily?: {
    time?: string[]
    temperature_2m_max?: number[]
    temperature_2m_min?: number[]
    weather_code?: number[]
    precipitation_probability_max?: (number | null)[]
  }
}

export class CityNotFoundError extends Error {
  constructor (public readonly city: string) {
    super(`City not found: ${city}`)
    this.name = 'CityNotFoundError'
  }
}

/** WMO weather interpretation codes → Russian text (see 00-context.md §4). */
export function describeWeatherCode (code: number): string {
  const table: Record<number, string> = {
    0: 'ясно',
    1: 'преимущественно ясно',
    2: 'переменная облачность',
    3: 'облачно',
    45: 'туман',
    48: 'туман с изморозью',
    51: 'слабая морось',
    53: 'морось',
    55: 'сильная морось',
    56: 'ледяная морось',
    57: 'сильная ледяная морось',
    61: 'небольшой дождь',
    63: 'дождь',
    65: 'сильный дождь',
    66: 'ледяной дождь',
    67: 'сильный ледяной дождь',
    71: 'небольшой снег',
    73: 'снег',
    75: 'сильный снег',
    77: 'снежные зёрна',
    80: 'небольшой ливень',
    81: 'ливень',
    82: 'сильный ливень',
    85: 'слабый снегопад',
    86: 'сильный снегопад',
    95: 'гроза',
    96: 'гроза с градом',
    99: 'сильная гроза с градом'
  }
  return table[code] ?? 'погода неопределённая'
}

const WEEKDAYS_GENITIVE = ['воскресенья', 'понедельника', 'вторника', 'среды', 'четверга', 'пятницы', 'субботы']
const MONTHS_GENITIVE = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

function formatDateLabel (isoDate: string, index: number): string {
  if (index === 0) return 'Сегодня'
  if (index === 1) return 'Завтра'
  const date = new Date(`${isoDate}T00:00:00Z`)
  const day = date.getUTCDate()
  const month = MONTHS_GENITIVE[date.getUTCMonth()] ?? ''
  const weekday = WEEKDAYS_GENITIVE[date.getUTCDay()] ?? ''
  return `в ${weekday}, ${day} ${month}`
}

export function formatTemperature (value: number): string {
  const rounded = Math.round(value)
  return rounded > 0 ? `+${rounded}°` : `${rounded}°`
}

/** Russian decimal comma — so the TTS reads «1,8 м/с» naturally. */
export function formatWind (value: number): string {
  return (Math.round(value * 10) / 10).toString().replace('.', ',')
}

function formatDailyDay (daily: NonNullable<ForecastResponse['daily']>, index: number): string {
  const label = formatDateLabel(daily.time?.[index] ?? '', index)
  const max = daily.temperature_2m_max?.[index]
  const min = daily.temperature_2m_min?.[index]
  const code = daily.weather_code?.[index]
  const precipitation = daily.precipitation_probability_max?.[index]
  let text = `${label}: `
  if (min !== undefined && max !== undefined) text += `${formatTemperature(min)}…${formatTemperature(max)}`
  else if (max !== undefined) text += formatTemperature(max)
  if (code !== undefined) text += `${min !== undefined && max !== undefined ? ', ' : ''}${describeWeatherCode(code)}`
  if (precipitation !== undefined && precipitation !== null && precipitation >= 20) text += ` (вероятность осадков ${precipitation}%)`
  return `${text}.`
}

export interface WeatherDeps {
  fetch: FetchLike
  defaultCity: string
  geoCache: PermanentCache
}

export async function geocode (deps: WeatherDeps, city: string): Promise<GeoResult> {  const cached = deps.geoCache.get(city.toLowerCase())
  if (cached !== undefined) return JSON.parse(cached) as GeoResult

  // Spec D1: cyrillic query MUST go through URLSearchParams (raw non-ASCII => nginx 403).
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.search = new URLSearchParams({
    name: city,
    count: '1',
    language: 'ru',
    format: 'json'
  }).toString()

  const data = await fetchJson<{ results?: GeoResult[] }>(deps.fetch, url.toString(), { timeoutMs: TIMEOUT_MS })
  const result = data.results?.[0]
  if (result === undefined) throw new CityNotFoundError(city)
  deps.geoCache.set(city.toLowerCase(), JSON.stringify(result))
  return result
}

export async function getWeather (deps: WeatherDeps, rawArguments: unknown): Promise<string> {
  const { city: cityArg, days: daysArg } = argumentsType.parse(rawArguments ?? {})
  const days = daysArg ?? 1

  const geo = await geocode(deps, cityArg ?? deps.defaultCity)
  const placeName = geo.name

  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(geo.latitude),
    longitude: String(geo.longitude),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m',
    daily: 'temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: String(days),
    wind_speed_unit: 'ms' // D1: without this the wind comes in km/h
  }).toString()

  const data = await fetchJson<ForecastResponse>(deps.fetch, url.toString(), { timeoutMs: TIMEOUT_MS })
  const parts: string[] = []

  const current = data.current
  if (current?.temperature_2m !== undefined) {
    let text = `Сейчас ${formatTemperature(current.temperature_2m)}`
    if (current.apparent_temperature !== undefined) text += `, ощущается как ${formatTemperature(current.apparent_temperature)}`
    if (current.weather_code !== undefined) text += `, ${describeWeatherCode(current.weather_code)}`
    if (current.wind_speed_10m !== undefined) text += `, ветер ${formatWind(current.wind_speed_10m)} м/с`
    if (current.relative_humidity_2m !== undefined) text += `, влажность ${Math.round(current.relative_humidity_2m)}%`
    parts.push(`${placeName}: ${text}.`)
  }

  const daily = data.daily
  if (daily?.time !== undefined && daily.temperature_2m_max !== undefined) {
    for (let index = 0; index < Math.min(days, daily.time.length); index++) {
      parts.push(formatDailyDay(daily, index))
    }
  }

  const answer = parts.join(' ')
  return trimSentences(answer.length > 0 ? answer : `Не смогла узнать погоду для ${placeName}.`, 900)
}
