import { z } from 'zod'

import { fetchJson, type FetchLike, trimSentences } from '../util.ts'

const TIMEOUT_MS = 8000

const argumentsType = z.object({
  query: z.string().trim().min(1)
}).strict()

interface SearchResponse {
  query?: {
    search?: Array<{ title?: string }>
  }
}

interface SummaryResponse {
  extract?: string
  content_urls?: {
    desktop?: {
      page?: string
    }
  }
}

export interface WikipediaDeps {
  fetch: FetchLike
}

export class PageNotFoundError extends Error {
  constructor (public readonly query: string) {
    super(`Wikipedia page not found: ${query}`)
    this.name = 'PageNotFoundError'
  }
}

export async function getWikipedia (deps: WikipediaDeps, rawArguments: unknown): Promise<string> {
  const { query } = argumentsType.parse(rawArguments ?? {})

  // D1: queries are always built through URLSearchParams (cyrillic!)
  const searchUrl = new URL('https://ru.wikipedia.org/w/api.php')
  searchUrl.search = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: query,
    srlimit: '1',
    format: 'json',
    origin: '*'
  }).toString()

  const search = await fetchJson<SearchResponse>(deps.fetch, searchUrl.toString(), { timeoutMs: TIMEOUT_MS })
  const title = search.query?.search?.[0]?.title
  if (title === undefined || title.length === 0) throw new PageNotFoundError(query)

  const summaryUrl = `https://ru.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
  const summary = await fetchJson<SummaryResponse>(deps.fetch, summaryUrl, { timeoutMs: TIMEOUT_MS })
  const extract = summary.extract ?? ''

  if (extract.length === 0) {
    const pageUrl = summary.content_urls?.desktop?.page
    return pageUrl !== undefined
      ? `В Википедии нет краткого описания, страница: ${pageUrl}.`
      : `О «${title}» в Википедии нет краткого описания.`
  }
  // E1: extract is ~500–600 chars; cut at a sentence boundary within the token budget (R4)
  return trimSentences(extract, 600)
}
