import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { normalizePattern, type FileSystemEntry, type FolderRef } from '../lib/models/entry'
import { scanTree } from '../lib/scanTree'
import { compilePattern } from '../lib/utils/pattern'
import type { ParsedQuery } from '../lib/utils/query'
import { RESULT_CAP, searchReducer } from './searchReducer'
import { useExplorer } from './useExplorer'
import { SearchContext, type EntryDetails, type SearchActions, type SearchContextValue } from './useSearch'

export const SEARCH_DEBOUNCE_MS = 300

const NO_DETAILS: Record<string, EntryDetails> = {}

/**
 * מחזיק את סשן החיפוש ואת הסריקה שלו. הסריקה מופעלת מאפקט יחיד: כשהמיקום הוא `search`
 * והסשן מתאים לו ועדיין לא הופעלה עבורו ריצה.
 */
export function SearchProvider({ children }: { children: ReactNode }) {
  const { adapter, location, actions: explorer, setUserNavigationHook } = useExplorer()
  const [session, dispatch] = useReducer(searchReducer, null)
  const [loaded, setLoaded] = useState<{ runId: number; byId: Record<string, EntryDetails> }>({ runId: 0, byId: {} })
  const requestedRef = useRef<{ runId: number; ids: Set<string> }>({ runId: 0, ids: new Set() })

  const runIdRef = useRef(0)
  const launchedRunRef = useRef<number | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pausedRef = useRef(false)
  const resumeGateRef = useRef<(() => void) | null>(null)
  const sessionRef = useRef(session)
  useEffect(() => {
    sessionRef.current = session
  })
  const locationRef = useRef(location)
  useEffect(() => {
    locationRef.current = location
  })

  const cancelScheduled = useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])

  const isScheduled = useCallback(() => timerRef.current !== null, [])

  /** משחרר את לולאת הסריקה אם היא ממתינה להמשך. */
  const openResumeGate = useCallback(() => {
    resumeGateRef.current?.()
    resumeGateRef.current = null
  }, [])

  const abortRun = useCallback(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    pausedRef.current = false
    openResumeGate()
  }, [openResumeGate])

  // ניווט יזום של המשתמש: ניקוי הסשן וביטול הריצה באותו אירוע (React מאחד לרינדור אחד).
  useEffect(
    () =>
      setUserNavigationHook(() => {
        cancelScheduled()
        abortRun()
        launchedRunRef.current = null
        dispatch({ type: 'clear' })
      }),
    [setUserNavigationHook, abortRun, cancelScheduled],
  )

  // בעת הסרה (כולל סימולציית StrictMode) מבטלים ריצה פעילה ומאפשרים הפעלה מחדש.
  useEffect(
    () => () => {
      cancelScheduled()
      abortRun()
      launchedRunRef.current = null
    },
    [abortRun, cancelScheduled],
  )

  const begin = useCallback(
    (root: FolderRef, pattern: string): number => {
      abortRun()
      const runId = ++runIdRef.current
      launchedRunRef.current = null
      dispatch({ type: 'start', runId, root, pattern, now: Date.now() })
      return runId
    },
    [abortRun],
  )

  /** מסמן שהמעבר ל-`search` הנוכחי נוצר על ידי `start` עצמו, ולכן אינו מבטל התחלה ממתינה. */
  const startedRef = useRef(false)

  const start = useCallback(
    (pattern: string) => {
      const here = locationRef.current
      const trimmed = pattern.trim()
      if (!trimmed || (here.type !== 'folder' && here.type !== 'search')) return
      const root = here.type === 'folder' ? here.folder : here.root
      begin(root, trimmed)
      startedRef.current = true
      explorer.goTo(
        { type: 'search', root, pattern: trimmed },
        { origin: 'result', replace: here.type === 'search' },
      )
    },
    [begin, explorer],
  )

  const schedule = useCallback(
    (pattern: string) => {
      cancelScheduled()
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        start(pattern)
      }, SEARCH_DEBOUNCE_MS)
    },
    [cancelScheduled, start],
  )

  const pause = useCallback(() => {
    if (sessionRef.current?.status !== 'scanning') return
    pausedRef.current = true
    dispatch({ type: 'pause', runId: sessionRef.current.runId })
  }, [])

  const resume = useCallback(() => {
    if (sessionRef.current?.status !== 'paused') return
    pausedRef.current = false
    dispatch({ type: 'resume', runId: sessionRef.current.runId })
    openResumeGate()
  }, [openResumeGate])

  const sortByScore = useCallback(() => {
    if (sessionRef.current) dispatch({ type: 'sortByScore', runId: sessionRef.current.runId })
  }, [])

  const stop = useCallback(() => {
    cancelScheduled()
    abortRun()
    if (runIdRef.current) dispatch({ type: 'stop', runId: runIdRef.current })
  }, [abortRun, cancelScheduled])

  const runSearch = useCallback(
    async (runId: number, root: FolderRef, pattern: string, query?: ParsedQuery) => {
      const controller = new AbortController()
      controllerRef.current = controller
      const scan = scanTree(adapter, root, compilePattern(query?.pattern ?? pattern), controller.signal, query?.filters)
      let received = 0
      let capped = false
      try {
        while (!controller.signal.aborted) {
          // בהשהיה לא קוראים ל-next(); תוצאה שכבר בדרך (next() שהתחיל) נשמרת בלולאה למטה.
          if (pausedRef.current) {
            await new Promise<void>((resolve) => (resumeGateRef.current = resolve))
            continue
          }
          const step = await scan.next()
          if (step.done || controller.signal.aborted) break
          dispatch({ type: 'result', runId, result: step.value })
          received += 1
          if (received >= RESULT_CAP) {
            // התקרה נאכפת כאן, בצרכן: עוצרים את המחולל ומסמנים `capped`.
            capped = true
            dispatch({ type: 'cap', runId })
            break
          }
        }
      } catch {
        // כשל בלתי צפוי בסריקה מסיים אותה עם מה שנמצא.
      } finally {
        // סגירת המחולל מתבצעת רק כשאין next() פעיל (הקריאות רצות ברצף).
        await scan.return(undefined).catch(() => undefined)
        if (controllerRef.current === controller) pausedRef.current = false
      }
      if (!controller.signal.aborted && !capped) dispatch({ type: 'finished', runId })
    },
    [adapter],
  )

  // האפקט היחיד שמפעיל סריקה (מוגן מהפעלה כפולה גם ב-StrictMode).
  useEffect(() => {
    if (location.type !== 'search') return
    if (
      !session ||
      session.root.id !== location.root.id ||
      normalizePattern(session.pattern) !== normalizePattern(location.pattern)
    ) {
      // ניווט אחורה/קדימה לחיפוש שהסשן שלו נוקה: מתחילים סשן חדש לאותו דפוס.
      begin(location.root, location.pattern)
      return
    }
    if (session.status !== 'scanning' || launchedRunRef.current === session.runId) return
    launchedRunRef.current = session.runId
    void runSearch(session.runId, session.root, session.pattern, session.query)
  }, [location, session, begin, runSearch])

  // יציאה מ-`search` (back/forward) בזמן סריקה משהה אותה ושומרת את הסשן (AD-3).
  // ניווט `user` כבר ניקה את הסשן, ולכן כאן אין מה להשהות.
  const previousTypeRef = useRef(location.type)
  useEffect(() => {
    const left = previousTypeRef.current === 'search' && location.type !== 'search'
    previousTypeRef.current = location.type
    if (left) pause()
  }, [location.type, pause])

  const requestDetails = useCallback(
    (entry: FileSystemEntry) => {
      const runId = runIdRef.current
      if (requestedRef.current.runId !== runId) requestedRef.current = { runId, ids: new Set() }
      if (entry.kind !== 'file' || requestedRef.current.ids.has(entry.id)) return
      requestedRef.current.ids.add(entry.id)
      const store = (extra: EntryDetails) => {
        // תשובה שהגיעה אחרי שהחיפוש הוחלף או נוקה נזרקת.
        if (runIdRef.current !== runId) return
        setLoaded((prev) => ({
          runId,
          byId: { ...(prev.runId === runId ? prev.byId : {}), [entry.id]: extra },
        }))
      }
      adapter.getFile(entry).then(
        (file) => store({ size: file.size, modified: file.lastModified, mimeType: file.type || undefined }),
        () => store({ unreadable: true }),
      )
    },
    [adapter],
  )

  // התחלה ממתינה שייכת למיקום שבו הוקלד הטקסט: ניווט אחר (למשל back/forward) מבטל אותה.
  useEffect(() => {
    if (startedRef.current) startedRef.current = false
    else cancelScheduled()
  }, [location, cancelScheduled])

  // אובייקט הפעולות יציב ואינו תלוי בסשן, כדי שצרכנים לא ירוצו מחדש בכל תוצאה.
  const searchActions = useMemo<SearchActions>(
    () => ({ start, schedule, cancelScheduled, isScheduled, pause, resume, stop, sortByScore }),
    [start, schedule, cancelScheduled, isScheduled, pause, resume, stop, sortByScore],
  )
  const details = session && loaded.runId === session.runId ? loaded.byId : NO_DETAILS
  const value = useMemo<SearchContextValue>(
    () => ({ session, details, actions: searchActions, requestDetails }),
    [session, details, searchActions, requestDetails],
  )
  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>
}
