#!/usr/bin/env bash
# Copias de la base en Cloudflare R2 (#99). Vive junto a `publish.sh`, `.env` y `backup.env`.
#   backup.sh                 copia diaria: copia la base y la sube
#   backup.sh subir ARCHIVO   sube una copia ya hecha (lo usa publish.sh)
#   backup.sh bajar NOMBRE    la baja de R2 a backups/NOMBRE
# El borrado en R2 a los 14 días lo hace una regla del bucket, no este script.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

# Llave propia, fuera de `.env`: la app no puede leer ni borrar las copias.
set -a
. ./backup.env
set +a

# Corre con la imagen de la app, que ya trae aws4fetch.
# ponytail: la copia entera pasa por memoria; subida por partes si la base llega a cientos de MB.
r2() {
  docker compose run --rm -T --no-deps \
    -e BACKUP_R2_ENDPOINT -e BACKUP_R2_BUCKET -e BACKUP_R2_ACCESS_KEY_ID -e BACKUP_R2_SECRET_ACCESS_KEY \
    migrate node -e '
const { AwsClient } = require("aws4fetch");
const [method, name] = process.argv.slice(1);
const env = process.env;
(async () => {
  const client = new AwsClient({ accessKeyId: env.BACKUP_R2_ACCESS_KEY_ID, secretAccessKey: env.BACKUP_R2_SECRET_ACCESS_KEY, service: "s3", region: "auto", retries: 3 });
  const body = method === "PUT" ? Buffer.concat(await process.stdin.toArray()) : undefined;
  const res = await client.fetch(`${env.BACKUP_R2_ENDPOINT}/${env.BACKUP_R2_BUCKET}/${name}`, { method, body, signal: AbortSignal.timeout(300000) });
  if (!res.ok) throw new Error(`R2 respondió ${res.status}`);
  if (method === "GET") process.stdout.write(Buffer.from(await res.arrayBuffer()));
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
' "$@"
}

case ${1:-diaria} in
  diaria)
    # No se cruza con una publicación.
    if command -v flock >/dev/null; then exec 9>.lock; flock 9; fi
    mkdir -p backups
    copy=backups/$(date -u +%Y%m%dT%H%M%SZ)-diaria.dump
    # Al recuperar una copia atrasada tras arrancar, la base puede no estar lista.
    docker compose up -d --wait db
    docker compose exec -T db pg_dump -Fc -U suki suki </dev/null >"$copy.tmp" || { rm -f "$copy.tmp"; exit 1; }
    mv "$copy.tmp" "$copy"
    find backups -name '*.dump*' -mtime +14 -delete
    # La subida va sin el cerrojo: un R2 lento no frena una publicación.
    if command -v flock >/dev/null; then flock -u 9; fi
    r2 PUT "$(basename "$copy")" <"$copy"
    ;;
  subir)
    r2 PUT "$(basename "$2")" <"$2"
    ;;
  bajar)
    mkdir -p backups
    r2 GET "$2" </dev/null >"backups/$2.tmp"
    mv "backups/$2.tmp" "backups/$2"
    ;;
  *)
    echo "uso: backup.sh [subir ARCHIVO | bajar NOMBRE]" >&2
    exit 2
    ;;
esac
