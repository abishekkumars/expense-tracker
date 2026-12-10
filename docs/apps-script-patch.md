# Optional Apps Script patch

You don't need this patch. The bot reads each month tab's real header row (`ensureSheetHeaders`) and places values by header name (`buildSheetRow`). So it already works with the `ID`, `Source` and `Updated At` columns that **Set up** adds: it just leaves them blank.

Blank is fine. The app then identifies a row by its contents, and **Settings › Give rows an ID** fills in IDs whenever you want.

With the patch, every bot row gets an ID and the source `telegram`, which makes later edits from the app a little more robust.

## 1. `buildSheetRow` in Code.gs: three more values

Add these lines just before `return headers.map(...)`:

```js
  values[normalizeHeaderKey('ID')] =
    'T' + Date.now().toString(36).toUpperCase() +
    Math.random().toString(36).slice(2, 6).toUpperCase();
  values[normalizeHeaderKey('Source')] = 'telegram';
  values[normalizeHeaderKey('Updated At')] = asSheetText(timestamp);
```

Columns a sheet doesn't have are skipped, as before. Older month tabs without these columns keep working.

## 2. `SHEET_HEADERS` in Code.gs (only affects brand-new month tabs)

Without this step, new month tabs the bot creates have 14 columns, and the app adds the other three the first time it writes to that tab. To have the bot create all 17 columns from the start:

```js
const SHEET_HEADERS = [
  'Time', 'Timezone', 'Type', 'Category', 'Sub Category', 'Account',
  'Account Currency', 'Amount', 'Account2', 'Account2 Currency',
  'Account2 Amount', 'Geographic Location', 'Tags', 'Description',
  'ID', 'Source', 'Updated At'   // ← added
];
```

## Notes

- Keep writing time cells as text (`asSheetText`), as you do now. The app accepts `2026-12-01 0:00:00`, `10/7/2026 19:33:33`, `7 oct 2026 09:54` and real date cells.
- The app uses the `Review` statuses `PENDING`, `SAVING`, `SAVED`, `IGNORED` and `DUPLICATE` exactly as `Review.gs` does. When the app resolves an item, it records `resolvedBy: "app"` in the Data JSON. A later tap on that item's Telegram card is answered with "already saved/ignored".
- Merchant rules are learned with the same `Type|MERCHANT` key. A rule whose category changes becomes `AMBIGUOUS`, as in `Memory.gs`.
