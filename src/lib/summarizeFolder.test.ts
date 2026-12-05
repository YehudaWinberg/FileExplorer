import { describe, expect, it } from 'vitest'
import { FsError, type FileSystemAdapter, type FsErrorCode } from './fileSystem'
import type { FileSystemEntry, FolderRef } from './models/entry'
import { summarizeFolder } from './summarizeFolder'

/** קובץ: מספר הוא הגודל, שגיאה נזרקת מ-getFile. תיקייה: Dir, או שגיאה שנזרקת מ-listNames. */
type Dir = { [name: string]: number | Error | Dir | { fail: Error } }

const fsError = (code: FsErrorCode) => new FsError(code, `err-${code}`)

function memoryAdapter(tree: Dir | { fail: Error }, onCall: (id: string) => void = () => {}) {
  const dirs = new Map<string, Dir | { fail: Error }>([['root', tree]])
  const sizes = new Map<string, number | Error>()
  const calls: string[] = []
  let active = 0
  const stats = { maxActive: 0 }
  const adapter = {
    async listNames(folder: FolderRef): Promise<FileSystemEntry[]> {
      calls.push(folder.id)
      onCall(folder.id)
      const dir = dirs.get(folder.id)!
      if (dir.fail instanceof Error) throw dir.fail
      return Object.entries(dir as Dir).map(([name, node]): FileSystemEntry => {
        const id = `${folder.id}/${name}`
        if (typeof node === 'number' || node instanceof Error) {
          sizes.set(id, node)
          return { id, name, kind: 'file', extension: '' }
        }
        dirs.set(id, node as Dir)
        return { id, name, kind: 'folder', extension: '', folder: { id, name, parent: folder } }
      })
    },
    async getFile(entry: FileSystemEntry): Promise<File> {
      calls.push(entry.id)
      onCall(entry.id)
      stats.maxActive = Math.max(stats.maxActive, ++active)
      await new Promise((resolve) => setTimeout(resolve, 0))
      active--
      const size = sizes.get(entry.id)!
      if (size instanceof Error) throw size
      return { size } as File
    },
  } as unknown as FileSystemAdapter
  const root: FolderRef = { id: 'root', name: 'root', parent: null }
  return { adapter, root, calls, stats }
}

function run(tree: Dir | { fail: Error }) {
  const { adapter, root } = memoryAdapter(tree)
  return summarizeFolder(adapter, root, new AbortController().signal)
}

describe('summarizeFolder', () => {
  it('returns zeros for an empty folder', async () => {
    await expect(run({})).resolves.toEqual({ folders: 0, files: 0, totalSize: 0, skipped: 0 })
  })

  it('counts folders, files and bytes at every depth', async () => {
    const tree: Dir = { a: 1, b: 2, sub: { c: 4, deeper: { d: 8, empty: {} } } }
    await expect(run(tree)).resolves.toEqual({ folders: 3, files: 4, totalSize: 15, skipped: 0 })
  })

  it('counts skipped directories without scanning them, case-insensitively', async () => {
    const { adapter, root, calls } = memoryAdapter({ Node_Modules: { x: 100 }, '.git': { y: 100 }, a: 1 })
    const result = await summarizeFolder(adapter, root, new AbortController().signal)
    expect(result).toEqual({ folders: 2, files: 1, totalSize: 1, skipped: 0 })
    expect(calls).toEqual(['root', 'root/a'])
  })

  it('scans the selected folder even when its name is in SKIP_DIRS', async () => {
    const { adapter } = memoryAdapter({ a: 3 })
    const selected: FolderRef = { id: 'root', name: 'node_modules', parent: null }
    await expect(summarizeFolder(adapter, selected, new AbortController().signal)).resolves.toMatchObject({ totalSize: 3 })
  })

  it.each(['permission', 'not-found'] as const)('rejects with the same error when the selected folder fails (%s)', async (code) => {
    const error = fsError(code)
    await expect(run({ fail: error })).rejects.toBe(error)
  })

  it('returns a partial result when sub items cannot be read', async () => {
    const tree: Dir = {
      ok: 5,
      locked: { fail: fsError('permission') },
      gone: fsError('not-found'),
      denied: fsError('permission'),
      sub: { also: 7 },
    }
    await expect(run(tree)).resolves.toEqual({ folders: 2, files: 4, totalSize: 12, skipped: 3 })
  })

  it.each<[string, Dir]>([
    ['subfolder', { sub: { fail: new TypeError('boom') } }],
    ['file', { a: new TypeError('boom') }],
  ])('rejects on a non-FsError from a %s', async (_, tree) => {
    await expect(run(tree)).rejects.toThrow('boom')
  })

  it('reads at most 32 files at once and sums all of them', async () => {
    const tree: Dir = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`f${i}`, 1]))
    const { adapter, root, stats } = memoryAdapter(tree)
    const result = await summarizeFolder(adapter, root, new AbortController().signal)
    expect(result).toMatchObject({ files: 100, totalSize: 100 })
    expect(stats.maxActive).toBe(32)
  })

  it('makes no adapter calls when already aborted', async () => {
    const { adapter, root, calls } = memoryAdapter({ a: 1 })
    const signal = AbortSignal.abort()
    await expect(summarizeFolder(adapter, root, signal)).rejects.toBe(signal.reason)
    expect(calls).toEqual([])
  })

  it.each<[string, Dir | { fail: Error }, string, string[]]>([
    ['listing the selected folder', { sub: {} }, 'root', ['root']],
    ['a listing that also fails', { fail: fsError('permission') }, 'root', ['root']],
    ['listing the last subfolder', { sub: {} }, 'root/sub', ['root', 'root/sub']],
    ['reading a file', { a: 1, sub: {} }, 'root/a', ['root', 'root/a']],
  ])('rejects with signal.reason and stops when aborted while %s', async (_, tree, abortAt, expected) => {
    const controller = new AbortController()
    const { adapter, root, calls } = memoryAdapter(tree, (id) => {
      if (id === abortAt) controller.abort()
    })
    const error = await summarizeFolder(adapter, root, controller.signal).catch((e: unknown) => e)
    expect(error).toBe(controller.signal.reason)
    expect(calls).toEqual(expected)
  })

  it('starts no further file reads after abort', async () => {
    const tree: Dir = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`f${i}`, 1]))
    const controller = new AbortController()
    const { adapter, root, calls } = memoryAdapter(tree, (id) => {
      if (id === 'root/f4') controller.abort()
    })
    const error = await summarizeFolder(adapter, root, controller.signal).catch((e: unknown) => e)
    expect(error).toBe(controller.signal.reason)
    expect(calls).toHaveLength(6)
  })
})
