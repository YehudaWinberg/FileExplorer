export const meta = {
  name: 'audit-hardcoded-colors',
  description:
    'בדיקת קריאה בלבד: האם קומפוננטות React ב-src/ משתמשות רק במשתני צבע מ-src/styles/tokens.css ולא בצבעים קשיחים (Hardcoded Colors). סוכן משנה לכל קומפוננטה, במקביל.',
  phases: ['discover', 'audit', 'summarize'],
}

// ---------------------------------------------------------------------------
// קריאה בלבד: לכל סוכן מותרים אך ורק Read / Grep / Glob. אין Edit, Write או Bash.
// הסקריפט עצמו אינו נוגע במערכת הקבצים; הוא רק מתזמר סוכנים ומאחד תוצאות.
// ---------------------------------------------------------------------------

const READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob'] // ASSUMPTION: אפשרות `tools` של agent() — ראה הערה בדוח
const MODEL = 'claude-haiku-5-5' // ASSUMPTION: אפשרות `model` של agent() — כל הסוכנים רצים עם Haiku
const TOKENS_FILE = 'src/styles/tokens.css'

const RULES = `
RULES (read-only audit — you must NOT modify, create or delete any file):
A "hardcoded color" is any color literal that is not a reference to a CSS token. Flag:
  - hex colors: #fff, #ffffff, #ffffffff
  - rgb()/rgba()/hsl()/hsla()/hwb()/lab()/lch()/oklch()/oklab()/color() with literal values
  - named CSS colors (red, white, black, gray, steelblue, ...) used as a color value
  - inline style objects / template strings with colors (style={{ color: '#333' }})
  - SVG color attributes with literals (fill="#000", stroke="red", stopColor=...)
  - color-mix()/gradients that embed literal colors
  - var(--name) where --name is NOT defined in ${TOKENS_FILE} (an unknown token)
Allowed, never flag:
  - var(--token) where --token IS defined in ${TOKENS_FILE}
  - the keywords: currentColor, transparent, inherit, initial, unset, none
  - the token definitions themselves inside ${TOKENS_FILE}
  - colors inside comments, and non-color numbers/strings that merely look like hex (e.g. an id "#main")
Report exact file, 1-based line number, the offending snippet, and a short Hebrew explanation.
If you are unsure whether something is a color, do not guess: list it under "uncertain".
`

const FINDING_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    completed: { type: 'boolean' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          line: { type: 'integer', minimum: 1 },
          snippet: { type: 'string' },
          kind: {
            type: 'string',
            enum: ['hex', 'rgb-hsl', 'named', 'inline-style', 'svg-attr', 'gradient', 'unknown-token'],
          },
          message: { type: 'string' },
        },
        required: ['file', 'line', 'snippet', 'kind', 'message'],
      },
    },
    uncertain: { type: 'array', items: { type: 'string' } },
  },
  required: ['file', 'completed', 'findings', 'uncertain'],
}

const DISCOVERY_SCHEMA = {
  type: 'object',
  properties: {
    tokens: { type: 'array', items: { type: 'string' } },
    componentFiles: { type: 'array', items: { type: 'string' } },
    cssFiles: { type: 'array', items: { type: 'string' } },
  },
  required: ['tokens', 'componentFiles', 'cssFiles'],
}

// ---------------------------------------------------------------- phase 1
phase('discover')

const discovery = await agent(
  `You are a read-only discovery agent. Do not modify any file.
1. Read ${TOKENS_FILE} and return every CSS custom property name defined there (e.g. "--bg-layer"), without duplicates.
2. Use Glob to list every .tsx file under src/ EXCEPT test files (*.test.tsx, *.test.ts). Use forward slashes, paths relative to the project root.
3. List every .css file under src/ EXCEPT ${TOKENS_FILE}.
Return only the structured result.`,
  { label: 'discover', schema: DISCOVERY_SCHEMA, tools: READ_ONLY_TOOLS, model: MODEL },
)

const tokens = discovery.tokens
const components = discovery.componentFiles
const cssFiles = discovery.cssFiles

// ---------------------------------------------------------------- phase 2
phase('audit')

const componentJobs = components.map((file) => () =>
  agent(
    `Audit ONE React component file for hardcoded colors: ${file}
Read the whole file. Also, if it uses className values, you may Grep the CSS files (${cssFiles.join(', ')}) ONLY to understand context — but report findings only for ${file}; CSS files are audited by a separate agent.
Defined tokens (${tokens.length}): ${tokens.join(', ')}
${RULES}
Set "file" to "${file}" and "completed" to true only after you read the entire file.`,
    { label: file, schema: FINDING_SCHEMA, tools: READ_ONLY_TOOLS, model: MODEL },
  ),
)

// CSS של הקומפוננטות נמצא ב-app.css ולא בקבצי ה-.tsx, לכן סוכן נפרד לכל קובץ CSS.
const cssJobs = cssFiles.map((file) => () =>
  agent(
    `Audit ONE stylesheet for hardcoded colors: ${file}
Read the whole file. Every rule that sets a color-bearing property (color, background, border*, outline, box-shadow, fill, stroke, caret-color, accent-color, text-decoration-color, ...) must use var(--token) or an allowed keyword.
Defined tokens (${tokens.length}): ${tokens.join(', ')}
${RULES}
Set "file" to "${file}" and "completed" to true only after you read the entire file.`,
    { label: file, schema: FINDING_SCHEMA, tools: READ_ONLY_TOOLS, model: MODEL },
  ),
)

// כל הסוכנים רצים במקביל (בכפוף למגבלת המקביליות של ה-runtime).
const results = await parallel([...componentJobs, ...cssJobs])

// ---------------------------------------------------------------- phase 3
phase('summarize')

const expected = [...components, ...cssFiles]
const audited = results.map((r) => r && r.file)
const missing = expected.filter((f) => !audited.includes(f))
const incomplete = results.filter((r) => !r || r.completed !== true).map((r) => (r ? r.file : '(no result)'))

const findings = results.flatMap((r) => (r && r.findings) || [])
const uncertain = results.flatMap((r) => (r && r.uncertain || []).map((u) => `${r.file}: ${u}`))
const complete = missing.length === 0 && incomplete.length === 0

const byFile = {}
for (const f of findings) byFile[f.file] = (byFile[f.file] || 0) + 1

// הסקריפט מחליט לפי הנתונים המובנים בלבד, לא לפי טקסט חופשי של סוכן.
return {
  verdict: !complete ? 'INCOMPLETE' : findings.length === 0 ? 'CLEAN' : 'VIOLATIONS',
  readOnly: true,
  filesExpected: expected.length,
  filesAudited: results.filter((r) => r && r.completed === true).length,
  missing,
  incomplete,
  tokensKnown: tokens.length,
  totalFindings: findings.length,
  findingsPerFile: byFile,
  findings: findings.map((f) => `${f.file}:${f.line} [${f.kind}] ${f.snippet} — ${f.message}`),
  uncertain,
}
