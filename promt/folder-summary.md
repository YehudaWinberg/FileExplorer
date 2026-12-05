# Agent Team – Folder Summary Feature

הפרומט המלא ניתן בסשן; להלן עיקרי הדרישה וההחלטות שאושרו.

## תפקיד
Team Leader של Agent Team עם `core-logic-agent`, `state-agent`, `presentation-agent` (לא Subagents, לא General Purpose). ניהול, חוזים משותפים, אינטגרציה ו-QA בלבד.

## הדרישה
בבחירת תיקייה אחת, `DetailsPane` מציג: מספר תיקיות משנה, מספר קבצים וגודל כולל. Lazy Loading, מצב טעינה, שגיאת הרשאה בעברית, ביטול טעינה קודמת, ללא תוצאה ישנה, UI תגובתי, קריאה בלבד, ללא שינוי ארכיטקטורה ועיצוב.

## שלבים
1. Contract First: `FolderSummary` ב-`models/entry.ts`, `summarizeFolder`, חוזה State↔Presentation; שליחה ב-SendMessage ואישור שלושת הסוכנים.
2. מימוש מקבילי בשלוש השכבות עם בדיקות.
3. אינטגרציה ואימות: `npm run check`, `npm run build`, `git diff --stat`, `git diff`, `git status --short`, יומן ה-Audit.
4. דוח סיום בעברית וסגירת הצוות.

## מגבלות
PowerShell; בלי commit/push; בלי חבילות; בלי שינוי הגדרות סוכנים או hooks; אין לעקוף hooks; עריכה לפי Ownership.

## החלטות שאושרו על ידי המשתמש
- הספירה והגודל כוללים את כל עומק העץ.
- פריט משנה שאי אפשר לקרוא: תוצאה חלקית עם אזהרה. שגיאה מלאה רק כשהתיקייה שנבחרה עצמה חסומה.
- `node_modules` ו-`.git` מדולגות כמו בחיפוש.
