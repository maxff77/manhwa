import { prisma } from "../../src/lib/db";
import { FakeSourceAdapter, type FakeFixtures } from "../../src/sources/fake";
import { ensureSource } from "../../src/ingest/catalog";
import { SourceError } from "../../src/sources/types";
import { pollAlerts, type AlertDeps, type PushSender } from "../../src/ingest/alerts";
import { expect, test } from "../support/db";

/**
 * Job de alertas (#33): adapter falso y emisor de push falso contra Postgres
 * real (v1.md §Decisiones de testing). El emisor registra cada envío para
 * afirmar agrupación y payload sin llamar a un servicio real.
 */
function fixtures(
  chapters: Array<{ externalId: string; number: number | null }>,
  // El adapter falso entrega los más recientes primero: invierte el array.
  newestFirst = false,
): FakeFixtures {
  const list = newestFirst ? [...chapters].reverse() : chapters;
  return {
    search: {},
    series: {},
    chapters: {
      academia: list.map((c) => ({
        ...c,
        publishedAt: new Date("2026-12-01T00:00:00.000Z"),
        url: `/series/academia/capitulo/${c.externalId}`,
      })),
    },
    pages: {},
  };
}

interface Sent {
  subscription: { endpoint: string };
  payload: { title: string; body: string; url: string; tag: string };
}

function fakePush(): { send: PushSender; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    send: async (subscription, payload) => {
      sent.push({ subscription: { endpoint: subscription.endpoint }, payload });
    },
  };
}

/** Serie seguida con alertas por una Usuaria con una suscripción push. */
async function serieSeguida(opts: { followedAt?: Date; alerts?: boolean } = {}) {
  const sourceRow = await ensureSource(prisma, "fake");
  const serie = await prisma.series.create({
    data: {
      slug: "academia-de-la-ascension",
      title: "Academia de la Ascensión",
      titleNormalized: "academia de la ascension",
      status: "ONGOING",
    },
  });
  const link = await prisma.seriesSource.create({
    data: {
      seriesId: serie.id,
      sourceId: sourceRow.id,
      externalId: "academia",
      nextCheckAt: new Date(Date.now() - 60_000),
    },
  });
  const user = await prisma.user.create({
    data: { id: "usuaria-alertas", name: "Ana", email: "ana@example.com" },
  });
  await prisma.follow.create({
    data: {
      userId: user.id,
      seriesId: serie.id,
      alerts: opts.alerts ?? true,
      ...(opts.followedAt ? { createdAt: opts.followedAt } : {}),
    },
  });
  await prisma.pushSubscription.create({
    data: {
      userId: user.id,
      endpoint: "https://push.example/ana",
      p256dh: "clave-publica",
      auth: "secreto",
    },
  });
  return { sourceRow, serie, link, user };
}

function deps(f: FakeFixtures, push: PushSender): { value: AlertDeps; events: Array<Record<string, unknown>> } {
  const events: Array<Record<string, unknown>> = [];
  return {
    events,
    value: {
      db: prisma,
      source: new FakeSourceAdapter(f),
      push,
      log: (event) => events.push(event),
    },
  };
}

test("un Capítulo nuevo se inserta y dispara un push con el título de la Serie y la URL del lector", async () => {
  const { serie } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  const result = await pollAlerts(value);

  expect(result.checked).toBe(1);
  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(1);
  expect(sent).toHaveLength(1);
  expect(sent[0].payload).toEqual({
    title: "Academia de la Ascensión",
    body: "Capítulo 221",
    url: "/series/academia-de-la-ascension/capitulo/capitulo-221",
    tag: `series-${serie.id}`,
  });
});

test("varios Capítulos nuevos dan un solo push por Serie con rango si son consecutivos", async () => {
  const { serie } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const { sent, send } = fakePush();
  const { value } = deps(
    fixtures([
      { externalId: "capitulo-3", number: 3 },
      { externalId: "capitulo-2", number: 2 },
      { externalId: "capitulo-1", number: 1 },
    ]),
    send,
  );

  await pollAlerts(value);

  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(3);
  expect(sent).toHaveLength(1);
  expect(sent[0].payload.body).toBe("3 capítulos nuevos (1–3)");
  expect(sent[0].payload.url).toBe(`/series/${serie.slug}`);
});

