import { ok } from 'node:assert'
import { describe, it } from 'node:test'

import { describeWeatherCode, formatTemperature } from '../src/functions/weather.ts'

describe('WMO weather code mapping', () => {
  it('maps the main groups to Russian text', () => {
    ok(describeWeatherCode(0) === 'ясно')
    ok(describeWeatherCode(2) === 'переменная облачность')
    ok(describeWeatherCode(3) === 'облачно')
    ok(describeWeatherCode(45) === 'туман')
    ok(describeWeatherCode(61) === 'небольшой дождь')
    ok(describeWeatherCode(65) === 'сильный дождь')
    ok(describeWeatherCode(71) === 'небольшой снег')
    ok(describeWeatherCode(75) === 'сильный снег')
    ok(describeWeatherCode(80) === 'небольшой ливень')
    ok(describeWeatherCode(86) === 'сильный снегопад')
    ok(describeWeatherCode(95) === 'гроза')
    ok(describeWeatherCode(99) === 'сильная гроза с градом')
  })

  it('never returns empty for unknown codes', () => {
    ok(describeWeatherCode(42).length > 0)
    ok(describeWeatherCode(-1).length > 0)
  })

  it('formats temperatures with sign', () => {
    ok(formatTemperature(12.4) === '+12°')
    ok(formatTemperature(-3.6) === '-4°')
    ok(formatTemperature(0) === '0°')
  })
})
