# Chrome Web Store submission kit

English listing assets for Inscribo. These files do not change the extension's
permissions or submit anything to the store.

## Listing fields

| Field | Value |
| --- | --- |
| Name | Inscribo |
| Short description | Personal notes on any web page, saved in your Chrome bookmarks. |
| Detailed description | [listing/description.txt](listing/description.txt) |
| Category | Productivity / Tools (choose the closest current dashboard option) |
| Primary listing language | English |
| Price | Free; no account or paid features in this build |
| Homepage | https://github.com/hatappo/inscribo |
| Support | https://github.com/hatappo/inscribo/issues |
| Privacy policy | https://github.com/hatappo/inscribo/blob/main/PRIVACY.md |
| Privacy answers | [listing/privacy-practices.md](listing/privacy-practices.md) |
| Test instructions | [listing/reviewer-notes.md](listing/reviewer-notes.md) |

The application supports en/es/ja/la/zh independently of its manifest. This kit
uses English only; it does not claim `_locales`-based store listing localization.
The short description above matches the manifest and is below 132 characters.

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
Only the copied capture build pre-grants bookmarks and suppresses the example URL;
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
| `promotional/small-440x280.png` | 440 × 280 | Small promotional tile |
| `promotional/marquee-1400x560.png` | 1400 × 560 | Optional marquee artwork |
| `metadata.json` | — | Source revision, build version and image inventory |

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
