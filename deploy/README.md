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

## Copias en R2 (#99)

Cada día, y antes de cada publicación, la base se copia a un bucket de R2 distinto del de las
imágenes. En el servidor quedan además 14 días de copias en `DIR/backups`.

1. En Cloudflare R2: un bucket privado nuevo, con una regla de ciclo de vida que borre los
   objetos a los 14 días, y un token *Object Read & Write* limitado a ese bucket.
2. En el servidor, `DIR/backup.env` (permisos 600), aparte de `.env` para que la app no tenga
   esa llave:

   ```bash
   BACKUP_R2_ENDPOINT=https://ACCOUNT_ID.r2.cloudflarestorage.com
   BACKUP_R2_BUCKET=...
   BACKUP_R2_ACCESS_KEY_ID=...
   BACKUP_R2_SECRET_ACCESS_KEY=...
   ```
3. `scp deploy/backup.sh HOST:DIR/ && ssh HOST 'chmod 755 DIR/backup.sh'`, y copiar también
   `publish.sh` si es anterior a #99. Ninguno se actualiza solo.
4. Copiar `suki-backup.service` (cambiando `DIR` y `USUARIO`) y `suki-backup.timer` a
   `/etc/systemd/system/` (`USUARIO` es el mismo que publica por SSH: necesita Docker y ser dueño
   de `backup.env` y `.lock`), y `systemctl daemon-reload && systemctl enable --now suki-backup.timer`.
5. Probar: `systemctl start suki-backup.service` y ver el objeto en el bucket.

Si la copia diaria falla, la unidad queda en `failed` (`journalctl -u suki-backup`); nadie avisa
por correo. Si R2 falla al publicar, se publica igual.

### Restaurar desde R2

Con el nombre del objeto (se ve en el panel de R2), bajarlo y restaurarlo. Se pierde lo escrito
desde esa copia. `SHA` es la versión que debe quedar corriendo. Antes, parar las tareas
programadas, si las hay, para que no escriban a medias:

```bash
ssh HOST 'DIR/backup.sh bajar ARCHIVO.dump'
ssh HOST 'cd DIR && flock .lock sh -c "docker compose stop app && docker compose exec -T db dropdb -U suki --force suki && docker compose exec -T db createdb -U suki suki && docker compose exec -T db pg_restore -U suki -d suki --exit-on-error < backups/ARCHIVO.dump" && ./publish.sh SHA'
```

En un servidor nuevo, antes: preparar `DIR` (`.env`, `backup.env`, los scripts), publicar una
vez y después restaurar.

`scripts/check-publish.sh` ensaya estos pasos (bajar y restaurar) contra un R2 falso, sin SSH
ni `flock`.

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

El ensayo de publicar, volver atrás, copiar y restaurar es `scripts/check-publish.sh` (corre en cada push).

## Correo, login social, imágenes y push (#100)

Las claves van en `DIR/.env` del servidor, nunca en el repositorio. Para aplicarlas sin publicar:
`ssh HOST 'cd DIR && docker compose up -d'`.

1. **Correo (Resend).** Verificar el dominio `send.sukis.net` (no la raíz) y copiar sus registros en
   Cloudflare. `EMAIL_FROM` debe usar exactamente el dominio que Resend marque como verificado.
   DMARC: un solo TXT en `_dmarc.sukis.net`, que cubre los subdominios; su `rua` debe
   ser un buzón que se lea. Variables: `RESEND_API_KEY`, `EMAIL_FROM=noreply@send.sukis.net`.
2. **Google.** Cliente OAuth web, pantalla de consentimiento publicada, redirect
   `https://sukis.net/api/auth/callback/google`. Variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
3. **Discord.** Redirect `https://sukis.net/api/auth/callback/discord`. Variables:
   `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`.
4. **Imágenes (R2).** Bucket privado, distinto del de las copias y sin regla de borrado, con token
   *Object Read & Write* limitado a él. Variables: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
5. **Push.** `npx web-push generate-vapid-keys`, una sola vez: cambiarlas invalida las suscripciones.
   Variables: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:contacto@sukis.net`.

Probar en `https://sukis.net`: registro y restablecer contraseña (llegan los dos correos); entrar con
Google y con Discord; adjuntar una imagen a un Comentario, publicar de nuevo y ver que sigue;
instalar la app en un teléfono, activar el push de Comentarios y responderle desde otra cuenta.
Las Alertas de Capítulos necesitan las tareas programadas (#101).
