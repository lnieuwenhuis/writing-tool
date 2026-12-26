# WritingTool

A local-first desktop writing studio for fiction authors, built with Electron, React, TypeScript, and TipTap. Organize multi-book series, draft chapters with crash-safe local storage and version history, maintain a connected Story Bible and Arc Planner, search and replace across an entire manuscript, export to DOCX/EPUB/PDF, and optionally sync with Google Docs/Drive.

## Features

- **Series, Books & Chapters**: Hierarchical workspace with chapter drag-and-drop reordering, status tracking (`planned`, `scenes`, `written`, `revised`), scene dividers, and LitRPG / fantasy System Box tables.
- **Data Safety & Local Version History**:
  - Crash-safe atomic JSON writes (`write` -> `fsync` -> atomic `rename`) with per-path write serialization.
  - Reliable autosave plus window close-flush handshake before exit.
  - External/concurrent edit conflict detection with interactive resolution (**Keep My Version**, **Load Disk Version**, **Inspect History**) and automatic conflict snapshots.
  - Local version history with manual checkpoints, automatic deduplicated snapshots, pre-sync backups, and reversible restores (which back up both disk and unsaved edits first).
  - Corrupt JSON quarantine (moving broken workspace JSON to `.corrupt.<timestamp>.bak` without touching external `.gdoc` files) and missing/moved workspace recovery UI.
- **Connected Story Bible & Arc Planner**:
  - Series-wide and book-scoped Story Bible categories, custom fields, tags, and full detail views.
  - **Mentioned in this chapter** filter in the Story Bible sidebar and one-click plain-text **Insert Name** into the active chapter.
  - Arc Planner with chapter plans directly linked to manuscript chapters (**Create & Link Draft** / **Open Draft**) and an inline **Notes & Arc** drawer inside the chapter editor.
- **Daily Writing Tools**:
  - Book-wide Search & Replace (`Ctrl/Cmd+Shift+F`) with case-sensitive and whole-word options, pre-replace checkpoints, and cross-mark inline editing.
  - In-chapter Find & Replace (`Ctrl/Cmd+F`).
  - Book word count goals, per-chapter word targets, character count, estimated reading time, daily goal progress bar, and writing streak tracking.
  - Full Focus Mode (`F11` / `Ctrl/Cmd+Shift+M`) with floating word/goal pill and optional Typewriter Scroll.
- **Manuscript Export**:
  - Export full books or selected chapters to **DOCX** (OOXML), **EPUB 3**, and **PDF** (via Electron `printToPDF` with `A4`, `Letter`, or `A5` page sizes).
- **Optional Google Docs / Drive Integration**:
  - Imports existing `.gdoc` folder structures and syncs chapter prose, LitRPG tables, and structured Story Bible docs via Google Drive & Docs APIs.
  - OAuth credentials and tokens are stored locally per device (encrypted via Electron `safeStorage` when OS keyring support is available, with owner-only `0o600` local file fallback) — never written into the cloud-synced `settings.json` or sent to the renderer.

## Keyboard Shortcuts

| Action | Shortcut |
| --- | --- |
| Save chapter | `Ctrl/Cmd + S` |
| New chapter | `Ctrl/Cmd + N` |
| Bold / Italic | `Ctrl/Cmd + B` / `Ctrl/Cmd + I` |
| Find & Replace in chapter | `Ctrl/Cmd + F` |
| Search & Replace across book | `Ctrl/Cmd + Shift + F` |
| Toggle Story Bible panel | `Ctrl/Cmd + Shift + B` |
| Toggle Focus Mode | `F11` or `Ctrl/Cmd + Shift + M` (`Esc` to exit) |
| Export Book | `Ctrl/Cmd + Shift + E` |
| Dashboard | `Ctrl/Cmd + Shift + D` |
| Previous / Next chapter | `Ctrl/Cmd + [` / `Ctrl/Cmd + ]` |

## Storage Layout

All manuscript data is stored as human-readable JSON inside your chosen workspace folder (default `WritingTool/`):

```text
WritingTool/
├── settings.json                     # App preferences & non-secret Google metadata
├── sessions/                         # Daily word-count session logs
├── .writingtool-history/             # Local chapter version snapshots & checkpoints
└── series/<seriesId>/
    ├── series.json
    ├── bible/<categoryId>/<entryId>.json
    └── books/<bookId>/
        ├── book.json
        ├── bible/<entryId>.json
        └── chapters/<chapterId>.json
```

OAuth secrets (`clientSecret`, `accessToken`, `refreshToken`) are stored outside the synced workspace in Electron's local `userData/google-secrets.json` (using `safeStorage` encryption when available).

## Security Architecture

- Electron `BrowserWindow` runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and `allowRunningInsecureContent: false`.
- Strict Content Security Policy (CSP) enforced on both production HTML and response headers; `will-navigate` blocks navigation outside the app renderer.
- External URLs (`setWindowOpenHandler` and `workspace:open-external`) are restricted to `http:` and `https:`.
- All IPC handlers validate input shapes, IDs, enums, paths, and export extensions at runtime; `.gdoc` reads are restricted to the workspace library root.
- OAuth loopback flow enforces a random 32-byte `state` CSRF token, exact callback path matching, timeout handling, and automatic persistence of refreshed tokens.

## Development & Testing

### Prerequisites

- Node.js 22+ and npm, **or** Docker + Docker Compose (recommended for Linux Xvfb Electron tests and Linux packaging).

### Local Commands

```bash
npm ci
npm run dev          # Start Electron app in development mode
npm run typecheck    # TypeScript check (main, preload, renderer)
npm run lint         # ESLint check
npm run build        # Typecheck + production bundle (out/)
npm run test:unit    # Vitest unit tests (storage, export, security, Google fakes)
npm run test:e2e     # Playwright Electron E2E tests under Xvfb (Linux)
```

### Running in Docker (Linux / Xvfb)

```bash
docker compose -p writing-tool build
docker compose -p writing-tool run --rm app bash -lc "npm run build && npm run test:unit && npm run test:e2e"
```

## Packaging & Platform Support

- **Linux (`AppImage`)**: Built and verified in Docker via `npm run build:linux` (outputs `dist/WritingTool-1.0.0.AppImage` and `dist/linux-unpacked/`).
- **Windows (`nsis`) and macOS (`dmg`)**: Packaging targets are configured in [electron-builder.yml](electron-builder.yml) (`npm run build:win`, `npm run build:mac`), but **have not been built or tested on Windows or macOS hardware yet**.

## Google Docs Integration & Testing Notes

To connect a real Google account:
1. Create a Desktop App OAuth 2.0 Client ID in Google Cloud Console and enable the **Google Drive API** and **Google Docs API**.
2. Open **Settings → Google Docs**, enter your Client ID (and optional Client Secret), and click **Connect And Import**.

> **Note:** Automated tests verify the full OAuth loopback handshake, CSRF `state` validation, token refresh persistence, Drive import/export, Docs table styling, and failure safety against a local loopback fake server (`127.0.0.1`). Live sign-in against Google's production OAuth consent screen and real Google Drive files requires the author's own Google account and has not been exercised in CI.
