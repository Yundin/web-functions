# web-functions

Web data **function server** for the [v3rt3p processor](https://github.com/v3rt3p/processor):
gives the LLM access to live internet data — weather, news (RSS), currency rates (CBR RF),
Wikipedia summaries, and web search (Brave Search API or the OpenRouter server tool).

Provider-agnostic by design: everything except `web_search` works **without any API key**
with any OpenAI-compatible LLM provider. The service speaks the same HTTP contract as
`home-functions` / `function-state-server` (`GET/PUT/POST /functions`), so it can be added
to the processor alongside them via `PROCESSOR_FUNCTION_SERVER_URLS`.

## Functions

| Function | Source | API key | Notes |
|---|---|---|---|
| `get_weather(city?, days?)` | [open-meteo](https://open-meteo.com) (geocoding + forecast) | — | WMO codes translated to Russian; wind in m/s; `days` 1..7 |
| `get_news(source?)` | RSS feeds from `config.yaml` | — | interleaved mix by default, per-source by voice name |
| `get_currency_rates(codes?)` | [cbr-xml-daily.ru](https://cbr-xml-daily.ru) JSON, fallback to the official [cbr.ru](https://www.cbr.ru/scripts/XML_daily.asp) XML | — | fallback answers without the "yesterday" comparison |
| `get_wikipedia(query)` | ru.wikipedia.org (action API + REST summary) | — | ~2–4 sentence extract |
| `web_search(query)` | Brave Search API **or** OpenRouter server tool | yes | published in the catalog **only** if the engine is configured |

All functions have `hasResponse: true`: the processor runs its tool loop (a second LLM
pass), and the assistant says «Ищу в интернете...» before the answer.

Errors never break the dialog: `POST /functions` always answers `200 {"response": "..."}` —
with a human-readable Russian error text when a data source is down.

## Configuration

Environment (see `docker-compose.yml` of the stack):

- `PORT` (default `8080`)
- `CONFIG_PATH` (default `config.yaml`)
- `WEATHER_DEFAULT_CITY` — **required**; the container crashes at startup with a clear
  message if it is empty (a voice assistant cannot answer «какая погода?» without a city)
- `WEB_SEARCH_ENGINE` — `brave` or `openrouter`; unset → `web_search` is not published
- `BRAVE_API_KEY` — Brave Search API subscription token (free tier: 2000 req/month)
- `OPENAI_BASE_URL` / `OPENAI_API_KEY` — for the `openrouter` engine (any OpenAI-compatible
  endpoint with the `openrouter:web_search` server tool)
- `WEB_SEARCH_MODEL` — synthesis model for the `openrouter` engine (default: the stack's
  `OPENAI_MODEL`); must support tool calling
- `LOG_LEVEL` — tslog level (default `info`)

`config.yaml`:

```yaml
feeds:
  - name: новости          # how the source is called by voice
    url: https://lenta.ru/rss/news
news:
  limit: 5                 # headlines per call (5–7 recommended)
```

## Search budget note (OpenRouter engine)

The search budget is passed **only** via `parameters.max_uses` — the top-level
`max_tool_calls` field is silently ignored by OpenRouter (observed: 4 searches / 11 s
instead of 2 / 3–5 s). The engine also instructs the model to answer «одним абзацем
русского текста, без ссылок и маркдауна» so the text survives text-to-speech cleanly.

## Running

```bash
cp config.example.yaml config.yaml
WEATHER_DEFAULT_CITY=Москва npm ci
npm start
```

Docker (see the stack `docker-compose.yml`):

```yaml
web-functions:
  build: ./web-functions
  restart: unless-stopped
  profiles: ["web"]
  environment:
    PORT: "8080"
    CONFIG_PATH: /app/config.yaml
    WEATHER_DEFAULT_CITY: ${WEATHER_DEFAULT_CITY:-}
    WEB_SEARCH_ENGINE: ${WEB_SEARCH_ENGINE:-}
    BRAVE_API_KEY: ${BRAVE_API_KEY:-}
    OPENAI_BASE_URL: ${LLM_BASE_URL:-}
    OPENAI_API_KEY: ${LLM_API_KEY:-}
    WEB_SEARCH_MODEL: ${LLM_MODEL:-}
  volumes:
    - ./web-functions/config.yaml:/app/config.yaml:ro
  expose: ["8080"]
```

## API

Same contract as `function-state-server` / `home-functions`:

- `GET /functions` (and `PUT /functions`) — the function catalog
  `{ name: { arguments, description, hasResponse } }`
- `POST /functions` — call a function (`{name, arguments, ...}`) → `{ "response": "..." }`;
  `200` with an error text on data-source failures, non-200 only for malformed requests
- `GET /health` — `{ "status": "ok" }`

Processor wiring (`.env` of the stack):

```dotenv
PROCESSOR_FUNCTION_SERVER_URLS=http://web-functions:8080/functions
```

Note the `/functions` path: the processor fetches exactly the configured URL.

## Caching

In-memory TTL cache: weather 30 min, news 10 min, currency 1 h, Wikipedia 24 h,
geocoding of the default city — forever, `web_search` — not cached.

## Development

```bash
npm ci
npx tsc --noEmit   # typecheck
npm test           # node:test unit tests (all external HTTP mocked)
```

## License

MIT
