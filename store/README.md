# Chrome Web Store submission kit

English listing assets for Inscribo. These files do not change the extension's
permissions or submit anything to the store.

## Listing fields

| Field | Value |
| --- | --- |
| Name | Inscribo |
| Short description | `extensionDescription.message` in the generated `_locales/en/messages.json` |
| Detailed description | [listing/description.txt](listing/description.txt) |
| Category | Productivity / Tools (choose the closest current dashboard option) |
| Primary listing language | English |
| Price | Free; no account or paid features in this build |
| Homepage | https://github.com/hatappo/inscribo |
| Support | https://github.com/hatappo/inscribo/issues |
| Privacy policy | https://github.com/hatappo/inscribo/blob/main/PRIVACY.md |
| Privacy answers | [listing/privacy-practices.md](listing/privacy-practices.md) |
| Test instructions | [listing/reviewer-notes.md](listing/reviewer-notes.md) |

The build generates standard Chrome `_locales` catalogs for en/es/ja/zh_CN from
`extension/locales/*.js`, the same translation source used by the app. The manifest
uses these for the name, short description and initial toolbar tooltip. Edit the
source catalogs, never the generated JSON. Chrome chooses its own UI language;
the app picker remains independent and also supports Latin.

The generated files are under `extension/.output/chrome-mv3/_locales/`. All short
descriptions are checked against the 132-character limit. This kit still provides
English detailed listing copy and artwork; translated detailed listings and
artwork are not generated.

## Generate and inspect artwork

```sh
npm ci
npx playwright install chromium
npm run store:assets
npm run store:verify
```

The generator uses the built extension in a **disposable Chrome profile**, a
fictional article, and synthetic bookmarks. It never opens your actual Chrome
profile or reads your bookmarks. Network requests from the fixture are intercepted.
Only the copied capture build pre-grants bookmarks;
the production manifest is unchanged. Screenshot compositions use actual product
captures with a short editorial heading outside them. The extension is captured in
English; Chrome’s native bookmark manager follows the capture machine’s OS language.

Generated files are in `store/.output/` and are ignored by Git. Commit the generator,
fixture and copy, not generated output. Re-run after UI changes.

| Output | Size | Purpose |
| --- | --- | --- |
| `icon-128.png` | 128 × 128 | Store icon, with transparent padding |
| `screenshots/01-annotate.png` | 1280 × 800 | A note beside its source passage and the note list |
| `screenshots/02-search.png` | 1280 × 800 | Search and hashtag filtering |
| `screenshots/03-bookmarks.png` | 1280 × 800 | Native bookmark storage and settings |
| `screenshots/04-folders.png` | 1280 × 800 | Bookmark folder cards, breadcrumbs and link URL preview |
| `promotional/small-440x280.png` | 440 × 280 | Small promotional tile |
| `promotional/marquee-1400x560.png` | 1400 × 560 | Optional marquee artwork |
| `metadata.json` | — | Source revision, build version and image inventory |

Screenshots and promotional tiles use 24-bit RGB PNG with no transparency.

The generated icon uses the same artwork as the extension. For store packaging,
keep the 128px manifest icon consistent with `icon-128.png`; the generator checks
that both have the same bytes. Smaller toolbar icons keep their existing sizing.

## Before submission

- Publish PRIVACY.md on main and verify the policy URL without signing in.
- Confirm the privacy contact, publisher/account details, distribution regions,
  and any trader/contact verification required by your developer account. These
  are publisher decisions, not values inferred from the repository.
- Register/verify your Chrome Web Store developer account if necessary.
- Build the exact version to submit with `npm run check`, `npm run test:browser`,
  then `npm run zip`. Upload `extension/.output/inscribo-<version>-chrome.zip`.
  If the dashboard already contains that version, increment the package version
  and lockfile before rebuilding; do not relabel an old ZIP.
- Use **01-annotate** as the lead screenshot; inspect all images at full size.
- Fill in privacy practices and reviewer instructions using the supplied files.
  No video is supplied. No store item ID or store URL exists until you create one.
- Complete the dashboard's current declarations, then submit for review manually.
  This kit has not been uploaded or submitted for review.

Checked against Chrome documentation on November 29, 2026: a 128px icon and at
least one screenshot are required; 1280×800 screenshots are supported, up to five.
Small and marquee promotional images are supplied as well. Confirm the current
fields in the dashboard at submission time.

References: [Listing fields](https://developer.chrome.com/docs/webstore/cws-dashboard-listing),
[Images](https://developer.chrome.com/docs/webstore/images),
[Listing guidance](https://developer.chrome.com/docs/webstore/best-listing).
Reference project: [Sche10le store kit](https://github.com/hatappo/sche10le/tree/main/store).
