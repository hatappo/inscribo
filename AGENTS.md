# Repository conventions

- Write code comments, documentation, tests, and commit messages in English. UI supports English and Japanese.
- Use Conventional Commits without AI attribution.
- Run `npm run lint` before changes and `npm run check` after changes. Run `npm run test:browser` for UI, storage, or content-script changes.
- Inscribo is an independent Chrome extension for private web-page notes. Do not add runtime, build, or deployment dependencies on My Portal or sibling repositories.
- Chrome bookmarks in the selected `inscribo` folder are the source of truth. Recursively flatten subfolders for reading; preserve a note's folder when editing.
- Preserve page-scoped content-script reads, trusted-context writes, optional bookmark permission, and fail-closed blackout behavior.
- Keep annotation bodies plain text. Do not log private notes, page contents, credentials, or user configuration.
- Do not commit generated output or dependencies.
- Update CHANGELOG.md for releases. Tags and GitHub builds are distinct from Chrome Web Store publication.
