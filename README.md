# Inscribo

[English](README.md) · [Español](README_es.md) · [日本語](README_ja.md) · [Latina](README_la.md) · [简体中文](README_zh.md)

Private notes in the margins of the web, saved as ordinary Chrome bookmarks.

New notes open in an inline editor on the page, without opening the side panel. If storage is not ready, the editor links to initialization in the panel and keeps the draft. Selecting an existing note's passage opens its inline editor. Saving keeps the note open; Cancel discards the new draft. Drafts do not survive a page reload.

Select a passage, right-click **Add note**, and write directly beside the selected passage. Inscribo highlights the passage and places a marker beside it. Hover or click to read your note. No account, server, spreadsheet, or companion application is required.

## Install and develop

Built with WXT, Svelte, Skeleton, and TypeScript. Use Node.js 26 and npm 12.2.2 or later, following `package.json` and `mise.toml`.

```sh
npm ci
npm run build
```

In `chrome://extensions`, enable Developer mode, choose Load unpacked, and select `extension/.output/chrome-mv3`. Open Inscribo using its toolbar button. After code changes, rebuild and reload the extension; reload existing web tabs to replace their injected script.

- `npm run dev`: WXT development mode.
- `npm run check`: lint, type checking, unit tests, and production build.
- `npm run test:browser`: tests in isolated Chromium profiles.
- `npm run zip`: create `extension/.output/inscribo-0.2.0-chrome.zip`.
- `node scripts/capture-tutorial.mjs`: after building, regenerate cropped tutorial screenshots using disposable Chromium data.

The current version is `0.2.0`. Building or creating a ZIP does not publish a release or a Chrome Web Store listing.

Browser tests are grouped by feature and run in at most four isolated Chromium instances at once. The wordmark sequence uses a virtual clock; visual animation checks remain real-time. CI runs for pull requests and pushes to main, cancels superseded runs, and can be started manually. Version tags run the Release workflow only.

## Write and read notes

First, choose **Initialize Inscribo** to allow bookmark access and prepare the `inscribo` folder. This is needed once, unless access is revoked or the folder is removed. A single existing folder is adopted; multiple namesakes require a choice. A new or empty folder receives one editable example linked to this README when a GitHub repository URL is available at build time. Existing bookmarks are preserved. Adopting a populated folder and manually refreshing bookmarks show a brief toast; routine loads stay quiet.

The five-step Getting started guide covers initialization, opening a saved note, creating a note, changing visibility, and opening settings. Four device-local event flags retain these milestones independently; deleting notes does not reset them. Creation is recorded only after a new note is successfully saved, not when the example is edited or a bookmark is imported. Automatic visibility changes when opening a note do not complete the display step. The guide includes a footer screenshot and an illustration of the extension icon menu. Settings let you customize the note icon and open the bookmark folder to rename or move it in Chrome. A deleted example never blocks the guide: create a note and open it instead. The guide disappears after all completion effects have been shown; lost permission or a missing folder still shows setup again. The note list appears after setup.

Opening is recorded when a saved note’s detail editor or its text on the page is displayed. A new unsaved draft does not count. Tutorial definitions use stable step IDs; one panel state manages loading, cross-panel updates and duplicate events.

Completed step numbers catch a warm Inscribo-colored glint before becoming checks. Five small local acknowledgement flags retain which effects have finished, separately from progress. Closed panels, settings, note details, background documents and offscreen indicators defer playback; interrupted effects replay on the next visible visit. Checks advance strictly in step order, even when later conditions are already fulfilled. Playback waits 900 ms after the indicator becomes visible, with a 650 ms pause after each effect before the next. Leaving the view cancels the wait; returning starts it again. Reduced motion uses a quiet check-only transition. A step’s description stays visible through its check effect, then folds away. After the final description closes, the guide rests for one second, then fades and collapses over half a second. Reduced motion uses a short fade without collapsing animation.

1. Select text on a normal HTML page and choose **Add note** from the context menu.
2. A new note starts with the page title and a line break, fully selected. Type to replace it, or move to the end to keep it. This initial text alone does not count as an unsaved edit; existing notes are never prefixed again.
3. Save. Existing notes are never silently overwritten.
4. The footer controls hide all notes, show markers (default), or show all note bodies. Notes return automatically on later visits.

The Chrome toolbar icon follows the same three visibility states as the panel, including after restarting Chrome. Its tooltip names the current state. The extension-management icon stays unchanged. Right-click the toolbar icon to choose Hidden, Markers, or Note text. The radio selection stays synchronized with the panel and page controls.

Opening a note replaces the list with its detail editor. **Back to notes** restores the previous scope and list position, asking before discarding edits. Saving keeps the editor open. Settings can be opened without losing the draft; drafts are not durable if Chrome destroys the panel.

