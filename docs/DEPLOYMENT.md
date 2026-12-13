# Deploying Explore Hail

The whole project runs as six containers. Locally they start together with Docker Compose; on a
host such as Railway each one becomes a service.

```
 browser ──► web (Caddy)  ──/api, /uploads──► backend (Express) ──► db (MySQL 8)
              serves the                          │   │
              built site                          │   └──► ai   (letter reader, PyTorch)
                                                  └──────► aja  (assistant agent) ──► mcp ──► backend
```

Only `web` is exposed to the internet. The site and the API share one address, which is what lets
the sign-in cookie (`SameSite=Strict`) work without CORS.

| Service   | Source                | Image built from              | Port |
|-----------|-----------------------|-------------------------------|------|
| `db`      | `mysql:8.0`           | official image                | 3306 |
| `backend` | `backend/`            | `backend/Dockerfile` (build context = repo root) | 3000 |
| `ai`      | `ai/`                 | `ai/Dockerfile`               | 8000 |
| `mcp`     | `agent-aja/mcp/`      | `agent-aja/mcp/Dockerfile`    | 9000 |
| `aja`     | `agent-aja/agent/`    | `agent-aja/agent/Dockerfile`  | 8100 |
| `web`     | `frontend/` + Aja UI  | `frontend/Dockerfile` (build context = repo root) | 8080 |

## Try it on your machine

Needs Docker Desktop.

```bash
cp .env.example .env          # then fill in DB_PASSWORD, JWT_SECRET, GROQ_API_KEY
docker compose up -d --build
docker compose run --rm backend npm run seed   # once: places, services, sign-in accounts
```

Open http://localhost:8080. Sign in as `admin` with `SEED_ADMIN_PASSWORD` (if you left it empty, a random
password was printed once by the seed command).

Useful commands:

```bash
docker compose ps                 # which services are healthy
docker compose logs -f backend    # follow one service
docker compose down               # stop (data stays in the volumes)
docker compose down -v            # stop AND delete the database and uploaded files
```

## Running it on an always-on PC with a domain

[HOME_SERVER_SETUP.md](HOME_SERVER_SETUP.md) (Arabic) is the step-by-step guide for putting the site on a
PC that stays on and pointing a domain at it through a Cloudflare Tunnel. It uses the `cloudflared`
service in `docker-compose.yml` (enabled with `COMPOSE_PROFILES=tunnel`) and `scripts/backup.sh`.

## Environment variables

Everything is set in `.env` (see `.env.example`); `docker-compose.yml` passes each value to the
service that needs it. On a host, set the same names in each service's settings instead.

| Variable | Used by | Notes |
|----------|---------|-------|
| `DB_PASSWORD` | db, backend | any strong password |
| `JWT_SECRET` | backend | long random string; changing it signs everyone out |
| `GROQ_API_KEY` | backend (planner), aja | use a separate key for production |
| `SEED_*_PASSWORD` | seed command | 8+ characters; empty = random, printed once |
| `PUBLIC_SITE_URL` | backend | the real address, e.g. `https://example.com` |
| `COOKIE_SECURE` | backend | keep `true`; `false` only for plain http on a non-localhost address |
| `AJA_ALLOW_ANONYMOUS` | aja | `true` = visitors without an account can chat with Aja |
| `VAPID_*` | backend | queue push notifications; generate with `npx web-push generate-vapid-keys` |
| `GOOGLE_MAPS_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `SMS_PROVIDER` | backend | optional |

Never commit `.env`. It is git-ignored.

## What must survive a restart

- **Database**: the `db-data` volume. Back it up before anything risky:
  `docker compose exec db sh -c 'mysqldump -u explore -p"$MYSQL_PASSWORD" explore_hail' > backup.sql`
- **Uploaded provider photos**: the `uploads` volume (`/app/uploads` in the backend). Without a
  persistent volume they vanish on every redeploy.

Aja's chat history in memory (cards waiting for confirmation) is lost on restart; the saved
conversations the admin sees live in the database and are not affected.

## Hosting on Railway (outline)

Nothing here has been deployed yet. Check each step against Railway's current docs when you do it.

1. One project, with these services: **MySQL** (Railway's template), `backend`, `ai`, `mcp`, `aja`, `web`.
2. For `ai`, `mcp` and `aja`, point the service at the repo, set its **Root Directory** (`ai`,
   `agent-aja/mcp`, `agent-aja/agent`) and let Railway use the Dockerfile there.
   `backend` and `web` are the exception: they build from the repo root (the backend's seed script reads
   `database/`, and the site imports Aja's UI from `agent-aja/screen`). Leave their root directory empty and set
   the variable `RAILWAY_DOCKERFILE_PATH` to `backend/Dockerfile` and `frontend/Dockerfile`.
3. Give `backend` a **Volume** mounted at `/app/uploads`.
4. Wire the services together with Railway's private network (`<service>.railway.internal`):
   - backend: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` from the MySQL service,
     `DATABASE_MODE=mysql`, `AI_SERVICE_URL`, `AJA_AGENT_URL`, `TRUST_PROXY`
   - mcp: `EH_API_URL` = the backend's private address
   - aja: `MCP_URL` = `http://<mcp private address>:9000/mcp`
   - web: `BACKEND_URL` = the backend's private address, and `TRUSTED_PROXIES` (see below)
5. Create the tables once on the new database: run `database/schema.sql` against it
   (the Compose file does this automatically; Railway's MySQL does not). Then run
   `npm run seed` in the backend service (`railway run` or its shell).
6. Only `web` gets a public domain. Point the domain's DNS at it and set `PUBLIC_SITE_URL`.
7. In the account's usage settings, set a spending limit and an alert.

Check on the first deploy, because they depend on how the host routes traffic:

- **Visitor addresses.** Caddy only trusts `X-Forwarded-For` from the ranges in `TRUSTED_PROXIES`
  (default: private ranges). If every visitor appears with the same address in the backend (rate limits
  shared by everyone), add the host's proxy range there and revisit `TRUST_PROXY` on the backend.
- **Memory of `ai`.** PyTorch is the heaviest part. If it restarts for lack of memory, give it more
  or leave the letter reader out until later; the rest of the site works without it.
