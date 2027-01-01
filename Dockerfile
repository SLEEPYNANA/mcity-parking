FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app
# App files stay owned by root so the running app cannot modify its own code.
COPY . .
RUN npm ci --omit=dev && node scripts/build.mjs && mkdir -p /app/storage && chown node:node /app/storage
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/app/storage/mcity.sqlite
USER node
EXPOSE 3000
CMD ["node","server.mjs"]
