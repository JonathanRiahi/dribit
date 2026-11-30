# שרת החברים והקבוצות (0.31)

שרת קטן לקבוצות, לטבלת המובילים ול"חבר מביא חבר". רץ על Cloudflare Workers עם מסד נתונים D1, **בתוכנית החינמית** (100,000 פניות ביום, בלי כרטיס אשראי). אם עוברים את המכסה, הפניות נכשלות עד למחרת ולא מגיעה חשבונית. האפליקציה עובדת גם בלי השרת: רק לשונית "חברים" נעלמת.

נשמר: מזהה אקראי, כינוי שנבחר, נקודות (סך הכול והשבוע), רצף, מספר שיעורים, מי הזמין את מי (לפי מזהה) והקבוצות. לא שם, טלפון, מייל או IP. (מ-0.46 מי שבוחר לפתוח חשבון נשמר גם בטבלת החשבונות, ראו למטה.)

## הפעלה בפעם הראשונה (פעם אחת, בערך 10 דקות)

1. **חשבון Cloudflare:** נרשמים בחינם ב-https://dash.cloudflare.com/sign-up. בתפריט נכנסים ל-**Workers & Pages**. אם מבקשים לבחור שם לכתובת `workers.dev`, בוחרים (למשל `dribit`).
2. **מזהה החשבון:** בעמוד Workers & Pages, בצד, מופיע **Account ID**. מעתיקים.
3. **מפתח גישה:** לוחצים על סמל המשתמש למעלה > **My Profile** > **API Tokens** > **Create Token** > ליד **Edit Cloudflare Workers** לוחצים **Use template**. מוסיפים שורת הרשאה: **Account** > **D1** > **Edit**. בהמשך **Continue to summary** > **Create Token**, ומעתיקים את המפתח (הוא מוצג פעם אחת).
4. **שני סודות ב-GitHub:** בריפו, **Settings** > **Secrets and variables** > **Actions** > **New repository secret**:
   - `CLOUDFLARE_API_TOKEN` = המפתח משלב 3
   - `CLOUDFLARE_ACCOUNT_ID` = המזהה משלב 2
5. **העלאה:** **Actions** > **Server deploy** > **Run workflow**. בסוף הריצה, בסיכום, מופיעה כתובת השרת, למשל `https://dribit-social.dribit.workers.dev`.
6. את הכתובת שמים ב-`config.js` תחת `social.api` (ומחתימים מחדש את `sw.js`). מאותו רגע לשונית "חברים" מופיעה באפליקציה.

כל שינוי בתיקייה הזו שנכנס ל-main מעלה את השרת מחדש לבד.

## נתונים

- `GET /v1/stats` בכתובת השרת: כמה אנשים, כמה הגיעו מקישור של חבר, כמה חברים נספרו, כמה קבוצות. מכשירי צוות לא נספרים.
- באירועי PostHog: `social_registered`, `friends_viewed`, `group_created`, `group_joined`, `group_viewed`, `group_left`, `friend_reward`, `unlock_all_reached`, `share_clicked` עם `from: 'challenge'` או `'group'`.

## חשבונות (0.46, ברשות)

מי שרוצה שומר את ההתקדמות בחשבון, עם Apple או Google. אין סיסמאות: השרת בודק את האסימון החתום של Google או Apple (חתימה, למי הוא נועד, תוקף ו-nonce) ושומר רק: ספק ומזהה מהספק, שם פרטי ושם משפחה, מייל, הסכמה למיילים (רק אם סימנו), וקוד ההתקדמות (אותו קוד של "העברה לטלפון אחר").

- `POST /v1/account/signin`, `GET /v1/account`, `POST /v1/account/progress`, `/update`, `/signout`, `/delete` (מוחק את החשבון, את ההתחברויות ואת רשומת החברים והקבוצות).
- `POST /v1/account/return`: לשם Google ו-Apple מחזירים את האדם באתר, והשרת שולח אותו חזרה לאפליקציה (`dribit.app/app`, `github.io` או `dribit://signin` באפליקציית האייפון).
- **כמה נרשמו:** ב-`GET /v1/stats` השדות `accounts` (כולם, בלי צוות), `accounts_mail_ok` (הסכימו למיילים), `accounts_active_7d`. רשימה מלאה: Cloudflare > Storage & Databases > D1 > dribit-social > Console, ומריצים `SELECT first_name, last_name, email, consent, lessons, created FROM accounts ORDER BY created DESC;`
- הגדרות (ב-`wrangler.toml` תחת `[vars]`): `GOOGLE_CLIENT_IDS` (מזהה הלקוח של Google, ואותו מזהה ב-`config.js` תחת `login.google`), `APPLE_CLIENT_IDS` (`com.dribit.app`, ולאתר גם ה-Services ID, שגם הוא ב-`config.js` תחת `login.apple`).
- סודות ברשות (Cloudflare > dribit-social > Settings > Variables and Secrets): `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_KEY_P8`. איתם, מחיקת חשבון של Apple מבטלת גם את החיבור אצל Apple, כמו ש-Apple מבקשים.
- אירועים ב-PostHog: `account_offer_shown`, `account_offer_skipped`, `account_signin_tapped`, `account_signed_in` (עם `created` לחשבון חדש), `account_signin_failed`, `account_restored`, `account_consent`, `account_name_set`, `account_signed_out`, `account_deleted`.

בדיקה מקומית של החשבונות:

```
node test-accounts.mjs keys > .jwks.json
npx wrangler@4.40.0 dev --local --var "TEST_ONLY_JWKS:$(cat .jwks.json)" --var GOOGLE_CLIENT_IDS:web-id,ios-id --var APPLE_CLIENT_IDS:com.dribit.app
node test-accounts.mjs
```

## בדיקה מקומית

```
cd server
npx wrangler@4.40.0 d1 execute dribit-social --local --file=schema.sql
npx wrangler@4.40.0 dev --local
node test.mjs
```

## הגנה מהצפה (0.39, בדיקת אבטחה 21.11)

- מגביל הקצב של Cloudflare (`[[ratelimits]]` ב-wrangler.toml, בחינם): עד 300 בקשות בדקה מאותה רשת, ועד 30 בדקה מאותו אדם. מעבר לזה התשובה 429 `too_fast`, לפני שנוגעים במסד הנתונים, והאפליקציה מציגה "נסו שוב עוד רגע".
- `IP_SALT` (רשות, סוד ב-Cloudflare): מלח סודי למפתח שבו נספרות ההרשמות מכל רשת, כדי שאי אפשר יהיה לנחש ממנו כתובת. Cloudflare > Workers & Pages > dribit-social > Settings > Variables and Secrets > Add > Secret, שם `IP_SALT`, ערך: רצף אקראי ארוך.
