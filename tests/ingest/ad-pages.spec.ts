import { prisma } from "../../src/lib/db";
import { imageHash, syncChapterPages, visiblePages } from "../../src/ingest/pages";
import type { SourceAdapter } from "../../src/sources/types";
import { expect, test } from "../support/db";
import { startImageFixture, type ImageFixture } from "../support/images";
import { seedSeries } from "../support/seed";

let images: ImageFixture;
test.beforeAll(async () => {
  images = await startImageFixture();
});
test.afterAll(() => images.close());

/** Abre un Capítulo cuya Fuente de mentira entrega esas rutas, en ese orden. */
async function capitulo() {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "1", number: 1 },
  });
  const events: Array<Record<string, unknown>> = [];
  const open = async (paths: string[], ads: string[] = []) => {
    const adapter = {
      slug: "fake",
      getChapterPages: async () => paths.map((path, position) => ({ position, url: images.url(path) })),
    } as unknown as SourceAdapter;
    await syncChapterPages(
      { db: prisma, source: adapter, ads, log: (event) => void events.push(event) },
      "serie",
      chapter.id,
      "1",
    );
    return (await visiblePages(prisma, chapter.id)).map((page) => page.position);
  };
  return { chapter, events, open };
}

test("una Página horizontal entre las dos primeras se oculta; más adelante se muestra", async () => {
  const { chapter, events, open } = await capitulo();

  expect(await open(["/ancho/a.png", "/ancho/b.png", "/ancho/c.png", "/d.png"])).toEqual([2, 3]);

  // Se conserva en la base, marcada como oculta.
  expect(await prisma.page.count({ where: { chapterId: chapter.id } })).toBe(4);
  expect(await prisma.page.count({ where: { chapterId: chapter.id, hidden: true } })).toBe(2);
  expect(events.filter((e) => e.event === "page-hidden")).toMatchObject([
    { position: 0, reason: "horizontal" },
    { position: 1, reason: "horizontal" },
  ]);
});

test("si la imagen no se puede revisar, se muestra y no se vuelve a descargar", async () => {
  const { chapter, open } = await capitulo();
  expect(await open(["/roto/a.png", "/b.png"])).toEqual([0, 1]);
  // 0×0 deja constancia del intento: la misma dirección no se vuelve a pedir.
  const row = await prisma.page.findFirstOrThrow({ where: { chapterId: chapter.id, position: 0 } });
  expect(row).toMatchObject({ width: 0, height: 0 });
});

test("si las reglas ocultaran todas las Páginas, se muestran todas", async () => {
  const { open } = await capitulo();
  expect(await open(["/ancho/a.png", "/ancho/b.png"])).toEqual([0, 1]);
});

test("la imagen solo se vuelve a revisar si cambia su dirección de origen", async () => {
  const { chapter, open } = await capitulo();
  await open(["/a.png", "/b.png"]);
  const first = () => prisma.page.findFirstOrThrow({ where: { chapterId: chapter.id, position: 0 } });
  expect(await first()).toMatchObject({ width: 1, height: 1 });

  // Con la misma dirección manda lo guardado: una medida plantada sobrevive.
  await prisma.page.updateMany({ where: { chapterId: chapter.id, position: 0 }, data: { width: 9 } });
  expect(await open(["/a.png", "/b.png"])).toEqual([1]);

  expect(await open(["/nueva.png", "/b.png"])).toEqual([0, 1]);
  expect(await first()).toMatchObject({ width: 1, height: 1 });
});

/** Huella que iría en la lista para la imagen de esa ruta. */
const huella = async (path: string) => imageHash(Buffer.from(await (await fetch(images.url(path))).arrayBuffer()));

test("un anuncio de la lista se oculta al inicio y al final, aunque cambie su número", async () => {
  const { events, open } = await capitulo();
  const ads = [await huella("/anuncio/1.png")];

  const paths = ["/historia/a.png", "/anuncio/2.png", "/anuncio/1.png", "/b.png", "/anuncio/2b.png", "/anuncio/1b.png"];
  // La de en medio (posición 2) no se revisa.
  expect(await open(paths, ads)).toEqual([0, 2, 3]);
  expect(events.filter((e) => e.event === "page-hidden")).toMatchObject([
    { position: 1, reason: "lista" },
    { position: 4, reason: "lista" },
    { position: 5, reason: "lista" },
  ]);
});

test("cambiar la lista afecta a un Capítulo ya abierto la próxima vez", async () => {
  const { open } = await capitulo();
  const paths = ["/historia/a.png", "/b.png", "/anuncio/1.png"];
  const ads = [await huella("/anuncio/1.png")];

  expect(await open(paths)).toEqual([0, 1, 2]);
  expect(await open(paths, ads)).toEqual([0, 1]);
  expect(await open(paths)).toEqual([0, 1, 2]);
});

test("una Página ya oculta sigue oculta si falla la descarga para calcular su huella", async () => {
  const { chapter, open } = await capitulo();
  // Como la dejó #85: medida y oculta, sin huella.
  await prisma.page.create({
    data: { chapterId: chapter.id, position: 0, sourceUrl: images.url("/roto/a.png"), width: 2, height: 1, hidden: true },
  });

  expect(await open(["/roto/a.png", "/b.png"])).toEqual([1]);
});
