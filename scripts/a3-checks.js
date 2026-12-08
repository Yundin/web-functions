// A3 acceptance checks for web-functions (run from processor container net)
const BASE = 'http://web-functions:8080'

async function call (name, args) {
  const t0 = Date.now()
  const r = await fetch(`${BASE}/functions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, arguments: args, metadata: {}, sessionId: 'acceptance' })
  })
  const j = await r.json()
  return { status: r.status, ms: Date.now() - t0, response: j.response !== undefined ? j.response : JSON.stringify(j) }
}

async function main () {
  console.log('HEALTH', await fetch(`${BASE}/health`).then(r => r.text()))
  const cat = await fetch(`${BASE}/functions`).then(r => r.json())
  console.log('CATALOG:', Object.keys(cat).join(', '))

  for (const [name, args] of [
    ['get_weather', { days: 2 }],
    ['get_news', {}],
    ['get_currency_rates', { codes: ['USD', 'EUR'] }],
    ['get_wikipedia', { query: 'Тбилиси' }]
  ]) {
    const first = await call(name, args)
    const second = await call(name, args) // cache check
    console.log(`\n=== ${name} #1 ${first.ms}ms HTTP ${first.status}`)
    console.log(first.response)
    console.log(`--- #2 (кэш) ${second.ms}ms HTTP ${second.status}`)
  }

  console.log('\n=== негатив: несуществующий город')
  const bad = await call('get_weather', { city: 'Хрензнаетгде' })
  console.log(`HTTP ${bad.status} ${bad.ms}ms: ${bad.response}`)

  console.log('\n=== негатив: неизвестная функция (ожидаем не-200)')
  const unknown = await call('set_light_state', {})
  console.log(`HTTP ${unknown.status}: ${unknown.response}`)
}

main().catch(e => { console.error('FAIL', e); process.exit(1) })
