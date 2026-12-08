// A3: live web_search through the openrouter engine (one real search)
const BASE = 'http://web-functions:8080'
const t0 = Date.now()
const r = await fetch(`${BASE}/functions`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    name: 'web_search',
    arguments: { query: 'когда вышел первый iPhone' },
    metadata: {},
    sessionId: 'acceptance'
  })
})
const j = await r.json()
console.log(`HTTP ${r.status} ${Date.now() - t0}ms`)
console.log(j.response)
