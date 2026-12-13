# الواجهة + Caddy: يبني موقع React ثم يقدّمه، ويمرّر /api و /uploads للباك اند.
# السياق لازم يكون مجلد المشروع كله (مو frontend) لأن الواجهة تستورد أجا من agent-aja/screen:
#   docker build -f frontend/Dockerfile -t explore-hail-web .

# ---- المرحلة 1: بناء الموقع ----
FROM node:24-slim AS build
# نفس ترتيب المجلدات في المشروع، لأن vite.config.ts يشير إلى ../agent-aja/screen
WORKDIR /project/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend ./
COPY agent-aja/screen ../agent-aja/screen
RUN npm run build

# ---- المرحلة 2: التقديم ----
FROM caddy:2-alpine

COPY --from=build /project/frontend/dist /srv
COPY frontend/Caddyfile /etc/caddy/Caddyfile

# Railway وأمثاله يحددون المنفذ بالمتغير PORT، والافتراضي 8080
ENV PORT=8080
EXPOSE 8080
