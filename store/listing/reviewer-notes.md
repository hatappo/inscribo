# Reviewer instructions

No account, payment, API key or external backend is required.

1. Install the submitted extension and open its side panel from the toolbar.
2. Select **Initialize Inscribo** and grant the optional bookmark permission.
   This creates or adopts an `inscribo` folder. An empty folder receives one
   editable example linked to the project's public GitHub README.
3. Open a regular HTML page, such as https://github.com/hatappo/inscribo.
   Select a sentence, right-click, and choose **Add note**.
4. Enter `A thought to revisit. #reading`, then save inline. An icon appears by
   the passage. Hover/click it to view the note, or edit/delete it from its controls.
5. In the side panel, try **All**, **This page**, text search and `#` suggestions.
   The list contains only notes from the selected bookmark folder.
6. Switch the three footer display modes and reload the page to check restoration.
   Restricted browser pages, PDFs and subframes cannot be annotated.
7. In Settings, follow the bookmark-folder link to inspect the native bookmark:
   the title is the note; the URL contains its Text Fragment.
8. Settings also contains HTML export/import, language and custom markers.
   Use Refresh in the panel header to reload both notes and bookmarks.
   Import shows a preview before writing and requires a choice for conflicting text.
9. The eye button blacks out the side panel with one click. Double-click to restore.
   This does not hide notes on the web page; use the note-display control for that.

The screenshots use fictional notes and a locally served demonstration article.
They show the packaged extension UI; two captures are composed side by side to
represent the page and side panel. There are no simulated product controls.

Cleanup: delete the example/review notes or the folder from Chrome bookmarks.
Uninstalling alone intentionally preserves those bookmarks. The build contains
no remote executable code. See PRIVACY.md and privacy-practices.md for data and
permission details.
