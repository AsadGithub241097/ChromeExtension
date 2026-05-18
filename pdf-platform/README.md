# PDF Platform (SmallPDF-style)

Monorepo: **React + Vite + TS + Tailwind + Zustand** frontend, **Express + TS + MongoDB** backend.

## Quick start

### 1. MongoDB

```bash
cd pdf-platform
docker compose up -d
```

### 2. Backend

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

- API: http://localhost:4000  
- Swagger: http://localhost:4000/api/docs  

### 3. Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

- SPA: http://localhost:5173  

## Environment

See `backend/.env.example` and `frontend/.env.example`.

## Project structure

- `docs/ARCHITECTURE.md` — system design  
- `docs/API.md` — endpoint index  
- `backend/src/` — clean architecture layers  
- `frontend/src/` — pages, components, store, services  

## Roadmap

PDF features are added **incrementally** in `backend/src/services/pdf/`. Storage is abstracted for future **S3** migration.
