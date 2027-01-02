import { buttonVariants } from "@heroui/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { NewAccount } from "@/components/new-account";
import { SiteHeader } from "@/components/site-header";
import { genreLabel } from "@/lib/format";
import { getSession } from "@/lib/session";
import { pendingTastes, saveTastes, tasteOptions } from "@/lib/tastes";

export const metadata: Metadata = { title: "Tus gustos" };

/** Solo rutas del propio sitio: `next` llega de la URL. */
function localPath(next: unknown): string {
  const url = new URL(typeof next === "string" ? next : "/", "http://local");
  const path = url.pathname + url.search + url.hash;
  return url.origin === "http://local" && !path.startsWith("//") ? path : "/";
}

async function answer(data: FormData) {
  "use server";
  const session = await getSession();
  if (!session) redirect("/entrar");
  const skip = data.has("saltar");
  await saveTastes(session.user.id, skip ? [] : data.getAll("serie"), skip ? [] : data.getAll("genero"));
  redirect(localPath(data.get("next")));
}

export default async function TastesPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = localPath((await searchParams).next);
  const session = await getSession();
  if (!session) redirect("/entrar?next=/gustos");
  if (!(await pendingTastes(session.user.id))) redirect(next);
  const { series, genres } = await tasteOptions();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <NewAccount />
      <main id="contenido" className="mx-auto w-full max-w-4xl flex-1 px-4 pt-8 pb-16 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight">¿Qué te gusta?</h1>
        <p className="mt-2 text-muted">Elige Series que conozcas, géneros o ambos. Con eso armamos tu inicio.</p>
        <form action={answer} className="mt-8 flex flex-col gap-8">
          <input type="hidden" name="next" value={next} />
          {series.length > 0 ? (
            <fieldset>
              <legend className="mb-3 text-lg font-semibold">Series</legend>
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
                {series.map((serie) => (
                  <li key={serie.slug}>
                    <label className="relative flex cursor-pointer flex-col gap-2 rounded-xl p-1 has-checked:bg-surface-tertiary has-checked:ring-2 has-checked:ring-foreground has-focus-visible:status-focused">
                      <input
                        type="checkbox"
                        name="serie"
                        value={serie.slug}
                        className="absolute top-3 left-3 size-5 accent-foreground"
                      />
                      {serie.coverUrl ? (
                        <img src={serie.coverUrl} alt="" loading="lazy" className="aspect-7/12 w-full rounded-lg object-cover" />
                      ) : (
                        <span aria-hidden="true" className="aspect-7/12 w-full rounded-lg bg-surface-tertiary" />
                      )}
                      <span className="line-clamp-2 text-xs font-semibold break-words">{serie.title}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}
          {genres.length > 0 ? (
            <fieldset>
              <legend className="mb-3 text-lg font-semibold">Géneros</legend>
              <ul className="flex flex-wrap gap-2">
                {genres.map((genre) => (
                  <li key={genre}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-separator px-4 text-sm has-checked:border-foreground has-checked:bg-surface-tertiary has-focus-visible:status-focused">
                      <input type="checkbox" name="genero" value={genre} className="accent-foreground" />
                      {genreLabel(genre)}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={buttonVariants()}>
              Guardar
            </button>
            <button type="submit" name="saltar" className={buttonVariants({ variant: "tertiary" })}>
              Saltar
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
