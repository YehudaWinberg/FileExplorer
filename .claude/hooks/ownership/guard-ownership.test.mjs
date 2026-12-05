import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { checkToolCall, ownersOf, resolveAgentType, toProjectPath } from './guard-ownership.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..', '..', '..')
const owners = JSON.parse(readFileSync(join(here, 'owners.json'), 'utf8'))
const edit = (agent_type, file_path, tool_name = 'Edit') => ({ tool_name, agent_type, cwd: root, tool_input: { file_path } })
const blocked = (input) => checkToolCall(input, owners).blocked

describe('בעלות לפי owners.json', () => {
  it('כל סוכן עורך את שלו', () => {
    expect(blocked(edit('presentation-agent', 'src/components/FileList.tsx'))).toBe(false)
    expect(blocked(edit('presentation-agent', join(root, 'src', 'styles', 'app.css')))).toBe(false)
    expect(blocked(edit('state-agent', 'src/state/searchReducer.ts', 'Write'))).toBe(false)
    expect(blocked(edit('core-logic-agent', 'src/lib/utils/pattern.ts'))).toBe(false)
  })
  it('חוסם קובץ של סוכן אחר ומציין את הבעלים', () => {
    const r = checkToolCall(edit('presentation-agent', 'src/state/searchReducer.ts'), owners)
    expect(r.blocked).toBe(true)
    expect(r.reason).toContain('state-agent')
  })
  it('חוזים וקבצים משותפים שייכים לראש הצוות', () => {
    for (const f of ['src/lib/models/entry.ts', 'src/lib/fileSystem.ts', 'src/lib/testFixtures.ts', 'src/state/useExplorer.ts', 'src/state/useSearch.ts', 'src/App.tsx', 'src/components/FileSearch.test.tsx', 'package.json', '.oxlintrc.json']) {
      for (const agent of Object.keys(owners.agents)) expect(blocked(edit(agent, f)), `${agent} ${f}`).toBe(true)
    }
  })
  it('ניסיונות עקיפה בנתיב נחסמים', () => {
    expect(blocked(edit('core-logic-agent', 'src/lib/../state/searchReducer.ts'))).toBe(true)
    expect(blocked(edit('core-logic-agent', 'src\\lib\\..\\components\\FileList.tsx'))).toBe(true)
    expect(blocked(edit('core-logic-agent', 'SRC/LIB/models/entry.ts'))).toBe(true)
    expect(blocked(edit('core-logic-agent', '../outside.ts'))).toBe(true)
    expect(blocked(edit('core-logic-agent', ''))).toBe(true)
  })
  it('סשן ראשי, סוכנים אחרים וכלי קריאה לא מוגבלים', () => {
    expect(blocked({ tool_name: 'Edit', cwd: root, tool_input: { file_path: 'package.json' } })).toBe(false)
    expect(blocked(edit('Explore', 'package.json'))).toBe(false)
    expect(blocked(edit('state-agent', 'package.json', 'Read'))).toBe(false)
  })
  it('קלט לא תקין נחסם', () => {
    expect(checkToolCall(null, owners).blocked).toBe(true)
  })
  it('toProjectPath מחזיר null מחוץ לפרויקט', () => {
    expect(toProjectPath('../x', root)).toBeNull()
  })
})

describe('כיסוי הקבצים בפרויקט', () => {
  it('אף קובץ מתויק בגיט לא שייך ליותר מסוכן אחד', () => {
    const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
    const overlaps = files.filter((f) => ownersOf(f.toLowerCase(), owners).length > 1)
    expect(overlaps).toEqual([])
  })
})

describe('הסקריפט כ-hook', () => {
  const script = join(here, 'ownership-guard.mjs')
  const run = (input) => spawnSync(process.execPath, [script], { input, encoding: 'utf8', timeout: 10000 })
  it('deny בפלט JSON ל-exit 0 כשסוכן עורך קובץ זר', () => {
    const r = run(JSON.stringify(edit('presentation-agent', 'src/lib/pdf.ts')))
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })
  it('פלט ריק כשמותר', () => {
    const r = run(JSON.stringify(edit('presentation-agent', 'src/components/Toolbar.tsx')))
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
  })
  it('קלט פגום נחסם', () => {
    expect(JSON.parse(run('not json').stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })
})

describe('teammate ששמו שונה מסוגו', () => {
  const script = join(here, 'ownership-guard.mjs')
  const session_id = 'abcd1234-0000'
  // תיקיית בית זמנית עם תצורת צוות; homedir() קורא USERPROFILE ב-Windows ו-HOME אחרת.
  const runWithTeam = (config, input) => {
    const home = mkdtempSync(join(tmpdir(), 'ownership-'))
    try {
      const dir = join(home, '.claude', 'teams', 'session-abcd1234')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'config.json'), config)
      return spawnSync(process.execPath, [script], {
        input: JSON.stringify({ ...input, session_id }),
        env: { ...process.env, HOME: home, USERPROFILE: home },
        encoding: 'utf8',
        timeout: 10000,
      })
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  }
  const team = JSON.stringify({ members: [{ name: 'state', agentType: 'state-agent' }] })
  const decision = (r) => (r.stdout === '' ? 'allow' : JSON.parse(r.stdout).hookSpecificOutput.permissionDecision)

  it('resolveAgentType מתרגם שם לסוג ומשאיר ערך לא מוכר', () => {
    expect(resolveAgentType('state', JSON.parse(team).members)).toBe('state-agent')
    expect(resolveAgentType('Explore', JSON.parse(team).members)).toBe('Explore')
  })
  it('נחסם בקובץ זר ומותר בקובץ שלו', () => {
    expect(decision(runWithTeam(team, edit('state', 'src/lib/scanTree.ts')))).toBe('deny')
    expect(decision(runWithTeam(team, edit('state', 'src/state/searchReducer.ts')))).toBe('allow')
  })
  it('תצורת צוות פגומה חוסמת', () => {
    expect(decision(runWithTeam('not json', edit('state', 'src/state/searchReducer.ts')))).toBe('deny')
  })
})
