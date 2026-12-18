FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY data ./data
COPY public ./public
COPY scripts ./scripts
RUN mkdir -p /app/var && chown -R node:node /app/var
ENV ACTIONS_LOG_PATH=/app/var/actions_log.jsonl
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT:-3000}/health || exit 1
CMD ["node", "src/server.js"]
