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
} from "@heroui/react";
import NextLink from "next/link";
import { useEffect, useState } from "react";

import {
  type DownloadRecord,
  deleteDownload,
  formatBytes,
  getPreloadCap,
  getPreloadEnabled,
  listDownloads,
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

/**
 * Sección Descargas de la Biblioteca (#34, offline-pwa.md): estado por Capítulo,
 * tamaño, uso total y borrar. El estado es local del dispositivo, así que se lee
 * en el cliente desde IndexedDB; el servidor no sabe qué hay descargado.
 */
export function DownloadsSection() {
  const [rows, setRows] = useState<DownloadRecord[] | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  /** Descarga pendiente de confirmar: una manual nunca se borra sin confirmación (offline-pwa.md). */
  const [confirming, setConfirming] = useState<DownloadRecord | null>(null);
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

  const remove = async (row: DownloadRecord) => {
    setRemoving(row.chapterId);
    await deleteDownload(row.chapterId).catch(() => {});
    setRows((prev) => prev?.filter((r) => r.chapterId !== row.chapterId) ?? prev);
    setRemoving(null);
  };

  const total = rows?.reduce((sum, r) => sum + r.bytes, 0) ?? 0;

  return (
    <section id="descargas" aria-labelledby="descargas-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="descargas-title" className="text-xl font-semibold tracking-tight">
          Descargas
        </h2>
        {rows && rows.length > 0 ? (
          <p className="text-sm text-muted tabular-nums" data-testid="descargas-uso">
            {rows.length === 1 ? "1 Capítulo" : `${rows.length} Capítulos`} · {formatBytes(total)}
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
              Descarga un Capítulo desde su menú o desde el lector para leerlo sin conexión.
            </Card.Description>
          </Card.Header>
        </Card>
      ) : (
        <ul className="divide-y divide-separator overflow-hidden rounded-2xl bg-surface shadow-surface">
          {rows.map((row) => (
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
                  {row.seriesTitle} · Capítulo {chapterNumber.format(row.number)}
                </NextLink>
                <p className="text-sm text-muted tabular-nums">
                  {row.state === "descargando"
                    ? `Descargando ${row.done}/${row.pages.length}`
                    : STATE_LABEL[row.state]}
                  {" · "}
                  {formatBytes(row.bytes)}
                  {" · "}
                  {row.origin === "auto" ? "Automática" : "Manual"}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                isPending={removing === row.chapterId}
                onPress={() => setConfirming(row)}
                aria-label={`Borrar la Descarga de ${row.seriesTitle}, Capítulo ${chapterNumber.format(row.number)}`}
              >
                Borrar
              </Button>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog.Backdrop isOpen={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>¿Borrar esta Descarga?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>
                {confirming
                  ? `${confirming.seriesTitle}, Capítulo ${chapterNumber.format(confirming.number)}. Sin ella necesitas conexión para leerlo.`
                  : ""}
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button
                variant="danger"
                isPending={removing === confirming?.chapterId}
                onPress={() => {
                  const row = confirming;
                  setConfirming(null);
                  if (row) void remove(row);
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