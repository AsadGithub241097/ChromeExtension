# REST API Index (v1)

Base URL: `/api/v1`

## Auth

| Method | Path | Description |
|--------|------|-------------|
| POST | `/auth/register` | Email + password |
| POST | `/auth/login` | Returns JWT |
| GET | `/auth/me` | Current user (`Authorization: Bearer`) |
| GET | `/auth/google` | Start OAuth (redirect); 501 if not configured |
| GET | `/auth/google/callback` | OAuth callback → redirect to SPA with `?token=` |

## Files

| Method | Path | Description |
|--------|------|-------------|
| POST | `/files/upload` | Multipart field `file` (auth required) |
| GET | `/files` | List recent uploads for user |

## PDF — Organize (implemented)

| Method | Path | Body | Description |
|--------|------|------|-------------|
| POST | `/pdf/merge` | `{ fileIds: string[], outputName?: string }` | Unique IDs; merge order = array order; returns PDF |
| POST | `/pdf/split` | `{ fileId, ranges: { start, end }[], baseName?: string }` | 1-based pages; single range → PDF; multiple → ZIP |

## PDF — Stubs (future)

Compress, convert, AI/RAG, OCR, sign, etc. extend under `backend/src/services/pdf/`.

## Health

| Method | Path |
|--------|------|
| GET | `/health` |

**Swagger UI:** `GET /api/docs` (served with the API).
