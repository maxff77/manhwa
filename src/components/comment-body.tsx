"use client";

import { Button, Modal } from "@heroui/react";
import { Fragment, type MouseEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { parseComment, type Piece } from "@/lib/comment-format";
import { MENTION } from "@/lib/mentions";

/** La tapa de un spoiler: tinta sobre el texto, como una tachadura. */
const cover = "rounded-sm bg-foreground px-2 text-sm font-medium text-background";

/** Un texto más alto que esto se corta (a 20 rem: por menos de 6 rem no merece un botón). */
const TALL_TEXT = 26 * 16;

/**
 * El texto de un Comentario con su formato. Se pinta como nodos de React: nada se interpreta
 * como HTML. `uncovered`: la cola de moderación lo ve entero, sin tener que pulsar spoilers ni «Leer más».
 */
export function CommentBody({ text, mentions = [], uncovered = false }: { text: string; mentions?: string[]; uncovered?: boolean }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => setCut(!uncovered && box.current!.scrollHeight > TALL_TEXT), [text, uncovered]);
  return (
    <>
      <p
        ref={box}
        // Llegar con el tabulador o «buscar en la página» a lo cortado lo recorre por dentro: se abre.
        onScroll={() => setCut(false)}
        className={`max-w-[68ch] text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap ${cut ? "max-h-80 overflow-hidden mask-b-from-70%" : ""}`}
      >
        {parseComment(text).map(({ spoiler, pieces }, i) => {
          const inside = pieces.map((piece, j) => <Fragment key={j}>{pieceOf(piece, mentions)}</Fragment>);
          return spoiler ? (
            <Spoiler key={i} uncovered={uncovered}>
              {inside}
            </Spoiler>
          ) : (
            <Fragment key={i}>{inside}</Fragment>
          );
        })}
      </p>
      {cut ? (
        <Button
          size="sm"
          variant="ghost"
          className="relative -ml-2 self-start px-2 after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-[''] focus-visible:status-focused"
          onPress={() => setCut(false)}
        >
          Leer más
        </Button>
      ) : null}
    </>
  );
}

function pieceOf({ href, runs }: Piece, mentions: string[]) {
  const inside = runs.map(({ text, bold, italic }, i) => {
    let node: ReactNode = href ? text : highlighted(text, mentions);
    if (italic) node = <em>{node}</em>;
    if (bold) node = <strong className="font-semibold">{node}</strong>;
    return <Fragment key={i}>{node}</Fragment>;
  });
  if (!href) return inside;
  const { host } = new URL(href);
  const label = runs.map((run) => run.text).join("");
  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="nofollow ugc noopener noreferrer"
        className="rounded-sm font-medium underline decoration-muted underline-offset-4 outline-none hover:decoration-foreground focus-visible:status-focused"
      >
        {inside}
      </a>
      {/* El texto lo escribe cualquiera: el dominio de verdad va siempre a la vista. */}
      {label.startsWith(`${new URL(href).origin}/`) || label === host ? null : <span className="text-sm text-muted">{` (${host})`}</span>}
    </>
  );
}

/** Con un grupo de captura, los trozos impares son lo capturado. Solo se resalta un username que existe (#78). */
const highlighted = (text: string, mentions: string[]) =>
  text.split(MENTION).map((part, i) =>
    i % 2 === 0 ? (
      part
    ) : mentions.includes(part.toLowerCase()) ? (
      // Solo peso: el fondo gris es el de un spoiler destapado.
      <mark key={i} className="bg-transparent font-semibold text-foreground">
        @{part}
      </mark>
    ) : (
      `@${part}`
    ),
  );

