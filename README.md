# web-functions

Function-сервер с живыми данными из интернета для [процессора v3rt3p](https://github.com/v3rt3p/processor):
погода, новости, курсы валют ЦБ РФ, Википедия и веб-поиск. Говорит по тому же HTTP-контракту,
что и `function-state-server` / `home-functions` (`GET/PUT/POST /functions`), поэтому подключается
к процессору одним URL.

Всё, кроме веб-поиска, работает **без единого ключа** и с любой OpenAI-совместимой LLM.

## Функции

| Функция | Аргументы | Источник | Ключ |
|---|---|---|---|
| `get_weather(city?, days?)` | город («Тбилиси»), прогноз на 1–7 дней | open-meteo | не нужен |
| `get_news(source?)` | имя источника из `config.yaml` | RSS-ленты | не нужен |
| `get_currency_rates(codes?)` | коды ЦБ РФ (`USD`, `EUR`, `GBP`, `CNY`, …) | ЦБ РФ (JSON-зеркало + фолбэк на официальный XML) | не нужен |
| `get_wikipedia(query)` | о чём рассказать | ru.wikipedia.org | не нужен |
| `web_search(query)` | поисковый запрос | Brave Search API или OpenRouter server tool | нужен |

Все функции возвращают ответ модели (`hasResponse: true`) — процессор делает тул-луп,
и ассистент сначала говорит «Ищу в интернете…».

Ответы функций — короткий русский текст для голосового синтеза. Ошибки источника не
роняют диалог: `POST /functions` всегда отвечает `200` с человекочитаемым текстом
(«Не смогла найти такой город…»); не-200 бывает только на некорректных запросах.

## Переменные окружения

| Переменная | Обязательна | По умолчанию | Описание и пример |
|---|---|---|---|
| `WEATHER_DEFAULT_CITY` | **да** | — | город погоды по умолчанию, если пользователь его не назвал. Без переменной сервис падает на старте. Пример: `WEATHER_DEFAULT_CITY=Москва` |
| `PORT` | нет | `8080` | порт HTTP-сервера |
| `CONFIG_PATH` | нет | `config.yaml` | путь к файлу конфига с RSS-лентами |
| `WEB_SEARCH_ENGINE` | нет | — | движок веб-поиска: `brave` или `openrouter`. Не задана — функция `web_search` не публикуется в каталоге |
| `BRAVE_API_KEY` | для `brave` | — | подписка Brave Search API (free-тир: 2000 запросов/мес). Пример: `BRAVE_API_KEY=BSA…` |
| `OPENAI_BASE_URL` | для `openrouter` | — | базовый URL OpenAI-совместимого API, у которого есть server tool `openrouter:web_search`. Пример: `OPENAI_BASE_URL=https://openrouter.ai/api/v1` |
| `OPENAI_API_KEY` | для `openrouter` | — | ключ этого API. Пример: `OPENAI_API_KEY=sk-or-…` |
| `WEB_SEARCH_MODEL` | нет | `OPENAI_MODEL` | модель синтеза ответа движка `openrouter` (должна уметь tool calling). Пример: `WEB_SEARCH_MODEL=deepseek/deepseek-v4.1-flash-1017` |
| `LOG_LEVEL` | нет | `info` | уровень логов: `silly`, `trace`, `debug`, `info`, `warn`, `error`, `fatal` |

Ответы кэшируются в памяти: погода 30 мин, новости 10 мин, курсы 1 ч, Википедия 24 ч,
`web_search` — без кэша.

## Конфиг

`config.yaml` — RSS-ленты для `get_news`. **По умолчанию пусто**: без лент функция
`get_news` вообще не публикуется в каталоге (всё остальное работает как обычно).
Скопируйте `config.example.yaml` — там документированный список проверенных источников —
и добавьте свои:

```yaml
feeds:
  - name: новости                    # как источник зовётся голосом / моделью
    url: https://lenta.ru/rss/news
    aliases: [лента]                 # необязательные альтернативные имена
  - name: новости РИА
    url: https://ria.ru/export/rss2/archive/index.xml

news:
  limit: 5                           # сколько заголовков возвращать (рекомендуется 5–7)
```

Источники проверены 08.12.2026 (полный аннотированный список — в `config.example.yaml`):
lenta.ru, ria.ru, tass.ru, vedomosti.ru, kommersant.ru, BBC русская, habr.com, nplus1.ru.
XML качается через HTTP-слой сервиса (User-Agent + таймаут), rss-parser только парсит
строку: у его встроенной HTTP-логики другой набор заголовков, и некоторые WAF отвечают
406 (наблюдалось на kommersant.ru).

## Запуск

```bash
cp config.example.yaml config.yaml
npm ci
WEATHER_DEFAULT_CITY=Москва npm start
```

Docker:

```bash
docker build -t web-functions .
docker run --rm -p 8080:8080 \
  -e WEATHER_DEFAULT_CITY=Москва \
  -v "$(pwd)/config.yaml:/app/config.yaml:ro" \
  web-functions
```

## Проверка

```bash
curl -s http://127.0.0.1:8080/health
# {"status":"ok"}

curl -s http://127.0.0.1:8080/functions | jq 'keys'
# ["get_currency_rates","get_news","get_weather","get_wikipedia"]  (+ "web_search", если настроен движок)

curl -s -X POST http://127.0.0.1:8080/functions \
  -H 'content-type: application/json' \
  -d '{"name":"get_weather","arguments":{"city":"Тбилиси","days":2},"metadata":{},"sessionId":"t"}' | jq -r .response
```

## Подключение к процессору

Добавьте URL в переменную `PROCESSOR_FUNCTION_SERVER_URLS` процессора — путь `/functions`
обязателен, серверы перечисляются через запятую:

```dotenv
PROCESSOR_FUNCTION_SERVER_URLS=http://web-functions:8080/functions
```

## Разработка

```bash
npm ci
npx tsc --noEmit   # проверка типов
npm test           # unit-тесты (внешние HTTP замоканы)
```

## Лицензия

MIT
