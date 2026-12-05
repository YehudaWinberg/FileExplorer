// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FsError, type FileSystemAdapter } from '../lib/fileSystem'
import type { FolderRef, FolderSummary, FolderSummaryState } from '../lib/models/entry'
import { summarizeFolder } from '../lib/summarizeFolder'
import { ExplorerProvider } from './ExplorerContext'
import { useFolderSummary } from './useFolderSummary'

vi.mock('../lib/summarizeFolder', () => ({ summarizeFolder: vi.fn() }))

const a: FolderRef = { id: 'a', name: 'a', parent: null }
const b: FolderRef = { id: 'b', name: 'b', parent: null }
const summary = (files: number): FolderSummary => ({ folders: 0, files, totalSize: 0, skipped: 0 })

const adapter: FileSystemAdapter = {
  isSupported: () => true,
  pickFolder: async () => null,
  listEntries: async () => [],
  listSubfolders: async () => [],
  listNames: async () => [],
  getFile: async () => new File([], 'x'),
}

interface Run {
  folder: FolderRef
  signal: AbortSignal
  resolve: (value: FolderSummary) => void
  reject: (error: unknown) => void
}
let runs: Run[] = []
let seen: { folder: FolderRef; state: FolderSummaryState }[] = []

function Probe({ folder }: { folder: FolderRef }) {
  const state = useFolderSummary(folder)
  seen.push({ folder, state })
  return null
}

const tree = (folder: FolderRef, strict = false) => {
  const inner = (
    <ExplorerProvider adapter={adapter}>
      <Probe folder={folder} />
    </ExplorerProvider>
  )
  return strict ? <StrictMode>{inner}</StrictMode> : inner
}

const current = () => seen[seen.length - 1].state

beforeEach(() => {
  runs = []
  seen = []
  vi.mocked(summarizeFolder).mockReset()
  vi.mocked(summarizeFolder).mockImplementation(
    (_adapter, folder, signal) =>
      new Promise((resolve, reject) => runs.push({ folder, signal, resolve, reject })),
  )
})
afterEach(cleanup)

describe('useFolderSummary', () => {
  it('goes from loading to ready, and does not restart on rerender', async () => {
    const view = render(tree(a))
    expect(current()).toEqual({ status: 'loading' })
    await act(async () => runs[0].resolve(summary(3)))
    expect(current()).toEqual({ status: 'ready', summary: summary(3) })
    view.rerender(tree(a))
    expect(runs).toHaveLength(1)
  })

  it('shows the FsError message', async () => {
    render(tree(a))
    await act(async () => runs[0].reject(new FsError('permission', 'אין הרשאת גישה לתיקייה.')))
    expect(current()).toEqual({ status: 'error', message: 'אין הרשאת גישה לתיקייה.' })
  })

  it('shows a generic message for other errors', async () => {
    render(tree(a))
    await act(async () => runs[0].reject(new Error('boom')))
    expect(current()).toEqual({ status: 'error', message: 'לא ניתן לחשב את סיכום התיקייה.' })
  })

  it('aborts the previous run on a quick switch and ignores its late result', async () => {
    const view = render(tree(a))
    view.rerender(tree(b))
    expect(runs[0].signal.aborted).toBe(true)
    expect(runs[1].signal.aborted).toBe(false)
    await act(async () => runs[1].resolve(summary(2)))
    await act(async () => runs[0].resolve(summary(1)))
    expect(current()).toEqual({ status: 'ready', summary: summary(2) })
  })

  it('never returns an old result for a new folder, including A -> B -> A', async () => {
    const view = render(tree(a))
    await act(async () => runs[0].resolve(summary(1)))
    seen = []
    view.rerender(tree(b))
    view.rerender(tree(a))
    expect(seen.every((s) => s.state.status === 'loading')).toBe(true)
  })

  it('aborts on unmount', () => {
    const view = render(tree(a))
    view.unmount()
    expect(runs[0].signal.aborted).toBe(true)
  })

  it('works under StrictMode', async () => {
    render(tree(a, true))
    const live = runs.filter((r) => !r.signal.aborted)
    expect(live).toHaveLength(1)
    await act(async () => live[0].resolve(summary(5)))
    expect(current()).toEqual({ status: 'ready', summary: summary(5) })
  })
})
