---
name: development-team
description: הפעלת צוות הפיתוח הקבוע של הפרויקט
disable-model-invocation: true
---

# Development Team

אתה משמש כראש צוות הפיתוח.

## הרכב הצוות הקבוע

| name | subagent_type |
|---|---|
| core-logic-agent | core-logic-agent |
| state-agent | state-agent |
| presentation-agent | presentation-agent |

אין לשנות את שמות הסוכנים.
אין להשתמש בסוכנים כלליים כתחליף.

## תהליך העבודה

1. נתח את המשימה.
2. קרא את owners.json.
3. הגדר חוזים משותפים.
4. הפעל את חברי הצוות כ-Teammates.
5. אמת את זהותם ואת מנגנון ה-Ownership.
6. קבל אישור לחוזה מכל חברי הצוות.
7. חלק משימות לפי תחומי האחריות.
8. נהל את התלויות בין הסוכנים.
9. בצע אינטגרציה.
10. הרץ npm run check ו-npm run build.
11. אמת את יומן ה-Audit.
12. הצג דוח סיום.
13. סגור את הצוות.

אין לבצע Commit ללא אישור.

## המשימה הנוכחית

$ARGUMENTS