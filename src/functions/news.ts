import Parser from 'rss-parser'
import { z } from 'zod'

import type { ConfigFile } from '../config.ts'
import { fetchText, type FetchLike, normalizeSourceName } from '../util.ts'

const TIMEOUT_MS = 8000

const argumentsType = z.object({
  source: z.string().trim().min(1).optional()
}).strict()

export interface FeedItem {
  title: string
  publishedAt: Date | undefined
}

export interface NewsFetcher {
  fetchFeed (url: string): Promise<FeedItem[]>
}

class RssNewsFetcher implements NewsFetcher {
  private readonly parser = new Parser()

  /**
   * fetch берётся лениво (при вызове) — чтобы подмена globalThis.fetch в тестах
   * и в будущем (инжект прокси) работала без пересоздания синглтона.
   */
  constructor (private readonly getFetch: () => FetchLike) {}

  /**
   * XML качается нашим fetch-слоем (UA + таймаут), rss-parser только парсит
   * строку: у его встроенной HTTP-логики другой набор заголовков — некоторые
   * WAF (наблюдалось на Коммерсанте 08.12.2026) отвечают 406.
   */
  async fetchFeed (url: string): Promise<FeedItem[]> {
    const xml = await fetchText(this.getFetch(), url, {
      timeoutMs: TIMEOUT_MS,
      headers: { accept: 'application/rss+xml, application/xml, text/xml, */*' }
    })
    const feed = await this.parser.parseString(xml)
    return (feed.items ?? []).map(item => ({
      title: (item.title ?? '').trim(),
      publishedAt: item.isoDate !== undefined ? new Date(item.isoDate) : undefined
    })).filter(item => item.title.length > 0)
  }
}

export const newsFetcher: NewsFetcher = new RssNewsFetcher(() => globalThis.fetch)

/** All voice names of a feed: its name plus aliases. */
function feedNames (feed: ConfigFile['feeds'][number]): string[] {
  return [feed.name, ...feed.aliases]
}

/**
 * Picks a feed by a (voice-given) source name: exact normalized match on the
 * name or aliases first, then unique containment («риа» ⊂ «новости риа»).
 * Ambiguous containment => no match.
 */
export function pickFeed (feeds: ConfigFile['feeds'], source: string): ConfigFile['feeds'][number] | undefined {
  const query = normalizeSourceName(source)
  if (query.length === 0) return undefined
  const exact = feeds.find(feed => feedNames(feed).some(name => normalizeSourceName(name) === query))
  if (exact !== undefined) return exact
  const contained = feeds.filter(feed =>
    feedNames(feed).some(name => normalizeSourceName(name).includes(query))
  )
  return contained.length === 1 ? contained[0] : undefined
}

export function formatRelativeDate (date: Date | undefined, now: Date = new Date()): string {
  if (date === undefined || Number.isNaN(date.getTime())) return 'давно'
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000)
  if (minutes < 15) return 'только что'
  if (minutes < 60) return `${minutes} мин назад`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ч назад`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} дн назад`
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`
}

/** Interleaves feeds (round-robin) so the default mix has items from every source. */
export function mixItems (feedsWithItems: Array<{ feed: ConfigFile['feeds'][number]; items: FeedItem[] }>, limit: number): Array<{ feed: ConfigFile['feeds'][number]; item: FeedItem }> {
  const result: Array<{ feed: ConfigFile['feeds'][number]; item: FeedItem }> = []
  const maxLen = Math.max(0, ...feedsWithItems.map(entry => entry.items.length))
  for (let index = 0; index < maxLen && result.length < limit; index++) {
    for (const entry of feedsWithItems) {
      const item = entry.items[index]
      if (item !== undefined && result.length < limit) result.push({ feed: entry.feed, item })
    }
  }
  return result
}

export interface NewsDeps {
  fetcher: NewsFetcher
  feeds: ConfigFile['feeds']
  limit: number
}

export async function getNews (deps: NewsDeps, rawArguments: unknown): Promise<string> {
  if (deps.feeds.length === 0) {
    return 'Новостные источники не настроены, добавьте ленты в config.yaml.'
  }
  const { source } = argumentsType.parse(rawArguments ?? {})

  let selected: ConfigFile['feeds']
  if (source === undefined) {
    selected = deps.feeds
  } else {
    const picked = pickFeed(deps.feeds, source)
    if (picked === undefined) {
      const names = deps.feeds.map(feed => `«${feed.name}»`).join(', ')
      return `Такой источник не знаю. Доступны: ${names}.`
    }
    selected = [picked]
  }

  const settled = await Promise.allSettled(
    selected.map(async feed => ({ feed, items: await deps.fetcher.fetchFeed(feed.url) }))
  )
  const feedsOk = settled
    .filter((result): result is PromiseFulfilledResult<{ feed: ConfigFile['feeds'][number]; items: FeedItem[] }> => result.status === 'fulfilled')
    .map(result => result.value)
    .filter(entry => entry.items.length > 0)

  if (feedsOk.length === 0) return 'Новости сейчас не могу получить, попробуйте позже.'

  const singleSource = feedsOk.length === 1
  const items = mixItems(feedsOk, deps.limit)
  const header = singleSource ? `«${feedsOk[0]?.feed.name}»:` : 'Главные новости:'
  const lines = items.map((entry, index) =>
    `${index + 1}. ${entry.item.title} (${formatRelativeDate(entry.item.publishedAt)})`
  )
  return [header, ...lines].join('\n')
}
