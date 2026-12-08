// Debug: what does the openrouter engine see and what does the API answer?
const base = process.env.OPENAI_BASE_URL ?? ''
const key = process.env.OPENAI_API_KEY ?? ''
const model = process.env.WEB_SEARCH_MODEL ?? process.env.OPENAI_MODEL ?? ''
console.log('BASE_URL:', base)
console.log('MODEL:', model, '| KEY set:', key.length > 0)

const trimmed = base.replace(/\/+$/, '')
const url = /\/v\d+$/.test(trimmed) ? `${trimmed}/chat/completions` : `${trimmed}/v1/chat/completions`
console.log('REQUEST URL:', url)

const t0 = Date.now()
const r = await fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  body: JSON.stringify({
    model,
    stream: false,
    messages: [
      { role: 'system', content: 'Ответь одним абзацем русского текста, без ссылок и маркдауна.' },
      { role: 'user', content: 'когда вышел первый iPhone' }
    ],
    tools: [{
      type: 'openrouter:web_search',
      parameters: { engine: 'exa', mode: 'fast', max_results: 4, search_context_size: 'low', max_uses: 2 }
    }]
  })
})
const text = await r.text()
console.log(`HTTP ${r.status} ${Date.now() - t0}ms`)
console.log(text.slice(0, 600))
