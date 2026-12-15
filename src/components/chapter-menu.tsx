"use client";

import { AlertDialog, Button, Dropdown, Label, toast } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import {
  type DownloadRecord,
  deleteDownload,
  downloadChapter,
  getDownload,
  newDownload,
  reconcileDownload,
} from "@/lib/downloads";

/**
 * Menú «⋯» de una casilla de Capítulo en la página de la Serie (#41): marcar o
 * desmarcar como Leído, marcar los anteriores (con confirmación) y Descargar
 * (#34). Tras cada cambio de Leído la página se vuelve a pintar del servidor.
 *
 * La Descarga es un ítem de acción normal, no un botón dentro del ítem: un
 * <button> anidado en un menuitem roba el teclado y el clic al menú de React
 * Aria. El estado vive aquí porque el menú cierra al activar el ítem y el
 * progreso tiene que sobrevivir a ese cierre.
 */
export function ChapterMenu({
  slug,
  externalId,
  label,
  read,
  unreadBefore,
}: {
  slug: string;
  externalId: string;
  /** «Capítulo 12». */
  label: string;
  read: boolean;
  /** Capítulos anteriores aún no Leídos. */
  unreadBefore: number;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const url = `/api/series/${slug}/chapters/${externalId}/read`;
  const [download, setDownload] = useState<DownloadRecord | null>(null);
  const [downloading, setDownloading] = useState(false);
  /** Manifiesto fresco de la última apertura del menú: volver a descargar un
   * Capítulo `desactualizado` parte de él, no de la copia vieja. */
  const manifestRef = useRef<Parameters<typeof newDownload>[2] | null>(null);
  /** Una Descarga manual nunca se borra sin confirmación (offline-pwa.md). */
  const [confirmDelete, setConfirmDelete] = useState(false);

  // El manifiesto se pide al ABRIR el menú, no al montar la casilla: una Serie
  // con 200 Capítulos dispararía 200 sincronizaciones contra la Fuente solo por
  // pintarse. Trae el id interno del Capítulo y sus Páginas, que es lo que la
  // Descarga guarda.
  const openMenu = async (open: boolean) => {
    // Se revalida en CADA apertura, no solo la primera: con `download` ya
    // cargado el menú nunca volvía a pedir el manifiesto y un Capítulo que la
    // Fuente cambió se quedaba «Listo» para siempre.
    if (!open || downloading) return;
    const res = await fetch(
      `/api/series/${slug}/chapters/${encodeURIComponent(externalId)}/pages`,
    ).catch(() => null);
    if (!res?.ok) return;
    const manifest = await res.json();
    manifestRef.current = manifest;
    const saved = await getDownload(manifest.chapter.id);
    // Con red se revalida (offline-pwa.md): si la Fuente cambió las Páginas,
    // el Capítulo pasa a `desactualizado` y se ofrece volver a descargarlo.
    setDownload(
      saved
        ? await reconcileDownload(saved, manifest.pages)
        : newDownload(slug, externalId, manifest),
    );
  };

  const startDownload = async () => {
    if (!download || downloading) return;
    setDownloading(true);
    try {
      // Volver a descargar un Capítulo `desactualizado` parte del manifiesto
      // fresco que trajo openMenu, no de la copia vieja: si no, las Páginas
      // nuevas nunca se piden. Sin manifiesto (menú sin red) se reintenta con
      // la copia que ya hay.
      const base = manifestRef.current ?? {
        series: { title: download.seriesTitle },
        chapter: { id: download.chapterId, number: download.number },
        pages: download.pages,
      };
      const fresh = newDownload(slug, externalId, base);
      setDownload(await downloadChapter({ ...fresh, origin: download.origin }, setDownload));
    } catch {
      setDownload({ ...download, state: "error" });
    }
    setDownloading(false);
  };

  const removeDownload = async () => {
    if (!download) return;
    await deleteDownload(download.chapterId);
    setDownload({ ...download, state: "pendiente", done: 0, bytes: 0 });
  };

  const downloadLabel = !download
    ? ""
    : download.state === "listo"
      ? "Borrar la Descarga"
      : download.state === "desactualizado"
        ? "Desactualizado · Volver a descargar"
        : download.state === "descargando"
          ? `Descargando ${download.done}/${download.pages.length}`
          : download.state === "error"
            ? "Error · Reintentar Descarga"
            : "Descargar";

  const send = (method: "PUT" | "DELETE", query = "") =>
    startTransition(async () => {
      const res = await fetch(url + query, { method }).catch(() => null);
      if (!res?.ok) toast.danger("No se pudo guardar el cambio. Inténtalo de nuevo.");
      router.refresh();
      setConfirming(false);
    });

  const heading = unreadBefore === 1 ? "1 Capítulo como leído" : `${unreadBefore} Capítulos como leídos`;

  return (
    <>
      <Dropdown onOpenChange={(open) => void openMenu(open)}>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={`Acciones del ${label}`}
          // Puntos en vertical: caben junto a números largos («17,15», «1234») en la casilla de 76 px.
          // Color y hover del <li>: el gris de `ghost` dejaba los puntos blancos sin contraste en «Nuevo».
          className="absolute top-1.5 right-0.5 size-6 min-w-6 rounded-md text-current after:absolute after:-inset-2.5 after:content-[''] hover:bg-current/10"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="size-4">
            <circle cx="8" cy="3" r="1.25" />
            <circle cx="8" cy="8" r="1.25" />
            <circle cx="8" cy="13" r="1.25" />
          </svg>
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu
            onAction={(key) => {
              if (key === "previous") setConfirming(true);
              else if (key === "toggle") send(read ? "DELETE" : "PUT");
              else if (key === "download") {
                if (download?.state === "listo") setConfirmDelete(true);
                else void startDownload();
              }
            }}
            disabledKeys={downloading ? ["download"] : []}
          >
            <Dropdown.Item id="toggle" textValue={read ? "Desmarcar como leído" : "Marcar como leído"}>
              <Label>{read ? "Desmarcar como leído" : "Marcar como leído"}</Label>
            </Dropdown.Item>
            {/* La Descarga vive en el menú: la casilla de 76 px no admite otro botón. */}
            {download ? (
              <Dropdown.Item id="download" textValue={`${downloadLabel} el ${label}`}>
                <Label>{downloadLabel}</Label>
              </Dropdown.Item>
            ) : null}
            {unreadBefore > 0 ? (
              <Dropdown.Item id="previous" textValue="Marcar anteriores como leídos">
                <Label>Marcar anteriores como leídos</Label>
              </Dropdown.Item>
            ) : null}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>

      <AlertDialog.Backdrop isOpen={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>¿Marcar {heading}?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>Todos los anteriores al {label}. Puedes desmarcarlos uno a uno.</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button isPending={pending} onPress={() => send("PUT", "?previous=1")}>
                Marcar
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>

      <AlertDialog.Backdrop isOpen={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>¿Borrar esta Descarga?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>{label}. Sin ella necesitas conexión para leerlo.</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button
                variant="danger"
                onPress={() => {
                  setConfirmDelete(false);
                  void removeDownload();
                }}
              >
                Borrar
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </>
  );
}