function Spoiler({ uncovered, children }: { uncovered: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(uncovered);
  // Sin revelar, el texto no está en el DOM: ni el lector de pantalla ni «buscar» lo adelantan.
  return open ? (
    <span className={uncovered ? "rounded-sm bg-surface-tertiary px-1" : "spoiler-ink"}>{children}</span>
  ) : (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Mostrar spoiler"
      className={`${cover} relative cursor-pointer outline-none transition-transform duration-150 ease-out after:absolute after:-inset-1.5 after:content-[''] hover:opacity-85 focus-visible:status-focused active:scale-[0.97] motion-reduce:transition-none`}
    >
      Spoiler
    </button>
  );
}

type Size = { width: number; height: number };

/** Más alta que esto respecto a su ancho es una tira: en el Hilo se recorta por arriba. */
const isTall = ({ width, height }: Size) => height > width * 1.8;

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Lleva la imagen desde un rectángulo de la pantalla hasta otro (sin él, hasta su sitio). Interrumpe el viaje anterior. */
function glide(image: HTMLElement, from: DOMRect, to?: DOMRect) {
  for (const trip of image.getAnimations()) trip.cancel();
  image.style.transform = "";
  const home = image.getBoundingClientRect();
  const at = (rect: DOMRect) => {
    const scale = rect.width / home.width;
    return {
      transformOrigin: "0 0",
      transform: `translate(${rect.left - home.left}px, ${rect.top - home.top}px) scale(${scale})`,
      // La miniatura de una tira solo enseña su principio.
      clipPath: `inset(0 0 ${Math.max(0, 1 - rect.height / (home.height * scale)) * 100}% 0)`,
    };
  };
  return image.animate([at(from), at(to ?? home)], { duration: to ? 260 : 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: to ? "forwards" : "none" });
}

/** La Imagen adjunta (#82). Con spoiler va borrosa hasta pulsarla; después, pulsarla la abre entera. */
export function Attachment({ url, spoiler, alt, width, height }: { url: string; spoiler: boolean; alt: string } & Partial<Size>) {
  const [covered, setCovered] = useState(spoiler);
  const [viewing, setViewing] = useState(false);
  const [failed, setFailed] = useState(false);
  // Con el tamaño del servidor el sitio queda reservado; las imágenes de antes lo dicen al cargar.
  const [size, setSize] = useState<Size | null>(width && height ? { width, height } : null);
  const thumb = useRef<HTMLSpanElement>(null);
  /** Lo pone el visor: devuelve la imagen a su miniatura antes de cerrarse. */
  const leave = useRef<(() => Promise<unknown>) | null>(null);
  if (failed) return <p className="text-sm text-muted">No se pudo cargar la imagen.</p>;
  const tall = size !== null && isTall(size);

  async function close() {
    const going = leave.current;
    if (!going) return;
    leave.current = null;
    await going();
    setViewing(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => (covered ? setCovered(false) : size && setViewing(true))}
        aria-label={covered ? "Mostrar imagen con spoiler" : `Ampliar: ${alt}`}
        style={size && !tall ? { width: `min(${size.width}px, ${(20 * size.width) / size.height}rem)` } : undefined}
        className={`relative mt-1.5 block max-w-full self-start rounded-lg outline-none transition-transform duration-150 ease-out focus-visible:status-focused active:scale-[0.99] motion-reduce:transition-none ${covered ? "cursor-pointer" : "cursor-zoom-in"}`}
      >
        {/* El recorte del difuminado va dentro: en el contenedor taparía el anillo de foco.
            Con el visor abierto su sitio queda vacío: la imagen está en él. */}
        <span ref={thumb} className={`block overflow-hidden rounded-lg ${viewing ? "invisible" : "bg-default"}`}>
          {/* `img` a secas: el optimizador de Next cachearía una imagen que puede ocultarse. */}
          <img
            src={url}
            alt={alt}
            loading="lazy"
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => setSize((known) => known ?? { width: naturalWidth, height: naturalHeight })}
            onError={() => setFailed(true)}
            style={size && !tall ? { aspectRatio: `${size.width} / ${size.height}` } : undefined}
            className={`${!size ? "h-48 w-40" : tall ? "h-80 w-60 object-cover object-top" : "w-full"} transition-[filter] duration-300 ease-out motion-reduce:transition-none ${covered ? "blur-2xl" : ""}`}
          />
        </span>
        {covered ? (
          <span className={`absolute inset-0 m-auto h-fit w-fit py-0.5 ${cover}`}>Spoiler</span>
        ) : tall && !viewing ? (
          <span className={`absolute bottom-2 left-2 py-0.5 ${cover}`}>Ver completa</span>
        ) : null}
      </button>
      {size ? (
        <Modal.Backdrop isOpen={viewing} onOpenChange={(open) => (open ? setViewing(true) : void close())} className={`dark bg-background motion-safe:animate-[viewer-dim_220ms_ease-out]! ${shown}`}>
          <Modal.Container size="full" className={`animate-none! ${shown}`}>
            <Modal.Dialog aria-label={alt} className="bg-transparent p-0 text-foreground">
              <Viewer url={url} alt={alt} size={size} thumb={thumb} leave={leave} onClose={() => void close()} />
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      ) : null}
    </>
  );
}

/** React Aria monta el Modal oculto hasta el fotograma siguiente: con la miniatura ya vacía, sería un parpadeo. */
const shown = "opacity-100! mask-none! [clip:auto]! [clip-path:none]!";

/**
 * La imagen a pantalla completa: sale de su miniatura y vuelve a ella. Pulsarla la amplía en ese
 * punto y se recorre con el scroll; el pellizco es el del navegador. Con el dedo, arrastrarla
 * arriba o abajo la cierra. Una tira ocupa el ancho y se lee bajando.
 */
