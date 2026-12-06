"use client";

import { ScrollShadow } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { PagerButton, useScrollPager } from "@/components/rail";

/**
 * Portada que entra con un fundido al cargar (#49). Se ve sin JavaScript y sin
 * esperar a hidratar: solo la que aún no ha cargado al hidratar se oculta y
 * entra con el fundido.
 */
export function FadeImg({ className = "", ...props }: React.ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <img
      alt=""
      decoding="async"
      referrerPolicy="no-referrer"
      {...props}
      ref={(img) => {
        if (img && !img.complete) img.dataset.pending = "";
      }}
      onLoad={(event) => {
        delete event.currentTarget.dataset.pending;
      }}
      className={`transition-opacity duration-200 ease-out data-pending:opacity-0 ${className}`}
    />
  );
}

/**
 * La isla cliente de la vitrina (#49): el carril con snap, las flechas y la
 * tira de miniaturas. Las tarjetas llegan ya pintadas del servidor como
 * `children` (los `<li data-pieza>`); aquí solo se observa cuáles están a la vista.
 */
export function DeckRail({
  heading,
  thumbs,
  children,
}: {
  heading: React.ReactNode;
  thumbs: { title: string | null; coverUrl: string | null }[];
  children: React.ReactNode;
}) {
  const pager = useScrollPager();
  const strip = useRef<HTMLOListElement>(null);
  // Tarjetas a la vista: en el móvil una; en escritorio, varias.
  const [inView, setInView] = useState<ReadonlySet<number>>(() => new Set([0]));
  const first = inView.size > 0 ? Math.min(...inView) : -1;

  useEffect(() => {
    const root = pager.ref.current;
    if (!root) return;
    const seen = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.pieza);
          if (entry.intersectionRatio >= 0.6) seen.add(index);
          else seen.delete(index);
        }
        setInView(new Set(seen));
      },
      { root, threshold: [0, 0.6, 1] },
    );
    root.querySelectorAll("[data-pieza]").forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [pager.ref, thumbs]);

  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // La tira sigue al mazo: la primera miniatura a la vista no se sale de su fila.
  useEffect(() => {
    const row = strip.current;
    const thumb = row?.children[first] as HTMLElement | undefined;
    if (!row || !thumb) return;
    if (thumb.offsetLeft < row.scrollLeft || thumb.offsetLeft + thumb.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: thumb.offsetLeft - row.clientWidth / 2, behavior: reducedMotion() ? "auto" : "smooth" });
    }
  }, [first]);

  const jump = (index: number) => {
    const card = pager.ref.current?.querySelector<HTMLElement>(`[data-pieza="${index}"]`);
    // Solo horizontal: el snap alinea la tarjeta y la página no salta en vertical.
    if (card) pager.ref.current?.scrollTo({ left: card.offsetLeft, behavior: reducedMotion() ? "auto" : "smooth" });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4 px-4 sm:px-6">
        {heading}
        {pager.canGoBack || pager.canGoForward ? (
          <div className="hidden shrink-0 gap-1 pointer-fine:flex">
            <PagerButton
              direction="back"
              label="Series anteriores"
              isDisabled={!pager.canGoBack}
              onPress={() => pager.page(-1)}
            />
            <PagerButton
              direction="forward"
              label="Series siguientes"
              isDisabled={!pager.canGoForward}
              onPress={() => pager.page(1)}
            />
          </div>
        ) : null}
      </div>

      <ScrollShadow
        ref={pager.ref}
        orientation="horizontal"
        hideScrollBar
        size={32}
        onVisibilityChange={pager.onVisibilityChange}
        className="snap-x snap-mandatory scroll-px-4 sm:scroll-px-6"
      >
        {/* py-1: el anillo de foco sobresale y el carril recorta lo que se sale. */}
        <ol aria-label="Series de la Colección" className="relative flex w-max gap-2.5 px-4 py-1 sm:gap-4 sm:px-6">
          {children}
        </ol>
      </ScrollShadow>

      {thumbs.length > 1 ? (
        <nav aria-label="Índice de la Colección">
          <ol ref={strip} className="relative flex gap-1.5 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] sm:px-6">
            {thumbs.map((thumb, index) => (
              <li key={index} className="shrink-0">
                {/* aria-current solo en la primera a la vista; las demás a la vista se aclaran. */}
                <a
                  href={`#serie-${index + 1}`}
                  aria-label={`Ir a ${index + 1}: ${thumb.title ?? "Serie no disponible"}`}
                  aria-current={index === first ? "true" : undefined}
                  data-visible={inView.has(index) || undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    jump(index);
                  }}
                  className="block h-[51px] w-[34px] overflow-hidden rounded-md bg-surface-tertiary opacity-45 outline-none transition-opacity duration-200 ease-out data-visible:opacity-100 aria-[current=true]:ring-2 aria-[current=true]:ring-foreground aria-[current=true]:ring-offset-2 aria-[current=true]:ring-offset-background focus-visible:status-focused motion-reduce:transition-none"
                >
                  {thumb.coverUrl ? <FadeImg src={thumb.coverUrl} loading="lazy" className="size-full object-cover" /> : null}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
    </div>
  );
}
