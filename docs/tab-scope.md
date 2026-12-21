# Per-tab on/off (0.1.3)

The switch in the toolbar popup turns PolyLingo on or off **for the tab it was opened on**. Other tabs are not
touched. Before 0.1.3 the same switch changed one shared setting that every tab listens to, so pausing the
extension for a single video paused it everywhere.

## What the learner sees

| Where | What happens |
| --- | --- |
| Popup on a YouTube tab | The first card says "Active in this tab" or "Paused in this tab". The switch changes that tab only. |
| Popup on any other page | The switch is off and disabled; the card says to open a YouTube tab. |
| Settings → "Enable dual subtitles" | The default for every tab. Changing it applies to all tabs at once. |
| Reload of the tab, or another video in it | The tab keeps its own state. |
| Closing the tab, or restarting the browser | The tab's own state is forgotten; the tab follows the default again. |

The language pair, the eye buttons (show or hide one language) and the appearance are still shared by all tabs.

## Model

Each tab has an optional override: `true`, `false` or none. A tab runs with `override ?? shared.enabled`.

- **Asking for what the default already says stores nothing.** With the default on, turning a tab off stores
  `false`; turning it on again clears the override, so the tab follows the default from then on.
- **Changing the shared default is an "everywhere" decision.** Every tab drops its override when it sees the
  default change. A change of anything else (language pair, appearance) leaves overrides alone.
- With the default off, a tab can still be turned on by itself: the override is `true` until the tab closes or
  the default changes.

The rules are pure functions in `features/tab-state.js`; `tests/tab-state.test.js` covers them.

## Where the state lives

```
popup ──set-tab-enabled──▶ content script (this tab) ──tab-set──▶ service worker ──▶ chrome.storage.session
                                   ▲                                                   key: polylingo.tab.<tabId>
                                   └──────────────tab-get (on start)───────────────────┘
```

- A content script does not know its own tab id and cannot read session storage, so it asks the service
  worker. The worker takes the id from `sender.tab.id` and applies the same sender check as the export preview
  (this extension's own content script, on `https://www.youtube.com`).
- The value is a plain boolean; no entry means "follow the default". The worker deletes the entry when the tab
  closes (`chrome.tabs.onRemoved`). Session storage is cleared when the browser closes.
- The content script waits at most 1.5 s for the worker at start-up; with no answer it runs with the default.
- No permission was added.

## In the content script

`settings` is what the tab runs with: the shared settings with `enabled` replaced by the tab's state.
`globalSettings` is the shared copy as stored. Only `globalSettings` follows `chrome.storage.onChanged`, and
nothing derived from `settings` is written back to `chrome.storage.sync`, so one tab cannot switch another.
`statusReport()` (what the popup polls) reports the tab's state.

## Messages

| Message | From → to | Payload | Answer |
| --- | --- | --- | --- |
| `polylingo/set-tab-enabled` | popup → content script | `{ enabled: boolean }` | `{ ok, enabled }` |
| `polylingo/tab-get` | content script → worker | none | `{ ok, enabled: boolean \| null }` |
| `polylingo/tab-set` | content script → worker | `{ enabled: boolean \| null }` (`null` clears) | `{ ok }` |

Anything else in `enabled` is ignored by the content script and refused by the worker.

## Checks

- `node --test tests/tab-state.test.js tests/export-service-worker.test.js` – the rules, the client, and the
  real `service-worker.js` in a vm with a fake `chrome`.
- `python3 tests/e2e/tab_scope_e2e.py` – the real content scripts in two Chromium tabs that share one
  `chrome.storage.sync`. The popup and the worker's store are simulated.
- `python3 tests/e2e/popup_tab_e2e.py` – the shipped popup page with a fake `chrome.tabs`, English and Arabic.

## Known limits

- A tab opened before the update and not reloaded has no new content script; its popup shows "Not available in
  this tab" until the tab is reloaded.
- The override is per tab, not per video: another video opened in the same tab keeps the tab's state.
