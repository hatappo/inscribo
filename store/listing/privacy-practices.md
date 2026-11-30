# Privacy practices — dashboard answers

Prepared against the current Inscribo source and built manifest. Copy the text
under each field into the matching Chrome Web Store field. Recheck against the
exact ZIP uploaded to the dashboard.

## Single purpose

Attach personal notes to selected passages on web pages, restore them on revisit,
and browse the Chrome bookmarks that store notes and other saved links.

## Permission justifications

### storage

Stores local preferences (language, note display mode, folder ID and custom marker),
onboarding completion flags, and temporary session state for drafts, navigation and
side-panel blackout. It does not upload this information or use storage.sync.

### activeTab

Supports the user-initiated context-menu flow on the current tab to capture the
selected passage and open its inline note editor. It is not used to record browsing
history. Persistent restoration is separately covered by the host permissions.

### scripting

Injects the packaged annotation content script after a user action and registers
it on sites with saved notes so those notes can be restored and positioned. Only
bundled code is executed; no remote script is downloaded.

### contextMenus

Adds Add note for selected text and Show notes for the current page, plus the
three note-visibility choices in the extension action menu.

### favicon

Displays Chrome-managed site favicons beside notes and bookmarked web links, without querying an external
favicon provider. The Text Fragment containing the quoted passage is removed from
the favicon lookup URL.

### sidePanel

Provides the persistent note list, search and tag filters, editor, onboarding and
settings beside the page, as well as folder cards and local bookmark search. This permission is added to the built manifest by WXT's
side-panel entrypoint.

### bookmarks (optional)

Requested during initialization to create or adopt the inscribo folder. Notes are
stored as bookmark titles and passage URLs. The extension reads that folder and
its subfolders, edits/deletes its notes, and imports/exports bookmark HTML. It
inspects the bookmark tree when locating an existing folder. The Bookmarks view also offers an explicit permission request
and uses the tree to browse and search bookmarks locally.

### Host permissions: http://*/* and https://*/*

Notes can belong to arbitrary websites. Host access allows annotations to return
on revisit without repeated site-by-site grants and enables current-page filtering
and badges using tab URLs. Automatic content scripts are registered for saved-note
sites while notes are enabled. The script uses the current page to locate its own
notes and responds to page changes; it does not transmit page content or retain a
browsing-history log. Hidden mode disables automatic registration.

## Remote code

Select **No, I am not using remote code**.

All executable code is included in the extension ZIP. There is no remote script,
remote WebAssembly, AI download or string evaluation. Imported HTML is parsed
inertly as bookmark data and is never executed.

## Data usage

Disclose local handling, not just transmission to the developer. Suggested
categories for the current build:

| Dashboard category | Answer | Scope |
| --- | --- | --- |
| Website content | Yes | Selected passages, page title/text needed for matching, and user-written notes; local processing and bookmark storage. |
| Web history | Yes | Current and saved page URLs for note matching, navigation, filtering and badges; no chronological browsing-history log. |
| User activity | Yes | Local onboarding milestones such as opening/creating a note, changing display mode and opening settings; no keystroke or mouse-position telemetry. |
| Personally identifiable information | Not separately requested | No account/profile collection. A user can choose to write personal information in a note. |
| Health information | Not separately requested | No dedicated health-data feature; user-authored content is not classified. |
| Financial and payment information | Not separately requested | No billing or payment processing. |
| Authentication information | No | No passwords, login tokens or authentication cookies are collected. |
| Personal communications | Not separately requested | No messaging integration; a user may choose to annotate a page containing communications. |
| Location | No | No geolocation or location inference. |

The exact labels and wording in the live dashboard take precedence. The table
separates direct functionality from incidental sensitive text a user may choose to
save; do not claim that such text is filtered out. Chrome bookmark sync is
browser-managed and is disclosed in PRIVACY.md. On-page notes are placed in the
page document and may be inspected by that page's scripts.

The current implementation supports certifying that data is not sold, not used
or transferred for purposes unrelated to the single purpose, and not used or
transferred for creditworthiness or lending decisions. Review each certification
against the actual submitted build before checking it.

## Privacy policy URL

https://github.com/hatappo/inscribo/blob/main/PRIVACY.md

This URL becomes usable only after PRIVACY.md has been pushed and merged into
main. Open it while signed out before submission.

## Sources

- [Privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)
- [User Data FAQ, including local-only handling](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
- [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use)
