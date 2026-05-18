# PDF Platform — System Architecture

## Overview

Full-stack PDF utility inspired by SmallPDF / iLovePDF: **React (Vite) + Express + MongoDB**, with a **service layer** for CPU-heavy PDF work and a path to swap **local disk → S3** via a storage abstraction.

```
┌─────────────┐     HTTPS      ┌──────────────┐     ┌─────────────┐
│   Browser   │ ◄────────────► │   Express    │ ◄─► │  MongoDB    │
│  React SPA  │    JWT / API   │  API + Jobs  │     │  users,meta │
└─────────────┘                └──────┬───────┘     └─────────────┘
                                       │
                               ┌───────▼────────┐
                               │  File Storage  │
                               │  local/ → S3   │
                               └───────┬────────┘
                                       │
                               ┌───────▼────────┐
                               │  PDF Services  │
                               │ pdf-lib, OCR…  │
                               └────────────────┘
```

## Layers (backend)

| Layer | Responsibility |
|-------|----------------|
| **Routes** | HTTP paths, attach middleware |
| **Controllers** | Parse request, call service, map to HTTP |
| **Services** | Business logic, orchestration |
| **Repositories** | Mongo persistence (users, jobs, file metadata) |
| **Storage adapter** | `save` / `getStream` / `delete` / `getPublicUrl` — today `LocalStorageService`, tomorrow `S3StorageService` |

## AI / RAG (target)

1. **Extract** text per page (pdf-parse or pdfjs).
2. **Chunk** + **embed** (OpenAI or other) → store vectors in DB or **vector DB** (future: Pinecone/pgvector).
3. **Retrieve** top-k chunks for user query → **LLM** answer with citations (page numbers).

Phase 1 in this repo: **OpenAI abstraction** + non-streaming chat over full-doc text (small docs). RAG endpoints stubbed with interfaces.

## Security

- **JWT** after email/password or **Google OAuth** callback.
- **Multer** size limits; MIME validation; per-user upload directories.
- Secrets only via **environment variables**.

## Frontend

- **Zustand** stores: `authStore`, `uploadStore`, `uiStore` (theme toasts).
- **Services** call `fetch` with bearer token.
- **Pages** map 1:1 to tool categories from your product spec.

## Incremental delivery

1. Auth + upload + merge/split (done in scaffold).
2. Convert + OCR + Sharp pipeline.
3. LibreOffice headless or cloud for **Office → PDF** fidelity.
4. RAG + streaming SSE.

See `docs/API.md` for endpoint index and `backend` Swagger at `/api/docs`.
