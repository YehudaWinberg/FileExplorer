**Task:** חיפוש מתקדם — מסננים ותחביר שאילתה מעל מנוע החיפוש הקיים. ענף חדש: `feat/advanced-search-filters` (לא עובדים על main).

**רקע (קיים, לא לשכתב):**
- `src/lib/scanTree.ts` — סריקת BFS, מחזירה `SearchResult { entry, parent, depth, score }`.
- `src/lib/utils/pattern.ts` — `compilePattern`, `matchesPattern`, `scoreMatch` (`*`, `?`, סיומת `*.xxx`).
- `src/state/searchReducer.ts` — `SearchSession` הוא הבעלים היחיד של הדפוס והתוצאות; כל action נושא `runId`.
- `src/components/SearchBox.tsx` — תיבת החיפוש בשורת הכתובת, עם debounce דרך `search.schedule`.
- `FileSystemEntry` כבר כולל `size`, `modified`, `kind`, `extension`, `mimeType`.

**המטרה:** המשתמש יכול לצמצם חיפוש לפי מטא-דאטה, בלי לשבור את החיפוש הרגיל.

**תחביר (טקסט חופשי + אופרטורים, מופרדים ברווח):**
- `report size:>10mb` — גודל (`>`, `<`, `>=`, `<=`, `=`; יחידות `kb`/`mb`/`gb`).
- `modified:<7d` / `modified:>2026-01-01` — תאריך שינוי (ימים אחורה או תאריך מוחלט).
- `type:image` / `type:folder` — סוג, על בסיס `getTypeOptions` הקיים ב-`src/lib/utils`.
- `-draft` או `exclude:*.tmp` — החרגת שמות.
- אופרטור לא מוכר או ערך לא תקין = מטופל כטקסט חופשי, בלי קריסה ובלי תוצאות ריקות שקטות.

**חלוקה לפי שכבות (לפי בעלות הסוכנים):**
1. `src/lib/utils/query.ts` (core-logic-agent) — `parseQuery(raw)` מחזיר `{ pattern, filters }`, ו-`matchesFilters(filters, entry)`. פונקציות טהורות, בלי React.
2. `scanTree` מקבל את המסננים וסוכם אותם **לפני** ה-`yield`. סדר ה-BFS והתנהגות ה-`signal` לא משתנים.
3. `src/state` (state-agent) — `SearchSession` שומר את השאילתה המנותחת. `Location` מסוג search ממשיך לשאת מחרוזת, כדי ש-back/forward ו-`sameLocation` ימשיכו לעבוד.
4. `src/components` (presentation-agent) — chips מעל טבלת התוצאות שמראים אילו מסננים פעילים, עם הסרה בלחיצה. טקסט בעברית, צבעים רק מ-`tokens.css`, RTL.

**אילוצים:**
- קריאה בלבד: אין כתיבה, מחיקה או רשת. אין ספריות חדשות.
- תיקיות ללא `size`/`modified`: מסנן גודל או תאריך לא מציג אותן (החלטה שתתועד בקוד).
- שאילתה בלי אופרטורים חייבת להתנהג בדיוק כמו היום (בדיקות קיימות ירוקות ללא שינוי).
- אין חיפוש בתוכן קבצים ואין regex במשימה הזו.

**קריטריוני קבלה (נבדקים):**
- `*.pdf size:>1mb` מחזיר רק PDF גדולים מ-1MB.
- `type:image modified:<30d -thumb` עובד בשלושת האופרטורים יחד.
- `size:abc` מטופל כטקסט חופשי ולא זורק שגיאה.
- UT ל-`parseQuery` ול-`matchesFilters` (כולל גבולות: `=` מול `>=`, תאריך לא חוקי, יחידה חסרה) + בדיקת אינטגרציה אחת ב-`FileSearch.test.tsx`.
- `npm test` ו-oxlint עוברים; בסוף הסבר בעברית על השינויים.

**לא לבצע commit/push/PR בלי בקשה מפורשת.**
