import { buttonVariants, Chip } from "@heroui/react";
import NextLink from "next/link";

import { genreLabel } from "@/lib/format";
import type { loadFeatured } from "@/lib/featured";

type Props = NonNullable<Awaited<ReturnType<typeof loadFeatured>>>;

/** La Serie destacada del día (#89). */
export function FeaturedSeries({ featured, reason, first }: Props) {
  const href = `/series/${featured.slug}`;
  return (
    <section aria-labelledby="destacada" className="flex flex-col gap-4 px-4 sm:px-6">
      <h2 id="destacada" className="text-xl font-semibold tracking-tight">
        Destacada de hoy
      </h2>
      <div className="flex flex-col gap-5 sm:flex-row sm:gap-8">
        {featured.coverUrl ? (
          // Sin texto alternativo: el título va al lado.
          <img
            alt=""
            src={featured.coverUrl}
            referrerPolicy="no-referrer"
            className="aspect-7/12 w-40 shrink-0 self-center rounded-2xl object-cover sm:w-56 sm:self-start"
          />
        ) : null}
        <div className="flex min-w-0 flex-col items-start gap-3">
          <h3 className="text-2xl leading-tight font-semibold tracking-tight text-balance break-words sm:text-3xl">
            {featured.title}
          </h3>
          <p className="text-sm text-muted">{reason}</p>
          {featured.synopsis ? (
            <p className="line-clamp-4 max-w-prose leading-relaxed text-pretty">{featured.synopsis}</p>
          ) : null}
          {featured.genres.length > 0 ? (
            <ul aria-label="Géneros" className="flex flex-wrap gap-1.5">
              {featured.genres.map((genre) => (
                <li key={genre}>
                  <Chip size="sm" className="rounded-md bg-default text-foreground">
                    {genreLabel(genre)}
                  </Chip>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-2">
            {first ? (
              <NextLink href={`${href}/capitulo/${first.externalId}`} className={buttonVariants({ size: "lg" })}>
                Empezar a leer
              </NextLink>
            ) : null}
            <NextLink
              href={href}
              aria-label={`Ver la Serie: ${featured.title}`}
              className={buttonVariants({ variant: "secondary", size: "lg" })}
            >
              Ver la Serie
            </NextLink>
          </div>
        </div>
      </div>
    </section>
  );
}
