"use client";

import {
  AlertDialog,
  Button,
  Card,
  Description,
  Label,
  ListBox,
  Select,
  Switch,
  toast,
} from "@heroui/react";
import NextLink from "next/link";
import { useEffect, useState } from "react";

import {
  type DownloadRecord,
  deleteDownload,
  downloadChapter,
  formatBytes,
  getPreloadCap,
  getPreloadEnabled,
  listDownloads,
  markFailed,
  newDownload,
  purgeEpoch,
  PRELOAD_CAPS,
  setPreloadCap,
  setPreloadEnabled,
} from "@/lib/downloads";
import { chapterNumber } from "@/lib/format";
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

const countLabel = (n: number) => (n === 1 ? "1 Capítulo" : `${n} Capítulos`);

/** Qué espera confirmación de borrado: un Capítulo o todas las Descargas de una Serie. */
type Confirming = { kind: "one"; row: DownloadRecord } | { kind: "series"; group: SeriesGroup };

/**
 * Sección Descargas de la Biblioteca (#34, #52, offline-pwa.md): Descargas
 * agrupadas por Serie con estado por Capítulo, tamaño, uso total y borrar. El
 * estado es local del dispositivo, así que se lee en el cliente desde IndexedDB;
 * el servidor no sabe qué hay descargado. Borrar solo existe aquí y siempre
 * pide confirmación; sin selección múltiple.
 */
