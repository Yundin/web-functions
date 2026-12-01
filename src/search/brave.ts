import { fetchJson, type FetchLike, trimSentences } from '../util.ts'

const TIMEOUT_MS = 8000

interface BraveResponse {
  web?: {
    results?: Array<{
      title?: string
      url?: string
      description?: string
    }>
  }
}

export interface BraveDeps {
  fetch: FetchLike
  apiKey: string
}

function domainOf (url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export async function braveSearch (deps: BraveDeps, query: string): Promise<string> {
  const url = new URL('https://api.search.brave.com/res/v1/web/search')
  url.search = new URLSearchParams({
    q: query,
    count: '5',
    search_lang: 'ru',
    country: 'ru'
  }).toString()

  const data = await fetchJson<BraveResponse>(deps.fetch, url.toString(), {
    timeoutMs: TIMEOUT_MS,
    headers: {
      'x-subscription-token': deps.apiKey,
      accept: 'application/json'
    }
  })

  const results = (data.web?.results ?? []).slice(0, 5)
  const lines = results
    .map((result, index) => {
      const title = (result.title ?? '').trim()
      const description = (result.description ?? '').trim().replace(/<[^>]+>/g, '')
      const domain = domainOf(result.url ?? '')
      let line = `${index + 1}. ${title}`
      if (description.length > 0) line += ` — ${description}`
      if (domain.length > 0) line += ` (${domain})`
      return line
    })
    .filter(line => line.length > 3)

  if (lines.length === 0) return 'Ничего не нашла, попробуйте переформулировать запрос.'
  return trimSentences(lines.join('\n'), 1000)
}