test("números no consecutivos dan «N capítulos nuevos» sin rango", async () => {
  await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const { sent, send } = fakePush();
  const { value } = deps(
    fixtures([
      { externalId: "capitulo-9", number: 9 },
      { externalId: "capitulo-4", number: 4 },
    ]),
    send,
  );

  await pollAlerts(value);

  expect(sent).toHaveLength(1);
  expect(sent[0].payload.body).toBe("2 capítulos nuevos");
});

test("una segunda pasada sin novedades no duplica Capítulos ni vuelve a avisar", async () => {
  const { serie } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const f = fixtures([{ externalId: "capitulo-221", number: 221 }]);
  const primera = fakePush();
  await pollAlerts(deps(f, primera.send).value);
  // Vence a mano para forzar la segunda pasada.
  await prisma.seriesSource.updateMany({ data: { nextCheckAt: new Date(Date.now() - 1000) } });
  const segunda = fakePush();
  await pollAlerts(deps(f, segunda.send).value);

  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(1);
  expect(segunda.sent).toHaveLength(0);
});

test("un Capítulo ya conocido corta el recorrido y no genera alerta", async () => {
  const { serie, sourceRow } = await serieSeguida({
    followedAt: new Date("2026-11-01T00:00:00.000Z"),
  });
  await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: sourceRow.id, externalId: "capitulo-2", number: 2 },
  });
  const { sent, send } = fakePush();
  const { value } = deps(
    // El adapter falso entrega los más recientes primero: invierte el array.
    fixtures([
      { externalId: "capitulo-1", number: 1 },
      { externalId: "capitulo-2", number: 2 },
      { externalId: "capitulo-3", number: 3 },
    ]),
    send,
  );

  await pollAlerts(value);

  // Solo el 3 es nuevo; el 1 queda detrás del conocido y no se inserta.
  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(2);
  expect(sent).toHaveLength(1);
  expect(sent[0].payload.body).toBe("Capítulo 3");
});

test("un Capítulo con number null se omite con log y se reintenta en la siguiente pasada", async () => {
  const { serie } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const { sent, send } = fakePush();
  const { value, events } = deps(fixtures([{ externalId: "sin-numero", number: null }]), send);

  await pollAlerts(value);

  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(0);
  expect(sent).toHaveLength(0);
  expect(events).toContainEqual(
    expect.objectContaining({ event: "chapter-skipped", reason: "number-null", externalId: "sin-numero" }),
  );
});

test("el Capítulo descubierto en la pasada posterior al Seguimiento sí avisa", async () => {
  // El Seguimiento es anterior a esta pasada: el Capítulo se inserta ahora,
  // así que `Follow.createdAt < Chapter.createdAt` se cumple y hay Alerta.
  await serieSeguida({ followedAt: new Date(Date.now() - 60_000) });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  await pollAlerts(value);

  expect(sent).toHaveLength(1);
  expect(sent[0].payload.body).toBe("Capítulo 221");
});

test("un Capítulo descubierto antes de seguir no genera alerta", async () => {
  const { serie, sourceRow } = await serieSeguida();
  await prisma.chapter.create({
    data: {
      seriesId: serie.id,
      sourceId: sourceRow.id,
      externalId: "capitulo-1",
      number: 1,
      createdAt: new Date("2026-10-01T00:00:00.000Z"),
    },
  });
  // El Seguimiento es posterior al Capítulo ya persistido.
  await prisma.follow.updateMany({ data: { createdAt: new Date("2026-11-01T00:00:00.000Z") } });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-1", number: 1 }]), send);

  await pollAlerts(value);

  expect(sent).toHaveLength(0);
});

test("una Serie sin Seguimientos con alertas no se sondea", async () => {
  const { link } = await serieSeguida({ alerts: false });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  const result = await pollAlerts(value);

  expect(result.checked).toBe(0);
  expect(sent).toHaveLength(0);
  const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
  expect(after.lastCheckedAt).toBeNull();
});

