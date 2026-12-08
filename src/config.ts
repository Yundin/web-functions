import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import process from 'node:process'
import { config as loadDotenv } from 'dotenv'
import { z } from 'zod'
import { parse as parseYaml } from 'yaml'

import { logger } from './logger.ts'

const require = createRequire(import.meta.url)
const { version: VERSION } = require('../package.json') as { version: string }
export { VERSION }

export const USER_AGENT = `web-functions/${VERSION}`

loadDotenv()
loadDotenv({ path: '.env.local' })

/**
 * Environment (spec 02-implement.md фаза 1, D5):
 * WEATHER_DEFAULT_CITY is REQUIRED — without it the container must crash
 * at startup with a clear message (fail-fast, решение владельца).
 */
const environmentType = z.object({
  PORT: z.string().default('8080').transform(value => Number.parseInt(value)),
  CONFIG_PATH: z.string().default('config.yaml'),

  WEATHER_DEFAULT_CITY: z.string().trim().min(1),

  // web_search engine; unset/empty => web_search is not published (D2/D3)
  WEB_SEARCH_ENGINE: z.enum(['brave', 'openrouter']).optional(),
  BRAVE_API_KEY: z.string().optional(),

  // openrouter engine (defaults mirror the processor env via compose)
  OPENAI_BASE_URL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().optional(), // fallback model for the openrouter search engine
  WEB_SEARCH_MODEL: z.string().optional(),

  LOG_LEVEL: z.enum(['silly', 'trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info')
})

export type Environment = z.infer<typeof environmentType>

const LOG_LEVELS: Record<Environment['LOG_LEVEL'], number> = {
  silly: 0,
  trace: 1,
  debug: 2,
  info: 3,
  warn: 4,
  error: 5,
  fatal: 6
}

/** Parses a raw env-like record. Throws ZodError (tested: D5 empty city => error). */
export function parseEnvironment (raw: Record<string, string | undefined>): Environment {
  return environmentType.parse(raw)
}

const configFileType = z.object({
  // пусто = get_news не публикуется в каталоге; источники добавляются владельцем
  feeds: z.array(z.object({
    name: z.string().trim().min(1),
    url: z.url(),
    // extra voice names («коммерсантъ» → «деловые новости»)
    aliases: z.array(z.string().trim().min(1)).default([])
  })).default([]),
  news: z.object({
    limit: z.number().int().min(1).max(10).default(5)
  }).default({ limit: 5 })
})

export type ConfigFile = z.infer<typeof configFileType>

export function parseConfigFile (raw: unknown): ConfigFile {
  return configFileType.parse(raw)
}

export interface Config {
  env: Environment
  file: ConfigFile
}

/** Loads env + config.yaml. Exits the process with a clear message on failure (D5). */
export function loadConfig (): Config {
  let env: Environment
  try {
    env = parseEnvironment(process.env)
  } catch (error) {
    const issues = error instanceof z.ZodError
      ? error.issues.map(issue => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ')
      : String(error)
    console.error(
      'web-functions: invalid environment, refusing to start.\n' +
      `Details: ${issues}\n` +
      'WEATHER_DEFAULT_CITY is required (city for weather queries by default), ' +
      'e.g. WEATHER_DEFAULT_CITY=Москва in .env on the host.'
    )
    process.exit(1)
  }

  let file: ConfigFile
  try {
    file = parseConfigFile(parseYaml(readFileSync(env.CONFIG_PATH, 'utf8')))
  } catch (error) {
    console.error(
      `web-functions: cannot load config file ${env.CONFIG_PATH}, refusing to start.\n` +
      `Details: ${error instanceof Error ? error.message : String(error)}`
    )
    process.exit(1)
  }

  logger.settings.minLevel = LOG_LEVELS[env.LOG_LEVEL]
  return { env, file }
}
