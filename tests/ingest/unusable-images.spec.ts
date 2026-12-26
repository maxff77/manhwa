import { prisma } from "../../src/lib/db";
import { ensureSource, ingestSeries } from "../../src/ingest/catalog";
import { syncChapterPages } from "../../src/ingest/pages";
import type { SourceAdapter, SourceSeriesSummary } from "../../src/sources/types";
import { expect, test } from "../support/db";

const summary: SourceSeriesSummary = {
  externalId: "bruma",
  title: "Bruma",
  coverUrl: "https://media.example/bruma.webp",
  url: "/series/bruma",
};

test("una imagen sin dirección web no reemplaza la que ya había", async () => {
  let pageUrl = "https://media.example/1.webp";
  const source = {
    slug: "fake",
    getSeries: async () => ({ ...summary, genres: [], authors: [] }),
    listRecentChapters: async () => ({ items: [{ externalId: "1", number: 1, url: "/c/1" }] }),
    getChapterPages: async () => [{ position: 0, url: pageUrl }],
  } as unknown as SourceAdapter;
  const events: unknown[] = [];
  const deps = { db: prisma, source, log: (event: Record<string, unknown>) => void events.push(event.event) };
  const row = await ensureSource(prisma, "fake");
  const { seriesId } = await ingestSeries(deps, row, summary);
  const chapter = await prisma.chapter.findFirstOrThrow({ where: { seriesId } });
  await syncChapterPages(deps, "bruma", chapter.id, "1");

  for (const coverUrl of ["/img/240/a.webp", undefined]) {
    await ingestSeries(deps, row, { ...summary, coverUrl });
    const serie = await prisma.series.findUniqueOrThrow({ where: { id: seriesId } });
    expect(serie.coverSourceUrl).toBe(summary.coverUrl);
  }

  pageUrl = "/img/1.webp";
  await syncChapterPages(deps, "bruma", chapter.id, "1");
  const page = await prisma.page.findFirstOrThrow({ where: { chapterId: chapter.id } });
  expect(page.sourceUrl).toBe("https://media.example/1.webp");
  expect(events).toContain("cover-rejected");
  expect(events).toContain("pages-sync-failed");
});
