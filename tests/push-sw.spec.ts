import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

/**
 * Handler push del service worker (#33): Chromium con CDP
 * (`ServiceWorker.deliverPushMessage`), como fija v1.md §Decisiones de testing.
 *
 * Dos límites medidos del arnés, no de la app:
 * - El binario headless por defecto NIEGA el permiso de notificaciones aunque
 *   se conceda con grantPermissions; solo el canal `chromium` lo respeta.
 * - `deliverPushMessage.data` llega como TEXTO PLANO: en base64 el handler no
 *   puede parsearlo y no muestra nada. Se envía el JSON tal cual.
 */
test.use({ serviceWorkers: "allow", permissions: ["notifications"], channel: "chromium" });

/**
 * Espera al SW ACTIVO, no solo a `ready`: bajo carga (suite completa) el
 * worker puede seguir instalando cuando `ready` resuelve, y un push entregado
 * a un worker que aún no ejecutó sus listeners se pierde en silencio.
 *
 * Medido: con la espera sola el fallo intermitente seguía (1 de 6 en repetición,
 * 2 de 199 en la suite completa), siempre con permiso «granted», worker
 * «activated» y sin errores reportados. La entrega CDP es best-effort: si el
 * evento se pierde, no hay traza. Por eso el envío se reintenta hasta que la
 * Alerta aparece (`deliverUntilShown`), sin relajar ninguna afirmación.
 */
async function waitForServiceWorker(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
          once: true,
        });
      });
    }
    const worker = reg.active;
    if (worker && worker.state !== "activated") {
      await new Promise<void>((resolve) => {
        worker.addEventListener("statechange", () => {
          if (worker.state === "activated") resolve();
        });
      });
    }
    return reg.scope;
  });
}

/**
 * registrationId del SW activo. `ServiceWorker.enable` no devuelve nada: las
 * registrations llegan por el evento `workerRegistrationUpdated`.
 */
async function registrationId(
  cdp: import("@playwright/test").CDPSession,
  origin: string,
): Promise<string> {
  let found: string | undefined;
  cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => {
    const { registrations } = event as {
      registrations: Array<{ registrationId: string; scopeURL: string; isDeleted: boolean }>;
    };
    const match = registrations.find((r) => r.scopeURL.startsWith(origin) && !r.isDeleted);
    if (match) found = match.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  for (let i = 0; i < 40 && !found; i++) {
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!found) throw new Error("El service worker no apareció en ServiceWorker.enable");
  return found;
}

async function notifications(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return (await reg.getNotifications()).map((n) => ({
      title: n.title,
      body: n.body,
      tag: n.tag,
      data: n.data,
    }));
  });
}

/**
 * Entrega el push y espera a que la Alerta aparezca; si no aparece, reenvía.
 *
 * `deliverPushMessage` es best-effort en Chromium: medido con sondas, una de
 * cada varias entregas no dispara el evento y no deja traza (permiso
 * «granted», worker «activated», cero errores reportados). Reintentar el
 * ENVÍO no relaja la afirmación: lo que se exige sigue siendo la Alerta con
 * su título, cuerpo, tag y URL exactos.
 */
async function deliverUntilShown(
  cdp: import("@playwright/test").CDPSession,
  page: import("@playwright/test").Page,
  origin: string,
  registrationId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const data = JSON.stringify(payload);
  for (let intento = 0; intento < 5; intento++) {
    await cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data });
    try {
      await expect
        .poll(() => notifications(page), { timeout: 2_000 })
        .toContainEqual(expect.objectContaining({ tag: payload.tag, body: payload.body }));
      return;
    } catch {
      // La entrega se perdió sin traza: se reintenta el envío.
    }
  }
  throw new Error(`El push no llegó al service worker tras 5 entregas: ${data}`);
}

test("un push muestra la Alerta con el título de la Serie, su cuerpo y su tag", async ({
  page,
  context,
}) => {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-221", number: 221 },
  });

  await waitForServiceWorker(page);
  const origin = new URL(page.url()).origin;
  const cdp = await context.newCDPSession(page);
  const id = await registrationId(cdp, origin);

  // Payload exacto que envía el poller (alerts.md §Envío del aviso).
  await deliverUntilShown(cdp, page, origin, id, {
    title: "Academia de la Ascensión",
    body: "Capítulo 221",
    url: `/series/${serie.slug}/capitulo/capitulo-221`,
    tag: `series-${serie.id}`,
    icon: "/icon-192.png",
  });

  // Sin el handler push no hay ninguna fila aquí.
  await expect.poll(() => notifications(page)).toEqual([
    {
      title: "Academia de la Ascensión",
      body: "Capítulo 221",
      tag: `series-${serie.id}`,
      data: { url: `/series/${serie.slug}/capitulo/capitulo-221` },
    },
  ]);

  // Tocar la Alerta con una pestaña abierta la navega al Capítulo.
  const [worker] = context.serviceWorkers();
  await clickNotification(worker);
  await page.waitForURL(`**/series/${serie.slug}/capitulo/capitulo-221`, { timeout: 15_000 });
});

