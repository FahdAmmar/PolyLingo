(function(){var e={fontFamily:`system-ui, "Segoe UI", Roboto, Tahoma, Arial, sans-serif`,fontSize:22,fontWeight:600,textColor:`#ffffff`,backgroundColor:`#000000`,backgroundOpacity:.65,textShadow:!1,outlineColor:`#000000`,outlineWidth:0,lineHeight:1.35,letterSpacing:0,alignment:`center`,direction:`auto`},t={...e,fontSize:20,fontWeight:500,textColor:`#55d6be`};function n(){return{version:1,enabled:!0,uiLanguage:`auto`,theme:`system`,primaryLanguage:`en`,secondaryLanguage:`de`,primary:{...e},secondary:{...t},position:{preset:`bottom`,offsetPercent:10,lineGapPx:6,maxWidthPercent:80},timing:{primaryOffsetMs:0,secondaryOffsetMs:0},learning:{shortcuts:!0,shortcutCodes:{previous:`KeyA`,next:`KeyD`,replay:`KeyS`,loop:`KeyR`},wordLookup:!0,slowLoopRate:1},debug:!1}}var r=`polylingo.settings`;chrome.runtime.onInstalled.addListener(e=>{e.reason===`install`&&chrome.storage.sync.get(r).then(async e=>{e[`polylingo.settings`]===void 0&&await chrome.storage.sync.set({[r]:n()})})})})();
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
importScripts('features/scene-timeline.js', 'features/export-doc.js');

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
