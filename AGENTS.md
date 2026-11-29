# Repository conventions

- Write code comments, tests, commit messages, and primary documentation in English. UI supports English, Japanese, Spanish, Simplified Chinese, and Latin. Keep all locale catalogs complete.
- Keep README.md and README_es.md, README_ja.md, README_la.md, README_zh.md aligned; the translated files use their respective languages. Use Notes consistently in user-facing text. Stable internal message/storage identifiers may retain legacy names.
- Use Conventional Commits without AI attribution.
- Run `npm run lint` before changes and `npm run check` after changes. Run `npm run test:browser` for UI, storage, or content-script changes.
- Inscribo is an independent Chrome extension for private web-page notes. Do not add runtime, build, or deployment dependencies on My Portal or sibling repositories.
- Chrome bookmarks in the selected `inscribo` folder are the source of truth. Recursively flatten subfolders for reading; preserve a note's folder when editing.
- Preserve page-scoped content-script reads, trusted panel writes, page-scoped existing-note writes, and native-menu/document-bound creation intents, optional bookmark permission, and fail-closed blackout behavior.
- Keep annotation bodies plain text. Do not log private notes, page contents, credentials, or user configuration.
- Do not commit generated output or dependencies.
- Update CHANGELOG.md for releases. Tags and GitHub builds are distinct from Chrome Web Store publication.

- Edit translations only in `extension/locales/*.js`. The build generates Chrome metadata catalogs from these same sources; never commit generated `_locales` files. Chrome metadata follows its UI language, independently of the in-app picker.
