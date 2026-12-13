/*************************************************
 * EXPENSE TRACKER APP BRIDGE
 *
 * Lets the Expense Tracker web app:
 *   - ask the same AI (Gemini / Groq) to re-categorise review items
 *     using your comment (exactly like "Edit" on a Telegram card),
 *   - update the Telegram cards of items it saved or ignored, so the
 *     card shows ✅ Saved / 🗑 Ignored instead of live buttons.
 *
 * Setup (once):
 *   1. Add this file to the Apps Script project.
 *   2. Project Settings → Script properties → add
 *        APP_BRIDGE_SECRET = <a long random string>
 *   3. In Code.gs, inside doPost(e), directly after this line:
 *
 *        const rawBody = String(e.postData.contents || '').trim();
 *
 *      add (before the SMS text is parsed):
 *
 *        const bridged = handleAppBridge_(rawBody);
 *        if (bridged) return bridged;
 *
 *      Saving is not enough: the web app keeps running the old code
 *      until step 4 is done.
 *
 *   4. Deploy → Manage deployments → edit your web app → Version: New
 *      version → Deploy (the URL stays the same).
 *   5. In the app: Settings → AI bridge → paste the web app URL and the
 *      secret.
 *
 * Requests without the right secret get the normal doPost behaviour,
 * so the iPhone Shortcut keeps working unchanged.
 *************************************************/

function handleAppBridge_(rawBody) {
  let body;

  try {
    body = JSON.parse(rawBody);
  } catch (error) {
    return null;
  }

  if (!body || typeof body !== 'object' || !body.etBridge) {
    return null;
  }

  const secret = PropertiesService.getScriptProperties().getProperty('APP_BRIDGE_SECRET');

  if (!secret || String(body.secret || '') !== secret) {
    return appBridgeJson_({ ok: false, error: 'Bridge secret does not match. Check Settings in the app.' });
  }

  try {
    if (body.action === 'ping') {
      return appBridgeJson_({ ok: true, message: 'Connected to Apps Script.' });
    }

    if (body.action === 'reclassify') {
      return appBridgeJson_({ ok: true, results: appBridgeReclassify_(body.items || []) });
    }

    if (body.action === 'syncCards') {
      return appBridgeJson_({ ok: true, updated: appBridgeSyncCards_(body.ids || []) });
    }

    return appBridgeJson_({ ok: false, error: 'Unknown action: ' + body.action });
  } catch (error) {
    return appBridgeJson_({ ok: false, error: error && error.message ? error.message : String(error) });
  }
}


/*
 * items: [{ id: 'R0012', comment: 'lab test for mom' }]
 * Returns the AI's new transaction for each item. Nothing is saved here:
 * the app shows the suggestions, you confirm, then the app saves.
 */
function appBridgeReclassify_(items) {
  const results = [];

  for (let i = 0; i < items.length && i < 20; i++) {
    const id = String(items[i].id || '');
    const comment = String(items[i].comment || '').trim();

    try {
      const item = getReviewItem_(id);

      if (!item) {
        results.push({ id: id, error: 'Not found in the Review sheet.' });
        continue;
      }

      if (item.status !== REVIEW_STATUS.PENDING) {
        results.push({ id: id, error: 'Already ' + item.status.toLowerCase() + '.' });
        continue;
      }

      const base = item.tx || item.preview;

      if (!base) {
        results.push({ id: id, error: 'Has no transaction data.' });
        continue;
      }

      const description = comment || base.description || item.merchant || '';
      const tx = reclassifyReviewTransaction_(base, description);

      results.push({ id: id, tx: tx });
    } catch (error) {
      results.push({
        id: id,
        error: error && error.allModelsOverloaded
          ? 'The AI is busy right now. Try again in a minute.'
          : (error && error.message ? error.message : String(error))
      });
    }
  }

  return results;
}


/*
 * Rewrites the Telegram card of each resolved item to its final state.
 */
function appBridgeSyncCards_(ids) {
  const chatId = getConfig().TELEGRAM_ALLOWED_USER_ID;
  let updated = 0;

  if (!chatId) {
    return 0;
  }

  for (let i = 0; i < ids.length && i < 50; i++) {
    const item = getReviewItem_(String(ids[i]));

    if (item && item.messageId && item.status !== REVIEW_STATUS.PENDING) {
      editReviewCard_(chatId, item.messageId, item);
      updated++;
    }
  }

  return updated;
}


function appBridgeJson_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