On the page, a marker opens a popover with edit, delete, and global display controls. Deletion requires confirmation; only Delete and Cancel remain during confirmation. In-page drafts survive page reindexing; conflicting edits are rejected. While editing or saving, Close and visibility controls are hidden; Save and Cancel return to the usual controls after saving or cancelling. Use the footer or **Show notes on this page** to restore hidden notes.

## Browse the list

- **All**: every saved note, with “Notes from all pages” above the list.
- **This page**: the list and toolbar badge group notes by URL, keeping the query and ignoring the entire fragment. Opening, displaying and editing a note on the page use its saved fragment.

One row shows the scope switch, its description or page URL, and the count. Long URLs are shortened on screen. Hover or focus the URL to read it in full. The scope follows active-tab changes and navigation. Browser-internal pages have no matches. Empty results show a short empty-state message; the onboarding guide explains how to get started. Search matches note bodies, stored quotes, and page URLs within the selected scope. It uses partial matches, ignores case and full-width/half-width differences, and requires all whitespace-separated terms (AND), even across different fields. Long quotes are searchable only through their stored beginning/end; page titles are searchable only if kept in the body. Accents remain significant. The count shows matches / notes in scope. No matches shows a search-specific message, and Clear search restores the scoped list. Queries survive scope changes and returning from details, but reset when the panel document is reopened or reloaded. An in-memory index updates when notes change; typing makes no bookmark API calls and creates no persistent search history. Add a whitespace-separated run of hashtags at the end of the body, for example `#work #ideas`. Tags accept letters (including Japanese), numbers, emoji (including skin tones, flags, and joined sequences), `_`, and `-`; case and character width are normalized. Hashtags inside prose or URLs are not metadata. Type `#` in search to suggest tags from the current scope, narrow the list by typing, and select with a click or ↑/↓ and Enter. Escape closes suggestions. Selected tags appear as removable chips and match exactly; all selected tags and text terms must match (AND). Clear search removes both. Tags remain plain bookmark-title text, with no separate tag store. In the list, recognized trailing tags appear as badges beneath the body instead of being repeated in the preview; editing and export retain the original text. Filters never change saved data or exports.

The open-page link opens a note's Text Fragment URL in a new tab. Hidden mode becomes marker mode and only that note opens. Existing marker/body modes are retained. This request is limited to that tab and page, expires after two minutes, and is consumed when the passage is found. It adds no parameters to the saved URL and does not reopen the note after an ordinary reload. Missing or ambiguous passages are not attached elsewhere.

The small ring beside the count shows the matching proportion and spins while reading bookmarks. A Chrome toolbar badge shows notes on the current page, independently of visibility mode: zero is hidden and counts above 99 show `99+`. No count-specific icon images are stored.

Search is hidden when the selected All/This page scope contains no notes. A zero-result search within a nonempty scope keeps the input visible so the filter can be cleared.

## Browse bookmarks

Open **Bookmarks** to browse your Chrome bookmark bar. Each card previews up to four items in a folder. Open a link directly, select a folder to see all its contents, or use the path above the folder name to go back. Hover over a bookmark or focus it with the keyboard to see its URL. Search matches titles and URLs throughout the current folder and shows the containing path. Chrome changes appear automatically. Select **Refresh** in the panel header to reload notes and bookmarks while keeping your folder and search. Use **Manage bookmarks** to organize the folder in Chrome.

## Settings

The interface, context menus, and page controls support English, Spanish, Japanese, Latin, and Simplified Chinese. **Automatic** follows the browser's ordered language preferences, falling back to English. Chinese regional variants currently use Simplified Chinese. Manual selection takes precedence. Options use stable language-code order: en, es, ja, la, zh.

Chrome's extension description and initial toolbar tooltip follow Chrome's UI language through standard `_locales` catalogs (en, es, ja, zh_CN; English fallback). They are generated from the same `extension/locales/*.js` translations during build; do not edit the generated files. The in-app language picker is independent. Latin remains available in the app because Chrome does not support it as an extension locale.

**Note icon** accepts static PNG, JPEG, or WebP, up to 5 MB and 4096 pixels per side. Browser APIs convert it to a 128 × 128 PNG, at most 100 KB, preserving proportions with transparent padding. SVG and animated images are unsupported. Only the converted image is stored locally, without uploads or bookmark storage; it is not synced and is removed on uninstall. The preview uses the actual marker size. **Restore default icon** also updates open pages.

**Choose image** and **Choose emoji** are adjacent icon buttons with tooltips. Emoji entry opens in a dialog; **Restore default icon** appears on its own row only when a custom icon is saved.

