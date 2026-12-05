import type { FileSystemEntry } from '../models/entry'
import { getFileKind, type FileKind } from './fileTypes'
import { compilePattern, matchesPattern, type CompiledPattern } from './pattern'

export type CompareOp = '>' | '<' | '>=' | '<=' | '='

export type SearchFilter =
  /** kb=1024, mb=1024^2, gb=1024^3; `=` משווה בתים במדויק. */
  | { kind: 'size'; token: string; op: CompareOp; bytes: number }
  /** גיל בימים ביחס ל-`now`: `<7d` = חדש מ-7 ימים, `=7d` = גיל שחלקו השלם 7. */
  | { kind: 'modified'; token: string; op: CompareOp; days: number; now: number }
  /** תאריך בזמן מקומי: `start` תחילת היום, `end` תחילת היום הבא (לא כולל). */
  | { kind: 'modified'; token: string; op: CompareOp; date: string; start: number; end: number }
  | { kind: 'type'; token: string; fileKind: FileKind }
  | { kind: 'exclude'; token: string; text: string; compiled: CompiledPattern }

export interface ParsedQuery {
  pattern: string
  filters: SearchFilter[]
}

const UNIT_BYTES: Record<string, number> = { kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }
const DAY_MS = 86_400_000

// Record כדי שהקומפיילר יחייב לעדכן כאן כשנוסף FileKind.
const FILE_KINDS: Record<FileKind, true> = {
  folder: true, image: true, pdf: true, word: true, excel: true, powerpoint: true, text: true,
  code: true, archive: true, audio: true, video: true, executable: true, generic: true,
}
const KIND_NAMES: ReadonlySet<string> = new Set(Object.keys(FILE_KINDS))

const SIZE_TOKEN = /^size:(>=|<=|>|<|=)(\d+(?:\.\d+)?)(kb|mb|gb)$/i
const MODIFIED_TOKEN = /^modified:(>=|<=|>|<|=)(?:(\d+)d|(\d{4})-(\d{2})-(\d{2}))$/i
const TYPE_TOKEN = /^type:([a-z]+)$/i
const EXCLUDE_TOKEN = /^(?:-|exclude:)(.+)$/i

/** מסנן עבור טוקן בודד, או null כשזה טקסט חופשי (אופרטור לא מוכר או ערך לא תקין). */
function parseToken(token: string, now: number): SearchFilter | null {
  const size = SIZE_TOKEN.exec(token)
  if (size) {
    const [, op, amount, unit] = size
    return { kind: 'size', token, op: op as CompareOp, bytes: Number(amount) * UNIT_BYTES[unit.toLowerCase()] }
  }

  const modified = MODIFIED_TOKEN.exec(token)
  if (modified) {
    const [, op, days, year, month, day] = modified
    if (days !== undefined) return { kind: 'modified', token, op: op as CompareOp, days: Number(days), now }
    const start = new Date(Number(year), Number(month) - 1, Number(day))
    // Date מגלגל תאריכים לא קיימים (2026-02-30 => מרץ), לכן מאמתים את הרכיבים.
    if (start.getFullYear() !== Number(year) || start.getMonth() !== Number(month) - 1 || start.getDate() !== Number(day)) {
      return null
    }
    const end = new Date(Number(year), Number(month) - 1, Number(day) + 1)
    return { kind: 'modified', token, op: op as CompareOp, date: `${year}-${month}-${day}`, start: start.getTime(), end: end.getTime() }
  }

  const type = TYPE_TOKEN.exec(token)?.[1].toLowerCase()
  if (type && KIND_NAMES.has(type)) return { kind: 'type', token, fileKind: type as FileKind }

  const text = EXCLUDE_TOKEN.exec(token)?.[1]
  if (text) return { kind: 'exclude', token, text, compiled: compilePattern(text) }

  return null
}

/** מפרק שאילתה לדפוס חופשי ולמסננים. לא זורק לעולם. בלי מסננים הדפוס הוא `raw.trim()` כמות שהוא. */
export function parseQuery(raw: string, now: number = Date.now()): ParsedQuery {
  const free: string[] = []
  const filters: SearchFilter[] = []
  for (const token of raw.trim().split(/\s+/)) {
    const filter = parseToken(token, now)
    if (filter) filters.push(filter)
    else free.push(token)
  }
  return { pattern: filters.length === 0 ? raw.trim() : free.join(' '), filters }
}

function compare(value: number, op: CompareOp, target: number): boolean {
  switch (op) {
    case '>':
      return value > target
    case '<':
      return value < target
    case '>=':
      return value >= target
    case '<=':
      return value <= target
    case '=':
      return value === target
  }
}

function matchesFilter(filter: SearchFilter, entry: FileSystemEntry): boolean {
  switch (filter.kind) {
    case 'type':
      return getFileKind(entry) === filter.fileKind
    case 'exclude':
      return !matchesPattern(filter.compiled, entry)
    case 'size':
      // תיקיות וקבצים שלא נקראו חסרי size: מסנן גודל לא מציג אותם (החלטה מכוונת).
      return entry.size !== undefined && compare(entry.size, filter.op, filter.bytes)
    case 'modified': {
      // כנ"ל לגבי modified: בלי תאריך אין התאמה.
      const { modified } = entry
      if (modified === undefined) return false
      if ('days' in filter) {
        const age = (filter.now - modified) / DAY_MS
        return compare(filter.op === '=' ? Math.floor(age) : age, filter.op, filter.days)
      }
      switch (filter.op) {
        case '>':
          return modified >= filter.end
        case '<':
          return modified < filter.start
        case '>=':
          return modified >= filter.start
        case '<=':
          return modified < filter.end
        case '=':
          return modified >= filter.start && modified < filter.end
      }
    }
  }
}

/** האם הפריט עובר את כל המסננים (AND). רשימה ריקה = עובר. */
export function matchesFilters(filters: SearchFilter[], entry: FileSystemEntry): boolean {
  return filters.every((filter) => matchesFilter(filter, entry))
}
