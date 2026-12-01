import { ok } from 'node:assert'
import { describe, it } from 'node:test'

import { trimSentences } from '../src/util.ts'
import { joinCompletionUrl, cleanForTts } from '../src/search/openrouter.ts'

describe('trimSentences (wikipedia extract, R4)', () => {
  it('keeps short texts intact', () => {
    ok(trimSentences('Короткий текст.', 600) === 'Короткий текст.')
  })
  it('collapses whitespace', () => {
    ok(trimSentences('Два\n\n слова\t здесь', 600) === 'Два слова здесь')
  })
  it('cuts long extracts at a sentence boundary', () => {
    const extract = `${'Первое предложение. '.repeat(30)}Оборванное предло`
    const trimmed = trimSentences(extract, 600)
    ok(trimmed.length <= 601)
    ok(trimmed.endsWith('.')) // sentence boundary, not mid-word
    ok(!trimmed.includes('Оборванное'))
  })
  it('falls back to ellipsis when no sentence boundary exists', () => {
    const noDots = 'а'.repeat(700)
    const trimmed = trimSentences(noDots, 600)
    ok(trimmed.length <= 601)
    ok(trimmed.endsWith('…'))
  })
})

describe('openrouter engine: URL joining', () => {
  it('appends /v1/chat/completions when base has no version', () => {
    ok(joinCompletionUrl('https://openrouter.ai/api') === 'https://openrouter.ai/api/v1/chat/completions')
    ok(joinCompletionUrl('https://openrouter.ai/api/') === 'https://openrouter.ai/api/v1/chat/completions')
  })
  it('reuses the version already present in base', () => {
    ok(joinCompletionUrl('https://openrouter.ai/api/v1') === 'https://openrouter.ai/api/v1/chat/completions')
    ok(joinCompletionUrl('https://proxy.lan/llm/v2/') === 'https://proxy.lan/llm/v2/chat/completions')
  })
})

describe('openrouter engine: TTS cleanup (E2-D: no markdown/urls in speech)', () => {
  it('strips markdown links, urls, fences and decorations', () => {
    const cleaned = cleanForTts('## Заголовок\n\nСм. [Википедию](https://ru.wikipedia.org) и https://example.com.\n```js\ncode()\n```\n*привет* **мир** `х` | а > б')
    ok(!cleaned.includes('http'))
    ok(!cleaned.includes('['))
    ok(!cleaned.includes('```'))
    ok(!cleaned.includes('*'))
    ok(cleaned.includes('См. Википедию и'))
  })
  it('collapses all whitespace to single spaces', () => {
    ok(cleanForTts('один\n\nдва\tтри') === 'один два три')
  })
})
