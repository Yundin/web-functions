import { deepStrictEqual, ok } from 'node:assert'
import { describe, it } from 'node:test'

import { formatRelativeDate, mixItems, pickFeed, type FeedItem } from '../src/functions/news.ts'
import type { ConfigFile } from '../src/config.ts'

const feeds = [
  { name: 'новости', url: 'https://example.com/lenta', aliases: [] },
  { name: 'новости РИА', url: 'https://example.com/ria', aliases: ['риа'] },
  { name: 'деловые новости', url: 'https://example.com/kommersant', aliases: ['коммерсантъ', 'коммерсант'] }
] satisfies ConfigFile['feeds']

function feedWithAliases (aliases: string[]): ConfigFile['feeds'] {
  return [{ name: 'вести ёж', url: 'https://example.com/x', aliases }]
}

describe('source name normalization and matching', () => {
  it('exact match ignores case and punctuation', () => {
    ok(pickFeed(feeds, 'Новости РИА')?.url === feeds[1]?.url)
    ok(pickFeed(feeds, '«Деловые новости!»')?.url === feeds[2]?.url)
    ok(pickFeed(feeds, '  новости ')?.url === feeds[0]?.url)
  })
  it('ё/е equivalence', () => {
    ok(pickFeed(feedWithAliases([]), 'вести еж')?.url === 'https://example.com/x')
  })
  it('unique containment and aliases («риа» ⊂ «новости риа»)', () => {
    ok(pickFeed(feeds, 'риа')?.url === feeds[1]?.url)
    ok(pickFeed(feeds, 'коммерсант')?.url === feeds[2]?.url) // alias
  })
  it('ambiguous or unknown containment => no match', () => {
    // «новости» is contained in two feeds, but exact match wins
    ok(pickFeed(feeds, 'новости')?.url === feeds[0]?.url)
    // unknown source
    ok(pickFeed(feeds, 'спорт') === undefined)
    ok(pickFeed(feeds, '') === undefined)
  })
})

describe('relative dates (RFC-822 pubDate)', () => {
  const now = new Date('2026-12-01T15:00:00Z')
  it('fresh items', () => {
    ok(formatRelativeDate(new Date('2026-12-01T14:50:00Z'), now) === 'только что')
    ok(formatRelativeDate(new Date('2026-12-01T14:30:00Z'), now) === '30 мин назад')
    ok(formatRelativeDate(new Date('2026-12-01T11:00:00Z'), now) === '4 ч назад')
    ok(formatRelativeDate(new Date('2026-11-28T15:00:00Z'), now) === '3 дн назад')
    ok(formatRelativeDate(new Date('2026-11-01T15:00:00Z'), now) === '01.11')
  })
  it('missing/invalid date => «давно»', () => {
    ok(formatRelativeDate(undefined, now) === 'давно')
    ok(formatRelativeDate(new Date('garbage'), now) === 'давно')
  })
})

describe('default mix interleaves feeds', () => {
  const item = (title: string): FeedItem => ({ title, publishedAt: undefined })
  it('round-robin over three feeds', () => {
    const mixed = mixItems([
      { feed: feeds[0] as ConfigFile['feeds'][number], items: [item('A1'), item('A2')] },
      { feed: feeds[1] as ConfigFile['feeds'][number], items: [item('B1')] },
      { feed: feeds[2] as ConfigFile['feeds'][number], items: [item('C1'), item('C2')] }
    ], 5)
    deepStrictEqual(mixed.map(entry => entry.item.title), ['A1', 'B1', 'C1', 'A2', 'C2'])
  })
  it('respects the limit', () => {
    const mixed = mixItems([
      { feed: feeds[0] as ConfigFile['feeds'][number], items: [item('A1'), item('A2'), item('A3')] },
      { feed: feeds[1] as ConfigFile['feeds'][number], items: [item('B1')] }
    ], 2)
    ok(mixed.length === 2)
  })
})
