---
title: El registro devuelve 409 explícito y los POST con cookie exigen Origin
author: Richard
date: 2026-11-28
branch: design/theme-uber
cost: { minutes: 1091, tokens: 394286420 }
id: l-1a1921eb
scope: repo
status: active
src: agent
touches:
  - src/lib/auth.ts
  - tests/support/auth.ts
  - tests/support/db.ts
  - src/lib/email.tsx
  - playwright.config.ts
  - package.json
  - ".reticle/flows/manhwa-927de0d9/drive-the-text-cap-tulo-162-2-appears-series-los-gemelos-baek.json"
  - src/components/theme-toggle.tsx
  - src/components/reader.tsx
  - ".reticle/flows/manhwa-927de0d9/cuentas-registro-y-verificacion.json"
---

## Decided
- El ticket #26 pide email duplicado → 409 y username duplicado → 409. Better Auth responde 200 con un Usuario sintético para el email repetido (anti-enumeración) y 400 para el username repetido. Se decidió cumplir el ticket: un hook before comprueba la unicidad del username contra Prisma y lanza CONFLICT, y un hook after detecta que el id devuelto no existe en la base y lanza CONFLICT. Esto revela si un email está registrado; es una decisión explícita del spec, no un descuido.
- El nombre vacío se rellena con la parte local del email en el hook before de /sign-up/email: Better Auth exige name NOT NULL y no lo hace por su cuenta.
- El emisor de email es inyectable por EMAIL_SENDER=fake; guarda los mensajes en memoria del proceso de la app y se leen por GET /api/test/emails. Los tests nunca fabrican tokens: abren el enlace real del email.
- Un flujo guardado cuyo primer paso ancla sobre algo que monta el cliente necesita un paso previo de navegación con expect sobre ese elemento. El presupuesto para resolver un ancla es fijo (1,2 s) y no se estira con el timeoutMs del paso; el manifiesto del lector tarda ~1,8 s en desarrollo, así que el replay leía la Página antes de que existiera y terminaba sin probar nada. Con el paso de espera los siete flujos del lector vuelven a pasar.
- El source de cada paso debe nombrar el componente que renderiza el control, no la página que lo contiene. El gate decide qué archivos están cubiertos leyendo esos source: con el source apuntando a la página, dos componentes modificados quedaban sin flujo y el gate fallaba aunque todos los flujos pasaran.
- Un control cuyo nombre accesible cambia con el estado (el botón de tema dice «Usar tema claro» u «oscuro»; el bloque de volver del lector lleva el título y el contador de Página) se ancla por testid, nunca por role+name: el flujo derivaba según el estado que dejara el flujo anterior.
- El formulario de login no manda callbackURL a signIn.email porque con ese campo Better Auth responde redirect:true y su propio cliente hace window.location.href: una recarga completa del documento. La navegación la hace el router de Next (push + refresh) después de la respuesta; refresh hace falta porque la barra es un server component y sin re-leerla seguiría mostrando «Entrar» con la sesión ya creada.
- Un viaje que termina en una recarga completa queda sin veredicto en Reticle porque el socket muere con el documento: el replay falla con «the page's connection to Reticle was replaced while step 0 was running» (DocumentLostDuringReplay). Con navegación de cliente el mismo flujo pasa, medido: verified:yes en 2,6 s.
- El criterio «cookies HttpOnly, Secure y SameSite=Lax en producción» no se puede observar en una respuesta real del arnés porque Playwright sirve la app sobre http://127.0.0.1:3100 y Better Auth solo pone Secure cuando la URL pública es https. Se afirma el contrato de la configuración con getCookies de better-auth/cookies: con baseURL https y useSecureCookies:true la cookie se llama __Secure-better-auth.session_token y trae secure:true; con http no lleva ni prefijo ni atributo. Ambos casos mantienen httpOnly, sameSite lax y path /.
- src/lib/auth.ts deriva useSecureCookies de BETTER_AUTH_URL.startsWith('https://') porque el default de Better Auth mira isProduction, y el arnés de tests corre un build de producción sobre http: sin el override explícito la cookie llevaría Secure en una URL http y el navegador la descartaría.
- Con `EMAIL_SENDER=fake` no hay entrega real: el emisor guarda cada mensaje en memoria del proceso y «no me llegó el correo» es el comportamiento esperado, no un bug. El enlace se lee por HTTP en la bandeja de pruebas y se abre a mano.
- Para correo real hay que sacar `EMAIL_SENDER` de `fake` y dar `RESEND_API_KEY` **y** `EMAIL_FROM`. El emisor lanza si falta alguna, pero eso no hace visible el fallo al usuario: ver el punto siguiente.
- El envío de email en Better Auth corre como tarea de fondo: `runInBackgroundOrAwait` captura cualquier excepción del emisor, la escribe en el log y devuelve la respuesta igual. Por eso «Olvidé mi contraseña» responde 200 con el mensaje neutro aunque el correo nunca salga, y el token de reset queda creado en la base sin nadie que lo reciba. El 200 no prueba entrega; solo el log del servidor o el panel del proveedor la prueban.

