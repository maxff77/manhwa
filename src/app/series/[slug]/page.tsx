import { Chip } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";
import { notFound } from "next/navigation";

import { ChapterBrowser } from "@/components/chapter-browser";
import { SelectionBar, SelectionProvider, SelectionShortcuts } from "@/components/chapter-selection";
import { CollectionPicker } from "@/components/collection-picker";
import { FollowButton } from "@/components/follow-button";
import { SeriesTabs } from "@/components/series-tabs";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { syncSeries } from "@/ingest/catalog";
import { loadCollectionCards } from "@/lib/collections";
import { prisma } from "@/lib/db";
import { STATUS_LABEL, chapterNumber, genreLabel, timeAgo } from "@/lib/format";
import { coverAbsoluteUrl, coverOf } from "@/lib/image-url";
import { getSession } from "@/lib/session";
import { SITE_URL } from "@/lib/site";
import { getSourceAdapter } from "@/sources/registry";
import { SourceError } from "@/sources/types";

// Por petición: la sincronización al visitar depende de `chaptersSyncedAt` y
// del reloj, no del build (mismo criterio que la home).
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const serie = await prisma.series.findUnique({
    where: { slug },
    select: {
      title: true,
      synopsis: true,
      coverSourceUrl: true,
      deletedAt: true,
      _count: { select: { chapters: true } },
    },
  });
  // #44: una Serie retirada no ofrece ni vista previa al compartir.
  if (!serie || serie.deletedAt) return {};
  // La portada viaja en la vista previa al compartir el enlace.
  return {
    title: `${serie.title}: capítulos en español`,
    description: seriesDescription(serie.title, serie._count.chapters, serie.synopsis),
    alternates: { canonical: seriesPath(slug) },
    openGraph: serie.coverSourceUrl ? { images: [coverAbsoluteUrl(slug)] } : undefined,
  };
}