function Viewer({
  url,
  alt,
  size,
  thumb,
  leave,
  onClose,
}: {
  url: string;
  alt: string;
  size: Size;
  thumb: RefObject<HTMLElement | null>;
  leave: RefObject<(() => Promise<unknown>) | null>;
  onClose: () => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  /** Ancho en píxeles al ampliar; null = ajustada a la pantalla. */
  const [zoom, setZoom] = useState<number | null>(null);
  /** Pellizcada: el dedo vuelve a ser del navegador, para recorrerla. */
  const [pinched, setPinched] = useState(false);
  const drag = useRef<{ y: number; at: number } | null>(null);
  const tall = isTall(size);
  const draggable = !zoom && !tall && !pinched;
  const ratio = size.width / size.height;
  const fitted = tall ? "min(100vw, 45rem)" : `min(${size.width}px, 100vw, (100dvh - 5rem) * ${ratio})`;

  /** Mueve la imagen sin que, a medio camino, saque las barras de scroll. */
  function move(from: DOMRect, to?: DOMRect) {
    const frame = area.current!;
    frame.style.overflow = "hidden";
    return glide(picture.current!, from, to).finished.then(
      () => {
        if (!to) frame.style.overflow = "";
      },
      () => {}, // Interrumpido: el viaje nuevo se encarga.
    );
  }

  useLayoutEffect(() => {
    if (!still()) void move(thumb.current!.getBoundingClientRect());
    leave.current = async () => {
      if (still()) return;
      const options = { duration: 220, easing: "ease-out", fill: "forwards" } as const;
      backdrop().animate({ backgroundColor: "transparent" }, options);
      bar.current!.animate({ opacity: 0 }, options);
      await move(picture.current!.getBoundingClientRect(), thumb.current!.getBoundingClientRect());
    };
    // Una vez, al abrirse.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El gesto «atrás» de Android cierra la imagen en vez de salir de la página.
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const Watcher = (window as { CloseWatcher?: new () => { onclose: (() => void) | null; destroy: () => void } }).CloseWatcher;
    if (!Watcher) return;
    const watcher = new Watcher();
    watcher.onclose = () => close.current();
    return () => watcher.destroy();
  }, []);
  useEffect(() => {
    const screen = window.visualViewport;
    const sync = () => setPinched((screen?.scale ?? 1) > 1.01);
    screen?.addEventListener("resize", sync);
    return () => screen?.removeEventListener("resize", sync);
  }, []);

  function toggle(event: MouseEvent) {
    const [frame, image] = [area.current!, picture.current!];
    const before = image.getBoundingClientRect();
    // Con el teclado el clic no trae posición: al centro.
    const x = event.detail ? (event.clientX - before.left) / before.width : 0.5;
    const y = event.detail ? (event.clientY - before.top) / before.height : 0.5;
    // Su ancho ya colocada: pulsada en pleno viaje, el que se ve es menor.
    const settled = image.offsetWidth;
    flushSync(() => setZoom(zoom ? null : settled * 2.5));
    frame.scrollTo(x * image.offsetWidth - frame.clientWidth / 2, y * image.offsetHeight - frame.clientHeight / 2);
    if (!still()) void move(before);
  }

  const backdrop = () => area.current!.closest<HTMLElement>("[data-slot=modal-backdrop]")!;
  /** La imagen sigue al dedo y el fondo se aclara con la distancia. */
  function follow(dy: number) {
    const far = Math.min(Math.abs(dy) / window.innerHeight, 1);
    picture.current!.style.transform = dy ? `translateY(${dy}px) scale(${1 - far * 0.2})` : "";
    bar.current!.style.opacity = dy ? String(Math.max(0, 1 - far * 6)) : "";
    backdrop().style.backgroundColor = dy ? `color-mix(in oklab, var(--background) ${100 - far * 110}%, transparent)` : "";
  }
  function release(event: PointerEvent, cancelled = false) {
    const start = drag.current;
    drag.current = null;
    if (!start) return;
    const dy = event.clientY - start.y;
    const speed = Math.abs(dy) / (event.timeStamp - start.at);
    if (!cancelled && (Math.abs(dy) > 110 || (Math.abs(dy) > 24 && speed > 0.4))) return onClose();
    const from = picture.current!.getBoundingClientRect();
    follow(0);
    if (dy && !still()) void move(from);
  }

  return (
    <>
      <div ref={bar} className="flex h-14 shrink-0 items-center justify-between gap-3 pt-[env(safe-area-inset-top)] pr-3 pl-4 box-content">
        <p className="truncate text-sm text-muted">{alt}</p>
        <Modal.CloseTrigger aria-label="Cerrar" className="static size-11 shrink-0" />
      </div>
      <div
        ref={area}
        className={`grid min-h-0 flex-1 overflow-auto overscroll-contain ${draggable ? "touch-pinch-zoom" : ""}`}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
        onPointerDown={(event) => {
          // Un segundo dedo es un pellizco, no un arrastre.
          if (!event.isPrimary) return release(event, true);
          if (draggable && event.pointerType === "touch") drag.current = { y: event.clientY, at: event.timeStamp };
        }}
        onPointerMove={(event) => {
          if (drag.current && event.isPrimary) follow(event.clientY - drag.current.y);
        }}
        onPointerUp={(event) => release(event)}
        onPointerCancel={(event) => release(event, true)}
      >
        <button
          type="button"
          onClick={toggle}
          aria-label={zoom ? "Reducir la imagen" : "Ampliar la imagen"}
          className={`m-auto block outline-none focus-visible:status-focused ${zoom ? "cursor-zoom-out" : "cursor-zoom-in"}`}
        >
          <img
            ref={picture}
            src={url}
            alt={alt}
            draggable={false}
            style={{ width: zoom ?? fitted, aspectRatio: ratio }}
            className="max-w-none"
          />
        </button>
      </div>
    </>
  );
}
