# Two stages: the first builds the interface, the second carries only what
# the server needs to run. Node runs the TypeScript sources directly.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY core/package.json core/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY core core
COPY web web
RUN npm run build

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 IRRIPLAN_DB=/data/irriplan.sqlite
WORKDIR /app
COPY package.json package-lock.json ./
COPY core/package.json core/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace @irriplan/server --no-audit --no-fund && npm cache clean --force
COPY core/src core/src
COPY server/src server/src
COPY --from=build /app/web/dist web/dist
# The database lives in a volume, owned by the unprivileged user the server runs as.
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO /dev/null http://127.0.0.1:3001/api/me || exit 1
CMD ["node", "server/src/main.ts"]