/**
 * Dispara `notificationclick` dentro del worker con la notificación viva y
 * espera la promesa que el handler pasa a `waitUntil`. Chromium no expone un
 * comando CDP para este evento (medido: `dispatchNotificationEvent` no existe).
 */
async function clickNotification(worker: import("@playwright/test").Worker) {
  const outcome = await worker.evaluate(async () => {
    const scope = self as unknown as ServiceWorkerGlobalScope;
    const [notification] = await scope.registration.getNotifications();
    if (!notification) return { error: "sin notificación" };
    const event = new ExtendableEvent("notificationclick");
    Object.defineProperty(event, "notification", { value: notification });
    let pending: Promise<unknown> | null = null;
    const original = event.waitUntil.bind(event);
    event.waitUntil = (promise: Promise<unknown>) => {
      pending = promise;
      return original(promise);
    };
    scope.dispatchEvent(event);
    if (!pending) return { error: "el handler no llamó waitUntil" };
    try {
      await pending;
      return { ok: true };
    } catch (error) {
      return { error: (error as Error).message };
    }
  });
  expect(outcome).toEqual({ ok: true });
}

test("tocar la Alerta sin ninguna pestaña abierta abre una nueva con la URL del payload", async ({
  page,
  context,
}) => {
  const serie = await seedSeries();
  await waitForServiceWorker(page);
  const origin = new URL(page.url()).origin;
  const cdp = await context.newCDPSession(page);
  const id = await registrationId(cdp, origin);

  await deliverUntilShown(cdp, page, origin, id, {
    title: serie.title,
    body: "Capítulo 221",
    url: `/series/${serie.slug}`,
    tag: `series-${serie.id}`,
  });

  // La rama `openWindow` solo se alcanza sin clientes que enfocar. Se cierra la
  // pestaña: el SW sigue vivo (registration propia) y `matchAll` queda vacío.
  const [worker] = context.serviceWorkers();
  await page.close();

  // Chromium headless rechaza `clients.openWindow()` con «Not allowed to open a
  // window» cuando el gesto no viene de una Alerta real del SO — el mismo límite
  // medido para `focus()`. El navegador no llega a abrir nada, así que afirmar el
  // rechazo solo probaría el bloqueo del arnés. Lo que sí se puede probar es que
  // el handler LLAMÓ `openWindow` con la URL del payload: se envuelve el método,
  // se registra la llamada y se delega en el original.
  const outcome = await worker.evaluate(async () => {
    const scope = self as unknown as ServiceWorkerGlobalScope;
    const [notification] = await scope.registration.getNotifications();
    if (!notification) return { error: "sin Alerta viva" };
    const opened: string[] = [];
    const originalOpen = scope.clients.openWindow.bind(scope.clients);
    scope.clients.openWindow = async (url: string) => {
      opened.push(url);
      return originalOpen(url);
    };
    const event = new ExtendableEvent("notificationclick");
    Object.defineProperty(event, "notification", { value: notification });
    // Caja, no variable: TS estrecha `pending` a null tras la inicialización y
    // no ve la asignación dentro del callback, así que el guard lo dejaba `never`.
    const captured: { promise?: Promise<unknown> } = {};
    const originalWait = event.waitUntil.bind(event);
    event.waitUntil = (promise: Promise<unknown>) => {
      captured.promise = promise;
      return originalWait(promise);
    };
    scope.dispatchEvent(event);
    if (!captured.promise) return { error: "el handler no llamó waitUntil" };
    // El rechazo del navegador es esperado; lo que se afirma es la llamada.
    await captured.promise.catch(() => {});
    scope.clients.openWindow = originalOpen;
    return { opened };
  });
  expect(outcome).toEqual({
    opened: [new URL(`/series/${serie.slug}`, origin).href],
  });
});

test("una segunda Alerta de la misma Serie reemplaza a la anterior por el tag", async ({
  page,
  context,
}) => {
  const serie = await seedSeries();
  await waitForServiceWorker(page);
  const origin = new URL(page.url()).origin;
  const cdp = await context.newCDPSession(page);
  const id = await registrationId(cdp, origin);

  for (const body of ["Capítulo 221", "Capítulo 222"]) {
    await deliverUntilShown(cdp, page, origin, id, {
      title: serie.title,
      body,
      url: `/series/${serie.slug}`,
      tag: `series-${serie.id}`,
    });
    await expect
      .poll(async () => (await notifications(page)).map((n) => n.body))
      .toEqual([body]);
  }

  // El tag por Serie deja una sola Alerta viva: la nueva reemplazó a la vieja.
  expect(await notifications(page)).toHaveLength(1);
});