export function DownloadsSection() {
  const [rows, setRows] = useState<DownloadRecord[] | null>(null);
  /** Lo que se está borrando ahora: un Capítulo o todas las Descargas de una Serie. */
  const [removing, setRemoving] = useState<Confirming | null>(null);
  /** Una manual nunca se borra sin confirmación (offline-pwa.md). */
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  /** Precarga automática (#35): apagada por defecto; se lee del dispositivo al montar. */
  const [preload, setPreload] = useState(false);
  /** Tope de bytes para automáticas (#35): 500 MB, 1 GB o 2 GB. */
  const [cap, setCap] = useState<number>(1_000_000_000);
  /** iOS sin instalar (#35): WebKit borra el almacenamiento tras 7 días sin uso. */
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setPreload(getPreloadEnabled());
    setCap(getPreloadCap());
    setIos(iosWithoutInstall());
    let alive = true;
    void listDownloads()
      .then((all) => alive && setRows(all))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, []);

  /** Capítulo que se está reintentando ahora (#55). */
  const [retrying, setRetrying] = useState<string | null>(null);

  const retry = async (row: DownloadRecord) => {
    setRetrying(row.chapterId);
    const epoch = purgeEpoch();
    try {
      const res = await fetch(
        `/api/series/${row.slug}/chapters/${encodeURIComponent(row.externalId)}/pages`,
      );
      if (!res.ok) throw new Error(String(res.status));
      const manifest = await res.json();
      if (epoch !== purgeEpoch()) return;
      const done = await downloadChapter(
        { ...newDownload(row.slug, row.externalId, manifest), origin: row.origin },
        (record) =>
          setRows((prev) => prev?.map((r) => (r.chapterId === record.chapterId ? record : r)) ?? prev),
      );
      if (done.state === "error") {
        toast.danger(`No se pudo descargar el Capítulo ${chapterNumber.format(row.number)}. Inténtalo de nuevo.`);
      }
    } catch {
      // DESIGN.md: un fallo nunca es silencioso.
      toast.danger(`No se pudo descargar el Capítulo ${chapterNumber.format(row.number)}. Inténtalo de nuevo.`);
      if (epoch === purgeEpoch()) {
        const failed = await markFailed(row.slug, row.externalId, { id: row.chapterId, number: row.number }, row.seriesTitle);
        if (failed) setRows((prev) => prev?.map((r) => (r.chapterId === failed.chapterId ? failed : r)) ?? prev);
      }
    }
    setRetrying(null);
  };

  const remove = async (target: Confirming) => {
    const doomed = target.kind === "one" ? [target.row] : target.group.rows;
    setRemoving(target);
    // Uno a uno: lo que falla se queda en la lista en vez de aparentar que se borró.
    const gone = new Set<string>();
    for (const row of doomed) {
      const ok = await deleteDownload(row.chapterId).then(
        () => true,
        () => false,
      );
      if (ok) gone.add(row.chapterId);
    }
    setRows((prev) => prev?.filter((r) => !gone.has(r.chapterId)) ?? prev);
    setRemoving(null);
    // DESIGN.md: un fallo de escritura nunca es silencioso.
    if (gone.size < doomed.length) {
      toast.danger("No se pudo borrar toda la Descarga. Inténtalo de nuevo.");
    }
  };

  const total = rows?.reduce((sum, r) => sum + r.bytes, 0) ?? 0;
  const groups = rows ? groupBySeries(rows) : [];

  return (
    <section id="descargas" aria-labelledby="descargas-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="descargas-title" className="text-xl font-semibold tracking-tight">
          Descargas
        </h2>
        {rows && rows.length > 0 ? (
          <p className="text-sm text-muted tabular-nums" data-testid="descargas-uso">
            {countLabel(rows.length)} · {formatBytes(total)}
          </p>
        ) : null}
      </div>
      {/* Aviso persistente mientras la app no esté instalada (offline-pwa.md §Cuota). */}
      {ios ? (
        <Card className="max-w-xl" data-testid="descargas-ios">
          <Card.Header>
            <h3 className="text-sm leading-6 font-medium text-foreground">
              Instala Suki para no perder tus Descargas
            </h3>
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
      {(rows && rows.length > 0) || preload ? (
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
            Descarga el próximo Capítulo de tus Series recientes, solo con Wi-Fi y hasta el tope que elijas.
          </Description>
        </Switch>
      ) : null}
      {preload ? (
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
      {!rows ? null : rows.length === 0 ? (
        <Card className="max-w-xl">
          <Card.Header>
            <h3 className="text-sm leading-6 font-medium text-foreground">
              No has descargado ningún Capítulo
            </h3>
            <Card.Description>
              Abre una Serie y pulsa «Seleccionar» para descargar Capítulos y leerlos sin conexión.
            </Card.Description>
          </Card.Header>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <section
              key={group.slug}
              data-testid={`descargas-serie-${group.slug}`}
              aria-labelledby={`descargas-serie-${group.slug}-title`}
              className="flex flex-col gap-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <h3
                    id={`descargas-serie-${group.slug}-title`}
                    className="text-base font-semibold tracking-tight"
                  >
                    <NextLink
                      href={`/series/${group.slug}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {group.title}
                    </NextLink>
                  </h3>
                  <p className="text-sm text-muted tabular-nums">
                    {countLabel(group.rows.length)} · {formatBytes(group.bytes)}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  isPending={removing?.kind === "series" && removing.group.slug === group.slug}
                  // Área táctil de 44 px sin cambiar el tamaño visual (DESIGN.md §Interaction).
                  className="relative after:absolute after:-inset-y-1.5 after:inset-x-0"
                  onPress={() => setConfirming({ kind: "series", group })}
                  aria-label={`Borrar todo de esta Serie: ${group.title}`}
                >
                  Borrar todo de esta Serie
                </Button>
              </div>
              <ul className="divide-y divide-separator overflow-hidden rounded-2xl bg-surface shadow-surface">
                {group.rows.map((row) => (
                  <li
                    key={row.chapterId}
                    data-testid={`descarga-${row.externalId}`}
                    className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <NextLink
                        href={`/series/${row.slug}/capitulo/${row.externalId}`}
                        className="font-medium text-foreground underline-offset-4 hover:underline"
                      >
                        Capítulo {chapterNumber.format(row.number)}
                      </NextLink>
                      <p className="text-sm text-muted tabular-nums">
                        {row.state === "descargando"
                          ? `Descargando ${row.done}/${row.pages.length}`
                          : <span className={row.state === "error" ? "text-danger" : undefined}>{STATE_LABEL[row.state]}</span>}
                        {" · "}
                        {formatBytes(row.bytes)}
                        {" · "}
                        {row.origin === "auto" ? "Automática" : "Manual"}
                      </p>
                    </div>
                    {row.state === "error" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="relative after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']"
                        isPending={retrying === row.chapterId}
                        isDisabled={retrying !== null}
                        onPress={() => void retry(row)}
                        aria-label={`Reintentar la Descarga de ${row.seriesTitle}, Capítulo ${chapterNumber.format(row.number)}`}
                      >
                        Reintentar
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      isPending={removing?.kind === "one" && removing.row.chapterId === row.chapterId}
                      onPress={() => setConfirming({ kind: "one", row })}
                      aria-label={`Borrar la Descarga de ${row.seriesTitle}, Capítulo ${chapterNumber.format(row.number)}`}
                    >
                      Borrar
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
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
