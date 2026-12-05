// hook מסוג PreToolUse על Edit|Write|MultiEdit|NotebookEdit: חוסם עריכה של סוכן צוות בקובץ שאינו בבעלותו (פלט JSON, exit 0).
// כשל (קלט פגום, owners.json חסר) = deny.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkToolCall, resolveAgentType } from './guard-ownership.mjs'

const here = dirname(fileURLToPath(import.meta.url))

// shortcut: מבנה תצורת הצוות אינו מתועד; אם ישתנה והקובץ לא יימצא, teammate ששמו שונה מסוגו לא ייחסם.
// קובץ קיים ופגום זורק, ולכן חוסם.
function teamMembers(sessionId) {
  const file = join(homedir(), '.claude', 'teams', `session-${String(sessionId).slice(0, 8)}`, 'config.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).members : []
}

// ה-exit מתבצע רק אחרי שהכתיבה ל-stdout הסתיימה, כדי שפלט ה-deny לא יקוטע.
function emitDeny(reason) {
  process.stdout.write(
    `${JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    })}\n`,
    () => process.exit(0),
  )
}

let raw = ''
process.stdin.setEncoding('utf8')
process.stdin.on('error', () => emitDeny('שגיאת קריאה מ-stdin, לכן הפעולה נחסמה.'))
process.stdin.on('data', (chunk) => {
  raw += chunk
})
process.stdin.on('end', () => {
  try {
    const owners = JSON.parse(readFileSync(join(here, 'owners.json'), 'utf8'))
    const root = process.env.CLAUDE_PROJECT_DIR || undefined
    const input = JSON.parse(raw)
    if (input?.agent_type) input.agent_type = resolveAgentType(input.agent_type, teamMembers(input.session_id))
    const { blocked, reason } = checkToolCall(input, owners, root)
    if (blocked) emitDeny(reason)
    else process.exit(0)
  } catch (error) {
    emitDeny(`שגיאה בבדיקת הבעלות (${error instanceof Error ? error.message : 'לא ידועה'}), לכן הפעולה נחסמה.`)
  }
})
