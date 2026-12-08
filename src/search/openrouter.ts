import { fetchJson, type FetchLike, trimSentences } from '../util.ts'

const TIMEOUT_MS = 15000 // D2: with max_uses the loop takes 3–5 s; 15 s is the ceiling

/**
 * OpenRouter server tool engine (implementation detail, R2).
 *
 * D2 facts (E2, 01.12.2026):
 * - the search budget is ONLY `parameters.max_uses` — the top-level
 *   `max_tool_calls` is IGNORED by the server (4 searches / 11 s instead of 2);
 * - system prompt «по-русски, одним абзацем, без ссылок и маркдауна» gives
 *   clean TTS-friendly text (E2 request D);
 * - the model must support tool calling; the synthesis model is the production
 *   one (D4), overridable via WEB_SEARCH_MODEL.
 */
export interface OpenRouterDeps {
  fetch: FetchLike
  baseUrl: string
  apiKey: string
  model: string
}

export function joinCompletionUrl (baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '')
  return /\/v\d+$/.test(trimmed) ? `${trimmed}/chat/completions` : `${trimmed}/v1/chat/completions`
}

/** Defensive cleanup for TTS: strip markdown links/fences/urls, collapse whitespace. */
export function cleanForTts (text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

interface ChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null
    }
  }>
  usage?: {
    server_tool_use_details?: {
      web_search_requests?: number
    }
  }
}

export async function openRouterWebSearch (deps: OpenRouterDeps, query: string): Promise<string> {
  const data = await fetchJson<ChatResponse>(deps.fetch, joinCompletionUrl(deps.baseUrl), {
    timeoutMs: TIMEOUT_MS,
    method: 'POST',
    headers: {
      authorization: `Bearer ${deps.apiKey}`
    },
    body: JSON.stringify({
      model: deps.model,
      stream: false,
      messages: [
        {
          role: 'system',
          content: 'Ответь одним абзацем русского текста, без ссылок и маркдауна. Это прочитает голосовой синтезатор.'
        },
        {
          role: 'user',
          content: query
        }
      ],
      tools: [
        {
          type: 'openrouter:web_search',
          parameters: {
            engine: 'exa',
            mode: 'fast',
            max_results: 4,
            search_context_size: 'low',
            max_uses: 2 // the ONLY working search budget knob (E2)
          }
        }
      ]
    })
  })

  const content = data.choices?.[0]?.message?.content
  const clean = content !== undefined && content !== null ? cleanForTts(content) : ''
  if (clean.length === 0) return 'Ничего не нашла, попробуйте переформулировать запрос.'
  return trimSentences(clean, 1000)
}
