import { PermanentCache, TtlCache } from './cache.ts'
import type { Config } from './config.ts'
import { getCurrencyRates } from './functions/currency.ts'
import { getNews, newsFetcher } from './functions/news.ts'
import { getWeather, CityNotFoundError } from './functions/weather.ts'
import { getWikipedia, PageNotFoundError } from './functions/wikipedia.ts'
import { braveSearch } from './search/brave.ts'
import { openRouterWebSearch } from './search/openrouter.ts'
import { HttpStatusError, TimeoutError } from './util.ts'
import { z } from 'zod'

export interface FunctionCallContext {
  config: Config
}

export interface FunctionDefinition {
  name: string
  description: string
  arguments: object
  handler: (context: FunctionCallContext, args: unknown) => Promise<string>
  /** cache TTL ms, 0 = never cache (00-context.md §6) */
  cacheTtlMs: number
}

/** Deterministic JSON stringify for cache keys. */
function stableStringify (value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`
}

/**
 * web_search is published only if its engine is fully configured (D2/D3):
 * brave needs BRAVE_API_KEY, openrouter needs OPENAI_BASE_URL + OPENAI_API_KEY
 * + a model (WEB_SEARCH_MODEL, fallback OPENAI_MODEL).
 */
export function resolveSearchEngine (config: Config): 'brave' | 'openrouter' | undefined {
  const { env } = config
  if (env.WEB_SEARCH_ENGINE === 'brave') {
    return (env.BRAVE_API_KEY !== undefined && env.BRAVE_API_KEY.length > 0) ? 'brave' : undefined
  }
  if (env.WEB_SEARCH_ENGINE === 'openrouter') {
    const model = env.WEB_SEARCH_MODEL ?? env.OPENAI_MODEL
    return (env.OPENAI_BASE_URL !== undefined && env.OPENAI_BASE_URL.length > 0 &&
      env.OPENAI_API_KEY !== undefined && env.OPENAI_API_KEY.length > 0 &&
      model !== undefined && model.length > 0) ? 'openrouter' : undefined
  }
  return undefined
}

const argumentsType = z.object({
  query: z.string().trim().min(1)
}).strict()

/** Permanent geocoding cache shared by weather calls (default city warmed at startup, D5). */
export const geoCache = new PermanentCache()

export function buildFunctions (config: Config): FunctionDefinition[] {
  const definitions: FunctionDefinition[] = [
    {
      name: 'get_weather',
      description: 'Погода сейчас и прогноз. «погода в Тбилиси на завтра» → city="Тбилиси", days=2. Без city — город по умолчанию.',
      arguments: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'Город, например «Тбилиси». Без аргумента — город по умолчанию.' },
          days: { type: 'integer', minimum: 1, maximum: 7, default: 1, description: 'На сколько дней прогноз: 1 — сейчас и сегодня, 2 — включая завтра, до 7.' }
        },
        required: []
      },
      handler: (context, args) => getWeather(
        { fetch: globalThis.fetch, defaultCity: context.config.env.WEATHER_DEFAULT_CITY, geoCache },
        args
      ),
      cacheTtlMs: 30 * 60 * 1000
    },
    {
      name: 'get_currency_rates',
      description: 'Курсы валют ЦБ РФ. «сколько стоит доллар» → codes=["USD"]; «курсы евро и доллара» → codes=["EUR","USD"].',
      arguments: {
        type: 'object',
        properties: {
          codes: { type: 'array', items: { type: 'string' }, default: ['USD', 'EUR'], description: 'Коды ЦБ РФ: USD, EUR, GBP, CNY, ... По умолчанию USD и EUR.' }
        },
        required: []
      },
      handler: (context, args) => getCurrencyRates({ fetch: globalThis.fetch }, args),
      cacheTtlMs: 60 * 60 * 1000
    },
    {
      name: 'get_wikipedia',
      description: 'Краткая справка из Википедии. «расскажи про Тбилиси» → query="Тбилиси".',
      arguments: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'О чём рассказать, например «Тбилиси».' }
        },
        required: ['query']
      },
      handler: (context, args) => getWikipedia({ fetch: globalThis.fetch }, args),
      cacheTtlMs: 24 * 60 * 60 * 1000
    }
  ]

  // get_news публикуется только при настроенных лентах (аналогично web_search при движке)
  if (config.file.feeds.length > 0) {
    definitions.push({
      name: 'get_news',
      description: 'Свежие новости из RSS-лент. «что в новостях» → без аргументов; «новости РИА» → source="новости РИА".',
      arguments: {
        type: 'object',
        properties: {
          source: { type: 'string', description: `Источник: ${config.file.feeds.map(feed => `«${feed.name}»`).join(', ')}. Без аргумента — микс всех лент.` }
        },
        required: []
      },
      handler: (context, args) => getNews(
        { fetcher: newsFetcher, feeds: context.config.file.feeds, limit: context.config.file.news.limit },
        args
      ),
      cacheTtlMs: 10 * 60 * 1000
    })
  }

  const engine = resolveSearchEngine(config)
  if (engine !== undefined) {
    definitions.push({
      name: 'web_search',
      description: 'Поиск в интернете. «найди в интернете когда вышел первый айфон» → query="когда вышел первый iPhone".',
      arguments: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Поисковый запрос.' }
        },
        required: ['query']
      },
      handler: async (_context, args) => {
        const { query } = argumentsType.parse(args ?? {})
        if (engine === 'brave') {
          return await braveSearch({ fetch: globalThis.fetch, apiKey: config.env.BRAVE_API_KEY ?? '' }, query)
        }
        return await openRouterWebSearch({
          fetch: globalThis.fetch,
          baseUrl: config.env.OPENAI_BASE_URL ?? '',
          apiKey: config.env.OPENAI_API_KEY ?? '',
          model: config.env.WEB_SEARCH_MODEL ?? config.env.OPENAI_MODEL ?? ''
        }, query)
      },
      cacheTtlMs: 0
    })
  }

  return definitions
}

export interface Registry {
  config: Config
  definitions: FunctionDefinition[]
  caches: Map<string, TtlCache>
  catalog: Record<string, { arguments: object; description: string; hasResponse: boolean }>
  searchEngine: 'brave' | 'openrouter' | undefined
}

export function buildRegistry (config: Config): Registry {
  const definitions = buildFunctions(config)
  const caches = new Map(definitions.map(definition => [definition.name, new TtlCache(definition.cacheTtlMs)]))
  const catalog = Object.fromEntries(definitions.map(definition => [
    definition.name,
    { arguments: definition.arguments, description: definition.description, hasResponse: true }
  ]))
  return { config, definitions, caches, catalog, searchEngine: resolveSearchEngine(config) }
}

export interface DispatchResult {
  ok: boolean
  response: string
}

/**
 * R3: every call returns a valid response string; external failures become
 * human-readable Russian text, never exceptions or 5xx.
 */
export async function dispatchFunction (
  registry: Registry,
  name: string,
  args: unknown
): Promise<DispatchResult> {
  const definition = registry.definitions.find(candidate => candidate.name === name)
  if (definition === undefined) return { ok: false, response: `Unknown function: ${name}` }

  const cache = registry.caches.get(name)
  const cacheKey = stableStringify(args ?? null)
  const cached = cache?.get(cacheKey)
  if (cached !== undefined) return { ok: true, response: cached }

  try {
    const response = await definition.handler({ config: registry.config }, args)
    cache?.set(cacheKey, response)
    return { ok: true, response }
  } catch (error) {
    return { ok: true, response: describeError(name, error) }
  }
}

function describeError (name: string, error: unknown): string {
  if (error instanceof CityNotFoundError) return 'Не смогла найти такой город, попробуйте уточнить название.'
  if (error instanceof PageNotFoundError) return 'Не смогла найти такое в Википедии, попробуйте изменить запрос.'
  if (error instanceof TimeoutError) return 'Сервис данных не отвечает, не смогла узнать. Попробуйте позже.'
  if (error instanceof HttpStatusError) return 'Источник данных сейчас недоступен, не смогла узнать. Попробуйте позже.'
  if (error instanceof z.ZodError) return 'Не поняла параметры запроса, попробуйте переформулировать.'
  return `Не смогла узнать, произошла ошибка (${name}).`
}