export default async function SeriesPage({ params }: Params) {
  const { slug } = await params;

  const existe = await prisma.series.findUnique({
    where: { slug },
    select: { id: true, deletedAt: true },
  });
  // #44: la Serie retirada responde 404 y no se sincroniza con la Fuente.
  if (!existe || existe.deletedAt) notFound();

  // Sincronizar antes de renderizar (v1.md). Un fallo del adapter conserva lo
  // persistido: syncSeries registra y lanza sin tocar nada; aquí se sirve lo
  // que ya hay, nunca una lista parcial.
  try {
    await syncSeries(
      { db: prisma, source: getSourceAdapter(), log: (event) => console.log(JSON.stringify(event)) },
      slug,
    );
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
  }

  const serie = await prisma.series.findUniqueOrThrow({
    where: { slug },
    include: { chapters: { orderBy: { number: "asc" } } },
  });

  const now = Date.now();
  const chapters = serie.chapters;
  // Leídos del Usuario (#41). Sin sesión la lista se ve como siempre: sin señal ni menú.
  const session = await getSession();
  // ponytail: cuenta lo visible para todos; una Respuesta bajo un ancestro oculto también suma.
  // El recuento exacto exige recorrer el árbol (`visibleWhere`), y aquí es solo una etiqueta.
  const comments = prisma.comment.count({ where: { seriesId: serie.id, chapterId: null, status: "VISIBLE" } });
  // Seguimiento del Usuario (#30): el estado del botón se resuelve aquí, no en el cliente.
  const [readRows, follow, picker, progress] = session
    ? await Promise.all([
        prisma.chapterRead.findMany({
          where: { userId: session.user.id, chapter: { seriesId: serie.id } },
          select: { chapterId: true },
        }),
        prisma.follow.findUnique({
          where: { userId_seriesId: { userId: session.user.id, seriesId: serie.id } },
          select: { alerts: true },
        }),
        // Colecciones del Usuario para el panel (#45, #49): mini-mazo, recuento
        // visible y si ya llevan esta Serie.
        loadCollectionCards(session.user.id, serie.id),
        // Progreso del Usuario: de aquí salen «Continuar» y el atajo «Del Capítulo donde voy».
        prisma.progress.findUnique({
          where: { userId_seriesId: { userId: session.user.id, seriesId: serie.id } },
          select: { chapterId: true },
        }),
      ])
    : [[], null, [], null];
  const commentCount = await comments;
  const readIds = new Set(readRows.map((row) => row.chapterId));

  // Anteriores aún no Leídos de cada Capítulo: `chapters` va por número ascendente.
  let unread = 0;
  const tiles = chapters.map((chapter) => {
    const read = readIds.has(chapter.id);
    const unreadBefore = unread;
    if (!read) unread++;
    return {
      id: chapter.id,
      externalId: chapter.externalId,
      number: chapter.number,
      date: chapter.publishedAt && {
        iso: chapter.publishedAt.toISOString(),
        text: tileDate(chapter.publishedAt, now),
      },
      // Leído manda sobre «Nuevo»: ya no es novedad para el Usuario.
      isNew: !read && chapter.publishedAt !== null && now - chapter.publishedAt.getTime() < NEW_MS,
      read,
      unreadBefore,
    };
  });

  const first = chapters[0];
  const last = chapters.at(-1);
  // La misma regla que «Continúa leyendo» de la home (#43): el Capítulo del Progreso y,
  // si ya está Leído, el primero posterior sin Leer. Sin ninguno, la Serie está al día.
  const at = chapters.find((c) => c.id === progress?.chapterId);
  const current = at && (readIds.has(at.id) ? chapters.find((c) => c.number > at.number && !readIds.has(c.id)) : at);
  const target = at ? (current ?? last) : first;
  const chapterHref = (externalId: string) => `/series/${serie.slug}/capitulo/${externalId}`;
  const lastNumber = last ? chapterNumber.format(last.number) : "";
  const targetNumber = target ? chapterNumber.format(target.number) : "";
  const verb = current ? "Continuar" : "Último";
  const read = target && {
    href: chapterHref(target.externalId),
    label: at ? `${verb}: Capítulo ${targetNumber}` : "Empezar a leer",
    short: at ? `Cap. ${targetNumber}` : "Leer",
  };

  const dates = chapters.flatMap((c) => (c.publishedAt ? [c.publishedAt.getTime()] : []));
  const latestAt = dates.length > 0 ? new Date(Math.max(...dates)) : null;
  const updated = latestAt ? timeAgo(latestAt, now) : "";
  const cover = coverOf(serie.slug, serie.coverSourceUrl);
  const synopsis = serie.synopsis?.replace(/\s*\n\s*/g, "\n").trim();
  const status = STATUS_LABEL[serie.status] ?? serie.status;
  const total = chapters.length === 0 ? "Sin Capítulos" : capitulos(chapters.length);
  const genres = serie.genres.map((genre) => (
    <li key={genre}>
      <Chip size="sm" className="rounded-md bg-default text-foreground">
        {genreLabel(genre)}
      </Chip>
    </li>
  ));
  const picks = chapters.map((c) => ({ id: c.id, externalId: c.externalId, number: c.number }));

  // Ficha para buscadores. `<` escapado: el título y la sinopsis vienen de la Fuente.
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "CreativeWorkSeries",
    name: serie.title,
    url: new URL(seriesPath(serie.slug), SITE_URL).href,
    image: cover ? coverAbsoluteUrl(serie.slug) : undefined,
    description: synopsis || undefined,
    genre: serie.genres.map(genreLabel),
    author: serie.authors.map((name) => ({ "@type": "Person", name })),
    inLanguage: "es",
  }).replace(/</g, "\\u003c");

  return (
    <div className="serie flex min-h-dvh flex-col">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      {/* La portada, enorme y desenfocada, tiñe toda la página; el velo garantiza el contraste. */}
      <div aria-hidden="true" className="serie-wash">
        {cover ? (
          <img alt="" src={cover} decoding="async" referrerPolicy="no-referrer" />
        ) : null}
      </div>
      <SiteHeader back={{ href: "/catalogo", label: "Catálogo" }} />

      {/* El margen de abajo deja sacar el último botón de debajo de un Toast. */}
      <main
        id="contenido"
        className="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-32 sm:px-6 lg:grid lg:grid-cols-[14.375rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:pt-10"
      >
        {/* 230 px es el ancho real de las portadas de Olympus: más grande se ve borrosa.
            En escritorio la portada y los botones comparten columna y se quedan fijos. */}
        <div className="serie-cover relative isolate mx-auto aspect-7/12 w-28 rounded-2xl bg-surface-tertiary after:absolute after:inset-0 after:rounded-2xl after:ring-1 after:ring-foreground/10 after:ring-inset lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mx-0 lg:w-full lg:self-start">
          {cover ? (
            <>
              {/* La sombra es la propia portada, como en las tarjetas del Catálogo. */}
              <img
                alt=""
                src={cover}
                decoding="async"
                referrerPolicy="no-referrer"
                className="absolute inset-x-[4%] -bottom-4 -z-10 h-2/3 w-[92%] object-cover object-bottom opacity-70 blur-xl saturate-150"
              />
              <img
                alt={`Portada de ${serie.title}`}
                src={cover}
                decoding="async"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                className="absolute inset-0 size-full rounded-2xl object-cover"
              />
            </>
          ) : (
            <span aria-hidden="true" className="grid size-full place-items-center text-5xl font-semibold text-muted">
              {serie.title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?"}
            </span>
          )}
        </div>

        {/* `relative`: sin él, la sombra de la portada se pinta encima del título. */}
        <header className="relative mt-5 flex flex-col items-center gap-2 text-center lg:col-start-2 lg:row-start-1 lg:mt-0 lg:items-start lg:gap-4 lg:pb-7 lg:text-left">
          <h1
            className={`font-semibold tracking-tight text-balance break-words ${
              serie.title.length > 60
                ? "text-xl leading-snug lg:text-3xl lg:leading-tight"
                : "text-2xl leading-tight sm:text-3xl lg:text-5xl lg:leading-[1.05] lg:tracking-[-0.03em]"
            }`}
          >
            {serie.title}
          </h1>
          <p className="text-sm text-muted tabular-nums lg:text-base">
            {status}
            {" · "}
            {total}
            {latestAt ? (
              <>
                {/* timeAgo da «hace 3 días» o, pasado un mes, la fecha («7 abr 2023»): esa lleva «el». */}
                {/^\d/.test(updated) ? " · actualizada el " : " · actualizada "}
                <time dateTime={latestAt.toISOString()}>{updated}</time>
              </>
            ) : null}
          </p>
          {synopsis ? (
            // En el móvil solo la ve quien aún no empezó: a los demás les acerca los Capítulos.
            <div className={`mt-1 flex-col items-center lg:mt-0 lg:flex lg:items-start ${at ? "hidden" : "flex"}`}>
              <p className="line-clamp-2 max-w-prose text-[0.9375rem] leading-relaxed text-pretty lg:line-clamp-3 lg:text-base lg:leading-relaxed">
                {synopsis}
              </p>
              {synopsis.length > 120 ? (
                <a
                  href="#ficha"
                  className="relative mt-1 rounded-md text-sm font-medium underline underline-offset-4 outline-none after:absolute after:-inset-x-3 after:-inset-y-3 after:content-[''] focus-visible:status-focused"
                >
                  Leer más<span className="sr-only"> de la sinopsis</span>
                </a>
              ) : null}
            </div>
          ) : null}
          {genres.length > 0 ? (
            <ul aria-label="Géneros" className="hidden flex-wrap gap-1.5 lg:flex">
              {genres}
            </ul>
          ) : null}
        </header>

        <div className="serie-actions relative mt-4 mb-4 grid grid-cols-2 gap-2 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mb-0 lg:grid-cols-1 lg:self-start">
          {read ? (
            <div className="col-span-full flex gap-2 lg:flex-col">
              <NextLink
                href={read.href}
                aria-label={read.label}
                className={buttonVariants({ size: "lg", className: "min-w-0 flex-1 tabular-nums lg:w-full lg:flex-none" })}
              >
                <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" /></svg>
                {at ? `${verb} · Cap. ${targetNumber}` : "Empezar a leer"}
              </NextLink>
              {last && last !== target ? (
                <NextLink
                  href={chapterHref(last.externalId)}
                  aria-label={`Último: Capítulo ${lastNumber}`}
                  className={buttonVariants({ variant: "secondary", size: "lg", className: "tabular-nums lg:w-full" })}
                >
                  <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24"><path d="M5 6l7 6-7 6M13 6l7 6-7 6" /></svg>
                  <span>
                    <span className="hidden lg:inline">Último: </span>Cap. {lastNumber}
                  </span>
                </NextLink>
              ) : null}
            </div>
          ) : null}
          {session ? (
            <>
              <FollowButton slug={serie.slug} following={Boolean(follow)} alerts={follow?.alerts ?? true} />
              {/* #45: añadir a Colecciones vive junto a Seguir; el lector no lleva este control. */}
              <CollectionPicker seriesId={serie.id} collections={picker} />
            </>
          ) : (
            <NextLink
              data-testid="seguir-serie"
              href={`/entrar?next=/series/${serie.slug}`}
              className={buttonVariants({ variant: "secondary", size: "lg", fullWidth: true, className: "col-span-full" })}
            >
              <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4z" /></svg>
              Seguir
            </NextLink>
          )}
        </div>

        <div className="min-w-0 lg:col-start-2 lg:row-start-2">
          {/* Fuera de las pestañas: la selección y la cola de descarga siguen vivas en Comentarios. */}
          <SelectionProvider key={serie.id} slug={serie.slug} title={serie.title} chapters={picks}>
            <SeriesTabs
              seriesId={serie.id}
              slug={serie.slug}
              title={serie.title}
              cover={cover}
              read={read ?? null}
              chapterCount={chapters.length}
              commentCount={commentCount}
              chapters={
                <section aria-labelledby="capitulos-title" className="flex flex-col gap-4">
                  <h2 id="capitulos-title" className="sr-only">
                    Capítulos
                  </h2>
                  {session && chapters.length > 0 ? (
                    <SelectionShortcuts chapters={picks} readIds={[...readIds]} progressId={progress?.chapterId ?? null} />
                  ) : null}
                  {chapters.length === 0 ? (
                    <p className="py-6 text-muted">La Fuente aún no expone Capítulos de esta Serie.</p>
                  ) : (
                    <ChapterBrowser
                      slug={serie.slug}
                      chapters={tiles}
                      currentId={current?.id ?? null}
                      signedIn={Boolean(session)}
                    />
                  )}
                  {session ? <SelectionBar /> : null}
                </section>
              }
              info={
                <section aria-labelledby="ficha-title" className="flex max-w-prose flex-col gap-8">
                  <div className="flex flex-col gap-3">
                    <h2 id="ficha-title" className="text-xl font-semibold tracking-tight">
                      Sinopsis
                    </h2>
                    <p className="leading-relaxed text-pretty whitespace-pre-line">
                      {synopsis || "La Fuente no trae sinopsis de esta Serie."}
                    </p>
                  </div>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 text-sm [&_dt]:text-muted">
                    <dt>Estado</dt>
                    <dd>{status}</dd>
                    <dt>Capítulos</dt>
                    <dd className="tabular-nums">{chapters.length}</dd>
                    {latestAt ? (
                      <>
                        <dt>Publicación</dt>
                        <dd>{capitalize(monthYear.formatRange(Math.min(...dates), latestAt))}</dd>
                      </>
                    ) : null}
                    {serie.authors.length > 0 ? (
                      <>
                        <dt>Autoría</dt>
                        <dd>{serie.authors.join(", ")}</dd>
                      </>
                    ) : null}
                    {genres.length > 0 ? (
                      <>
                        <dt>Géneros</dt>
                        <dd>
                          <ul className="flex flex-wrap gap-1.5">{genres}</ul>
                        </dd>
                      </>
                    ) : null}
                  </dl>
                </section>
              }
            />
          </SelectionProvider>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

const seriesPath = (slug: string) => `/series/${encodeURIComponent(slug)}`;

/** Unos 160 caracteres, cortados entre palabras. */
function seriesDescription(title: string, chapters: number, synopsis: string | null): string {
  const text = [`Lee ${title} en español en Suki.`, chapters > 0 ? `${capitulos(chapters)}.` : "", synopsis ?? ""]
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length <= 160 ? text : `${text.slice(0, 160).replace(/\s+\S*$/, "")}…`;
}

const NEW_MS = 7 * 24 * 60 * 60_000;
const monthYear = new Intl.DateTimeFormat("es", { month: "long", year: "numeric" });
const dayMonth = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });
const shortMonth = new Intl.DateTimeFormat("es", { month: "short" });

/** «15 dic» este año; «abr ’23» en los anteriores: el año entero no cabe en las casillas del móvil. */
const tileDate = (date: Date, now: number) =>
  date.getFullYear() === new Date(now).getFullYear()
    ? dayMonth.format(date)
    : `${shortMonth.format(date)} ’${String(date.getFullYear()).slice(-2)}`;

/** «1 Capítulo», «35 Capítulos»: el singular del GLOSSARY. */
function capitulos(n: number): string {
  return n === 1 ? "1 Capítulo" : `${n} Capítulos`;
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase("es") + text.slice(1);
}
