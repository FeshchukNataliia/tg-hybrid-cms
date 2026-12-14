FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/post-core/package.json ./packages/post-core/
RUN npm ci --ignore-scripts

COPY packages/post-core ./packages/post-core
RUN npm run build:lib

FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/post-core/package.json ./packages/post-core/
RUN npm ci --omit=dev --ignore-scripts

COPY --from=builder /app/packages/post-core/dist ./packages/post-core/dist
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "src/server.js"]