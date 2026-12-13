# Stage 1: build the React app
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Stage 2: Caddy serves the built files, forwards /api and /uploads to the backend,
# and gets the HTTPS certificate (Let's Encrypt) for the domain by itself.
FROM caddy:2-alpine
COPY --from=build /app/dist /srv
