import { describe, expect, it } from 'vitest'
import type { FileSystemEntry } from '../models/entry'
import { getExtension } from './fileTypes'
import { matchesFilters, parseQuery } from './query'

const NOW = new Date(2026, 5, 15, 12).getTime()
const DAY = 86_400_000

function file(name: string, extra: Partial<FileSystemEntry> = {}): FileSystemEntry {
  return { id: name, name, kind: 'file', extension: getExtension(name), ...extra }
}
const folder: FileSystemEntry = { id: 'd', name: 'd', kind: 'folder', extension: '' }
const passes = (query: string, entry: FileSystemEntry) => matchesFilters(parseQuery(query, NOW).filters, entry)

describe('parseQuery', () => {
  it('leaves a query without operators exactly as trimmed', () => {
    expect(parseQuery('  my   report ')).toEqual({ pattern: 'my   report', filters: [] })
    expect(parseQuery('')).toEqual({ pattern: '', filters: [] })
  })

  it('splits free text from filters, case-insensitively, keeping raw tokens', () => {
    const { pattern, filters } = parseQuery('annual SIZE:>1.5KB report Type:Image -draft exclude:*.tmp', NOW)
    expect(pattern).toBe('annual report')
    expect(filters.map((f) => [f.kind, f.token])).toEqual([
      ['size', 'SIZE:>1.5KB'],
      ['type', 'Type:Image'],
      ['exclude', '-draft'],
      ['exclude', 'exclude:*.tmp'],
    ])
    expect(filters[0]).toMatchObject({ op: '>', bytes: 1536 })
    expect(parseQuery('type:folder').pattern).toBe('')
  })

  it('converts units', () => {
    expect(parseQuery('size:=1kb size:=1mb size:=1gb').filters).toMatchObject([
      { bytes: 1024 },
      { bytes: 1024 ** 2 },
      { bytes: 1024 ** 3 },
    ])
  })

  it.each([
    'size:abc',
    'size:>10',
    'size:10mb',
    'size:>mb',
    'size:>10tb',
    'modified:<7',
    'modified:2026-01-01',
    'modified:>2026-02-30',
    'modified:>2026-13-01',
    'modified:>yesterday',
    'type:banana',
    'type:constructor',
    'color:red',
    '-',
    'exclude:',
  ])('treats %s as free text', (token) => {
    expect(parseQuery(token)).toEqual({ pattern: token, filters: [] })
  })

  it('keeps an invalid token in the pattern next to a valid filter', () => {
    expect(parseQuery('report  size:abc type:pdf').pattern).toBe('report size:abc')
  })
})

describe('matchesFilters', () => {
  it('distinguishes = from >= and <= on size boundaries', () => {
    const exact = file('a', { size: 1024 })
    const above = file('b', { size: 1025 })
    expect([passes('size:=1kb', exact), passes('size:>=1kb', exact), passes('size:<=1kb', exact)]).toEqual([true, true, true])
    expect([passes('size:>1kb', exact), passes('size:<1kb', exact)]).toEqual([false, false])
    expect([passes('size:=1kb', above), passes('size:>=1kb', above)]).toEqual([false, true])
  })

  it('compares age in days', () => {
    const aged = (days: number) => file('a', { modified: NOW - days * DAY })
    expect([passes('modified:<7d', aged(6)), passes('modified:<7d', aged(8))]).toEqual([true, false])
    expect([passes('modified:>7d', aged(8)), passes('modified:>7d', aged(7))]).toEqual([true, false])
    expect([passes('modified:=7d', aged(7.9)), passes('modified:=7d', aged(8))]).toEqual([true, false])
  })

  it('compares against a whole local day', () => {
    const start = new Date(2026, 0, 1).getTime()
    const end = new Date(2026, 0, 2).getTime()
    const times = [start - 1, start, end - 1, end]
    const row = (op: string) => times.map((modified) => passes(`modified:${op}2026-01-01`, file('a', { modified })))
    expect(row('<')).toEqual([true, false, false, false])
    expect(row('<=')).toEqual([true, true, true, false])
    expect(row('=')).toEqual([false, true, true, false])
    expect(row('>=')).toEqual([false, true, true, true])
    expect(row('>')).toEqual([false, false, false, true])
  })

  it('hides entries without size or modified from size/date filters', () => {
    for (const query of ['size:>=0kb', 'size:<1gb', 'modified:<9999d', 'modified:>2000-01-01']) {
      expect(passes(query, folder)).toBe(false)
      expect(passes(query, file('locked', { unreadable: true }))).toBe(false)
    }
  })

  it('filters by type and exclusion, combined with AND', () => {
    expect([passes('type:folder', folder), passes('type:folder', file('a.png'))]).toEqual([true, false])
    const query = 'type:image modified:<30d -thumb'
    const modified = NOW - DAY
    expect(passes(query, file('cat.png', { modified }))).toBe(true)
    expect(passes(query, file('cat-THUMB.png', { modified }))).toBe(false)
    expect(passes(query, file('cat.pdf', { modified }))).toBe(false)
    expect(passes(query, file('cat.png', { modified: NOW - 31 * DAY }))).toBe(false)
    expect([passes('exclude:*.tmp', file('a.tmp')), passes('exclude:*.tmp', file('a.tmp.txt'))]).toEqual([false, true])
  })

  it('passes everything with no filters', () => {
    expect(matchesFilters([], folder)).toBe(true)
  })
})
