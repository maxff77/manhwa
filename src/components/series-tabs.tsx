"use client";

import { Tabs } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import NextLink from "next/link";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { CommentThread } from "@/components/comment-thread";

type Tab = "capitulos" | "comentarios" | "ficha";

/** `#comentario-<id>` es el enlace de los avisos (#77) y `#comentarios` la vuelta de Entrar. */
const tabOf = (hash: string): Tab =>
  /^#comentario(s$|-)/.test(hash) ? "comentarios" : hash === "#ficha" ? "ficha" : "capitulos";

/**
 * Las tres pestañas de la Serie. La barra se queda pegada arriba y, en el móvil,
 * al pegarse muestra encima la Serie y el botón de seguir leyendo. La pestaña
 * vive en el hash: los avisos y «Leer más» abren la suya.
 */
export function SeriesTabs({
  seriesId,
  slug,
  title,
  cover,
  read,
  chapterCount,
  commentCount,
  chapters,
  info,
}: {
  seriesId: string;
  slug: string;
  title: string;
  cover: string | null;
  /** El botón principal de la cabecera, repetido en la barra del móvil. */
  read: { href: string; label: string; short: string } | null;
  chapterCount: number;
  commentCount: number;
  chapters: ReactNode;
  info: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("capitulos");
  /** Una vez abiertos, los Comentarios siguen montados: lo que se escribe no se pierde al cambiar. */
  const [visited, setVisited] = useState(false);
  const [stuck, setStuck] = useState(false);
  /** Tras cambiar con la barra arriba, toda pestaña llena la pantalla: con una corta, la barra saltaría lejos del dedo. */
  const [tall, setTall] = useState(false);
  const mark = useRef<HTMLDivElement>(null);
  const places = useRef<Partial<Record<Tab, number>>>({});

  /** `lift`: sube las pestañas arriba del todo aunque aún no estén pegadas. */
  function open(next: Tab, lift: boolean) {
    const top = mark.current!.getBoundingClientRect().top + window.scrollY;
    const wasStuck = window.scrollY >= top - 1;
    places.current[tab] = window.scrollY;
    flushSync(() => {
      setTab(next);
      if (next === "comentarios") setVisited(true);
      if (wasStuck || lift) setTall(true);
    });
    if (wasStuck) {
      // Cada pestaña recuerda por dónde iba; la que se abre por primera vez empieza arriba.
      window.scrollTo({ top: Math.max(top, places.current[next] ?? 0), behavior: "instant" });
    } else if (lift) {
      // Con teclado no se anima: quien recorre las pestañas con las flechas espera el resultado ya.
      const calm =
        window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.activeElement?.matches(":focus-visible");
      window.scrollTo({ top, behavior: calm ? "instant" : "smooth" });
    }
  }

  const sync = useEffectEvent(() => {
    const next = tabOf(window.location.hash);
    open(next, next !== "capitulos");
  });
  useEffect(() => {
    const onHash = () => sync();
    // Fuera del efecto: `open` usa flushSync, que React no admite aquí dentro.
    if (window.location.hash) queueMicrotask(onHash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    // Margen inferior enorme: la marca solo deja de verse al salir por arriba. Los 2 px de arriba
    // cuentan como pegada la barra que está justo en el borde, que es donde la deja `open`.
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting), {
      rootMargin: "-2px 0px 1000000px 0px",
    });
    observer.observe(mark.current!);
    return () => observer.disconnect();
  }, []);

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "capitulos", label: "Capítulos", count: chapterCount },
    { id: "comentarios", label: "Comentarios", count: commentCount },
    { id: "ficha", label: "Ficha" },
  ];

  // 100dvh menos la barra y el margen de abajo: lo justo para que la barra pueda quedarse arriba.
  const room = tall ? "min-h-[calc(100dvh-12rem)]" : "";

  return (
    <Tabs
      selectedKey={tab}
      onSelectionChange={(key) => {
        if (key === tab) return;
        const next = key as Tab;
        const { pathname, search } = window.location;
        window.history.replaceState(null, "", pathname + search + (next === "capitulos" ? "" : `#${next}`));
        open(next, next === "comentarios");
      }}
      className="min-w-0 gap-0"
    >
      <div ref={mark} aria-hidden="true" className="relative -top-14 -mb-px h-px lg:top-0" />
      <div className="serie-bar sticky top-0 z-20 -mx-4 -mt-14 px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:mt-0 lg:px-0 lg:pt-3 lg:pb-3" data-stuck={stuck}>
        <div aria-hidden="true" className="serie-bar-back">
          <div className="serie-wash">{cover ? <img alt="" src={cover} decoding="async" referrerPolicy="no-referrer" /> : null}</div>
        </div>
        <div inert={!stuck} className="serie-mini flex h-14 items-center gap-3 lg:hidden">
          {cover ? (
            <img alt="" src={cover} decoding="async" className="aspect-7/12 h-10 rounded-md object-cover" />
          ) : null}
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
          {read ? (
            <NextLink href={read.href} aria-label={read.label} className={buttonVariants({ size: "sm", className: "tabular-nums" })}>
              <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" /></svg>
              {read.short}
            </NextLink>
          ) : null}
        </div>
        <Tabs.ListContainer>
          <Tabs.List aria-label="Secciones de la Serie">
            {tabs.map(({ id, label, count }) => (
              <Tabs.Tab key={id} id={id} className="serie-tab h-10 gap-1.5 px-2 whitespace-nowrap sm:px-4">
                {label}
                {count ? <span className="text-[0.8125rem] font-normal tabular-nums opacity-75">{count}</span> : null}
                <Tabs.Indicator className="bg-accent" />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
      </div>

      <Tabs.Panel id="capitulos" className={`mt-0 p-0 pt-3 ${room}`}>
        {chapters}
      </Tabs.Panel>
      {/* `data-inert` solo lo lleva la pestaña no elegida. `inert:` también valdría con un menú o un diálogo abierto y escondería el Hilo. */}
      <Tabs.Panel id="comentarios" shouldForceMount={visited} className={`mt-0 p-0 pt-3 data-inert:hidden ${room}`}>
        <CommentThread url={`/api/series/${seriesId}/comments`} next={`/series/${slug}`} />
      </Tabs.Panel>
      <Tabs.Panel id="ficha" className={`mt-0 p-0 pt-5 ${room}`}>
        {info}
      </Tabs.Panel>
    </Tabs>
  );
}
