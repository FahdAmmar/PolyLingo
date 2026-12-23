# Backup & restore (0.2.0)

Hub → **Backup**. Module: `features/backup.js`; page: `hub/backup.js`; tests: `tests/backup.test.js`.

## What is in the file

`{ format: "polylingo-backup", v: 1, createdAt, appVersion, data }` where `data` holds:

| Part | Storage key | Notes |
|---|---|---|
| `vocab` | `polylingo.vocab.<id>` | saved words and sentences, same ids as the content script |
| `srs` | `polylingo.srs` | review schedule |
| `stats` | `polylingo.stats` | progress days (last 120 are kept) |
| `channels` | `polylingo.channels` | language pair per channel |
| `preferences` | sync + local keys | only when asked: settings, layout, shortcuts, focus keys, extras |

The subtitle cache (`polylingo.tc.*`) and the scene pictures and sounds (`polylingo.media.*`) are never exported: they are large, and the first can be downloaded again. The words marked as known (`polylingo.known`) are part of the file.

## Restore rules

- The file is untrusted: each part is re-sanitized with the extension's own sanitizers, damaged items are counted and skipped.
- Nothing is deleted. Missing items are added. A saved word that already exists is kept; the schedule keeps the card with the more recent review; progress days keep the larger count per field; a channel keeps the newer pair.
- Today's "new cards done" counter is not touched.
- Settings and the other preferences are replaced only when the box is ticked. Settings larger than the sync item limit (7.5 KB here) are left out of the file.
- A file made by a newer format version (`v` above 1) is refused with a message.

## Limits

25 MB per file, 50,000 saved items, 300 channels. The restore is a plain `storage.local.set`, so two tabs writing at the same moment can interleave; restore with no YouTube tab open.