test("un Seguimiento con alertas apagadas no recibe el aviso aunque otro sí lo tenga", async () => {
  const { serie, user } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  // Bea sigue la misma Serie con las alertas APAGADAS: la Serie se sondea por
  // Ana, pero Bea no debe recibir nada (alerts.md §Alcance).
  const otra = await prisma.user.create({
    data: { id: "otra-lectora", name: "Bea", email: "bea@example.com" },
  });
  await prisma.follow.create({
    data: {
      userId: otra.id,
      seriesId: serie.id,
      alerts: false,
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
    },
  });
  await prisma.pushSubscription.create({
    data: { userId: otra.id, endpoint: "https://push.example/bea", p256dh: "k", auth: "a" },
  });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  await pollAlerts(value);

  expect(sent.map((s) => s.subscription.endpoint)).toEqual(["https://push.example/ana"]);
  expect(user.id).not.toBe(otra.id);
});

test("un Capítulo cuyo número ya ocupa otro segmento no se inserta ni genera alerta", async () => {
  const { serie, sourceRow } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  // El 221 ya existe con OTRO externalId: @@unique([seriesId, sourceId, number])
  // hace que createMany lo descarte en silencio. No es novedad y no se avisa.
  await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: sourceRow.id, externalId: "capitulo-viejo", number: 221 },
  });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  await pollAlerts(value);

  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(1);
  expect(sent).toHaveLength(0);
});

