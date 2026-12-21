# syntax=docker/dockerfile:1
# SPEC-007 · INF-002: imagen del backend (NestJS + Prisma) para un runtime persistente.
# - Node 22.24.0 fijado (igual que .nvmrc, CI y laboratorio). Para producción, fijar además el digest de la imagen base.
# - Sin secretos en la imagen: todo llega por variables del gestor del entorno en tiempo de ejecución.
# - Usuario no root; solo dependencias de producción en la imagen final.
# - Las migraciones NO corren al arrancar: la etapa «migrador» es un proceso aparte, controlado y con destino comprobado.

FROM node:22.24.0-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM deps AS build
COPY prisma ./prisma
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npx prisma generate && npx nest build

# Proceso de migración (lo ejecuta el operador o el pipeline aprobado; usa DATABASE_URL_MIGRACIONES, dueño del esquema).
FROM build AS migrador
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

FROM build AS prod-deps
RUN npm prune --omit=dev --ignore-scripts

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=prod-deps --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /app/dist ./dist
COPY --from=build --chown=root:root /app/package.json ./package.json
# El almacenamiento local (si se usa) es el único directorio escribible por la aplicación.
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/salud/vivo').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# SIGTERM: Nest cierra (enableShutdownHooks) y readiness pasa a 503 antes de desconectar.
STOPSIGNAL SIGTERM
CMD ["node", "dist/main.js"]
