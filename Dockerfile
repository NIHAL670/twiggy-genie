FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm data
FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=base --chown=node:node /app /app
USER node
ENV HOST=0.0.0.0 PORT=3100
EXPOSE 3100
CMD ["node","--import","tsx","server/main.ts"]
