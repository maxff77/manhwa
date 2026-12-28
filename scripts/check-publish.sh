#!/usr/bin/env bash
# Ensaya deploy/publish.sh (#98) con la imagen que deja check-image.sh: publicar, copiar la
# base antes de migrar, volver atrás y fallar en rojo.
set -euo pipefail
cd "$(dirname "$0")/.."
unset SSH_ORIGINAL_COMMAND

BASE=suki:check
REPO=suki-publish-check
export SUKI_IMAGE=$REPO COMPOSE_PROJECT_NAME=suki-publish-$$ HEALTH_TRIES=30
DIR=$(mktemp -d)
V1=$(printf '1%.0s' {1..40})
V2=$(printf '2%.0s' {1..40})
BAD=$(printf '3%.0s' {1..40})
NOMIG=$(printf '4%.0s' {1..40})

cleanup() {
  status=$?
  if [ "$status" -ne 0 ] && [ -f "$DIR/compose.yml" ]; then (cd "$DIR" && docker compose logs --tail 30) || true; fi
  if [ -f "$DIR/compose.yml" ]; then (cd "$DIR" && docker compose down -v >/dev/null 2>&1) || true; fi
  docker rmi "$REPO:$V1" "$REPO:$V2" "$REPO:$BAD" "$REPO:$NOMIG" >/dev/null 2>&1 || true
  rm -rf "$DIR"
}
trap cleanup EXIT

fail() { echo "FALLO: $1" >&2; exit 1; }
running() { (cd "$DIR" && docker inspect "$(docker compose ps -q app)" --format '{{index .Config.Labels "version"}}'); }
sql() { (cd "$DIR" && docker compose exec -T db psql -U suki -d suki -tAc "$1"); }
copies() { find "$DIR/backups" -name '*.dump' | wc -l | tr -d ' '; }
publish() { "$DIR/publish.sh" "$@"; }

for v in "$V1" "$V2"; do
  printf 'FROM %s\nLABEL version=%s\n' "$BASE" "$v" | docker build -q -t "$REPO:$v" - >/dev/null
done
printf 'FROM %s\nLABEL version=%s\nCMD ["false"]\n' "$BASE" "$BAD" | docker build -q -t "$REPO:$BAD" - >/dev/null

install -m 755 deploy/publish.sh "$DIR/publish.sh"
printf 'POSTGRES_PASSWORD=abc123\nBETTER_AUTH_SECRET=secreto-de-la-comprobacion-de-32-caracteres\nSUKI_PORT=3199\n' >"$DIR/.env"

echo "== solo se acepta un commit"
if publish 'x; touch /tmp/no' 2>/dev/null; then fail "aceptó una orden que no es un commit"; fi
if SSH_ORIGINAL_COMMAND=latest publish 2>/dev/null; then fail "aceptó una etiqueta por SSH"; fi

echo "== primera publicación"
publish "$V1"
[ "$(running)" = "$V1" ] || fail "no corre la versión publicada"

echo "== publicar de nuevo, por SSH, copia la base y conserva los datos"
sql 'CREATE TABLE marca (x int); INSERT INTO marca VALUES (7)' >/dev/null
before=$(copies)
SSH_ORIGINAL_COMMAND=$V2 publish
[ "$(running)" = "$V2" ] || fail "no corre la versión nueva"
[ "$(copies)" -gt "$before" ] || fail "no se copió la base"
[ "$(sql 'SELECT x FROM marca')" = 7 ] || fail "se perdieron datos"
copy=$(find "$DIR/backups" -name "*$V2.dump")
# Sin tubería: con pipefail, `grep -q` corta a pg_restore y el acierto se lee como fallo.
index=$(cd "$DIR" && docker compose exec -T db pg_restore -l <"$copy")
grep -q 'TABLE DATA public marca' <<<"$index" || fail "la copia no contiene los datos"

echo "== volver a la versión anterior"
publish "$V1"
[ "$(running)" = "$V1" ] || fail "no volvió a la versión anterior"
[ "$(sql 'SELECT x FROM marca')" = 7 ] || fail "la vuelta atrás perdió datos"

echo "== restaurar la copia previa a una publicación"
sql 'CREATE TABLE despues (x int)' >/dev/null
(cd "$DIR" && docker compose stop app \
  && docker compose exec -T db dropdb -U suki --force suki \
  && docker compose exec -T db createdb -U suki suki \
  && docker compose exec -T db pg_restore -U suki -d suki --exit-on-error <"$copy")
publish "$V1"
[ "$(sql 'SELECT x FROM marca')" = 7 ] || fail "la restauración perdió datos"
[ -z "$(sql "SELECT to_regclass('despues')")" ] || fail "la restauración dejó tablas posteriores"

echo "== sin copia no se publica"
mv "$DIR/backups" "$DIR/backups.bak"
: >"$DIR/backups"
if publish "$V2" 2>/dev/null; then fail "publicó sin poder copiar la base"; fi
[ "$(running)" = "$V1" ] || fail "cambió de versión sin copia"
rm "$DIR/backups"
mv "$DIR/backups.bak" "$DIR/backups"

echo "== si la migración falla, sigue la versión anterior"
printf 'FROM %s\nLABEL version=%s\nUSER root\nRUN rm prisma.config.ts\nUSER node\n' "$BASE" "$NOMIG" | docker build -q -t "$REPO:$NOMIG" - >/dev/null
if publish "$NOMIG"; then fail "publicó con la migración fallida"; fi
[ "$(docker image inspect suki:prod --format '{{index .Config.Labels "version"}}')" = "$V1" ] \
  || fail "los trabajos usarían la versión que no se publicó"
[ "$(running)" = "$V1" ] || fail "cambió la app tras fallar la migración"

echo "== una versión que no arranca acaba en error"
if HEALTH_TRIES=5 publish "$BAD"; then fail "dio por buena una versión caída"; fi
publish "$V1"

echo "OK"
