// @vitest-environment jsdom
// אינטגרציה של שלוש השכבות: FileSystemAdapter בזיכרון → summarizeFolder → useFolderSummary → DetailsPane.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DetailsPane } from './components/DetailsPane'
import { FileList } from './components/FileList'
import { FsError, type FileSystemAdapter } from './lib/fileSystem'
import type { FileSystemEntry, FolderRef } from './lib/models/entry'
import { ExplorerProvider } from './state/ExplorerContext'
import { SearchProvider } from './state/SearchContext'
import { useExplorer } from './state/useExplorer'

const root: FolderRef = { id: 'Root', name: 'Root', parent: null }

/** תוכן לפי מזהה תיקייה; תיקייה שאין לה רשומה נזרקת כ-`permission`. */
const listings: Record<string, FileSystemEntry[]> = {}
const sizes: Record<string, number> = {}

function addDir(parent: FolderRef, name: string, locked = false): FolderRef {
  const folder: FolderRef = { id: `${parent.id}/${name}`, name, parent }
  ;(listings[parent.id] ??= []).push({ id: folder.id, name, kind: 'folder', extension: '', folder })
  if (!locked) listings[folder.id] = []
  return folder
}

function addFile(parent: FolderRef, name: string, size: number) {
  const id = `${parent.id}/${name}`
  ;(listings[parent.id] ??= []).push({ id, name, kind: 'file', extension: 'bin' })
  sizes[id] = size
}

addDir(root, 'Empty')
const full = addDir(root, 'Full')
addFile(full, 'a.bin', 1024)
const sub = addDir(full, 'Sub')
addFile(sub, 'b.bin', 2048)
addFile(addDir(sub, 'Deeper'), 'c.bin', 1024)
addFile(addDir(full, 'node_modules'), 'ignored.bin', 999_999)
addDir(root, 'Locked', true)
const partial = addDir(root, 'Partial')
addFile(partial, 'ok.bin', 1024)
addDir(partial, 'Secret', true)
const slow = addDir(root, 'Slow')
addFile(addDir(slow, 'SlowChild'), 'late.bin', 5000)

/** מזהי התיקיות שנקראו לסיכום, לפי סדר. */
let reads: string[]
let release: () => void
let gate: Promise<void>

const adapter: FileSystemAdapter = {
  isSupported: () => true,
  pickFolder: async () => root,
  listEntries: async (folder) => listings[folder.id] ?? [],
  listSubfolders: async () => [],
  listNames: async (folder) => {
    reads.push(folder.id)
    if (folder.id === slow.id) await gate
    const entries = listings[folder.id]
    if (!entries) throw new FsError('permission', 'אין הרשאת גישה לתיקייה.')
    return entries
  },
  getFile: async (entry) => new File([new Uint8Array(sizes[entry.id])], entry.name),
}

function Harness() {
  const { location, actions } = useExplorer()
  return (
    <>
      <button type="button" onClick={() => void actions.pickFolder()}>pick</button>
      {location.type === 'folder' && <FileList />}
      <DetailsPane />
    </>
  )
}

const pane = () => screen.getByRole('complementary', { name: 'פרטי תיקייה' })
const select = (name: string) => fireEvent.click(within(screen.getByRole('table')).getByText(name))
const value = (label: string) => within(pane()).getByText(label).nextElementSibling?.textContent
const totals = () => [value('תיקיות משנה'), value('קבצים'), value('גודל כולל')]
const ready = () => waitFor(() => within(pane()).getByText('גודל כולל'))
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
const slowScanStarted = () => waitFor(() => expect(reads).toContain(slow.id))

async function open() {
  render(
    <ExplorerProvider adapter={adapter}>
      <SearchProvider>
        <Harness />
      </SearchProvider>
    </ExplorerProvider>,
  )
  fireEvent.click(screen.getByText('pick'))
  await screen.findByText('Full')
}

beforeEach(() => {
  reads = []
  gate = new Promise<void>((resolve) => (release = resolve))
})

afterEach(cleanup)

describe('folder summary: integration', () => {
  it('is lazy: nothing is scanned before a selection', async () => {
    await open()
    await settle()
    expect(reads).toEqual([])
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('shows zeros for an empty folder', async () => {
    await open()
    select('Empty')
    await ready()
    expect(totals()).toEqual(['0', '0', '0 KB'])
  })

  it('counts the whole depth and does not descend into node_modules', async () => {
    await open()
    select('Full')
    await ready()
    expect(totals()).toEqual(['3', '3', '4 KB'])
    expect(reads).not.toContain('Root/Full/node_modules')
  })

  it('shows a Hebrew permission error when the selected folder is locked', async () => {
    await open()
    select('Locked')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('אין הרשאת גישה לתיקייה.')
  })

  it('shows a partial result with a warning when a subfolder is locked', async () => {
    await open()
    select('Partial')
    await ready()
    expect(totals()).toEqual(['1', '1', '1 KB'])
    expect(pane().textContent).toContain('הסיכום חלקי: 1 פריטים לא נקראו')
  })

  it('cancels the previous scan on a quick switch and never shows its late result', async () => {
    await open()
    select('Slow')
    expect(within(pane()).getByRole('status').textContent).toBe('מחשב את תוכן התיקייה...')
    await slowScanStarted()
    select('Empty')
    await ready()
    await act(async () => release())
    await settle()
    expect(reads).not.toContain('Root/Slow/SlowChild')
    expect(totals()).toEqual(['0', '0', '0 KB'])
    expect(pane().textContent).not.toContain('Slow')
  })

  it('cancels the scan when the selection is cleared by opening a folder', async () => {
    await open()
    select('Slow')
    await slowScanStarted()
    fireEvent.doubleClick(within(screen.getByRole('table')).getByText('Empty'))
    await act(async () => release())
    await settle()
    expect(reads).not.toContain('Root/Slow/SlowChild')
    expect(screen.queryByRole('complementary')).toBeNull()
  })
})
