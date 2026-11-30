# Inscribo Privacy Policy

Last updated: November 30, 2026. Applies to Inscribo 0.1.x.

Inscribo lets you attach personal notes to passages on web pages and keep those
notes in your own Chrome bookmarks. No Inscribo account or developer-operated
backend is used.

## Information handled and its purpose

- **Page content and URLs.** When you create a note, Inscribo reads the selected
  text, surrounding page text needed to locate it, the page title, and the page
  URL. It creates a Text Fragment URL identifying the passage. Short selections
  can be stored in full; longer selections generally use their beginning and end,
  with nearby text when needed to distinguish repeated passages. Page titles can
  be used as editable note text. When restoring a note, page text is examined
  locally to find its saved passage; a full page copy is not saved.
- **Notes and bookmarks.** Note text is stored as a bookmark title; the passage
  link is stored as its URL. Inscribo reads, creates, edits and deletes entries
  inside your selected note folder, including its subfolders. Initialization can
  inspect the bookmark tree to find an existing `inscribo` folder. Import/export
  also handles ordinary bookmarks and subfolders within the chosen folder.
  Opening the Bookmarks view or using Refresh in the panel header reads the Chrome bookmark tree into panel memory
  to display folders, links and local search results.
- **Current tabs.** Tab URLs and temporary tab identifiers are used for the
  current-page filter, note-count badges, opening a saved note, and delivering
  note updates to the appropriate page. Inscribo does not keep a browsing-history
  log.
- **Settings and tutorial progress.** The selected folder ID, interface language,
  display mode, custom marker image, and tutorial completion/display flags are
  stored locally. Uploaded images and typed emoji are converted to a small PNG
  on your device. Tutorial flags record completion of a few setup actions; they
  are not sent as analytics.
- **Temporary state.** Draft/navigation information, page-location status, and
  blackout state can be held in memory or Chrome session storage. Search text and
  the note list are processed locally. They are not submitted to a search service.

## When page access occurs

Creating a note requires a selection and your context-menu action. While notes
are enabled, Inscribo registers its bundled content script for sites with saved
notes so that annotations can return when you revisit them. On those sites it
checks the current page and locates matching notes. It also observes page changes
to keep annotations positioned correctly. Choosing the hidden display mode hides
annotations and disables automatic registration; scripts already loaded may
remain until navigation and can still receive display updates.

Chrome's broad HTTP/HTTPS site permission enables this restoration on arbitrary
sites without a new permission prompt for each saved note. Bookmark access is
requested when you initialize notes or allow access in the Bookmarks view. Browser-internal pages and some
restricted documents cannot be annotated.

## Storage, synchronization and disclosure

Inscribo does not send notes, selected text, page content, settings, or browsing
activity to developer servers. It contains no advertising, analytics, tracking
SDK, remote AI service, or remotely downloaded executable code. The developer
does not sell this information or use it for advertising.

**Notes are ordinary bookmarks, not an encrypted private vault.** If Chrome
bookmark synchronization is enabled, Chrome may synchronize note titles and URLs
through your Google account, according to your Chrome settings and
[Google's Privacy Policy](https://policies.google.com/privacy). Inscribo itself
does not use `chrome.storage.sync` or implement a synchronization service.
Other people or software with access to your browser profile or bookmarks may
also be able to read them.

Inscribo displays annotation text in the document of the page being annotated.
Page scripts may be able to inspect that displayed text. Do not treat an on-page
annotation as secret from that page. The side-panel blackout is a visual display
control, not encryption or an access-control boundary.

Favicons use Chrome's built-in favicon facility, without an external favicon
provider or a separate Inscribo image database. Chrome manages that facility.
Opening a saved page, the example README, a help link, or the issue tracker
navigates to that website, which then processes the visit under its own policies.
The initial example is a bookmark; its page is opened only when you choose it.

Bookmark HTML imports are parsed locally; their scripts are not executed. Export
creates a file on your device. Anyone you share that file with can read its note
titles and URLs. No file is uploaded by the import/export feature.

## Retention, access and deletion

You can edit or delete notes in Inscribo or in Chrome's bookmark manager. You can
rename or move the note folder, inspect its contents, and export or import it.
Preferences and custom icons can be changed in settings.

Uninstalling Inscribo removes its extension-local settings. **It does not delete
your bookmarks or exported HTML files.** Delete those yourself in Chrome or your
file manager if you no longer want them. Chrome synchronization and backups may
have their own retention and deletion behavior. Temporary session storage is
managed and cleared by Chrome over the browser/extension session lifecycle.

If older local-note data exists, it is retained until bookmark migration has been
verified. Conflicts or failures keep the original data rather than silently
removing it.

## Limited use

Information is used only to provide the user-facing note and bookmark features
as described here, in accordance with the Chrome Web Store User Data Policy,
including its [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).
Inscribo does not use or transfer this information for unrelated advertising,
data brokerage, creditworthiness, or lending decisions.

## Changes and contact

This policy will be updated when relevant features or data practices change.

For privacy questions, contact **hatappo44+chromewebstore@gmail.com**.
For non-sensitive bug reports, use the
[GitHub issue tracker](https://github.com/hatappo/inscribo/issues).
Please do not post private notes, personal page content, or exported bookmarks in
public issues.
