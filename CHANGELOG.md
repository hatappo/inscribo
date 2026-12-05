# Changelog

## 0.2.1 — 2026-12-05

### Fixed

- Create notes from selected text in editable Notion page blocks using the context menu, and restore their markers when the page is reopened.

### Changed

- Add the bookmark folder view to the store screenshot generator and verify that listing screenshots and promotional tiles are opaque RGB images.

## 0.2.0 — 2026-11-30

### Added

- Browse native Chrome bookmarks in folder cards, navigate nested folders with breadcrumbs, and search titles and URLs within the current folder and its descendants.
- Preview a bookmark’s URL on hover or keyboard focus in folder cards, folder listings and search results.

### Changed

- Refresh notes and bookmarks together from the panel header, preserving the current bookmark folder and search. Settings is also accessible from the header.
- Group notes by page URL across fragments in the page filter and toolbar badge. Query strings still distinguish pages, and each note retains its original link.
- Keep the note scope, page context and count on one row. Both lists now share search field styling, and the bookmark breadcrumb row keeps a consistent height across folders.
- Align the custom icon preview and actions with the storage controls in Settings.

- Run ordinary CI on pull requests and main only, cancel superseded CI runs, and keep version-tag validation in Release. Manual CI remains available.
- Split browser coverage into feature suites with shared isolated fixtures and four concurrent test processes. Use a virtual clock for the full wordmark sequence while preserving real-time visual animation checks.
- Separate tutorial milestone tests from animation replay, consolidate overlapping browser scenarios, and remove exact-spacing and repeated shared-tooltip checks.

### Removed

- Removed the side panel blackout mode and its toggle. Close the side panel to dismiss it.

## 0.1.2 — 2026-11-29

### Added

- Standard Chrome i18n metadata generated from the existing translation catalogs, with English, Spanish, Japanese and Simplified Chinese descriptions and initial toolbar tooltips. In-app language overrides and Latin support remain available.

### Changed

- Simplified the English store description.

### Fixed

- Preserve the keyboard-selected tag suggestion when a delayed input selection event leaves the caret unchanged.

## 0.1.1 — 2026-11-29

### Added

- A Chrome Web Store submission kit with reproducible screenshots, promotional images, listing copy, permission explanations and reviewer instructions.
- An English privacy policy covering local processing, bookmark synchronization, on-page visibility and data retention.
- Nine wordmark anagrams with localized meanings in subtle tooltips. Each deliberate hover advances once; leaving restores Inscribo, with reduced-motion support.

### Changed

- Removed redundant display instructions from newly created example notes and refreshed the tutorial screenshot.
- Simplified README provenance across all languages and removed the duplicate NOTICE file while retaining license and SVG attribution notices.
- Added transparent padding to the 128px extension/store icon.

### Fixed

- Removed the duplicate divider between the saved-note list and onboarding.
- Included the project license in extension builds and submission ZIPs.

## 0.1.0 — 2026-11-29

Initial standalone Inscribo release. GitHub provides an installable development
build; Chrome Web Store publication is separate.

### Added

- Private notes anchored to selected web-page text using standard Text Fragment URLs.
- Native Chrome bookmark storage in an automatically created or adopted `inscribo` folder, with recursive reading of subfolders and conflict-aware edits.
- Inline creation, editing and confirmed deletion, plus a dedicated side-panel editor that preserves unsaved drafts and list position.
- Three synchronized display modes: hidden, icons only, and note text. Modes are available in the footer, on-page controls and the extension action menu.
- Automatic note restoration on saved-note sites, toolbar icons reflecting display mode, and per-page note-count badges.
- All / This page list scopes, local text search, and trailing hashtag badges with searchable tag suggestions and AND filtering.
- Chrome-managed favicons and custom image or emoji markers, normalized locally to bounded raster images.
- Five-step onboarding with an editable example, persistent milestones, sequential completion animations and reduced-motion support.
- Chrome-compatible bookmark HTML import/export, preserving folder structure, previewing conflicts and skipping duplicates. JSON transfer is not included.
- Settings for language and markers, bookmark-folder access, manual refresh, and temporary operation feedback.
- English, Spanish, Japanese, Latin and Simplified Chinese interfaces and linked READMEs.
- A compact footer with a delayed decorative wordmark animation.
- Independent builds, packaging, CI, and unit and browser regression tests.

### Changed

- Removed My Portal embedding, navigation bridges, spreadsheet import and external connection settings.
- Standardized user-facing terminology on Notes and adopted Inscribo-specific message and DOM identifiers.
- Separated the side-panel editor, page-note layout and annotation stylesheet from their controllers.
- Retained source Git history; historical release tags use the `upstream/my-portal-ext/` namespace.

### Fixed

- Constrained the tag-search input to its available width so it cannot overlap adjacent controls in narrow panels.

- Kept inline typing, caret position and IME composition stable through page updates; prevented page shortcuts from handling note keystrokes.
- Preserved drafts across language changes, settings navigation and bookmark refreshes.
- Kept settings controls and tooltips consistent, including a Skeleton language menu with keyboard navigation.
