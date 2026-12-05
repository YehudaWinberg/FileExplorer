// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FileSystemAdapter } from '../lib/fileSystem'
import type { FileSystemEntry, FolderRef, FolderSummaryState } from '../lib/models/entry'
import { ExplorerProvider } from '../state/ExplorerContext'
import { useExplorer } from '../state/useExplorer'
import { useFolderSummary } from '../state/useFolderSummary'
import { DetailsPane } from './DetailsPane'
import { FileList } from './FileList'

// הסריקה עצמה נבדקת בשכבות State ו-lib; כאן נבדקת רק התצוגה של כל מצב.
vi.mock('../state/useFolderSummary', () => ({ useFolderSummary: vi.fn() }))

const root: FolderRef = { id: 'root', name: 'Root', parent: null }
const folderEntry = (name: string): FileSystemEntry => {
  const folder: FolderRef = { id: `root/${name}`, name, parent: root }
  return { id: folder.id, name, kind: 'folder', extension: '', folder }
}
const docs = folderEntry('Documents')
const music = folderEntry('Music')

const adapter: FileSystemAdapter = {
  isSupported: () => true,
  pickFolder: async () => root,
  listEntries: async () => [docs, music],
  listSubfolders: async () => [],
  listNames: async () => [],
  getFile: async (entry) => new File([], entry.name),
}

function Harness() {
  const { actions, location } = useExplorer()
  return (
    <>
      <button type="button" onClick={() => void actions.pickFolder()}>pick</button>
      {location.type === 'folder' && <FileList />}
      <DetailsPane />
    </>
  )
}

const row = (name: string) => within(screen.getByRole('table')).getByText(name)
const pane = () => within(screen.getByRole('complementary', { name: 'פרטי תיקייה' }))

async function selectFolder(state: FolderSummaryState) {
  vi.mocked(useFolderSummary).mockReturnValue(state)
  render(
    <ExplorerProvider adapter={adapter}>
      <Harness />
    </ExplorerProvider>,
  )
  await act(async () => fireEvent.click(screen.getByText('pick')))
  await screen.findByText('Documents')
  await act(async () => fireEvent.click(row('Documents')))
}

const ready = (skipped: number): FolderSummaryState => ({
  status: 'ready',
  summary: { folders: 1234, files: 5678, totalSize: 3 * 1024 ** 3, skipped },
})

afterEach(() => {
  cleanup()
  vi.mocked(useFolderSummary).mockReset()
})

describe('folder summary in the details pane', () => {
  it('shows a loading status and passes the entry folder to the hook as is', async () => {
    await selectFolder({ status: 'loading' })
    expect(pane().getByRole('status').textContent).toBe('מחשב את תוכן התיקייה...')
    expect(pane().queryByText('גודל כולל')).toBeNull()
    expect(vi.mocked(useFolderSummary).mock.lastCall?.[0]).toBe(docs.folder)
  })

  it('shows folder count, file count and total size without a partial note', async () => {
    await selectFolder(ready(0))
    expect(pane().getByText('תיקיות משנה')).toBeTruthy()
    expect(pane().getByText('1,234')).toBeTruthy()
    expect(pane().getByText('5,678')).toBeTruthy()
    expect(pane().getByText('3 GB')).toBeTruthy()
    expect(pane().queryByText(/הסיכום חלקי/)).toBeNull()
    expect(pane().queryByText('מיקום')).toBeNull()
  })

  it('warns when the summary is partial', async () => {
    await selectFolder(ready(2))
    expect(pane().getByText('הסיכום חלקי: 2 פריטים לא נקראו (ייתכן שאין הרשאה).')).toBeTruthy()
  })

  it('shows the error message as an alert', async () => {
    await selectFolder({ status: 'error', message: 'אין הרשאה לקרוא את התיקייה.' })
    expect(pane().getByRole('alert').textContent).toBe('אין הרשאה לקרוא את התיקייה.')
    expect(pane().queryByText('קבצים')).toBeNull()
  })

  it('hides the pane when more than one item is selected', async () => {
    await selectFolder(ready(0))
    await act(async () => fireEvent.click(row('Music'), { ctrlKey: true }))
    expect(screen.queryByRole('complementary')).toBeNull()
  })
})