You can also paste a single emoji, including joined emoji and flags. It is rendered locally into the same 128 × 128 PNG format; its appearance follows this device's emoji font. Changing the page marker does not change the three visibility-control symbols.

Icon buttons have tooltips. Import reads bookmark HTML and Export writes it.

**Note storage** contains the bookmark-folder link, **Export**, and **Import**. Export writes `inscribo-bookmarks.html` in Chrome-compatible Netscape bookmark format: all bookmarks under the selected folder, including subfolders, empty folders, ordinary links, titles and Text Fragment URLs. List filters do not affect exports. Settings and custom icons are not included. Previous local notes, if any remain, can also be exported as HTML.

Import first previews changes, then merges into the current folder. Inscribo exports restore their contents without creating a second container folder; other bookmark HTML preserves its top-level hierarchy. Same-named subfolders are reused. Identical URL/title pairs are skipped across the whole destination. Different text for the same URL requires an explicit choice; the default keeps the existing text. Replacements keep the existing bookmark’s folder. Multiple destination bookmarks for one URL are never overwritten. If bookmarks change after the preview, choose the file again. A failed import may have saved some changes; reviewing and retrying skips successful copies. Imported files are limited to 5 MB, 5,000 entries and 32 folder levels. Script/data and unsupported URL schemes are skipped. HTML is parsed inertly and never displayed as markup. Imported bookmarks receive new creation timestamps. JSON import/export is not provided.

## Storage and migration

A note is a bookmark whose URL is the passage's standard Text Fragment URL and whose title is the note body. Line breaks become two ASCII spaces; tabs become one. Two spaces decode as a line break, so literal double spaces are not preserved.

Valid Text Fragment bookmarks in the chosen folder and all subfolders form one flat list. Ordinary bookmarks remain untouched. Editing preserves the subfolder; new notes go in the root folder. Automatic domain-based filing is not implemented. Duplicate note URLs block editing until resolved in Chrome.

The folder is tracked by local bookmark ID, so renaming or moving it is supported. If deleted, choose another folder. A new installation discovers the name `inscribo`; restore that name when necessary. Bookmarks survive uninstalling the extension, and Chrome bookmark sync applies when enabled for their folder. Settings and folder IDs stay local to each profile.

Creation time determines list order; Chrome exposes no bookmark edit timestamp. Native bookmark edits, moves, removals, and completed imports update open lists and pages automatically. Only an in-memory display snapshot is kept, not a persistent copy of the notes. Revision checks protect against stale editors.

To move from the original extension, first use its bookmark-storage version to migrate locally stored notes into `inscribo`. Copies are verified before originals are removed; conflicts retain them for retry/export. Inscribo cannot read another extension's private storage. Keep the folder and adopt it during initialization. Reopen existing notes instead of overwriting unseen ones, and hide or disable the old extension's annotations. Other settings do not transfer.

## Permissions and limits

- `sidePanel`, `storage`, `contextMenus`, `activeTab`, and `scripting` provide the editor and page UI.
- `favicon` loads Chrome-managed icons via its internal `/_favicon/` resource. Text Fragments are omitted; no external favicon service or extension image cache is used.
- HTTP(S) access restores notes automatically. Scripts are registered only for sites with saved notes and unregistered in hidden mode.
- Optional `bookmarks` permission is requested when you allow bookmark browsing or initialize note storage. Chrome grants general bookmark access; Inscribo limits note writes to its chosen folder.
- Content scripts receive only their current page's notes. Extension storage is restricted to trusted contexts. Page scripts cannot save via `postMessage` or synthetic UI clicks. Page controls can edit only existing notes on their own top-level page. New page notes additionally require a native context-menu intent, bound to the tab, document and exact anchor for 30 minutes. Saving or cancelling consumes it; a different document cannot reuse it.
- Notes are plain text in a style-isolated overlay. Visible notes remain part of the page DOM and are not secret from that page.
- No analytics, remote API, iframe, or third-party service is used.

Anchoring handles ordinary rendered HTML text, normalized whitespace, and case-insensitive matching, not every browser Text Fragment rule. On Notion, you can also select text in editable page blocks. Form fields, other editable regions, frames, PDFs, canvas, and shadow-root text are unsupported. Short quotes are stored in full; long quotes use leading/trailing terms and context when needed. Indexing is bounded to one million UTF-16 units. Updates are event-driven and debounced, not polled.

## License

Originally extracted from My Portal Extension. MIT; see [LICENSE](LICENSE). Third-party icon notices are included in the SVG sources.

[Privacy policy (English)](PRIVACY.md) · [Chrome Web Store submission kit (English)](store/README.md)
