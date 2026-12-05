import { FsError, type FileSystemAdapter } from './fileSystem'
import type { FileSystemEntry, FolderRef, FolderSummary } from './models/entry'
import { SKIP_DIRS } from './scanTree'

const MAX_PARALLEL_FILES = 32

/** קריאה ל-adapter עם בדיקת ביטול לפניה ואחריה; אחרי ביטול נזרק `signal.reason` גם אם הקריאה נכשלה. */
async function abortable<T>(signal: AbortSignal, call: () => Promise<T>): Promise<T> {
  signal.throwIfAborted()
  try {
    return await call()
  } finally {
    signal.throwIfAborted()
  }
}

/**
 * סופר תיקיות, קבצים וגודל כולל בכל עומק העץ של `folder`. קריאה בלבד: `listNames` ו-`getFile`.
 * כשל בקריאת `folder` עצמה דוחה את ה-Promise; `FsError` בפריט משנה נספר ב-`skipped`.
 */
export async function summarizeFolder(
  adapter: FileSystemAdapter,
  folder: FolderRef,
  signal: AbortSignal,
): Promise<FolderSummary> {
  const summary: FolderSummary = { folders: 0, files: 0, totalSize: 0, skipped: 0 }

  async function addSize(entry: FileSystemEntry): Promise<void> {
    try {
      const { size } = await abortable(signal, () => adapter.getFile(entry))
      summary.totalSize += size
    } catch (error) {
      if (!(error instanceof FsError)) throw error
      summary.skipped++
    }
  }

  const queue: FolderRef[] = [folder]
  for (let i = 0; i < queue.length; i++) {
    let entries: FileSystemEntry[]
    try {
      entries = await abortable(signal, () => adapter.listNames(queue[i]))
    } catch (error) {
      if (i === 0 || !(error instanceof FsError)) throw error
      summary.skipped++
      continue
    }

    const files: FileSystemEntry[] = []
    for (const entry of entries) {
      if (entry.kind === 'file') {
        files.push(entry)
        continue
      }
      summary.folders++
      if (entry.folder && !SKIP_DIRS.has(entry.name.toLowerCase())) queue.push(entry.folder)
    }

    summary.files += files.length
    // shortcut: מקביליות רק בתוך תיקייה אחת; אם עצים של הרבה תיקיות קטנות איטיים, לעבור ל-pool משותף.
    for (let start = 0; start < files.length; start += MAX_PARALLEL_FILES) {
      await Promise.all(files.slice(start, start + MAX_PARALLEL_FILES).map(addSize))
    }
  }

  signal.throwIfAborted()
  return summary
}
