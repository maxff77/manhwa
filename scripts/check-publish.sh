#!/usr/bin/env bash
# Ensaya deploy/publish.sh (#98) con la imagen que deja check-image.sh: publicar, copiar la
# base antes de migrar, volver atrás y fallar en rojo. Y deploy/backup.sh (#99) contra un R2
# falso: copiar, subir, bajar y restaurar. Y la orden de las tareas programadas (#101).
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
  docker rm -f "$COMPOSE_PROJECT_NAME-r2" >/dev/null 2>&1 || true
  if [ -f "$DIR/compose.yml" ]; then (cd "$DIR" && docker compose --profile stats down -v >/dev/null 2>&1) || true; fi
  docker rmi "$REPO:$V1" "$REPO:$V2" "$REPO:$BAD" "$REPO:$NOMIG" >/dev/null 2>&1 || true
  rm -rf "$DIR"
}
trap cleanup EXIT

fail() { echo "FALLO: $1" >&2; exit 1; }
running() { (cd "$DIR" && docker inspect "$(docker compose ps -q app)" --format '{{index .Config.Labels "version"}}'); }
sql() { (cd "$DIR" && docker compose exec -T db psql -U suki -d suki -tAc "$1"); }
copies() { find "$DIR/backups" -name '*.dump' | wc -l | tr -d ' '; }
# La limpieza de publish.sh deja 3 imágenes y en el ensayo no hay registro de donde volver a
# bajarlas: se reponen antes de cada publicación.
versions() {
  for v in "$V1" "$V2"; do
    printf 'FROM %s\nLABEL version=%s\n' "$BASE" "$v" | docker build -q -t "$REPO:$v" - >/dev/null
  done
  printf 'FROM %s\nLABEL version=%s\nCMD ["false"]\n' "$BASE" "$BAD" | docker build -q -t "$REPO:$BAD" - >/dev/null
}
publish() { versions; "$DIR/publish.sh" "$@"; }

versions

install -m 755 deploy/publish.sh "$DIR/publish.sh"
install -m 755 deploy/backup.sh "$DIR/backup.sh"
printf 'POSTGRES_PASSWORD=abc123\nBETTER_AUTH_SECRET=secreto-de-la-comprobacion-de-32-caracteres\nSUKI_PORT=3199\nUMAMI_PORT=3198\n' >"$DIR/.env"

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

echo "== la orden de las tareas programadas corre sobre lo publicado"
# La del archivo de systemd, con las Alertas: con la base vacía no llaman a la Fuente.
job=$(sed -n 's|^ExecStart=/usr/bin/||p' deploy/suki-alerts.service)
[ -n "$job" ] || fail "no hay orden para las tareas programadas"
out=$(cd "$DIR" && $job)
grep -q '"event":"done"' <<<"$out" || fail "las Alertas no terminaron"

