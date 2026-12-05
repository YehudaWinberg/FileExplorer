// לוגיקה טהורה (בלי I/O): האם סוכן רשאי לערוך קובץ לפי owners.json.
// סשן ראשי (בלי agent_type) וסוכנים שאינם ב-owners.json (למשל Explore) לא מוגבלים: ההגבלה חלה רק על סוכני הצוות.
// תבנית שמסתיימת ב-"/" היא תיקייה (קידומת); אחרת קובץ מדויק. מה שלא שייך לאף סוכן שייך לראש הצוות.
import { isAbsolute, relative, resolve } from 'node:path'

const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']
const ALLOW = { blocked: false, reason: '' }
const deny = (reason) => ({ blocked: true, reason })

// נתיב יחסי לשורש הפרויקט עם '/', באותיות קטנות; null אם הנתיב מחוץ לפרויקט.
export function toProjectPath(filePath, root) {
  const rel = relative(resolve(root), resolve(root, filePath))
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null
  return rel.replace(/\\/g, '/').toLowerCase()
}

const matches = (p, pattern) => {
  const pat = pattern.toLowerCase()
  return pat.endsWith('/') ? p.startsWith(pat) : p === pat
}

// כל הסוכנים שמוגדרים כבעלים של הנתיב (בדרך כלל אחד; יותר מאחד = חפיפה בתצורה).
export function ownersOf(projectPath, owners) {
  return Object.entries(owners.agents)
    .filter(([, { owns, except = [] }]) => owns.some((o) => matches(projectPath, o)) && !except.some((e) => matches(projectPath, e)))
    .map(([name]) => name)
}

export function checkEdit(agentType, filePath, root, owners) {
  if (!Object.hasOwn(owners.agents, agentType)) return ALLOW
  if (typeof filePath !== 'string' || filePath.trim() === '') return deny('נתיב הקובץ חסר או לא תקין, לכן העריכה נחסמה.')
  const p = toProjectPath(filePath, root)
  if (p === null) return deny(`הקובץ ${filePath} מחוץ לפרויקט, ולכן ${agentType} לא רשאי לערוך אותו.`)
  const [owner] = ownersOf(p, owners)
  if (owner === agentType) return ALLOW
  return deny(
    `${agentType} לא רשאי לערוך את ${filePath}: הקובץ בבעלות ${owner ?? owners.leader}. ` +
      'שלח לבעלים SendMessage עם שם הקובץ, השינוי המבוקש, הסיבה, ההשפעה על שכבות אחרות וקריטריוני קבלה.',
  )
}

// teammate מדווח ב-agent_type את שמו ולא את סוגו, והבעלות מוגדרת לפי הסוג.
export function resolveAgentType(agentType, members = []) {
  return members.find((m) => m.name === agentType)?.agentType ?? agentType
}

export function checkToolCall(input, owners, fallbackRoot = process.cwd()) {
  if (input === null || typeof input !== 'object') return deny('קלט ה-hook לא תקין, לכן הפעולה נחסמה.')
  if (!EDIT_TOOLS.includes(input.tool_name)) return ALLOW
  if (typeof input.agent_type !== 'string' || input.agent_type === '') return ALLOW
  const args = input.tool_input ?? {}
  return checkEdit(input.agent_type, args.file_path ?? args.notebook_path, input.cwd ?? fallbackRoot, owners)
}