La causa medida de «no me llegó el correo» con el emisor real era configuración incompleta: faltaba `EMAIL_FROM`. Con las tres variables puestas (`EMAIL_SENDER` fuera de `fake`, `RESEND_API_KEY`, `EMAIL_FROM`) el mismo endpoint entregó el correo, confirmado por el proveedor como `delivered`.

Mientras la cuenta del proveedor no tenga dominio verificado, el remitente de pruebas solo entrega a la dirección de la propia cuenta; a cualquier otra responde error de validación. Eso hace fallar el reenvío de verificación de las cuentas de prueba con dominio inventado, y ese fallo sí llega al cliente como 500 porque ese camino no es tarea de fondo.
El viaje de login social no se puede verificar con un flujo guardado, y la causa es la validación de estado de Better Auth, no un defecto del runner ni del flujo. `generateGenericState` crea una fila `auth-state:<state>` en verification **y** firma una cookie de estado en el navegador; `parseGenericState` exige las dos cosas y borra la fila al canjearla (un solo uso, caduca a los 10 min). Un paso `reticle_request` no siembra cookies en el navegador, así que ningún flujo puede fabricar el estado por HTTP y luego navegar al callback: respondería `state_security_mismatch`. Y el click que inicia el viaje reemplaza el documento, que es lo que el replay no puede seguir.

Por eso los dos flujos OAuth se conservan como evidencia del drive en vivo (label oauth) y se reportan como not proved por replay, nunca como passing. La cobertura real del contrato OAuth está en los tests e2e contra el proveedor falso, y el tramo de Ajustes que esos flujos declaran ya lo cubren con pass fresco otros flujos que no cruzan de origen.
Un `success`/`expect` de tipo texto se resuelve contra nodos individuales del DOM, no contra el texto concatenado de la pantalla. Cuando el rediseño envolvió el email en `<strong>`, la frase «Si existe una cuenta con ese email» dejó de existir en ningún nodo entero y el replay reportó fallo aunque la app respondiera correctamente. La corrección no fue debilitar la aserción: se afirmó lo mismo con tres anclas que sí existen (título, email escrito tal cual, botón de reenvío).

Lo mismo aplica a los nombres accesibles: renombrar una etiqueta en la UI («Username» → «Nombre de usuario») rompe el ancla del flujo guardado y el replay para en «anchor not found» sin haber actuado nada. Un fallo así es del flujo, no de la app; hay que actualizar el ancla y volver a graduar.

