import { relativePath, type FileSystemEntry, type FolderRef } from '../lib/models/entry'
import { getFileKind, getTypeLabel } from '../lib/utils/fileTypes'
import { formatCount, formatSize } from '../lib/utils/format'
import { useExplorer } from '../state/useExplorer'
import { useFolderSummary } from '../state/useFolderSummary'
import { useSearchOptional } from '../state/useSearch'
import { useSelectedEntry } from '../state/selectors'
import { FileInfo } from './FileInfo'
import { FileKindIcon } from './icons'

/** מוצג רק עבור קובץ בודד שנבחר. נשמר לפי מזהה כדי שהמצב יתאפס בין קבצים. */
function FileDetails({ entry, searching }: { entry: FileSystemEntry; searching: boolean }) {
  return (
    <aside className={searching ? 'details details--search' : 'details'} aria-label="פרטי קובץ">
      <div className="details__header">
        <FileKindIcon kind={getFileKind(entry)} size={32} />
        <span className="details__name" title={entry.name}>{entry.name}</span>
      </div>

      {entry.unreadable && (
        <p className="details__note details__note--error" role="alert">לא ניתן לקרוא את הקובץ (ייתכן שאין הרשאה).</p>
      )}

      <FileInfo entry={entry} />
    </aside>
  )
}

/** סיכום תוכן התיקייה (כל העומק). הסריקה והביטול נמצאים ב-useFolderSummary. */
function FolderSummarySection({ folder }: { folder: FolderRef }) {
  const state = useFolderSummary(folder)
  if (state.status === 'loading') return <p className="details__note" role="status">מחשב את תוכן התיקייה...</p>
  if (state.status === 'error') return <p className="details__note details__note--error" role="alert">{state.message}</p>
  const { folders, files, totalSize, skipped } = state.summary
  return (
    <>
      <dl className="details__list">
        <dt>תיקיות משנה</dt>
        <dd>{formatCount(folders)}</dd>
        <dt>קבצים</dt>
        <dd>{formatCount(files)}</dd>
        <dt>גודל כולל</dt>
        <dd>{formatSize(totalSize)}</dd>
      </dl>
      {skipped > 0 && (
        <p className="details__note">הסיכום חלקי: {formatCount(skipped)} פריטים לא נקראו (ייתכן שאין הרשאה).</p>
      )}
    </>
  )
}

/** תיקייה שנבחרה: פרטים וסיכום תוכן, בלי תצוגה מקדימה (FR26). */
function FolderDetails({ entry, searching }: { entry: FileSystemEntry; searching: boolean }) {
  const session = useSearchOptional()?.session
  const parent = session?.results.find((r) => r.entry.id === entry.id)?.parent
  return (
    <aside className={searching ? 'details details--search' : 'details'} aria-label="פרטי תיקייה">
      <div className="details__header">
        <FileKindIcon kind="folder" size={32} />
        <span className="details__name" title={entry.name}>{entry.name}</span>
      </div>
      <dl className="details__list">
        <dt>שם</dt>
        <dd>{entry.name}</dd>
        <dt>סוג</dt>
        <dd>{getTypeLabel(entry)}</dd>
        {parent && (
          <>
            <dt>מיקום</dt>
            <dd>{relativePath(parent, entry.name)}</dd>
          </>
        )}
      </dl>
      {entry.folder && <FolderSummarySection folder={entry.folder} />}
    </aside>
  )
}

export function DetailsPane() {
  const { location } = useExplorer()
  const entry = useSelectedEntry()
  const searching = location.type === 'search'
  if (entry?.kind === 'folder' && (searching || entry.folder)) {
    return <FolderDetails key={entry.id} entry={entry} searching={searching} />
  }
  if (!entry || entry.kind !== 'file') {
    if (!searching) return null
    return (
      <aside className="details details--search" aria-label="פרטי קובץ">
        <p className="details__note">בחרו תוצאה כדי לראות תצוגה מקדימה</p>
      </aside>
    )
  }
  return <FileDetails key={entry.id} entry={entry} searching={searching} />
}
