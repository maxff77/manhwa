#!/usr/bin/env bash
# Publica en el servidor la imagen de un commit (#98). Vive junto a `.env`, y es la única
# orden que puede correr la llave de publicación: publish.sh <commit de 40 caracteres>.
# Volver atrás es publicar un commit anterior.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

repo=${SUKI_IMAGE:-ghcr.io/maxff77/manhwa}
# Con `command=` en authorized_keys, lo que pide el cliente llega en SSH_ORIGINAL_COMMAND.
sha=${SSH_ORIGINAL_COMMAND:-${1:-}}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "uso: publish.sh <commit>" >&2; exit 2; }

# Una publicación a mano no se cruza con la automática.
if command -v flock >/dev/null; then exec 9>.lock; flock 9; fi

docker image inspect "$repo:$sha" >/dev/null 2>&1 || docker pull -q "$repo:$sha"

# El compose viaja en la imagen. Las imágenes anteriores a #98 no lo traen: queda el que hay.
docker run --rm "$repo:$sha" cat deploy/compose.yml >compose.new 2>/dev/null || rm -f compose.new
[ -f compose.yml ] || mv compose.new compose.yml

# Copia con el compose que está corriendo, antes de cambiar nada. Sin copia no se publica.
mkdir -p backups
docker compose up -d --wait db
copy=backups/$(date -u +%Y%m%dT%H%M%SZ)-$sha.dump
docker compose exec -T db pg_dump -Fc -U suki suki </dev/null >"$copy.tmp" || { rm -f "$copy.tmp"; exit 1; }
mv "$copy.tmp" "$copy"
find backups -name '*.dump*' -mtime +14 -delete

# Para deshacer si la migración falla: los trabajos programados usan suki:prod y este compose.
prev=$(docker image inspect -f '{{.Id}}' suki:prod 2>/dev/null || true)
# La copia previa sale del servidor (#99) antes de cambiar de imagen, para que una subida lenta
# no deje los trabajos programados con código nuevo y esquema viejo. Si R2 falla se publica
# igual: la copia local ya protege la migración. En la primera publicación no hay qué subir.
if [ -n "$prev" ]; then
  { [ -x backup.sh ] && ./backup.sh subir "$copy"; } || echo "AVISO: la copia previa a $sha no llegó a R2" >&2
fi
cp compose.yml compose.prev
[ ! -f compose.new ] || mv compose.new compose.yml
docker tag "$repo:$sha" suki:prod
if ! docker compose run --rm -T migrate </dev/null; then
  mv compose.prev compose.yml
  [ -z "$prev" ] || docker tag "$prev" suki:prod
  echo "FALLO: la migración de $sha no se aplicó; sigue la versión anterior" >&2
  exit 1
fi
docker compose up -d

for i in $(seq "${HEALTH_TRIES:-60}"); do
  if docker compose exec -T app node -e 'fetch("http://127.0.0.1:3000/api/health",{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' </dev/null >/dev/null 2>&1; then
    echo "publicado $sha"
    # Analíticas (#118): solo si el `.env` tiene su clave, y un fallo no deshace lo publicado.
    if grep -q '^UMAMI_DB_PASSWORD=.' .env; then
      # Con límite: una descarga colgada no retiene el cerrojo. (En el ensayo en macOS no hay `timeout`.)
      limit=$(command -v timeout >/dev/null && echo "timeout 300" || true)
      $limit docker compose --profile stats up -d umami </dev/null || echo "AVISO: Umami no arrancó; Suki queda publicado" >&2
    fi
    # El disco es compartido: quedan las 3 imágenes más nuevas; una anterior se vuelve a descargar.
    docker images "$repo" --format '{{.Tag}}' | tail -n +4 | while read -r old; do
      [ "$old" = "$sha" ] || docker rmi "$repo:$old" >/dev/null || true
    done
    exit 0
  fi
  sleep 1
done
echo "FALLO: $sha no responde a la salud" >&2
# Sin volcar registros: esta salida queda en el log público de GitHub.
echo "mirar en el servidor: docker compose logs app" >&2
exit 1
