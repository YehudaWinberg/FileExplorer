import { useEffect, useState } from 'react'
import { FsError, type FileSystemAdapter } from '../lib/fileSystem'
import type { FolderRef, FolderSummaryState } from '../lib/models/entry'
import { summarizeFolder } from '../lib/summarizeFolder'
import { useExplorer } from './useExplorer'

const LOADING: FolderSummaryState = { status: 'loading' }

/**
 * סיכום תיקייה (כל העומק), מחושב רק כשה-hook מורכב. `folder` מושווה לפי זהות אובייקט:
 * יש להעביר את `entry.folder` עצמו, ולא לבנות אובייקט חדש בכל רינדור.
 */
export function useFolderSummary(folder: FolderRef): FolderSummaryState {
  const { adapter } = useExplorer()
  const [result, setResult] = useState<{
    adapter: FileSystemAdapter
    folder: FolderRef
    state: FolderSummaryState
  } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const store = (state: FolderSummaryState) => {
      if (!controller.signal.aborted) setResult({ adapter, folder, state })
    }
    summarizeFolder(adapter, folder, controller.signal).then(
      (summary) => store({ status: 'ready', summary }),
      (error: unknown) =>
        store({
          status: 'error',
          message: error instanceof FsError ? error.message : 'לא ניתן לחשב את סיכום התיקייה.',
        }),
    )
    return () => {
      controller.abort()
      // בלי איפוס, חזרה לאותה תיקייה (A→B→A) הייתה מציגה תוצאה מריצה קודמת.
      setResult(null)
    }
  }, [adapter, folder])

  // תוצאה של תיקייה אחרת מסוננת כבר ברינדור, לפני שהאפקט רץ.
  return result?.folder === folder && result.adapter === adapter ? result.state : LOADING
}
