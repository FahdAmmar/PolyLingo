(function(){var e={fontFamily:`system-ui, "Segoe UI", Roboto, Tahoma, Arial, sans-serif`,fontSize:22,fontWeight:600,textColor:`#ffffff`,backgroundColor:`#000000`,backgroundOpacity:.65,textShadow:!1,outlineColor:`#000000`,outlineWidth:0,lineHeight:1.35,letterSpacing:0,alignment:`center`,direction:`auto`},t={...e,fontSize:20,fontWeight:500,textColor:`#55d6be`};function n(){return{version:1,enabled:!0,uiLanguage:`auto`,theme:`system`,primaryLanguage:`en`,secondaryLanguage:`de`,primary:{...e},secondary:{...t},position:{preset:`bottom`,offsetPercent:10,lineGapPx:6,maxWidthPercent:80},timing:{primaryOffsetMs:0,secondaryOffsetMs:0},visibility:{primary:!0,secondary:!0},exportLayout:`stacked`,learning:{shortcuts:!0,shortcutCodes:{previous:`KeyA`,next:`KeyD`,replay:`KeyS`,loop:`KeyR`},wordLookup:!0,slowLoopRate:1},debug:!1}}var r=`polylingo.settings`;chrome.runtime.onInstalled.addListener(e=>{e.reason===`install`&&chrome.storage.sync.get(r).then(async e=>{e[`polylingo.settings`]===void 0&&await chrome.storage.sync.set({[r]:n()})})})})();
// [PolyLingo 0.6] Browser-level shortcuts (chrome.commands) are forwarded to the YouTube tab.
// The listener must be registered synchronously at the top level of the service worker.
chrome.commands.onCommand.addListener((command, tab) => {
  if (typeof tab?.id !== 'number') return;
  chrome.tabs.sendMessage(tab.id, { type: 'polylingo/command', command }).catch(() => {});
});

// [PolyLingo 0.8] Subtitle export to PDF.
// The YouTube tab sends the export document. This worker checks who sent it, validates the document,
// parks it in session storage (memory only, cleared when the browser closes) and opens the extension's
// preview page, which prints it. The preview page deletes the record as soon as it has read it, and
// anything left behind is swept on the next export. The same validator runs on both sides of the message.
importScripts('features/scene-timeline.js', 'features/export-style.js', 'features/export-doc.js', 'features/lookup-service.js', 'features/stats.js', 'features/srs.js', 'features/vocab-tools.js', 'features/review-reminder.js');

const EXPORT_KEY_PREFIX = 'polylingo.export.';
const EXPORT_TTL_MS = 30 * 60 * 1000;
const EXPORT_SENDER_ORIGIN = 'https://www.youtube.com';

/** Only this extension's own content script, running in a YouTube tab, may ask for a preview. */
function isExportSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id || !sender.tab) return false;
  try {
    return new URL(sender.url ?? '').origin === EXPORT_SENDER_ORIGIN;
  } catch {
    return false;
  }
}

async function dropStaleExports(now) {
  const all = await chrome.storage.session.get(null);
  const stale = Object.keys(all).filter(
    (key) => key.startsWith(EXPORT_KEY_PREFIX) && !(now - (all[key]?.t ?? 0) < EXPORT_TTL_MS),
  );
  if (stale.length > 0) await chrome.storage.session.remove(stale);
}

async function openExportPreview(message, sender) {
  if (!isExportSender(sender)) return { ok: false, reason: 'forbidden' };
  const doc = self.PolyLingoFeatures.sanitizeExportDoc(message.doc);
  if (!doc) return { ok: false, reason: 'invalid' };
  const now = Date.now();
  const key = crypto.randomUUID();
  try {
    await dropStaleExports(now);
    await chrome.storage.session.set({ [EXPORT_KEY_PREFIX + key]: { t: now, doc } });
  } catch (error) {
    return { ok: false, reason: /quota/i.test(String(error?.message ?? error)) ? 'too-large' : 'failed' };
  }
  const tab = { url: `${chrome.runtime.getURL('export/export.html')}#${key}`, openerTabId: sender.tab.id };
  if (typeof sender.tab.index === 'number') tab.index = sender.tab.index + 1;
  await chrome.tabs.create(tab);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (typeof message !== 'object' || message === null || message.type !== 'polylingo/export-pdf') return false;
  openExportPreview(message, sender).then(sendResponse, () => sendResponse({ ok: false, reason: 'failed' }));
  return true;
});

// [PolyLingo 0.1] First run: open the welcome page once (never on updates).
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason !== 'install') return;
  chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/onboarding.html') }).catch(() => {});
});

