FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node . .
RUN npm install --omit=dev --ignore-scripts && node scripts/build.mjs && mkdir -p /app/storage && chown node:node /app/storage
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/app/storage/mcity.sqlite
USER node
EXPOSE 3000
CMD ["node","server.mjs"]
