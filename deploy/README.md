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
programadas y las pasadas en curso, para que no escriban a medias:
`systemctl stop suki-alerts.timer suki-catalog.timer suki-alerts suki-catalog`, y comprobar que
`docker ps --filter label=com.docker.compose.oneoff=True --filter label=com.docker.compose.project=suki`
no liste nada. Al terminar, `systemctl start suki-alerts.timer suki-catalog.timer`.

```bash
ssh HOST 'DIR/backup.sh bajar ARCHIVO.dump'
ssh HOST 'cd DIR && flock .lock sh -c "docker compose stop app && docker compose exec -T db dropdb -U suki --force suki && docker compose exec -T db createdb -U suki suki && docker compose exec -T db pg_restore -U suki -d suki --exit-on-error < backups/ARCHIVO.dump" && ./publish.sh SHA'
```

En un servidor nuevo, antes: preparar `DIR` (`.env`, `backup.env`, los scripts), publicar una
vez y después restaurar.

`scripts/check-publish.sh` ensaya estos pasos (bajar y restaurar) contra un R2 falso, sin SSH
ni `flock`.

## Tareas programadas (#101)

Las Alertas corren cada 5 minutos y el Catálogo a diario (05:00 UTC), con la versión publicada.

1. Copiar `suki-alerts.service` y `suki-catalog.service` (cambiando `DIR` y `USUARIO`, el mismo
   de las copias) y sus dos `.timer` a `/etc/systemd/system/`, y `systemctl daemon-reload`.
2. Primera carga del Catálogo, a mano: `systemctl start --no-block suki-catalog` y seguirla con
   `journalctl -fu suki-catalog`. Terminó bien si aparece `"event":"done"`, que dice cuántas
   Series fallaron (`failed`). Revisar que la Fuente no bloqueó:
   `journalctl -u suki-catalog | grep -E 'BLOCKED|fatal|lock-busy'` no debe devolver nada
   (`lock-busy` es que ya había otra carga y esta no hizo nada). La carga solo consulta la API:
   abrir además en el sitio varias portadas y Capítulos para ver que las imágenes cargan.
   Si se corta, relanzar: sigue donde iba.
3. `systemctl enable --now suki-alerts.timer suki-catalog.timer`.

Si una pasada falla, la unidad queda en `failed` (`systemctl --failed`); nadie avisa por correo.
Las Alertas terminan bien aunque fallen Series: mirar `failed` y `BLOCKED` en
`journalctl -u suki-alerts`.

## Aviso de caídas y Moderador (#101)

1. En un servicio externo de vigilancia (por ejemplo, el plan gratuito de UptimeRobot): un
   monitor HTTPS a `https://sukis.net/api/health` con aviso al correo del operador.
2. Con la cuenta del operador ya registrada en el sitio:

   ```bash
   ssh HOST 'cd DIR && docker compose exec -T db psql -U suki -d suki -c "UPDATE users SET role = \$\$MODERATOR\$\$ WHERE email = \$\$CORREO\$\$"'
   ```

   Debe responder `UPDATE 1`; con `UPDATE 0`, revisar el correo (en minúsculas).

## Analíticas: Umami (#118)

Umami corre junto a Suki, con su base `umami` en el mismo PostgreSQL. `publish.sh` lo arranca
después de Suki; si falla, Suki queda publicado y sale un `AVISO`.

1. En `DIR/.env`: `UMAMI_DB_PASSWORD` y `UMAMI_APP_SECRET`, cada uno con `openssl rand -hex 32`
   (la de la base en hex porque va dentro de una URL). `UMAMI_PORT` solo si el 3001 está ocupado.
2. Copiar `publish.sh` de nuevo (no se actualiza solo) y publicar. Con el script anterior Suki se
   publica igual, pero Umami no arranca.
3. Antes de abrirlo a internet, cambiar la contraseña inicial (`admin` / `umami`): con
   `ssh -L 3001:127.0.0.1:3001 HOST` (el segundo 3001 es `UMAMI_PORT`), entrar en `http://localhost:3001` y cambiarla en el perfil.
4. DNS: registro de `stats.sukis.net` hacia el servidor, como el de `sukis.net`.
5. Añadir el bloque `stats.sukis.net` de `sukis.caddy` al Caddy (`caddy validate` y recargar).

Suki no envía nada hasta que `DIR/.env` tenga `UMAMI_SCRIPT_URL` y `UMAMI_WEBSITE_ID`: no
ponerlos antes del borrado a 12 meses (#119). Encender es el #121.

La base `umami` aún no entra en las copias (#119).

El `AVISO` solo sale si Umami no llega a arrancar: si arranca y luego se cae, se ve en
`docker compose --profile stats ps`. Al volver a una versión anterior a #118, su contenedor sigue
corriendo fuera del compose; se para con `docker stop suki-umami-1`.

Comprobar: `docker compose --profile stats ps`; registros con `docker compose logs umami umami-db`.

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

Antes de restaurar: parar las tareas programadas, como arriba.
El SHA del nombre de la copia es el de la versión que se estaba publicando al hacerla, no el de
la versión a la que se vuelve. Una migración que falló a medias bloquea las siguientes: hay que
restaurar la copia o resolverla con `prisma migrate resolve`.

El ensayo de publicar, volver atrás, copiar y restaurar, y de la orden de las tareas programadas, es `scripts/check-publish.sh` (corre en cada push).

## Correo, login social, imágenes y push (#100)

Las claves van en `DIR/.env` del servidor, nunca en el repositorio. Para aplicarlas sin publicar:
`ssh HOST 'cd DIR && docker compose up -d'`.

1. **Correo (Resend).** Verificar el dominio `sukis.net` en Resend y copiar sus registros en
   Cloudflare, sin tocar los MX de la raíz (reciben `contacto@`). DMARC: un solo TXT en
   `_dmarc.sukis.net`; su `rua` debe ser un buzón que se lea. Variables: `RESEND_API_KEY`,
   `EMAIL_FROM=noreply@sukis.net`.
2. **Google.** Cliente OAuth web, pantalla de consentimiento publicada, redirect
   `https://sukis.net/api/auth/callback/google`. Variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
3. **Discord.** Redirect `https://sukis.net/api/auth/callback/discord`. Variables:
   `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`.
4. **Imágenes (R2).** Bucket privado, distinto del de las copias y sin regla de borrado, con token
   *Object Read & Write* limitado a él. Variables: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
5. **Push.** `npx web-push generate-vapid-keys`, una sola vez: cambiarlas invalida las suscripciones.
   Variables: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:contacto@sukis.net`.

Probar en `https://sukis.net`: registro y restablecer contraseña (llegan los dos correos); leer un
Capítulo entero; publicar un Comentario; entrar con
Google y con Discord; adjuntar una imagen a un Comentario, publicar de nuevo y ver que sigue;
instalar la app en un teléfono, activar el push de Comentarios y responderle desde otra cuenta.
Las Alertas de Capítulos necesitan las tareas programadas (#101).
