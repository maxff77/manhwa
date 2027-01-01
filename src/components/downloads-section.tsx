"use client";

import {
  AlertDialog,
  Button,
  Card,
  Description,
  Disclosure,
  Dropdown,
  Label,
  ListBox,
  Select,
  Switch,
  toast,
} from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import NextLink from "next/link";
import { useEffect, useState } from "react";

import {
  canDetectWifi,
  type DownloadRecord,
  formatBytes,
  getPreloadCap,
  getPreloadEnabled,
  getProgressMarks,
  getReadMarks,
  isDownloading,
  isReadable,
  listDownloads,
  newDownload,
  PRELOAD_CAPS,
  REASON_LABEL,
  refreshReadMarks,
  setPreloadCap,
  setPreloadEnabled,
  useDownloads,
  useDownloadsFailed,
} from "@/lib/downloads";
import { SeriesCover } from "@/components/series-cover";
import { addDownloads, cancelDownload, discardDownload, removeDownload, removeSeries, useDownloadQueue } from "@/lib/download-queue";
import { chapterNumber, countLabel } from "@/lib/format";
import { exitMs } from "@/lib/motion";
import { pendingProgress } from "@/lib/progress-queue";
import { iosWithoutInstall } from "@/lib/push-client";

const STATE_LABEL: Record<DownloadRecord["state"], string> = {
  pendiente: "Pendiente",
  descargando: "Descargando",
  listo: "Listo",
  desactualizado: "Desactualizado",
  error: "Error",
};

/** Descargas de una Serie, en orden de lectura. */
type SeriesGroup = { slug: string; title: string; rows: DownloadRecord[]; bytes: number };

/**
 * Agrupa por Serie (#52). `rows` llega por actividad reciente: la Serie con la
 * Descarga más reciente va primero y dentro de cada Serie manda el número.
 */
function groupBySeries(rows: DownloadRecord[]): SeriesGroup[] {
  const groups = new Map<string, SeriesGroup>();
  for (const row of rows) {
    const group = groups.get(row.slug) ?? { slug: row.slug, title: row.seriesTitle, rows: [], bytes: 0 };
    group.rows.push(row);
    group.bytes += row.bytes;
    groups.set(row.slug, group);
  }
  for (const group of groups.values()) group.rows.sort((a, b) => a.number - b.number);
  return [...groups.values()];
}

/**
 * «Continuar» (#112): el primer Capítulo legible no Leído; si todos lo están o no
 * se sabe, el primero desde el Progreso, o el primero. `rows` va en orden de lectura.
 */
function nextToRead(rows: DownloadRecord[], read: string[] | undefined, from: number | undefined) {
  const readable = rows.filter(isReadable);
  return (
    (read && readable.find((r) => !read.includes(r.externalId))) ??
    readable.find((r) => from !== undefined && r.number >= from) ??
    readable[0]
  );
}

/** Qué espera confirmación de borrado: un Capítulo o todas las Descargas de una Serie. */
type Confirming = { kind: "one"; row: DownloadRecord } | { kind: "series"; group: SeriesGroup };

/**
 * Pantalla de Descargas (#34, #52, #108, offline-pwa.md): una entrada por Serie
 * que se despliega en sus Capítulos en orden de lectura. El estado es local del
 * dispositivo, así que se lee en el cliente desde IndexedDB; el servidor no sabe
 * qué hay descargado. Borrar solo existe aquí y pide confirmación si la Descarga es manual; sin
 * selección múltiple.
 */