echo "== copia diaria: llega a R2 y desde R2 se restaura"
R2=$COMPOSE_PROJECT_NAME-r2
docker run -d --name "$R2" --network "${COMPOSE_PROJECT_NAME}_default" --network-alias r2 "$BASE" node -e '
const saved = new Map();
require("node:http").createServer((req, res) => {
  if (!String(req.headers.authorization).startsWith("AWS4-HMAC-SHA256 Credential=llave-de-copias/")) return res.writeHead(403).end();
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
    if (req.method === "PUT") saved.set(req.url, Buffer.concat(chunks));
    else if (!saved.has(req.url)) return res.writeHead(404).end();
    res.end(req.method === "GET" ? saved.get(req.url) : "");
  });
}).listen(9000)' >/dev/null
sleep 2
printf 'BACKUP_R2_ENDPOINT=http://r2:9000\nBACKUP_R2_BUCKET=copias\nBACKUP_R2_ACCESS_KEY_ID=llave-de-copias\nBACKUP_R2_SECRET_ACCESS_KEY=secreto\n' >"$DIR/backup.env"
sql 'CREATE TABLE diaria (x int); INSERT INTO diaria VALUES (9)' >/dev/null
"$DIR/backup.sh"
name=$(basename "$DIR"/backups/*-diaria.dump)
rm "$DIR/backups/$name"
sql 'DROP TABLE diaria' >/dev/null
"$DIR/backup.sh" bajar "$name"
(cd "$DIR" && docker compose stop app \
  && docker compose exec -T db dropdb -U suki --force suki \
  && docker compose exec -T db createdb -U suki suki \
  && docker compose exec -T db pg_restore -U suki -d suki --exit-on-error <"backups/$name")
publish "$V1"
[ "$(sql 'SELECT x FROM diaria')" = 9 ] || fail "la copia de R2 no devolvió los datos"

echo "== la copia previa a publicar también va a R2"
publish "$V2"
copy=$(find "$DIR/backups" -name "*$V2.dump" | sort | tail -n 1)
mv "$copy" "$copy.local"
"$DIR/backup.sh" bajar "$(basename "$copy")"
cmp -s "$copy" "$copy.local" || fail "R2 no tiene la copia previa a la publicación"

echo "== sin R2 se publica igual y la copia diaria acaba en error"
docker rm -f "$R2" >/dev/null
publish "$V1"
[ "$(running)" = "$V1" ] || fail "una caída de R2 frenó la publicación"
if "$DIR/backup.sh" 2>/dev/null; then fail "dio por buena una copia que no llegó a R2"; fi

echo "== Umami que no arranca no frena la publicación"
printf 'UMAMI_DB_PASSWORD=def456\nUMAMI_APP_SECRET=secreto-de-umami-de-la-comprobacion\n' >>"$DIR/.env"
printf 'services:\n  umami:\n    image: suki-no-existe.invalid/umami\n' >"$DIR/compose.override.yml"
out=$(publish "$V2" 2>&1) || fail "Umami frenó la publicación: $out"
grep -q 'AVISO: Umami' <<<"$out" || fail "no avisó de que Umami no arrancó"
[ "$(running)" = "$V2" ] || fail "no corre la versión publicada"
rm "$DIR/compose.override.yml"

echo "== Umami de verdad arranca con su base y recibe una visita"
publish "$V1"
# Segunda vez sobre el mismo volumen: crear la base es repetible.
publish "$V2"
# Desde la app, como lo vería la red interna. Entra, crea el sitio y envía una visita.
(cd "$DIR" && docker compose exec -T app node -e '
const base = "http://umami:3000/api";
const call = async (path, body, token) => {
  const res = await fetch(base + path, { method: "POST", signal: AbortSignal.timeout(5000), body: JSON.stringify(body),
    headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Firefox/128.0", ...(token && { authorization: `Bearer ${token}` }) } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
};
(async () => {
  for (let i = 0; ; i++) {
    try { await fetch(base + "/heartbeat").then((r) => { if (!r.ok) throw new Error(); }); break; }
    catch (error) { if (i > 90) throw error; await new Promise((done) => setTimeout(done, 1000)); }
  }
  const { token } = await call("/auth/login", { username: "admin", password: "umami" });
  const { id } = await call("/websites", { name: "ensayo", domain: "sukis.net" }, token);
  await call("/send", { type: "event", payload: { website: id, url: "/ensayo", hostname: "sukis.net" } });
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
' </dev/null) || fail "Umami no recibió la visita"
umami_sql() { (cd "$DIR" && docker compose exec -T db psql -U suki -d umami -tAc "$1"); }
[ "$(umami_sql "SELECT count(*) FROM website_event WHERE url_path = '/ensayo'")" = 1 ] || fail "la visita no quedó en la base de Umami"
[ "$(cd "$DIR" && docker compose exec -T umami printenv SALT_ROTATION)" = day ] || fail "la clave de visitante no rota cada día"
if (cd "$DIR" && docker compose exec -T -e PGPASSWORD=def456 db psql -h 127.0.0.1 -U umami -d suki -tAc 'SELECT 1') >/dev/null 2>&1; then
  fail "el rol de Umami puede entrar en la base de Suki"
fi

echo "== con Umami caído, Suki sigue"
(cd "$DIR" && docker compose stop umami)
(cd "$DIR" && docker compose exec -T app node -e 'fetch("http://127.0.0.1:3000/api/health").then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' </dev/null) \
  || fail "Suki no responde sin Umami"

echo "OK"
