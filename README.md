# Expense Tracker

A fast, installable web app for the expenses in your Google Sheet. It runs entirely in the browser and is hosted free on GitHub Pages. There is no server, so nothing has a cold start or needs a cron job to stay awake.

- **Dashboard**: the month's spending, income, what's left over, a per-day average, daily and weekly charts, a category donut and recent transactions.
- **Transactions**: search, an advanced filter panel (period, type, account, category and sub-category, tags, amount range, sort) and **saved filters**. Saved filters live in the sheet's `Filters` tab, so they appear on every device.
- **Edit, add and delete**: a delete keeps a copy in the `Deleted` tab and can be undone.
- **Review queue**: the pending items your Apps Script bot puts in the `Review` tab, which is where the AI sends anything it is less than 90% sure about. Each item can be saved, edited and saved, or ignored. A duplicate check offers "Same, skip" or "Different, save". Saving teaches the merchant rule, the same way Telegram does.
- **Bulk review with AI**: select several pending items, write a comment on each, and **Ask AI**. The same Gemini / Groq setup your bot uses re-categorises them. You check and adjust the suggestions, then **Confirm & save**. This needs the Apps Script bridge (see below).
- **Memory**: everything the bot has learned about merchants (the `Rules` tab). You can search it, edit a category, set Active / Ambiguous / Disabled, or forget a merchant. On phones it is a tab inside Review; on desktop it has its own menu item.
- **Appearance**: Light, Dark or System theme, and seven accent colours.
- **Insights**: income against spending for this month (day by day) or over 3, 6 or 12 months, spending by category (tap one to see its sub-categories), by weekday and by account, and your top places.
- **Settings**:
  - Change the sheet link at any time.
  - **Set up / repair** a sheet.
  - **Create a new sheet from the template**.
  - Sync categories and accounts from ezBookkeeping in Supabase.
  - Try demo mode.
- **iPhone**: add it to the Home Screen and it runs full screen with a frosted-glass UI. It keeps the last data for offline viewing.

## How it talks to Google

The app signs in with Google OAuth (the `spreadsheets` scope) and calls the Sheets API directly from the browser. The token stays in your browser for about an hour. Only you can reach your sheet, through your own Google account.

### Writing safely alongside the Apps Script bot

- Before every edit or delete, the app re-reads the row and checks it is still the same one. If it has changed, nothing is written and the data reloads.
- A transaction that moves to another month is added there first and only then removed from the old month. A failure can leave a duplicate but never loses a row.
- Review items are claimed with status `SAVING`, the same lock the bot uses. If Telegram already resolved an item, the app says so and writes nothing.

## Sheet layout

The month tabs (`Dec 2026` and so on) keep the bot's 14 columns. **Set up** appends three more at the end: `ID`, `Source` and `Updated At`. The bot writes by header name, so extra columns don't affect it.

| Tab | Purpose |
| --- | --- |
| `MMM yyyy` | Transactions. Tags go in the `Tags` column, separated by `;`. |
| `Review` | Bot review queue (unchanged format) |
| `Rules` | Merchant rules learned by the bot and the app (unchanged format) |
| `Categories` | `Type, Category, Sub Category, …`: what the pickers show |
| `Accounts` | `Account, Currency, …` |
| `Filters` | Saved filters (`Name`, `Filter` JSON) |
| `Deleted` | A copy of every row deleted from the app |

## Setup (about 10 minutes, once)

### 1. Google OAuth client ID

1. Open [console.cloud.google.com](https://console.cloud.google.com/) and create a project, or pick an existing one.
2. Go to **APIs & Services › Library** and enable the **Google Sheets API**.
3. Go to **APIs & Services › OAuth consent screen**. Choose **External**, fill in the app name and your email, and add yourself under **Test users**. You can stay in *Testing* mode for personal use.
4. Go to **APIs & Services › Credentials › Create credentials › OAuth client ID** and choose **Web application**.
   - **Authorised JavaScript origins**: `https://<your-user>.github.io` and `http://localhost:5173`
   - **Authorised redirect URIs**: `https://<your-user>.github.io/<repo>/` (with the trailing slash) and `http://localhost:5173/`
5. Copy the client ID. It is public by design, not a secret.

### 2. GitHub Pages

1. Push this folder to a GitHub repository.
2. Go to **Settings › Pages › Build and deployment** and set **Source** to **GitHub Actions**.
3. Go to **Settings › Secrets and variables › Actions › Variables** and add `GOOGLE_CLIENT_ID`.
4. Push to `main`. The workflow tests, builds and deploys the app.

You can also paste the client ID in the app under **Settings › Advanced**. It is then stored only on that device.

### 3. Connect your sheet

Open the app, go to **Settings**, paste the sheet link, press **Connect** and then **Sign in with Google**. Press **Set up / repair this sheet** once: it adds the missing tabs and columns without touching your rows. If you don't have a sheet yet, use **Create sheet** instead.

### 4. iPhone

Open the site in Safari, tap **Share**, then **Add to Home Screen**.

## AI bridge (optional, for bulk review)

The app cannot call Gemini or Groq on its own: your API keys stay in Apps Script. [apps-script/AppBridge.gs](apps-script/AppBridge.gs) adds a small, secret-protected entry point to your existing web app. It:

- re-categorises review items from your comments with `reclassifyReviewTransaction_`, exactly like **Edit** on a Telegram card, and
- updates the Telegram card to ✅ Saved / 🗑 Ignored when you resolve an item in the app.

To set it up:

1. Add `AppBridge.gs` to the Apps Script project.
2. In **Script properties**, add `APP_BRIDGE_SECRET` with a long random value.
3. Add the two lines shown at the top of that file to the start of `doPost`.
4. Deploy a **new version** of the existing web app. The URL stays the same.
5. In the app, go to **Settings › AI bridge**, paste the URL and the secret, and press **Save & test**.

Requests without the secret fall through to the normal SMS handling, so the iPhone Shortcut is unaffected.

## Supabase (optional)

**Sync from Supabase** reads `transaction_category` and `account` from your ezBookkeeping database (read only), the same way the Apps Script does, and writes them to the `Categories` and `Accounts` tabs.

The URL, anon key and email are stored only in that browser's local storage. They are never committed or sent anywhere except Supabase.

> ⚠️ With row-level security off, the anon key can read your whole database. Never put it in this repository, in `.env` files you commit, or in the build. Paste it into Settings on your own device only.

## Development

```bash
npm install
npm run dev        # http://localhost:5173 (use "Try it with sample data" — no Google needed)
npm test           # data-layer tests against an in-memory Sheets fake
npm run build
npm run icons      # regenerate public/icons
```

Copy `.env.example` to `.env.local` and set `VITE_GOOGLE_CLIENT_ID` to sign in locally.

## Apps Script

The bot keeps working unchanged. [docs/apps-script-patch.md](docs/apps-script-patch.md) has an optional patch so its rows also get an `ID` and a `Source`.