test("la cadencia de una Serie en emisión depende de la frescura del último Capítulo", async () => {
  const cases: Array<{ dias: number; minMs: number; maxMs: number }> = [
    // ≤ 7 días: 15 min. 8–30 días: 6 h. > 30 días: 24 h. Con jitter ±20 %.
    { dias: 2, minMs: 0.8 * 15 * 60_000, maxMs: 1.2 * 15 * 60_000 },
    { dias: 15, minMs: 0.8 * 6 * 60 * 60_000, maxMs: 1.2 * 6 * 60 * 60_000 },
    { dias: 60, minMs: 0.8 * 24 * 60 * 60_000, maxMs: 1.2 * 24 * 60 * 60_000 },
  ];
  for (const caso of cases) {
    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE "chapters", "follows", "push_subscriptions", "series_sources", "series", "users", "sources" RESTART IDENTITY CASCADE`,
    );
    const { serie, sourceRow, link } = await serieSeguida({
      followedAt: new Date("2026-11-01T00:00:00.000Z"),
    });
    await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: sourceRow.id,
        externalId: "capitulo-1",
        number: 1,
        publishedAt: new Date(Date.now() - caso.dias * 24 * 60 * 60_000),
      },
    });
    const { send } = fakePush();
    // Adapter vacío: sin novedades, la cadencia sale del último Capítulo conocido.
    await pollAlerts(deps(fixtures([]), send).value);
    const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
    const delta = after.nextCheckAt!.getTime() - Date.now();
    expect(delta, `último Capítulo hace ${caso.dias} días`).toBeGreaterThan(caso.minMs - 60_000);
    expect(delta, `último Capítulo hace ${caso.dias} días`).toBeLessThan(caso.maxMs + 60_000);
  }
});

test("una Serie retirada del Catálogo no se sondea", async () => {
  const { serie } = await serieSeguida();
  await prisma.series.update({ where: { id: serie.id }, data: { deletedAt: new Date() } });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  expect((await pollAlerts(value)).checked).toBe(0);
  expect(sent).toHaveLength(0);
});

test("un fallo de la Fuente incrementa consecutiveFailures y aplica backoff", async () => {
  const { link } = await serieSeguida();
  const { sent, send } = fakePush();
  // Adapter vacío: listRecentChapters devuelve [] sin lanzar, así que el
  // fallo se inyecta con un adapter que lanza SourceError.
  const { value, events } = deps(fixtures([]), send);
  value.source = {
    ...value.source,
    slug: "fake",
    listRecentChapters: async () => {
      throw new SourceError("BLOCKED", "anti-bot");
    },
  } as typeof value.source;

  const result = await pollAlerts(value);

  expect(result.failed).toBe(1);
  expect(sent).toHaveLength(0);
  const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
  expect(after.consecutiveFailures).toBe(1);
  // 1 h × 2^0 = 1 h para el primer fallo.
  expect(after.nextCheckAt!.getTime() - Date.now()).toBeGreaterThan(55 * 60_000);
  expect(after.nextCheckAt!.getTime() - Date.now()).toBeLessThan(65 * 60_000);
  expect(events.some((e) => e.event === "alerts-failed")).toBe(true);
});

test("el backoff crece con los fallos y se topa en 24 h", async () => {
  const { link } = await serieSeguida();
  await prisma.seriesSource.update({
    where: { id: link.id },
    data: { consecutiveFailures: 9 },
  });
  const { send } = fakePush();
  const { value, events } = deps(fixtures([]), send);
  value.source = {
    ...value.source,
    slug: "fake",
    listRecentChapters: async () => {
      throw new SourceError("UPSTREAM", "caído");
    },
  } as typeof value.source;

  await pollAlerts(value);

  const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
  expect(after.consecutiveFailures).toBe(10);
  // 1 h × 2^9 = 512 h → tope de 24 h.
  expect(after.nextCheckAt!.getTime() - Date.now()).toBeLessThan(24 * 60 * 60_000 + 60_000);
  expect(after.nextCheckAt!.getTime() - Date.now()).toBeGreaterThan(23 * 60 * 60_000);
  // A partir de 10 fallos consecutivos el log es visible como error.
  expect(events.some((e) => e.event === "alerts-source-degraded")).toBe(true);
});

test("un éxito resetea consecutiveFailures y agenda según el estado de la Serie", async () => {
  const { serie, link } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  await prisma.seriesSource.update({ where: { id: link.id }, data: { consecutiveFailures: 4 } });
  await prisma.series.update({ where: { id: serie.id }, data: { status: "COMPLETED" } });
  const { send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  await pollAlerts(value);

  const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
  expect(after.consecutiveFailures).toBe(0);
  expect(after.lastCheckedAt).not.toBeNull();
  // COMPLETED: red de seguridad semanal, con jitter de ±20 % (5,6–8,4 días).
  const delta = after.nextCheckAt!.getTime() - Date.now();
  expect(delta).toBeGreaterThan(0.8 * 7 * 24 * 60 * 60_000 - 60_000);
  expect(delta).toBeLessThan(1.2 * 7 * 24 * 60 * 60_000 + 60_000);
});

test("una suscripción que responde 410 se borra; otro error la conserva", async () => {
  const { user } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  await prisma.pushSubscription.create({
    data: {
      userId: user.id,
      endpoint: "https://push.example/ana-viejo",
      p256dh: "clave-publica",
      auth: "secreto",
    },
  });
  const { value, events } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), async (sub) => {
    if (sub.endpoint.endsWith("viejo")) {
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    }
    throw Object.assign(new Error("boom"), { statusCode: 500 });
  });

  await pollAlerts(value);

  const restantes = await prisma.pushSubscription.findMany({ where: { userId: user.id } });
  expect(restantes.map((r) => r.endpoint)).toEqual(["https://push.example/ana"]);
  expect(events.filter((e) => e.event === "push-failed")).toHaveLength(1);
});

test("un envío fallido no impide el resto ni pierde el Capítulo detectado", async () => {
  const { serie, user } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  await prisma.pushSubscription.create({
    data: {
      userId: user.id,
      endpoint: "https://push.example/ana-tablet",
      p256dh: "clave-publica",
      auth: "secreto",
    },
  });
  const enviados: string[] = [];
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), async (sub) => {
    if (sub.endpoint.endsWith("tablet")) throw new Error("sin red");
    enviados.push(sub.endpoint);
  });

  const result = await pollAlerts(value);

  expect(result.checked).toBe(1);
  expect(enviados).toEqual(["https://push.example/ana"]);
  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(1);
});

test("cada Usuaria con Seguimiento previo recibe el push en todas sus suscripciones", async () => {
  const { serie, user } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const otra = await prisma.user.create({
    data: { id: "otra-lectora", name: "Bea", email: "bea@example.com" },
  });
  await prisma.follow.create({
    data: { userId: otra.id, seriesId: serie.id, createdAt: new Date("2026-11-02T00:00:00.000Z") },
  });
  await prisma.pushSubscription.createMany({
    data: [
      { userId: user.id, endpoint: "https://push.example/ana-tablet", p256dh: "k", auth: "a" },
      { userId: otra.id, endpoint: "https://push.example/bea", p256dh: "k", auth: "a" },
    ],
  });
  const { sent, send } = fakePush();
  const { value } = deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), send);

  await pollAlerts(value);

  expect(sent.map((s) => s.subscription.endpoint).sort()).toEqual([
    "https://push.example/ana",
    "https://push.example/ana-tablet",
    "https://push.example/bea",
  ]);
});

test("quien siguió entre dos Capítulos nuevos recibe solo el suyo, no el conjunto mayor", async () => {
  const { serie } = await serieSeguida({
    followedAt: new Date("2026-11-01T00:00:00.000Z"),
  });
  const otra = await prisma.user.create({
    data: { id: "otra-lectora", name: "Bea", email: "bea@example.com" },
  });
  await prisma.pushSubscription.create({
    data: { userId: otra.id, endpoint: "https://push.example/bea", p256dh: "k", auth: "a" },
  });

  // Primera pasada: solo el 221 existe. Ana lo recibe; Bea aún no sigue.
  const primera = fakePush();
  await pollAlerts(deps(fixtures([{ externalId: "capitulo-221", number: 221 }]), primera.send).value);
  expect(primera.sent.map((s) => s.subscription.endpoint)).toEqual(["https://push.example/ana"]);

  // Bea empieza a seguir AHORA: el 221 ya está en la base, así que para ella
  // no es novedad (alerts.md §Línea base del Seguimiento).
  await prisma.follow.create({ data: { userId: otra.id, seriesId: serie.id } });
  await prisma.seriesSource.updateMany({ data: { nextCheckAt: new Date(Date.now() - 1000) } });

  // Segunda pasada: llega el 222. `fixtures` toma los Capítulos en orden
  // ascendente y el adapter falso los entrega del más reciente al más viejo;
  // pasarlo ya invertido hacía que el 221 (conocido) cortara el recorrido
  // antes de ver el 222.
  const segunda = fakePush();
  const { value } = deps(
    fixtures([
      { externalId: "capitulo-221", number: 221 },
      { externalId: "capitulo-222", number: 222 },
    ]),
    segunda.send,
  );
  await pollAlerts(value);

  // Solo el 222 es nuevo en esta pasada: ambas reciben «Capítulo 222», cada
  // una con la URL de su lector. Nadie recibe un rango con el 221.
  expect(segunda.sent).toHaveLength(2);
  for (const envio of segunda.sent) {
    expect(envio.payload.body).toBe("Capítulo 222");
    expect(envio.payload.url).toBe(`/series/${serie.slug}/capitulo/capitulo-222`);
  }
  expect(segunda.sent.map((s) => s.subscription.endpoint).sort()).toEqual([
    "https://push.example/ana",
    "https://push.example/bea",
  ]);
});

test("quien empieza a seguir durante una pasada no recibe los Capítulos ya insertados", async () => {
  const { serie } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const otra = await prisma.user.create({
    data: { id: "otra-lectora", name: "Bea", email: "bea@example.com" },
  });
  // Medido: el job lee los Seguimientos UNA vez al seleccionar las Series
  // vencidas (`include.series.follows`) y agrupa sobre esa foto. Un Seguimiento
  // creado a mitad de la pasada —aquí, desde el emisor falso— no entra en ella:
  // lo ve la siguiente. Lo que sí se prueba es que Bea no recibe los Capítulos
  // que se insertaron antes de seguir (alerts.md §Línea base).
  let beaYaSigue = false;
  const { sent } = fakePush();
  const send: PushSender = async (subscription, payload) => {
    sent.push({ subscription: { endpoint: subscription.endpoint }, payload });
    if (!beaYaSigue) {
      beaYaSigue = true;
      await prisma.follow.create({ data: { userId: otra.id, seriesId: serie.id } });
      await prisma.pushSubscription.create({
        data: { userId: otra.id, endpoint: "https://push.example/bea", p256dh: "k", auth: "a" },
      });
    }
  };
  const { value } = deps(
    fixtures([
      { externalId: "capitulo-221", number: 221 },
      { externalId: "capitulo-222", number: 222 },
    ]),
    send,
  );
  await pollAlerts(value);

  expect(sent.map((s) => s.subscription.endpoint)).toEqual(["https://push.example/ana"]);
  expect(sent[0].payload.body).toBe("2 capítulos nuevos (221–222)");
  expect(sent[0].payload.tag).toBe(`series-${serie.id}`);
});

test("la cadencia lleva jitter de ±20 %: dos Series iguales no se agendan al mismo instante", async () => {
  const sourceRow = await ensureSource(prisma, "fake");
  const user = await prisma.user.create({
    data: { id: "lectora-jitter", name: "Ana", email: "ana@example.com" },
  });
  for (let i = 0; i < 12; i++) {
    const serie = await prisma.series.create({
      data: {
        slug: `jitter-${i}`,
        title: `Jitter ${i}`,
        titleNormalized: `jitter ${i}`,
        status: "HIATUS",
      },
    });
    await prisma.seriesSource.create({
      data: { seriesId: serie.id, sourceId: sourceRow.id, externalId: `jitter-${i}` },
    });
    await prisma.follow.create({ data: { userId: user.id, seriesId: serie.id } });
  }
  const { send } = fakePush();
  await pollAlerts(deps(fixtures([]), send).value);

  const deltas = (await prisma.seriesSource.findMany({ select: { nextCheckAt: true } })).map(
    (row) => row.nextCheckAt!.getTime() - Date.now(),
  );
  // HIATUS = 24 h; el jitter no puede salirse de ±20 %.
  for (const delta of deltas) {
    expect(delta).toBeGreaterThan(0.8 * 24 * 60 * 60_000 - 60_000);
    expect(delta).toBeLessThan(1.2 * 24 * 60 * 60_000 + 60_000);
  }
  // Sin jitter las 12 coincidirían al milisegundo.
  expect(new Set(deltas).size).toBeGreaterThan(1);
});

test("agotar 3 páginas con todo nuevo registra la anomalía e inserta los 120 más recientes", async () => {
  const { serie } = await serieSeguida({ followedAt: new Date("2026-11-01T00:00:00.000Z") });
  const chapters = Array.from({ length: 150 }, (_, i) => ({
    externalId: `capitulo-${i + 1}`,
    number: i + 1,
  }));
  const { sent, send } = fakePush();
  const { value, events } = deps(fixtures(chapters), send);

  await pollAlerts(value);

  expect(await prisma.chapter.count({ where: { seriesId: serie.id } })).toBe(120);
  expect(events.some((e) => e.event === "alerts-anomaly")).toBe(true);
  // Un solo push agrupado para la Serie, no 120.
  expect(sent).toHaveLength(1);
});

test("el lote por pasada es de 100 Series; el resto queda para la siguiente", async () => {
  const sourceRow = await ensureSource(prisma, "fake");
  const user = await prisma.user.create({
    data: { id: "lectora-masiva", name: "Ana", email: "ana@example.com" },
  });
  for (let i = 0; i < 101; i++) {
    const serie = await prisma.series.create({
      data: {
        slug: `serie-${i}`,
        title: `Serie ${i}`,
        titleNormalized: `serie ${i}`,
        status: "ONGOING",
      },
    });
    // La identidad del vínculo es (sourceId, externalId): única por Serie.
    await prisma.seriesSource.create({
      data: { seriesId: serie.id, sourceId: sourceRow.id, externalId: `serie-${i}` },
    });
    await prisma.follow.create({ data: { userId: user.id, seriesId: serie.id } });
  }
  const { send } = fakePush();
  const { value } = deps(fixtures([]), send);

  expect((await pollAlerts(value)).checked).toBe(100);
});
