import { USER_AGENT } from './config.ts'

export type FetchLike = typeof fetch

export class TimeoutError extends Error {
  constructor (public readonly url: string, public readonly timeoutMs: number) {
    super(`Request to ${url} timed out after ${timeoutMs}ms`)
    this.name = 'TimeoutError'
  }
}

export class HttpStatusError extends Error {
  constructor (public readonly url: string, public readonly status: number) {
    super(`Request to ${url} failed with HTTP ${status}`)
    this.name = 'HttpStatusError'
  }
}

export interface FetchOptions {
  timeoutMs: number
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
}

/** fetch with mandatory timeout (AbortController) and our User-Agent. */
export async function fetchWithTimeout (
  fetchImpl: FetchLike,
  url: string,
  options: FetchOptions
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)
  try {
    const response = await fetchImpl(url, {
      method: options.method ?? 'GET',
      headers: {
        'user-agent': USER_AGENT,
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...options.headers
      },
      body: options.body,
      signal: controller.signal
    })
    if (!response.ok) throw new HttpStatusError(url, response.status)
    return response
  } catch (error) {
    if (error instanceof HttpStatusError) throw error
    if (error instanceof Error && error.name === 'AbortError') throw new TimeoutError(url, options.timeoutMs)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchJson<T> (fetchImpl: FetchLike, url: string, options: FetchOptions): Promise<T> {
  const response = await fetchWithTimeout(fetchImpl, url, options)
  return await response.json() as T
}

export async function fetchText (fetchImpl: FetchLike, url: string, options: FetchOptions): Promise<string> {
  const response = await fetchWithTimeout(fetchImpl, url, options)
  return await response.text()
}

export async function fetchBuffer (fetchImpl: FetchLike, url: string, options: FetchOptions): Promise<Uint8Array> {
  const response = await fetchWithTimeout(fetchImpl, url, options)
  return new Uint8Array(await response.arrayBuffer())
}

/**
 * Trims long text to ~maxChars at a sentence boundary (spec: wikipedia extract,
 * R4 token budget). Never mid-word.
 */
export function trimSentences (text: string, maxChars: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= maxChars) return flat
  const cut = flat.slice(0, maxChars)
  const lastSentenceEnd = Math.max(
    cut.lastIndexOf('. '),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('? ')
  )
  // +1 to keep the punctuation mark itself
  if (lastSentenceEnd >= Math.floor(maxChars * 0.4)) return flat.slice(0, lastSentenceEnd + 1)
  return `${cut.trimEnd()}…`
}

/**
 * Normalizes a news source name for matching: lowercase, no punctuation, ё→е,
 * collapsed spaces («новости РИА» === «Новости РИА!», «риа новости» stays distinct).
 */
export function normalizeSourceName (name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
