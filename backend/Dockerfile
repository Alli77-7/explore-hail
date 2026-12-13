# Explore Hail API (Node.js / Express)
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node src ./src
COPY --chown=node:node scripts ./scripts
# Built-in images (attractions, default service picture). In docker-compose this folder is a
# named volume, filled from here the first time, so images uploaded later survive rebuilds.
COPY --chown=node:node uploads ./uploads
RUN chown node:node /app

USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
