# Publicar (#98)

Cada push a `main` que pasa `check` se publica solo: GitHub construye la imagen, entra por SSH
y corre `publish.sh <commit>`, que copia la base, migra, arranca y consulta la salud. Si algo
falla, el flujo queda en rojo. El registro público no muestra la salida del servidor: para ver el error,
correr `publish.sh <commit>` a mano allí. `HOST`, `DIR` y `SHA` los pone quien publica.

## Preparar una vez

1. En el servidor: `DIR/.env` (permisos 600) con las variables que nombra `compose.yml`, y
   `sukis.caddy` añadido al Caddy (`caddy validate` antes de recargar). Si la imagen es privada,
   `docker login ghcr.io`.
2. `scp deploy/publish.sh HOST:DIR/ && ssh HOST 'chmod 755 DIR/publish.sh'`. Repetir si el
   script cambia: no se actualiza solo (`compose.yml` sí, viaja en la imagen).
3. Llave propia: `ssh-keygen -t ed25519 -N '' -C suki-publish -f suki-publish`, y añadir a
   `~/.ssh/authorized_keys` del servidor, en una línea:
   `restrict,command="DIR/publish.sh" ssh-ed25519 AAAA... suki-publish`
4. En GitHub, environment `production` con *Deployment branches* limitado a `main`, y los
   secretos `DEPLOY_SSH_KEY` (la privada), `DEPLOY_TARGET` (`usuario@servidor`) y
   `DEPLOY_KNOWN_HOSTS` (salida de `ssh-keyscan servidor`, comparada con la huella conocida).
   Borrar los archivos locales de la llave.
5. Encender: `gh variable set PUBLISH --body true`.

Revocar la llave: borrar su línea de `authorized_keys`. Parar las publicaciones:
`gh variable set PUBLISH --body false`.

## Volver a la versión anterior

Apagar `PUBLISH` (si no, el siguiente push vuelve a publicar) y correr en el servidor, con el
SHA completo de un commit de `main` que ya se publicó:

```bash
ssh HOST 'DIR/publish.sh SHA'
```

Las migraciones **no** se deshacen: la versión anterior corre sobre el esquema nuevo. Si no lo
tolera, restaurar la copia previa (se pierde lo escrito desde entonces):

```bash
ssh HOST 'cd DIR && flock .lock sh -c "docker compose stop app && docker compose exec -T db dropdb -U suki --force suki && docker compose exec -T db createdb -U suki suki && docker compose exec -T db pg_restore -U suki -d suki --exit-on-error < backups/ARCHIVO.dump" && ./publish.sh SHA'
```

Antes de restaurar: parar las tareas programadas, si las hay, para que no escriban a medias.
El SHA del nombre de la copia es el de la versión que se estaba publicando al hacerla, no el de
la versión a la que se vuelve. Una migración que falló a medias bloquea las siguientes: hay que
restaurar la copia o resolverla con `prisma migrate resolve`.

El ensayo de publicar y volver atrás es `scripts/check-publish.sh` (corre en cada push).