export function DownloadsSection() {
  const stored = useDownloads();
  const queue = useDownloadQueue();
  // Lo que espera turno aún no tiene registro: su fila sale de la Cola.
  const known = new Set(stored?.map((r) => r.chapterId));
  const rows = stored && [
    ...stored,
    ...(queue?.items ?? []).flatMap((i) =>
      known.has(i.chapterId) || i.title === undefined || i.number === undefined
        ? []
        : [newDownload(i.slug, i.externalId, { series: { title: i.title }, chapter: { id: i.chapterId, number: i.number }, pages: [] })],
    ),
  ];
  const unreadable = useDownloadsFailed();
  /** Leídos según lo último que supo el dispositivo (#108). */
  const [read, setRead] = useState<Record<string, string[]>>({});
  /** Progreso conocido (número) y pendiente de enviar (Capítulo), por Serie (#112). */
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<Record<string, string>>({});
  /** Lo que se está borrando ahora: un Capítulo o todas las Descargas de una Serie. */
  const [removing, setRemoving] = useState<Confirming | null>(null);
  /** Una manual nunca se borra sin confirmación (offline-pwa.md). */
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  /** Precarga automática (#35): apagada por defecto; se lee del dispositivo al montar. */
  const [preload, setPreload] = useState(false);
  /** Tope de bytes para automáticas (#35): 500 MB, 1 GB o 2 GB. */
  const [cap, setCap] = useState<number>(1_000_000_000);
  /** El dispositivo dice si hay Wi-Fi; si no, la Precarga no se ofrece (#113). */
  const [wifiKnown, setWifiKnown] = useState(false);
  /** iOS sin instalar (#35): WebKit borra el almacenamiento tras 7 días sin uso. */
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setPreload(getPreloadEnabled());
    setCap(getPreloadCap());
    setIos(iosWithoutInstall());
    setWifiKnown(canDetectWifi());
  }, []);

  const slugs = [...new Set(rows?.map((r) => r.slug))].sort().join(" ");
  useEffect(() => {
    const load = () => {
      setRead(getReadMarks());
      setProgress(getProgressMarks());
    };
    load();
    void pendingProgress().then(setPending);
    if (slugs) void refreshReadMarks(slugs.split(" ")).then(load);
  }, [slugs]);

  /** Filas (por `chapterId`) y Series (por slug) que están saliendo. */
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
  const leave = async <T,>(key: string, erase: () => Promise<T>): Promise<T> => {
    setLeaving((keys) => new Set(keys).add(key));
    await new Promise((resolve) => setTimeout(resolve, exitMs()));
    try {
      return await erase();
    } finally {
      // Tras esta lectura la pantalla ya tiene la lista nueva: lo borrado no reaparece un instante.
      await listDownloads().catch(() => {});
      setLeaving((keys) => new Set([...keys].filter((k) => k !== key)));
    }
  };

  const remove = async (target: Confirming) => {
    setRemoving(target);
    const ok = await (target.kind === "one"
      ? leave(target.row.chapterId, () => removeDownload(target.row.chapterId).then(() => true))
      : leave(target.group.slug, () => removeSeries(target.group.slug))
    ).catch(() => false);
    setRemoving(null);
    // DESIGN.md: un fallo de escritura nunca es silencioso.
    if (!ok) toast.danger("No se pudo borrar toda la Descarga. Inténtalo de nuevo.");
  };

  /** Solo lo manual pregunta (#110): lo automático se puede volver a precargar. */
  const askToRemove = (target: Confirming) => {
    const doomed = target.kind === "one" ? [target.row] : target.group.rows;
    if (doomed.some((r) => r.origin === "manual")) setConfirming(target);
    else void remove(target);
  };

  const total = rows?.reduce((sum, r) => sum + r.bytes, 0) ?? 0;
  const groups = rows ? groupBySeries(rows) : [];

  return (
    <section id="descargas" aria-label="Tus Descargas" className="flex flex-col gap-4">
      {stored && stored.length > 0 ? (
        <p className="text-sm text-muted tabular-nums" data-testid="descargas-uso">
          {countLabel(stored.length)} · {formatBytes(total)}
        </p>
      ) : null}
      {/* Aviso persistente mientras la app no esté instalada (offline-pwa.md §Cuota). */}
      {ios ? (
        <Card className="max-w-xl" data-testid="descargas-ios">
          <Card.Header>
            <h2 className="text-sm leading-6 font-medium text-foreground">
              Instala Suki para no perder tus Descargas
            </h2>
            <Card.Description>
              En iPhone y iPad, Safari borra las Descargas tras 7 días sin abrir la app si no está
              instalada. Compartir → Añadir a pantalla de inicio.
            </Card.Description>
          </Card.Header>
        </Card>
      ) : null}
      {/* Se ofrece una vez hecha la primera Descarga (offline-pwa.md). */}
      {/* También con el ajuste encendido: si el Usuario borra todas las Descargas, el
          interruptor no puede desaparecer con la precarga aún activa. */}
      {wifiKnown && ((stored && stored.length > 0) || preload) ? (
        <Switch
          isSelected={preload}
          onChange={(on) => {
            setPreload(on);
            setPreloadEnabled(on);
          }}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>Precarga automática</Label>
          </Switch.Content>
          <Description>
            Al abrir la app con Wi-Fi, guarda el próximo Capítulo sin leer de tus Series recientes. Al pasar
            el tope se borran las automáticas más antiguas. Las que descargas tú no se tocan.
          </Description>
        </Switch>
      ) : null}
      {wifiKnown && preload ? (
        <Select
          className="w-[256px]"
          data-testid="descargas-tope"
          selectedKey={String(cap)}
          onSelectionChange={(key) => {
            const bytes = Number(key);
            setCap(bytes);
            setPreloadCap(bytes);
          }}
        >
          <Label>Tope de la Precarga</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {PRELOAD_CAPS.map((bytes) => (
                <ListBox.Item key={bytes} id={String(bytes)} textValue={formatBytes(bytes)}>
                  {formatBytes(bytes)}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      ) : null}
      {unreadable ? (
        <Card className="max-w-xl">
          <Card.Header>
            <h2 className="text-sm leading-6 font-medium text-foreground">
              No se pudieron leer tus Descargas
            </h2>
            <Card.Description>
              El navegador no dejó abrir lo guardado en este dispositivo. No se ha borrado nada.
            </Card.Description>
          </Card.Header>
          <Card.Footer>
            <Button variant="secondary" onPress={() => window.location.reload()}>
              Volver a intentarlo
            </Button>
          </Card.Footer>
        </Card>
      ) : !rows ? null : rows.length === 0 ? (
        <Card className="max-w-xl">
          <Card.Header>
            <h2 className="text-sm leading-6 font-medium text-foreground">
              No has descargado ningún Capítulo
            </h2>
            <Card.Description>
              Abre una Serie y pulsa «Seleccionar» para descargar Capítulos y leerlos sin conexión.
            </Card.Description>
          </Card.Header>
          <Card.Footer>
            <NextLink href="/catalogo" className={buttonVariants({ size: "lg" })}>
              Explorar el Catálogo
            </NextLink>
          </Card.Footer>
        </Card>
      ) : (
        <div className="flex max-w-2xl flex-col gap-3">
          {rows.some((r) => r.reason === "cuota") ? (
            <p className="text-sm text-danger" data-testid="descargas-sin-espacio">
              No queda espacio en este dispositivo. Borra Descargas que ya no necesites y vuelve a
              intentarlo.
            </p>
          ) : null}
          {groups.map((group) => {
            const unsent = group.rows.find((r) => r.chapterId === pending[group.slug])?.number;
            const next = nextToRead(group.rows, read[group.slug], unsent ?? progress[group.slug]);
            const groupLeaving = leaving.has(group.slug) || group.rows.every((r) => leaving.has(r.chapterId));
            return (
            <section
              key={group.slug}
              data-testid={`descargas-serie-${group.slug}`}
              aria-label={group.title}
              inert={groupLeaving}
              className={`grid rounded-2xl bg-surface shadow-surface transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none ${groupLeaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`}
            >
              <div className="min-h-0 overflow-hidden">
              <Disclosure>
                <Disclosure.Heading level={2}>
                  <Disclosure.Trigger className="flex min-h-16 w-full items-center gap-4 rounded-2xl px-5 py-3 text-left active:bg-default">
                    <SeriesCover slug={group.slug} title={group.title} rows={stored} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold tracking-tight">{group.title}</span>{" "}
                      <span className="block text-sm text-muted tabular-nums">
                        {countLabel(group.rows.length)} · {formatBytes(group.bytes)}
                      </span>
                    </span>
                    <Disclosure.Indicator />
                  </Disclosure.Trigger>
                </Disclosure.Heading>
                <Disclosure.Content>
                  <Disclosure.Body className="p-0">
                    <ul className="divide-y divide-separator border-y border-separator">
                      {group.rows.map((row) => {
                        const isRead = read[row.slug]?.includes(row.externalId) ?? false;
                        const queued = queue?.chapterIds.has(row.chapterId) ?? false;
                        const active = isDownloading(row.chapterId);
                        const live = queued || active;
                        const unfinished = row.state === "pendiente" || row.state === "descargando";
                        const readable = isReadable(row);
                        const action =
                          row.state === "error"
                            ? "Reintentar"
                            : live
                              ? null
                              : unfinished
                                ? "Reanudar"
                                : row.state === "desactualizado" || row.incoming
                                  ? "Actualizar"
                                  : null;
                        const cancel = () => {
                          // Con copia, o sin haber empezado, cancelar no borra nada (#111).
                          if (readable || row.state === "error" || (queued && !active)) void cancelDownload(row.chapterId);
                          // Interrumpida o retomada: hay Páginas guardadas que perder.
                          else if (!active || row.resumed) askToRemove({ kind: "one", row });
                          // `row` puede ir por detrás: se decide con lo guardado al cortar.
                          else
                            void leave(row.chapterId, () => discardDownload(row.chapterId)).catch(() =>
                              toast.danger("No se pudo cancelar la Descarga. Inténtalo de nuevo."),
                            );
                        };
                        return (
                          <li
                            key={row.chapterId}
                            data-testid={`descarga-${row.externalId}`}
                            inert={leaving.has(row.chapterId)}
                            className={`grid transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none has-[a:active]:bg-default ${leaving.has(row.chapterId) ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`}
                          >
                            <div className="flex min-h-0 items-center gap-2 overflow-hidden pr-3">
                            {/* Toda la fila abre el lector (#108). */}
                            <NextLink
                              href={`/series/${row.slug}/capitulo/${row.externalId}`}
                              className="flex min-h-16 min-w-0 flex-1 flex-col justify-center py-3 pl-5 outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus"
                            >
                              <span className={isRead ? "text-muted" : "font-medium text-foreground"}>
                                Capítulo {chapterNumber.format(row.number)}
                              </span>
                              <span className="text-sm text-muted tabular-nums">
                                {/* Solo las excepciones se nombran: listo y manual es lo normal. */}
                                {row.state === "listo" && !row.reason && !(live && row.incoming) ? null : (
                                  <>
                                    <span className={row.state === "error" || row.reason ? "text-danger" : undefined}>
                                      {live && row.incoming
                                        ? `Actualizando ${row.incoming.done}/${row.incoming.pages.length}`
                                        : row.state === "descargando"
                                          ? live
                                            ? `Descargando ${row.done}/${row.pages.length}`
                                            : "Interrumpido"
                                          : row.state === "listo"
                                            ? "Sin actualizar"
                                            : STATE_LABEL[row.state]}
                                      {row.reason && !live ? ` · ${REASON_LABEL[row.reason]}` : null}
                                    </span>
                                    {" · "}
                                  </>
                                )}
                                {formatBytes(row.bytes)}
                                {row.origin === "auto" ? " · Automática" : null}
                                {isRead ? " · Leído" : null}
                              </span>
                            </NextLink>
                            {action ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                className="relative after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']"
                                isPending={queued}
                                onPress={() =>
                                  void addDownloads(
                                    row.slug,
                                    row.seriesTitle,
                                    [{ id: row.chapterId, externalId: row.externalId, number: row.number }],
                                    { retry: true },
                                  )
                                }
                                aria-label={`${action} la Descarga de ${row.seriesTitle}, Capítulo ${chapterNumber.format(row.number)}`}
                              >
                                {action}
                              </Button>
                            ) : null}
                            {/* Borrar no está a la vista (#110): la fila es para leer. */}
                            <Dropdown>
                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                // 32 px a la vista, 44 px de área táctil; HeroUI no pinta foco en `ghost`.
                                className="relative after:absolute after:-inset-1.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                                isPending={removing?.kind === "one" && removing.row.chapterId === row.chapterId}
                                aria-label={`Acciones de ${row.seriesTitle}, Capítulo ${chapterNumber.format(row.number)}`}
                              >
                                <svg
                                  aria-hidden="true"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.75"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  className="size-4"
                                >
                                  <circle cx="12" cy="5" r="1" />
                                  <circle cx="12" cy="12" r="1" />
                                  <circle cx="12" cy="19" r="1" />
                                </svg>
                              </Button>
                              <Dropdown.Popover placement="bottom end">
                                <Dropdown.Menu
                                  onAction={(key) => {
                                    if (key === "cancel") cancel();
                                    else askToRemove({ kind: "one", row });
                                  }}
                                >
                                  {unfinished || live ? (
                                    <Dropdown.Item id="cancel" textValue="Cancelar">
                                      <Label>Cancelar</Label>
                                    </Dropdown.Item>
                                  ) : null}
                                  {unfinished ? null : (
                                    <Dropdown.Item id="delete" textValue="Borrar" variant="danger">
                                      <Label>Borrar</Label>
                                    </Dropdown.Item>
                                  )}
                                </Dropdown.Menu>
                              </Dropdown.Popover>
                            </Dropdown>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                      <NextLink
                        href={`/series/${group.slug}`}
                        className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
                      >
                        Ver la Serie
                      </NextLink>
                      <Button
                        size="sm"
                        variant="ghost"
                        isPending={removing?.kind === "series" && removing.group.slug === group.slug}
                        // Área táctil de 44 px sin cambiar el tamaño visual (DESIGN.md §Interaction).
                        // HeroUI no pinta foco en `ghost`.
                        className="relative after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-focus"
                        onPress={() => askToRemove({ kind: "series", group })}
                        aria-label={`Borrar todo de esta Serie: ${group.title}`}
                      >
                        Borrar todo de esta Serie
                      </Button>
                    </div>
                  </Disclosure.Body>
                </Disclosure.Content>
              </Disclosure>
              {next ? (
                <div className="px-5 pb-3">
                  <NextLink
                    href={`/series/${group.slug}/capitulo/${next.externalId}`}
                    className={buttonVariants({
                      size: "sm",
                      className: "relative after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']",
                    })}
                    aria-label={`Continuar · Cap. ${chapterNumber.format(next.number)} de ${group.title}`}
                  >
                    Continuar · Cap. {chapterNumber.format(next.number)}
                  </NextLink>
                </div>
              ) : null}
              </div>
            </section>
            );
          })}
        </div>
      )}

      <AlertDialog.Backdrop isOpen={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>
                {confirming?.kind === "series" ? "¿Borrar todo de esta Serie?" : "¿Borrar esta Descarga?"}
              </AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>
                {confirming?.kind === "series"
                  ? `${confirming.group.title}: ${countLabel(confirming.group.rows.length)} (${formatBytes(confirming.group.bytes)}). Sin ellos necesitas conexión para leerlos.`
                  : confirming
                    ? `${confirming.row.seriesTitle}, Capítulo ${chapterNumber.format(confirming.row.number)}. Sin ella necesitas conexión para leerlo.`
                    : ""}
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button
                variant="danger"
                onPress={() => {
                  const target = confirming;
                  setConfirming(null);
                  if (target) void remove(target);
                }}
              >
                Borrar
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </section>
  );
}
