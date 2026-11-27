# Inscribo

Private notes in the margins of the web, saved as ordinary Chrome bookmarks.

Select a passage, right-click **Add page comment**, and write a note in the side panel. Inscribo highlights the passage and shows a small marker beside it. Hover or click to read the note. No account, server, spreadsheet, or companion application is required.

Built with WXT, Svelte, Skeleton, and TypeScript. The interface supports English and Japanese and follows the browser language by default.

## Development and installation

Use Node.js 26 and npm 12.2.2 or later, as specified in `package.json` and `mise.toml`.

```sh
npm ci
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select this repository's `extension/.output/chrome-mv3` directory. Open **Inscribo** with its toolbar button. Rebuild and reload the extension after changing code; reload an existing web tab to replace its injected script.

- `npm run dev`: WXT development mode.
- `npm run check`: lint, type checking, unit tests, and production build.
- `npm run test:browser`: production extension tests in isolated Chromium profiles.
- `npm run zip`: generate `extension/.output/inscribo-0.1.0-chrome.zip`.

The version is currently `0.1.0`; this repository setup does not publish a release or a Chrome Web Store listing. No Git remote is configured yet.

## Writing notes

1. Select text in a normal HTML page and choose **Add page comment** from the context menu.
2. New notes start with the page title and a line break, fully selected. Type to replace it or move to the end to keep it. The initial text alone does not trigger an unsaved-changes warning. Editing an existing note never adds the title again.
3. Save. On the first save, grant bookmark access if requested. Inscribo adopts a single existing `inscribo` folder, or creates one under Other Bookmarks. Only multiple same-named folders require a choice. Existing entries are not silently overwritten.
4. Use the three header icons to hide notes, show their markers (default), or show all note bodies. Saved notes return automatically on later visits.

The lightbulb hides the side panel with one click and restores it with a double-click. This hides the panel only, not annotations on the web page. **Settings** changes the interface language without discarding the current draft. Drafts are not durable if Chrome destroys the panel.

## Bookmark storage

A bookmark's URL is the selected passage's standard Text Fragment URL; its title is the note body. Line breaks are encoded as two ASCII spaces, and tabs become one space. Two spaces decode as a line break, so literal double spaces are intentionally not preserved.

All valid Text Fragment bookmarks within the selected folder and its descendants form one flat list. Ordinary bookmarks remain untouched. Folder depth does not affect note identity. Editing preserves the original subfolder; new notes are currently created in the root folder. Automatic domain-based filing is not implemented. Duplicate note URLs block editing until resolved in Chrome.

The extension follows the folder by its local bookmark ID, so renaming or moving it is supported. If the folder is deleted, choose a folder again. On a fresh installation/profile, discovery uses the name `inscribo`; rename the folder back if necessary. Clicking the folder name opens Chrome's bookmark manager.

Bookmarks survive uninstalling Inscribo. Chrome bookmark synchronization applies when enabled for their folder; extension settings and folder IDs remain local to each profile. Chrome exposes bookmark creation times rather than edit times, so the list uses creation order. Native bookmark edits and deletions update open annotations. Content revisions detect stale editors without silently replacing another edit.

JSON export is a manual backup, not an import/sync feature.

## Moving from the original extension

This extension has its own installation ID and cannot read the original extension's private storage. If notes are still stored locally there, first use its bookmark-saving version to migrate them into `inscribo`. Copies are verified before local originals are removed; conflicts retain the originals for retry/export.

Keep the bookmark folder. On the first save in Inscribo, it can adopt that folder without copying or deleting its contents. If the selected passage already has a note, reopen it from the list instead of overwriting an unseen note. Hide annotations in the old extension or disable it to avoid duplicate markers. Other settings do not transfer automatically.

## Permissions and limits

- `sidePanel`, `storage`, `contextMenus`, `activeTab`, and `scripting` support the editor and annotation UI.
- HTTP(S) host access enables automatic display, but content scripts are registered only for sites containing saved notes. Hidden mode unregisters them.
- `bookmarks` is optional and requested by an explicit save or migration action. Chrome grants access to bookmarks generally; Inscribo confines note writes to its selected folder.
- Content scripts receive only notes for their current page. Extension storage is restricted to trusted extension contexts, and page scripts cannot save notes through `postMessage`.
- Notes render as plain text in a style-isolated overlay. Visible annotations are part of the page DOM and are not secret from that page.
- No analytics, remote API, iframe, or third-party service is used.

Anchoring handles ordinary rendered HTML text, normalized whitespace, and case-insensitive matching. It is not a complete implementation of every browser Text Fragment rule. Form fields, editable regions, embedded frames, PDFs, canvas, and shadow-root text are unsupported. Missing or ambiguous passages retain their notes without attaching them elsewhere. Short quotes are stored in full; long quotes use leading/trailing terms and context when needed. Page indexing is bounded to one million UTF-16 units. Updates are event-driven and debounced rather than polled.

## History and license

Inscribo started from the page-comment feature in My Portal Extension. The Git history was cloned, preserving original commit IDs and authors, then the latest bookmark-storage changes were captured and the application separated. Historical release tags live under `upstream/my-portal-ext/`; they are provenance references, not Inscribo releases. Historical commits include the former application's code. The current application has no functional dependency on it.

The original repository was not modified. MIT; see `LICENSE` and `NOTICE` for retained attribution.
