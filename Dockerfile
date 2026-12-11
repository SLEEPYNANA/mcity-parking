FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370
WORKDIR /app
# App files stay owned by root so the running app cannot modify its own code.
COPY . .
RUN npm ci --omit=dev && node scripts/build.mjs && mkdir -p /app/storage && chown node:node /app/storage
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/app/storage/mcity.sqlite
USER node
EXPOSE 3000
CMD ["node","server.mjs"]
