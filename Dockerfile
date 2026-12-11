FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
# App files stay owned by root so the running app cannot modify its own code.
COPY . .
RUN npm ci --omit=dev && node scripts/build.mjs && mkdir -p /app/storage && chown node:node /app/storage
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/app/storage/mcity.sqlite
USER node
EXPOSE 3000
CMD ["node","server.mjs"]
