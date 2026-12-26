import { Card } from "@heroui/react";

import { CoverCard } from "@/components/cover-card";
import { chapterNumber, timeAgo } from "@/lib/format";
import type { SeriesRow } from "@/lib/series-list";

export function SeriesItem({
  serie,
  now,
  eager = false,
  reason,
}: {
  serie: SeriesRow;
  now: number;
  eager?: boolean;
  reason?: string;
}) {
  const chapter =
    serie.latestNumber === null ? null : `Capítulo ${chapterNumber.format(serie.latestNumber)}`;
  const published = serie.latestAt ? (
    <time dateTime={serie.latestAt.toISOString()}>{timeAgo(serie.latestAt, now)}</time>
  ) : (
    "Sin fecha"
  );
  return (
    <CoverCard
      // El slug es la identidad estable de la Serie: los flujos guardados anclan
      // por él en vez del nombre accesible, que lleva el Capítulo y «hace N días».
      testId={`serie-${serie.slug}`}
      href={`/series/${serie.slug}`}
      title={serie.title}
      coverUrl={serie.coverUrl}
      status={serie.status}
      chapter={chapter ?? "Sin Capítulos"}
      detail={chapter ? published : null}
      eager={eager}
      reason={reason}
    />
  );
}

export function EmptyCard({
  title,
  description,
  level = 2,
}: {
  title: string;
  description: string;
  level?: 2 | 3;
}) {
  // Encabezado plano del nivel que toca: Card.Title impone h3 y su `render` no
  // funciona desde un server component. Dentro de los resultados cuelga de su h2.
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <Card className="max-w-xl">
      <Card.Header>
        <Heading className="text-sm leading-6 font-medium text-foreground">{title}</Heading>
        <Card.Description>{description}</Card.Description>
      </Card.Header>
    </Card>
  );
}

/** Aviso común del inicio y el Catálogo cuando no hay ninguna Serie. */
export function EmptyCatalog() {
  return (
    <div className="px-4 sm:px-6">
      <EmptyCard title="El Catálogo está vacío" description="Vuelve pronto para descubrir Series." />
    </div>
  );
}
