#!/usr/bin/env bash
# Comprobación de despliegue (#95): construye la imagen de producción, la arranca con un
# PostgreSQL 17 vacío, migra, consulta la salud y corre los trabajos programados.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=suki:check
NET=suki-check-$$
DB=$NET-db
APP=$NET-app

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then docker logs "$APP" 2>&1 | tail -50 || true; fi
  docker rm -f -v "$APP" "$DB" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() { echo "FALLO: $1" >&2; exit 1; }

docker build -t "$IMAGE" .

echo "== sin secretos ni variables de pruebas o desarrollo"
env_vars=$(docker image inspect "$IMAGE" --format '{{range .Config.Env}}{{println .}}{{end}}')
if grep -Ei 'SECRET|_KEY|TOKEN|PASSWORD|DATABASE_URL|FAKE|RETICLE' <<<"$env_vars"; then fail "variable prohibida en la imagen"; fi
grep -qx 'SOURCE_ADAPTER=olympus' <<<"$env_vars" || fail "la Fuente de contenido no es olympus"
docker run --rm "$IMAGE" sh -c '! ls -d .env* tests .reticle* 2>/dev/null | grep . && { grep -rq solo-para-construir-no-es-un-secreto .next; [ $? -eq 1 ]; }' \
  || fail "hay archivos locales o valores del build dentro de la imagen"

docker network create "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" \
  -e POSTGRES_USER=suki -e POSTGRES_PASSWORD=suki -e POSTGRES_DB=suki postgres:17-alpine >/dev/null
# -h 127.0.0.1: durante la inicialización Postgres solo escucha en el socket.
for i in $(seq 60); do
  docker exec "$DB" pg_isready -h 127.0.0.1 -U suki >/dev/null 2>&1 && break
  [ "$i" -lt 60 ] || fail "PostgreSQL no arrancó"
  sleep 1
done

run=(--network "$NET"
  -e "DATABASE_URL=postgresql://suki:suki@$DB:5432/suki"
  -e BETTER_AUTH_SECRET=secreto-de-la-comprobacion-de-32-caracteres
  -e BETTER_AUTH_URL=http://localhost:3000)

echo "== migraciones"
docker run --rm "${run[@]}" "$IMAGE" npm run db:migrate

echo "== arranque y salud"
docker run -d --name "$APP" "${run[@]}" "$IMAGE" >/dev/null
health() {
  docker exec "$APP" node -e 'fetch("http://127.0.0.1:3000/api/health",{signal:AbortSignal.timeout(5000)}).then(r=>console.log(r.status),()=>console.log(0))'
}
for i in $(seq 60); do
  [ "$(health || true)" = 200 ] && break
  [ "$i" -lt 60 ] || fail "la salud no respondió 200"
  sleep 1
done

echo "== trabajos programados"
# Con la base vacía las Alertas no llaman a ninguna Fuente. El Catálogo sí lo haría y CI
# no rastrea Olympus: corre con la Fuente falsa, que no devuelve Series.
docker run --rm "${run[@]}" "$IMAGE" npm run alerts:poll
docker run --rm "${run[@]}" -e SOURCE_ADAPTER=fake "$IMAGE" npm run catalog:backfill

echo "== la salud falla si la base no contesta"
docker pause "$DB" >/dev/null
[ "$(health)" = 503 ] || fail "la salud no respondió 503 con la base colgada"
docker unpause "$DB" >/dev/null

echo "== la salud falla sin base"
docker stop "$DB" >/dev/null
[ "$(health)" = 503 ] || fail "la salud no respondió 503 con la base caída"

echo "OK"
