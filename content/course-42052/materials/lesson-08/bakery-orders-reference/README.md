# מאפייה – הזמנות שמורות (מימוש לדוגמה, שיעור 8)

מוצר קטן להשוואה: הזמנה נשמרת במסד נתונים, השרת בודק כל בקשה, וכל משתמש רואה רק את ההזמנות שלו.
אין כאן AI, מפתח או מידע אמיתי.

## Prerequisites

Node.js 22.13 ומעלה (`node --version`). אין מה להתקין: SQLite מגיע עם Node.js.

## Run

```
npm start
```

פתחו בדפדפן את `http://localhost:3000`. ההזמנות נשמרות בקובץ `data/orders.db`. כדי להתחיל מחדש, עצרו את השרת ומחקו את התיקייה `data`.

## Test

```
node check.js
```

הבדיקה משתמשת בקובץ נתונים זמני ולא נוגעת בהזמנות שלכם. הפלט הצפוי:

```
PASS persist: the order is still there after the server restarts
PASS validate: quantity -2 is rejected and nothing is saved
PASS validate: quantity 1.5 is rejected and nothing is saved
PASS validate: a product that is not on the menu is rejected
PASS validate: a missing pickup time is saved as null
PASS duplicate: the same request again returns the same order
PASS access: without logging in there is no answer (401)
PASS access: Michal cannot open Dana's order (403, no details)
PASS access: Michal's list does not include Dana's orders
PASS access: an owner written in the request is ignored
10 of 10 checks passed
```

ייתכן שתופיע גם השורה `ExperimentalWarning: SQLite is an experimental feature`. זו הודעה של Node.js, לא תקלה.

## Structure

- `src/db.js` – יוצר את הטבלה `orders`, עם כלל שמונע שמירה כפולה של אותה בקשה.
- `src/orders.js` – הכללים בשרת: בדיקת קלט, שמירה, וקריאה רק של ההזמנות שלכם.
- `server.js` – מקבל בקשות וזוכר מי נכנס.
- `public/` – הממשק. אין בו כללים שאפשר לסמוך עליהם.
- `check.js` – הבדיקה.

## Known limits

- דנה ומיכל הן משתמשות בדיקה בדויות, בלי סיסמה. זו לא כניסה אמיתית, ואסור לפרסם אותה כך.
- השרת זוכר מי נכנס רק כל עוד הוא פועל. ההזמנות עצמן נשמרות גם אחרי כיבוי.
