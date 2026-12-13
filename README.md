# Explore Hail

Smart Tourism Platform for Hail Region

## Graduation Project II

Explore Hail is a web-based smart tourism platform designed to improve the tourism experience in Hail Region.

## Team

- Ali Aljedaie — Project Manager
- Meshal Altamimi — UI/UX & Web UI
- Ziyad Alghadban — Frontend Developer
- Ahmed Alsdairi — Backend Developer
- Faisal Almarshedi — Database Engineer
- Nawaf Alsaqabi — AI Specialist

## Running the whole site (Docker)

The site runs as Docker containers: see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), and
[docs/HOME_SERVER_SETUP.md](docs/HOME_SERVER_SETUP.md) (Arabic) for the always-on PC behind
explorehail.com.

## Local development (without Docker)

From the repository root (Node.js 22.12+):

```bash
npm run setup
npm run dev
```

On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`.
The UI runs at http://localhost:5173 and the API at http://localhost:3000.
`npm run build` checks TypeScript and builds the UI.

Without a database the site shows the 18 attractions and 11 services from
`backend/src/data/attractions.json` and `services.json` (demo mode).
To use MySQL, copy `backend/.env.example` to `backend/.env`, set `DATABASE_MODE=mysql` and the
`DB_*` values, import `database/schema.sql`, then run `npm --prefix backend run seed`.
Bookings and provider/admin sign-in need MySQL; demo mode only previews the catalog.

Set `AI_API_KEY` in `backend/.env` to enable the smart trip planner.
The translation page reads one Thamudic letter from a photo. The trained model is in the
repository; to turn the page on, install Python 3.10–3.13 once and run

```bash
npm run setup:ai
```

(it makes `ai/.venv` and downloads PyTorch for CPU, about 1 GB). After that `npm run dev`
also starts the letter recognition service (port 8000, or set `AI_PORT`). Training and the
data are described in [ai/README.md](ai/README.md).

Other helpers in `scripts/`:

| Command | What it does |
|---|---|
| `node scripts/test-preview.mjs` | Runs the site on the test database made by `npm --prefix backend test` |
| `node scripts/ai-preview.mjs` | Runs letter recognition end to end with demo data, no database |
| `bash scripts/backup.sh` | Backs up the Docker database and uploads (see the home-server guide) |

## Project Structure

| Folder | Contents |
|---|---|
| `frontend/` | The website (React + Vite + TypeScript), served by Caddy. See [frontend/README.md](frontend/README.md) |
| `backend/` | The API (Express): sign-in, bookings, admin. Seed data in `backend/src/data/`, default images in `backend/uploads/` |
| `database/` | `schema.sql` (a new database), `migrations/` (upgrades for an existing one), `migrate_attraction_images.sql` (used by the seed) |
| `ai/` | Thamudic letter recognition (PyTorch + FastAPI) |
| `agent-aja/` | Aja, the AI assistant: `agent/` (the service), `mcp/` (its tools), `screen/` (the chat UI used by the frontend), `demo/` |
| `scripts/` | Development and backup helpers |
| `docs/` | Deployment guides, AI test results, project reports |

## Git Workflow

The default development branch is:

`develop`

Each team member works on a separate feature branch:

- `feature/frontend-setup`
- `feature/ui-implementation`
- `feature/backend-setup`
- `feature/database-schema`
- `feature/ai-translation`

## Workflow

1. Work only on your assigned branch.
2. Commit your changes.
3. Push changes to your branch.
4. Create a Pull Request to `develop`.
5. Wait for review before merging.

Do not push directly to `main` or `develop`.

## Branches

- `main` — Stable version
- `develop` — Team integration branch
- `feature/*` — Individual development work