## Tried and ruled out
- src/proxy.ts con matcher vacío para los redirects optimistas de páginas protegidas: next build falla con «matcher needs to be a static string or array of static strings». No hay ninguna página protegida todavía (Biblioteca es #30), así que el archivo se borró en vez de inventarle una ruta.
- Mover las rutas stub de follow/progress a [id] para casar con <seriesId> del spec: Next rechaza dos nombres dinámicos distintos en el mismo nivel («You cannot use different slug names for the same dynamic path»). Se quedan en [slug], como /chapters/[externalId].
- Subir el timeoutMs del paso para dar tiempo al manifiesto: no sirve, el presupuesto de resolución del ancla es una constante aparte.
- Limpiar la posición guardada del lector entre replays: el problema no era la posición restaurada sino que las Páginas aún no estaban montadas.
- Guardar un flujo nuevo por cada viaje conducido a mano: se descartaron dos por ser subconjuntos de flujos ya commiteados, y uno porque su estado final declarado contradecía lo que su propio paso afirmaba.
- Un proxy con lista de rutas vacía para los redirects de páginas protegidas: el build rechaza una lista vacía y no hay ninguna página protegida todavía.
- Cambiar solo window.location.assign por router.push manteniendo callbackURL en la petición: descartado porque seguía recargando. La recarga la dispara el redirectPlugin del cliente de Better Auth antes de que el router llegue a ejecutarse, así que el cambio no tenía efecto sobre el veredicto.
- Levantar un segundo servidor con BETTER_AUTH_URL https para ver el Set-Cookie real: descartado porque exige TLS local y un puerto más, y el contrato que decide el atributo es una función pura ya exportada; probarla cuesta dos asserts.
Buscar el fallo en el endpoint de reset o en la plantilla: el log del dev server muestra `POST /api/auth/request-password-reset 200`, y la bandeja en memoria contiene los mensajes generados. La petición y el render están bien; solo falta el transporte.

Asumir que la ausencia de email implica que la recuperación está rota: verificar primero qué emisor está seleccionado antes de tocar código de auth.
- Buscar el bug en el endpoint de reset o en la plantilla: el log muestra el POST en 200 y el token creado; el fallo estaba aguas abajo, en el transporte.
- Confiar en el código de estado HTTP para saber si el correo salió: medido, 200 con el envío lanzando excepción.
- Leer un log viejo del dev server: el proceso anterior escribía en una tty y el fichero estaba congelado; hubo que comprobar con `lsof` qué proceso escribe realmente el log antes de creer su silencio.
- Paso `request` a `/api/auth/sign-in/social` con `disableRedirect` para obtener la URL del authorize y luego `navigate` a ella: la URL sí se obtiene (200, mismo origen con el proveedor falso), pero el runner no interpola valores entre pasos y el estado exige la cookie firmada del navegador.
- Sembrar la sesión o el estado con un paso `request`: el sender lee cookies del navegador o de un secreto por cuenta, pero nunca escribe Set-Cookie en el navegador.
- Desactivar `skipStateCookieCheck`: permitiría falsificar el estado; es la protección CSRF del viaje OAuth.
- Leer el fallo de texto como regresión de la app: el handler respondía bien; lo que cambió fue la estructura del DOM bajo el mismo mensaje.
- Dejar el oráculo apuntando a la frase completa «por si vuelve»: seguiría fallando mientras el markup tenga nodos intermedios.

## Watch out
- Todo POST a Better Auth que lleva cookie valida el header Origin (CSRF). El request de Playwright no lo manda: sin él, sign-out responde 403 MISSING_OR_NULL_ORIGIN. Y sin cuerpo JSON responde 415. Los helpers de tests mandan ambos.
- La bandeja del emisor falso vive en el proceso de la app, no en la base: truncar tablas no la vacía. tests/support/db.ts hace DELETE /api/test/emails junto al TRUNCATE o los emails del test anterior se mezclan.
- BETTER_AUTH_SECRET tiene que estar presente al construir, no solo al arrancar: next build recolecta page data y Better Auth lanza «You are using the default secret». Por eso build:test lo exporta.
- Al mover o borrar una ruta, .next/types/validator.ts y .next/dev/types/validator.ts siguen importando la vieja y tsc falla. Hay que borrar esos directorios generados antes de volver a comprobar tipos.

In the code:
- src/lib/auth.ts (hooks before/after de /sign-up/email, useSecureCookies según BETTER_AUTH_URL)
- src/lib/email.tsx + src/app/api/test/emails/route.ts (emisor inyectable y bandeja)
- tests/support/auth.ts (ORIGIN, signOut, verifiedUser), tests/support/db.ts (vaciado de bandeja)
- package.json build:test, playwright.config.ts webServer.env
- Commit 4da0893. Suite completa: 59 passed. Reticle verificó registro → verificación → sesión (verified: yes).
- Un nombre de flujo de más de 64 caracteres se guarda bien pero el gate no lo lee: lo reporta como ilegible y no cuenta su cobertura. Hay que renombrar el archivo y el campo name interno.
- Los flujos de registro usan un email fijo: si ese Usuario ya existe en la base de desarrollo, el replay recibe 409 y deriva. Antes de reproducir hay que borrar esos Usuarios, las filas de rate limit y vaciar la bandeja del emisor falso.
- El gate solo cuenta un flujo como cubierto si tiene un artefacto de replay en verde posterior a la última edición de los archivos que toca: editar el flujo invalida su propia cobertura hasta volver a reproducirlo.

- Paso de espera: {"tool":"reticle_navigate","navigate":<startPath>,"expect":{"kind":"element","query":{"by":"testid","value":"pagina-0"}},"timeoutMs":30000} insertado como steps[0] en los siete flujos del lector.
- src/components/theme-toggle.tsx: data-testid=theme-toggle en ambas ramas (montado y no montado).
- src/components/reader.tsx: data-testid=lector-volver-serie en el bloque superior.
- Presupuesto de ancla: ANCHOR_SETTLE_BUDGET_MS = 8 * 150 ms en language/flows/flow-anchor.js del server de Reticle.
- Regla de cobertura por source: unflowedFiles() en language/flows/change/affected.js; patrón de nombre: FLOW_NAME_PATTERN (<=64 por segmento) en @reticlehq/core/dist/artifacts/flow-constants.js.
- Estado final: gate pass:true, coverage 22/31; suite e2e 60 passed.
- El flujo guardado de login necesita un Usuario verificado que ya exista en la base de desarrollo, porque el login de un email inexistente responde 401 y el paso nunca llega al Catálogo. Crearlo por HTTP (sign-up + abrir el enlace del emisor falso) antes de reproducir.
- Los flujos de registro necesitan lo contrario: que esos Usuarios NO existan, porque el 409 de email duplicado hace derivar el paso. Borrarlos junto a las filas de rate limit antes de cada replay.

- src/components/auth-form.tsx: signIn.email({ email, password }) sin callbackURL; router.push(callbackURL) + router.refresh() tras el éxito.
- node_modules/better-auth/dist/client/fetch-plugins.mjs: redirectPlugin hace window.location.href cuando data.url && data.redirect.
- .reticle/flows/manhwa-927de0d9/cuentas-login-verificado.json: startPath /entrar, expect allOf(route /, text @reticle_login); replay verified:yes.
- Commit 758f5ea. Suite e2e 60 passed; gate pass:true coverage 23/32.
- getCookies está exportado en runtime desde better-auth/cookies (verificado: typeof function), no solo en tipos: se puede llamar desde un test sin levantar la app.
- El maxAge que devuelve getCookies sin opciones de sesión es 604800 (7 días, el default de la librería), no los 30 días configurados: ese número no prueba la duración de sesión, solo la forma de la cookie.

- tests/auth-cookies.spec.ts: dos tests sobre getCookies({baseURL, advanced:{useSecureCookies}}).
- src/lib/auth.ts: advanced.useSecureCookies = process.env.BETTER_AUTH_URL?.startsWith('https://') ?? false.
- Commit 1854382. Suite e2e completa: 62 passed. Gate Reticle: pass:true, coverage 23/32.
La bandeja vive en la memoria del proceso, no en Postgres: reiniciar el dev server la vacía, y limpiar la base entre tests no la limpia (por eso el fixture también hace DELETE).

Sin `EMAIL_SENDER=fake` la ruta de bandeja responde 404 a propósito: un 404 ahí significa «emisor real», no «ruta perdida».

- Selector del emisor: `src/lib/email.tsx` — `getEmailSender()` devuelve el fake solo si `process.env.EMAIL_SENDER === "fake"`; el real exige `RESEND_API_KEY` y `EMAIL_FROM` o lanza.
- Bandeja de pruebas: `src/app/api/test/emails/route.ts` — GET devuelve `{ emails }`, DELETE la vacía, ambos 404 sin el fake.
- Leer el último enlace en desarrollo: `curl -s http://localhost:3001/api/test/emails | jq '.emails[-1].html'` (el puerto sale de `BETTER_AUTH_URL` en `.env`).
- Diagnóstico rápido: `grep -E '^EMAIL_SENDER=' .env` y `grep -cE '^(RESEND_API_KEY|EMAIL_FROM)=' .env`.
- Un 200 en `/api/auth/request-password-reset` significa «petición aceptada», nunca «correo enviado». Para afirmar entrega hay que mirar el log del proceso que sirve la app o el historial del proveedor.
- Cada intento fallido deja un token de reset vigente en la tabla de verificación: los intentos de diagnóstico acumulan tokens huérfanos.
- El selector del emisor solo mira `EMAIL_SENDER === "fake"`; cualquier otro valor (incluido `resend`) activa el emisor real y exige sus dos credenciales.
- Cambiar `.env` recarga las variables en caliente en `next dev`, pero conviene confirmar la línea `Reload env` en el log antes de atribuir un resultado al cambio.

- `node_modules/better-auth/dist/context/create-context.mjs` — `runInBackgroundOrAwait` hace `logger.error("Failed to run background task:", e)` y no relanza; el handler por defecto es `p.catch(() => {})`.
- `node_modules/better-auth/dist/api/routes/password.mjs` — crea el token de verificación antes de llamar al emisor, así que el token existe aunque el envío falle.
- Diagnóstico: `grep -nE 'Failed to run background task|Resend:' <log del dev server>` y `lsof -p <pid> | grep '\.log'` para saber qué log está vivo.
- Configuración mínima del emisor real: `EMAIL_SENDER` sin `fake`, `RESEND_API_KEY`, `EMAIL_FROM`. Sin dominio verificado, `EMAIL_FROM` debe usar el remitente de pruebas del proveedor y el destinatario tiene que ser la cuenta dueña de la clave.
- El gate no filtra por label ni admite marcar un flujo como no-reproducible: los dos flujos OAuth salen `uncovered` en cualquier diff que toque sus sources. Acotar el gate a los archivos del cambio es la salida honesta; borrarlos sería eliminar cobertura.
- Un `unverifiable` repetido sobre estos dos flujos no se arregla editando el flujo. Sus anclas sí hay que mantenerlas al día cuando cambia la UI (el rediseño renombró «Username» a «Nombre de usuario»).

- `node_modules/better-auth/dist/state.mjs` — `generateGenericState` (firma cookie + crea verification) y `parseGenericState` (exige cookie, `deleteVerificationByIdentifier`, comprueba `expiresAt`).
- `.reticle/flows/manhwa-927de0d9/drive-un-visitante-entra-con-google-desde-entrar-y-que.json` y `drive-a-visitor-signs-in-with-discord-from-the-login-s.json`: labels [oauth], primer paso click «Continuar con …».
- Sustitutos con pass fresco: `cuentas-login-verificado` (entrar/page.tsx), `drive-en-el-lector-tocar-el-t-tulo-de-la-serie-en-la-b` (site-header.tsx), `ajustes-borrar-pide-confirmacion-en-dialogo` y `cuenta-borrar-con-contrasena` (account-settings.tsx).
- Gate acotado: `npx @reticlehq/server gate <archivos del cambio>` → pass:true; `gate --since c06ef1e` deja los dos OAuth en uncovered.
- Antes de tocar código por un `drift` de texto o de ancla, comparar el `expect` del flujo con el markup actual: si la UI cambió de forma o de etiqueta, el arreglo va en el flujo.
- Tras corregir un flujo hay que reproducirlo otra vez: el gate solo cuenta un pass posterior al mtime del flujo y de sus sources.

- `.reticle/flows/manhwa-927de0d9/cuenta-recuperar-respuesta-neutra.json`: `success` pasó de un `text` con la frase entera a `allOf` (text título + text email + element botón «Reenviar enlace»).
- `.reticle/flows/manhwa-927de0d9/cuentas-registro-y-verificacion.json`: ancla del sub-paso 1 renombrada a «Nombre de usuario».
- El texto partido vive en `src/components/recover-form.tsx` (el `<strong>` alrededor del email dentro de `EmailSent`).
