FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:26-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json commentary.ts game.ts server.ts atlas.ts ai.ts push.ts relay.ts ./
RUN mkdir /data && chown node:node /data
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=/data/match.sqlite
USER node
EXPOSE 3000
CMD ["node","server.ts"]
