# Chrome Extension: Roadmap (Dev → Web Store)

This document is the single source of truth for phases, standards, and checkpoints. Update it as scope changes.

## Phase 0 — Prerequisites

| Item | Purpose |
|------|---------|
| **Google Chrome** (current stable) | Build target and local testing |
| **Developer account** ([Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)) | One-time **$5** registration to publish |
| **Text editor / IDE** | Code and manifest editing |
| **Git** (recommended) | Version control, reviewable diffs |

Optional but aligned with **industry practice**:

| Item | Purpose |
|------|---------|
| **Node.js LTS** + **npm** | Optional for this repo: `npm run zip` packages `extension/` into `extension-release.zip`; `npm run verify:tree` sanity-checks files |
| **ZIP tool** | Produce the upload package for the store |

## Phase 1 — Product & scope

- [ ] **One-sentence value**: What problem does the extension solve?
- [ ] **Permissions最小化 (minimal permissions)**: Only request `permissions` / `host_permissions` you can justify in the store listing.
- [ ] **MV3 only**: New extensions must use **Manifest V3** (`manifest_version: 3`).
- [ ] **Privacy**: If you collect data or call third-party URLs, document it; add a privacy policy URL when required by Google.

## Phase 2 — Repository & project layout

Recommended structure (this repo will grow toward this):

```text
Chrome-Extention/
├── ROADMAP.md           # This file
├── README.md            # How to load, test, build (optional; add when you want)
├── extension/           # Shippable extension (load unpacked from here)
│   ├── manifest.json
│   ├── popup.html
│   ├── popup.js
│   ├── popup.css
│   └── icons/
├── tools/               # Optional: scripts, CI, packaging (later)
└── package.json         # Optional: lint/test tooling
```

## Phase 3 — Development standards

- [ ] **Readability**: Small modules, clear naming, no secrets in repo.
- [ ] **Security**: No `eval`; avoid inline script CSP issues (keep JS in files).
- [ ] **Accessibility**: Labels, focus, contrast in popup/options pages.
- [ ] **Errors**: User-visible messages for network failures; retry guidance.
- [ ] **Performance**: Time-bound downloads; cancel `fetch` via `AbortController` where applicable.

## Phase 4 — Local testing (before store)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select the `extension/` folder
4. Pin the extension, exercise every UI path; check **service worker** / errors in the extensions page.
5. Test on a slow network (throttle in DevTools) if measuring speed.

## Phase 5 — Packaging for Web Store

- [ ] Bump `version` in `manifest.json` (semantic versioning).
- [ ] Create a **ZIP of the `extension/` folder contents** (ZIP root contains `manifest.json`, not a parent folder)—unless you adopt a build that outputs `dist/`.
  - In this repo: from the project root run **`npm run zip`** → produces **`extension-release.zip`** ready to inspect or upload.
- [ ] **Store listing**: Screenshots (1280×800 or 640×400), short description, detailed description, category.
- [ ] **Privacy practices questionnaire** in Developer Dashboard (accurate disclosures).

## Phase 6 — Publish & maintain

- [ ] Submit for review; respond to **rejection reasons** with targeted fixes.
- [ ] Plan updates: changelog, incremental `version`, re-ZIP, resubmit.

---

## Current milestone (v0.4)

**Goal:** **Local-only** MV3 toolkit: pdf-lib + PDF.js + vendored Office helpers (`pdf_features_spec.md` flows, minus cloud AI/OCR). See spec appendix for limits.

**Prior:** v0.3.2 optional API hosts; v0.3 features; v0.2 dashboard; v0.1 speed test in popup.

**Next (suggested):** camera capture for scanner tab; ESLint; screenshots and promo copy for the store.

### Web Store quick checklist

- Host **`extension/PRIVACY.md`** (or equivalent) at a public HTTPS URL if required.
- **Justify permissions:** **`tabs`** only (open toolkit / tool pages).
- **Single purpose:** PDF/document tools (local processing).
- Reload unpacked extension after changes; smoke-test merge + compress + PDF→Word on a text-based PDF.

---

## Reference links

- [Manifest V3 overview](https://developer.chrome.com/docs/extensions/mv3/intro/)
- [Publish in the Chrome Web Store](https://developer.chrome.com/docs/webstore/publish)
- [Program Policies](https://developer.chrome.com/docs/webstore/program-policies)
