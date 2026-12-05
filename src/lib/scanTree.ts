import { FsError, type FileSystemAdapter } from './fileSystem'
import type { FileSystemEntry, FolderRef } from './models/entry'
import { scoreMatch, type CompiledPattern } from './utils/pattern'
import { matchesFilters, type SearchFilter } from './utils/query'

/** תיקיות שאינן נסרקות (כבדות ולא מעניינות). הרשימה היחידה, מצומצמת במכוון. */
export const SKIP_DIRS: ReadonlySet<string> = new Set(['node_modules', '.git'])

export interface SearchResult {
  entry: FileSystemEntry
  /** התיקייה שמכילה את הפריט. */
  parent: FolderRef
  /** עומק פריט ישיר בשורש הסריקה הוא 1. */
  depth: number
  /** ציון קרבה שלם 0..95 מ-`scoreMatch` (מחושב בתוך הסריקה, בלי להשפיע על סדר ה-BFS). */
  score: number
}

async function listOrSkip(adapter: FileSystemAdapter, folder: FolderRef): Promise<FileSystemEntry[]> {
  try {
    return await adapter.listNames(folder)
  } catch (error) {
    // תיקייה שאי אפשר לקרוא (הרשאה, נעלמה) מדולגת בשקט; כשל בשורש מסיים בלי תוצאות.
    if (error instanceof FsError) return []
    throw error
  }
}

/** משלים size/modified/mimeType לקובץ, או null כשאי אפשר לקרוא אותו. */
async function detailsOrSkip(adapter: FileSystemAdapter, entry: FileSystemEntry): Promise<FileSystemEntry | null> {
  try {
    const file = await adapter.getFile(entry)
    return { ...entry, size: file.size, modified: file.lastModified, mimeType: file.type || undefined }
  } catch (error) {
    if (error instanceof FsError) return null
    throw error
  }
}

/**
 * סורק את העץ מ-`root` כלפי מטה לפי רמות (BFS) ומחזיר תוצאה אחת לכל yield,
 * כך שפריטים קרובים מגיעים לפני עמוקים. ביטול ה-signal מסיים בלי תוצאות נוספות.
 * `filters` קובעים רק מה מוחזר, לא לאן יורדים.
 * קריאה בלבד: `listNames`, ו-`getFile` רק כשיש מסנן size/modified.
 */
export async function* scanTree(
  adapter: FileSystemAdapter,
  root: FolderRef,
  compiled: CompiledPattern,
  signal: AbortSignal,
  filters: SearchFilter[] = [],
): AsyncGenerator<SearchResult> {
  const nameFilters = filters.filter((f) => f.kind === 'type' || f.kind === 'exclude')
  const detailFilters = filters.filter((f) => f.kind === 'size' || f.kind === 'modified')
  let level: FolderRef[] = [root]
  for (let depth = 1; level.length > 0; depth++) {
    const next: FolderRef[] = []
    for (const parent of level) {
      if (signal.aborted) return
      const entries = await listOrSkip(adapter, parent)
      for (const entry of entries) {
        if (signal.aborted) return
        const score = scoreMatch(compiled, entry, depth)
        if (score !== null && matchesFilters(nameFilters, entry)) {
          if (detailFilters.length === 0) {
            yield { entry, parent, depth, score }
          } else if (entry.kind === 'file') {
            // shortcut: getFile אחד בכל פעם; להקביל במנות אם סינון size/modified בעצים גדולים יהיה איטי.
            const detailed = await detailsOrSkip(adapter, entry)
            if (signal.aborted) return
            if (detailed && matchesFilters(detailFilters, detailed)) yield { entry: detailed, parent, depth, score }
          }
        }
        if (entry.kind === 'folder' && entry.folder && !SKIP_DIRS.has(entry.name.toLowerCase())) {
          next.push(entry.folder)
        }
      }
    }
    level = next
  }
}
