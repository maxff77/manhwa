# Imagen de producción (#95): la app, las migraciones y los trabajos programados.
#   app:      (CMD por defecto)
#   migrar:   npm run db:migrate
#   Alertas:  npm run alerts:poll
#   Catálogo: npm run catalog:backfill
# Los secretos y DATABASE_URL llegan al arrancar, nunca al construir.
FROM node:24-bookworm-slim

# Prisma necesita openssl y la imagen slim no lo trae.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ponytail: se quedan las devDependencies (next.config.ts, tsx y prisma las usan al
# ejecutar). Si el tamaño molesta: separarlas y hacer `npm prune --omit=dev`.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# Valores de relleno solo para este comando: el build importa la base y la auth.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    BETTER_AUTH_SECRET=solo-para-construir-no-es-un-secreto \
    BETTER_AUTH_URL=https://sukis.net \
    npm run build \
  && mkdir -p .next/cache && chown -R node:node .next

ENV NODE_ENV=production SOURCE_ADAPTER=olympus
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]
