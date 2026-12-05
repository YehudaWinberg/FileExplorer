import type { FolderRef } from '../lib/models/entry'
import type { FileKind } from '../lib/utils/fileTypes'
import type { CompareOp, SearchFilter } from '../lib/utils/query'
import { useExplorer } from '../state/useExplorer'
import { useSearch } from '../state/useSearch'

const KIND_LABELS: Record<FileKind, string> = {
  folder: 'תיקייה',
  image: 'תמונה',
  pdf: 'PDF',
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
  text: 'טקסט',
  code: 'קוד',
  archive: 'תיקייה דחוסה',
  audio: 'שמע',
  video: 'וידאו',
  executable: 'יישום',
  generic: 'קובץ אחר',
}

// מילים ולא סימני השוואה: `<` ו-`>` מתהפכים חזותית ב-RTL. כל תווית היא [לפני הערך, אחרי הערך].
const SIZE: Record<CompareOp, [string, string]> = {
  '>': ['גודל מעל ', ''],
  '<': ['גודל מתחת ל-', ''],
  '>=': ['גודל לפחות ', ''],
  '<=': ['גודל עד ', ''],
  '=': ['גודל בדיוק ', ''],
}
const AGE: Record<CompareOp, [string, string]> = {
  '>': ['שונה לפני יותר מ-', ' ימים'],
  '<': ['שונה לפני פחות מ-', ' ימים'],
  '>=': ['שונה לפני ', ' ימים או יותר'],
  '<=': ['שונה לפני ', ' ימים או פחות'],
  '=': ['שונה לפני ', ' ימים'],
}
const DATE: Record<CompareOp, [string, string]> = {
  '>': ['שונה אחרי ', ''],
  '<': ['שונה לפני ', ''],
  '>=': ['שונה החל מ-', ''],
  '<=': ['שונה עד ', ' (כולל)'],
  '=': ['שונה בתאריך ', ''],
}

function labelParts(filter: SearchFilter): [before: string, value: string, after: string] {
  switch (filter.kind) {
    case 'size': {
      // הערך כפי שהוקלד (כולל היחידה), בלי עיגול.
      const value = filter.token.slice(filter.token.indexOf(filter.op) + filter.op.length)
      return [SIZE[filter.op][0], value, SIZE[filter.op][1]]
    }
    case 'modified': {
      const [before, after] = ('date' in filter ? DATE : AGE)[filter.op]
      return [before, 'date' in filter ? filter.date : String(filter.days), after]
    }
    case 'type':
      return ['סוג: ', KIND_LABELS[filter.fileKind], '']
    case 'exclude':
      return ['ללא: ', filter.text, '']
  }
}

/** המסננים הפעילים בחיפוש; לחיצה מסירה מסנן ומתחילה חיפוש חדש בלעדיו. */
export function FilterChips({ root }: { root: FolderRef }) {
  const { actions: explorer } = useExplorer()
  const { session, actions } = useSearch()
  // `query` קיים רק כשיש מסננים.
  if (!session?.query?.filters.length) return null
  const { pattern, filters } = session.query

  const remove = (index: number) => {
    const next = [pattern, ...filters.filter((_, i) => i !== index).map((f) => f.token)].filter(Boolean).join(' ')
    actions.cancelScheduled()
    if (next) actions.start(next)
    else explorer.goTo({ type: 'folder', folder: root })
  }

  return (
    <div className="filter-chips" role="group" aria-label="מסננים פעילים">
      {filters.map((filter, index) => {
        const [before, value, after] = labelParts(filter)
        const label = `הסרת המסנן ${before}${value}${after}`
        return (
          // מפתח לפי מיקום: הפוקוס נשאר על הכפתור שתופס את מקומו של המסנן שהוסר.
          <button
            key={index}
            type="button"
            className="filter-chip"
            aria-label={label}
            title={label}
            onClick={(event) => {
              // לכפתור האחרון אין מחליף, ולכן הפוקוס עובר לקודם.
              if (index === filters.length - 1) (event.currentTarget.previousElementSibling as HTMLElement | null)?.focus()
              remove(index)
            }}
          >
            <span>
              {before}
              <bdi>{value}</bdi>
              {after}
            </span>
            <span aria-hidden="true">×</span>
          </button>
        )
      })}
    </div>
  )
}
