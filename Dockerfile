# --- Build du front ---
FROM node:22-slim AS web-build
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- Build du serveur ---
FROM node:22-slim AS server-build
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build

# --- Image finale ---
FROM node:22-slim
RUN npm install -g @anthropic-ai/claude-code@2.1.201
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY --from=server-build /app/server/dist ./dist
COPY --from=web-build /app/web/dist ./public
RUN mkdir -p /data && chown -R node:node /data /app
USER node
ENV NODE_ENV=production
ENV DB_PATH=/data/quiz.db
ENV PORT=3000
EXPOSE 3000
CMD ["node", "dist/index.js"]
