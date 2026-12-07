# MyVault

Personal notes vault with auth, note CRUD, and file attachments.

## Live deployment

| Service | URL |
|---------|-----|
| **Frontend** | http://myvault-web-subhayan-0312.s3-website-ap-southeast-2.amazonaws.com/ |
| **API** | http://32.236.201.222:8479 |
| **API docs (Swagger)** | http://32.236.201.222:8479/docs |

### AWS architecture

```text
Browser
  ├─ Frontend (React)  →  S3 static website
  └─ API requests      →  EC2 (FastAPI + Docker)
                            ├─ RDS PostgreSQL
                            └─ S3 (private file uploads)
```

| Resource | Purpose |
|----------|---------|
| EC2 | FastAPI backend (`myvault-api` container, port `8479`) |
| RDS | PostgreSQL database |
| S3 `myvault-files-subhayan-0312` | Private note attachments |
| S3 `myvault-web-subhayan-0312` | Public frontend hosting |
| IAM role `MyVaultEC2Role` | EC2 → S3 upload/download/delete |

Region: **ap-southeast-2 (Sydney)**

---

## Features

- Email/password registration and JWT login
- Create, edit, delete notes
- Upload / preview / download attachments (PDF, PNG, JPG, TXT; max 10 MB)
- Local Docker Compose or AWS (RDS + S3)

---

## Local development

### Prerequisites

- Docker / Docker Compose
- Node.js 20+ (frontend)

### Backend

```bash
cp backend/.env.example backend/.env
docker compose up --build -d
```

API: http://localhost:8479/docs

Leave `S3_BUCKET` unset in `.env` to store uploads on local disk (`uploads/`).

### Frontend

```bash
cd frontend
cp .env.example .env
# VITE_API_URL=http://localhost:8479
npm install
npm run dev
```

App: http://localhost:5173

---

## Environment variables

### Backend (`backend/.env`)

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Postgres URL (`postgresql+psycopg://...`) |
| `SECRET_KEY` | JWT signing secret |
| `CORS_ORIGINS` | Comma-separated allowed origins |
| `AWS_REGION` | e.g. `ap-southeast-2` |
| `S3_BUCKET` | Files bucket name (optional locally) |

### Frontend

| Variable | Description |
|----------|-------------|
| `VITE_API_URL` | Backend base URL (baked in at build time) |

---

## Redeploy notes

**API (EC2):** sync code → `docker build` → recreate container with `--env-file` → `alembic upgrade head` if migrations changed.

**Frontend:**

```bash
cd frontend
# set VITE_API_URL to the EC2 API in .env.production
npm run build
# upload contents of dist/ to the web S3 bucket
```

---

## Project layout

```text
MyVault/
├── backend/          # FastAPI, SQLAlchemy, Alembic, S3 storage
├── frontend/         # React + Vite
├── docker-compose.yml
└── scripts/          # EC2 / S3 deploy helpers
```
