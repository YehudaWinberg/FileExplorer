import type { FolderRef } from '../lib/models/entry'
import type { SearchResult } from '../lib/scanTree'
import { parseQuery, type ParsedQuery } from '../lib/utils/query'

/**
 * idle אינו סטטוס של סשן (אין סשן). מעברים: scanning <-> paused; scanning/paused -> stopped;
 * scanning/paused -> done; scanning/paused -> capped (הגיעו ל-RESULT_CAP).
 * מ-stopped, done ו-capped אין חזרה; רק `start` חדש.
 */
/** תקרת התוצאות. נאכפת רק בצרכן (SearchProvider), לא ב-`scanTree` (AD-8); משמשת גם לפס ההתקדמות. */
export const RESULT_CAP = 500

export const CAPPED_MESSAGE = `הוצגו ${RESULT_CAP} תוצאות — יש עוד. צמצמו את החיפוש`
export const STOPPED_MESSAGE = 'הסריקה הופסקה — ייתכנו תוצאות נוספות'

export type SearchStatus = 'scanning' | 'paused' | 'done' | 'stopped' | 'capped'

/** רוחב הפס באחוזים: סיום ממלא ל-100%, עצירה והשהיה נשארות ברוחב הנוכחי. */
export function progressPercent(status: SearchStatus, count: number): number {
  return status === 'done' ? 100 : Math.min(count / RESULT_CAP, 1) * 100
}

/** הבעלים היחיד של הדפוס ושל תוצאות החיפוש; סשן אחד (האחרון) בכל רגע. */
export interface SearchSession {
  runId: number
  root: FolderRef
  /** המחרוזת הגולמית כפי שהוקלדה (כולל אופרטורים). */
  pattern: string
  /** `pattern` אחרי ניתוח; מוגדר רק כשיש מסננים. */
  query?: ParsedQuery
  status: SearchStatus
  /** בסדר ההגעה, בלי מיון. */
  results: SearchResult[]
  count: number
  sortedByScore: boolean
}

export type SearchState = SearchSession | null

/** כל action של סריקה נושא `runId`; action עם `runId` שונה מזה שבסשן מתעלמים ממנו. */
export type SearchAction =
  /** `now` הוא נקודת הייחוס של מסנני `modified` יחסיים; הקורא מעביר אותו כדי שה-reducer יהיה דטרמיניסטי. */
  | { type: 'start'; runId: number; root: FolderRef; pattern: string; now?: number }
  | { type: 'result'; runId: number; result: SearchResult }
  | { type: 'finished'; runId: number }
  | { type: 'pause'; runId: number }
  | { type: 'resume'; runId: number }
  | { type: 'stop'; runId: number }
  | { type: 'cap'; runId: number }
  | { type: 'sortByScore'; runId: number }
  | { type: 'clear' }

export function searchReducer(state: SearchState, action: SearchAction): SearchState {
  if (action.type === 'start') {
    const { runId, root, pattern, now } = action
    const parsed = parseQuery(pattern, now)
    const query = parsed.filters.length > 0 ? parsed : undefined
    return { runId, root, pattern, query, status: 'scanning', results: [], count: 0, sortedByScore: false }
  }
  if (action.type === 'clear') return null
  if (!state || state.runId !== action.runId) return state
  switch (action.type) {
    case 'result': {
      // תוצאה שכבר בדרך ברגע ההשהיה נשמרת; תוצאה שחזרה אחרי עצירה או סיום נזרקת.
      if (state.status !== 'scanning' && state.status !== 'paused') return state
      if (state.count >= RESULT_CAP) return state
      return { ...state, results: [...state.results, action.result], count: state.count + 1 }
    }
    case 'finished':
      return state.status === 'scanning' || state.status === 'paused' ? { ...state, status: 'done' } : state
    case 'pause':
      return state.status === 'scanning' ? { ...state, status: 'paused' } : state
    case 'resume':
      // חזרה לסריקה מחזירה את התצוגה לסדר ההגעה (AD-10): הדגל מתאפס.
      return state.status === 'paused' ? { ...state, status: 'scanning', sortedByScore: false } : state
    case 'sortByScore':
      // מיון זמין רק מחוץ ל-scanning ורק כשיש מה למיין.
      return state.status === 'scanning' || state.count === 0 ? state : { ...state, sortedByScore: true }
    case 'cap':
      return state.status === 'scanning' || state.status === 'paused' ? { ...state, status: 'capped' } : state
    case 'stop':
      return state.status === 'scanning' || state.status === 'paused' ? { ...state, status: 'stopped' } : state
  }
}

/** תצוגה נגזרת: ציון יורד במיון יציב, ובשוויון הפריט הרדוד יותר קודם (AD-10). */
export function orderResults(results: SearchResult[], sortedByScore: boolean): SearchResult[] {
  
  if (!sortedByScore) return results
  return [...results].sort((a, b) => b.score - a.score || a.depth - b.depth)
}