// [PolyLingo 0.1] Dictionary lookups for the word card (opt-in).
// Nothing is requested unless the learner turned the dictionary on AND granted the optional
// *.wiktionary.org permission; only the looked-up word leaves the browser, without cookies.
// The content script asks, this worker fetches (a page script could not read the answer anyway),
// and the same sender check as the export preview applies: only our own content script on youtube.com.
const defineWord = self.PolyLingoFeatures.createDefiner({
  fetch: (...args) => fetch(...args),
  hasPermission: () => chrome.permissions.contains({ origins: [self.PolyLingoFeatures.WIKTIONARY_ORIGIN] }),
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (typeof message !== 'object' || message === null || message.type !== 'polylingo/define') return false;
  if (!isExportSender(sender)) {
    sendResponse({ ok: false, reason: 'forbidden' });
    return false;
  }
  defineWord(message).then(sendResponse, () => sendResponse({ ok: false, reason: 'network' }));
  return true;
});

// [PolyLingo 0.1.3] Per-tab on/off.
// The toolbar switch belongs to one tab. The content script of that tab asks for its stored state when it
// starts and reports every change; both go through here because a content script can neither see its own
// tab id nor read session storage. The state is `true` / `false` under the tab's id (no entry = follow the
// shared default). It lives in session storage: gone when the tab closes or the browser restarts.
// The same sender check as the export preview applies: only our own content script on youtube.com.
const TAB_STATE_PREFIX = 'polylingo.tab.';

async function handleTabState(message, sender) {
  if (!isExportSender(sender) || !Number.isInteger(sender.tab.id) || sender.tab.id < 0) {
    return { ok: false, reason: 'forbidden' };
  }
  const key = TAB_STATE_PREFIX + sender.tab.id;
  if (message.type === 'polylingo/tab-get') {
    const stored = (await chrome.storage.session.get(key))[key];
    return { ok: true, enabled: typeof stored === 'boolean' ? stored : null };
  }
  if (message.enabled === null) {
    await chrome.storage.session.remove(key);
  } else if (typeof message.enabled === 'boolean') {
    await chrome.storage.session.set({ [key]: message.enabled });
  } else {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (typeof message !== 'object' || message === null) return false;
  if (message.type !== 'polylingo/tab-get' && message.type !== 'polylingo/tab-set') return false;
  handleTabState(message, sender).then(sendResponse, () => sendResponse({ ok: false, reason: 'failed' }));
  return true;
});

// A closed tab leaves nothing behind (tab ids are not reused within a session, but the entry is dead weight).
chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(TAB_STATE_PREFIX + tabId).catch(() => {});
});

// [PolyLingo 0.4] Review reminder (optional, off by default).
// While it is on, one alarm per hour counts the cards that are due, shows the number on the toolbar icon and,
// once a day after the chosen hour, shows one notification. `alarms` and `notifications` are optional
// permissions: until they are granted those APIs do not exist, hence the checks. A click on the notification
// opens the review page. The settings page turns the reminder on and off; this worker only reacts.
// (Its helper scripts are loaded by the single importScripts call at the top: the Firefox build turns that one call
// into the manifest's script list, so there must be only one.)
const reminder = self.PolyLingoFeatures.createReminder({ api: chrome, features: self.PolyLingoFeatures });

if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === self.PolyLingoFeatures.ALARM_NAME) reminder.run().catch((error) => console.error('[PolyLingo] reminder failed', error));
  });
}
if (chrome.notifications) {
  chrome.notifications.onClicked.addListener((id) => {
    if (id !== self.PolyLingoFeatures.NOTIFICATION_ID) return;
    chrome.tabs.create({ url: chrome.runtime.getURL('hub/hub.html#review') }).catch(() => {});
    chrome.notifications.clear(id);
  });
}
// Alarms are not guaranteed to survive a browser restart or an update: put the alarm back, then refresh the badge.
chrome.runtime.onStartup.addListener(() => {
  reminder.schedule().then(() => reminder.run()).catch(() => {});
});
chrome.runtime.onInstalled.addListener(() => {
  reminder.schedule().catch(() => {});
});

// [PolyLingo 0.5] Bundled fonts for the content script: the files are read here, so no web-accessible resource is needed.
async function readFont(id) {
  const index = await (await fetch(chrome.runtime.getURL('fonts/index.json'))).json();
  if (!Object.hasOwn(index, id)) return { ok: false };
  const faces = await Promise.all(index[id].map(async ({ file, ...face }) => {
    const bytes = new Uint8Array(await (await fetch(chrome.runtime.getURL(`fonts/${file}`))).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { ...face, data: btoa(binary) };
  }));
  return { ok: true, faces };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (typeof message !== 'object' || message === null || message.type !== 'polylingo/font') return false;
  if (!isExportSender(sender)) {
    sendResponse({ ok: false });
    return false;
  }
  readFont(message.id).then(sendResponse, () => sendResponse({ ok: false }));
  return true;
});
