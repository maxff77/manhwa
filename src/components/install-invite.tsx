"use client";

import { Button, Sheet } from "@heroui/react";
import { useState, useSyncExternalStore } from "react";

import { canPrompt, closeInvite, getInvite, promptInstall, subscribeInstall } from "@/lib/install";

const OFFLINE = "M12 3v12m0 0-4-4m4 4 4-4M5 21h14";
const BELL = "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0";
const TAP = "M13 2 3 14h9l-1 8 10-12h-9z";
const SHARE = "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13";
const ADD = "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 12h8M12 8v8";
const MENU = "M12 5h.01M12 12h.01M12 19h.01";

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(([d, text], index) => (
        <li
          key={text}
          style={{ transitionDelay: `${80 + index * 50}ms` }}
          className="flex items-center gap-3 transition-[opacity,translate] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-secondary">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-5">
              <path d={d} />
            </svg>
          </span>
          <span className="font-medium text-pretty">{text}</span>
        </li>
      ))}
    </ul>
  );
}

export function InstallInvite() {
  const invite = useSyncExternalStore(subscribeInstall, getInvite, () => null);
  const promptable = useSyncExternalStore(subscribeInstall, canPrompt, () => false);
  const [copied, setCopied] = useState<"ok" | "error" | null>(null);
  if (!invite) return null;
  const { open, platform, reason, proceed } = invite;

  const install = async () => {
    const installed = await promptInstall();
    closeInvite();
    // En Android la app comparte almacenamiento con el navegador: la descarga sigue.
    if (installed) proceed?.();
  };
  const copy = () =>
    navigator.clipboard.writeText(window.location.href).then(
      () => setCopied("ok"),
      () => setCopied("error"),
    );

  return (
    <Sheet isOpen={open} onOpenChange={(next) => !next && closeInvite()}>
      <Sheet.Backdrop>
        <Sheet.Content className="mx-auto max-w-lg">
          <Sheet.Dialog data-testid="invitacion-instalar">
            <Sheet.Handle />
            <Sheet.CloseTrigger aria-label="Cerrar" />
            <Sheet.Header className="items-center gap-3 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element -- icono local ya al tamaño */}
              <img src="/icon-192.png" alt="" width={72} height={72} className="rounded-2xl shadow-surface" />
              <Sheet.Heading className="text-xl font-semibold tracking-tight text-balance">
                {platform === "in-app" ? "Ábrelo en tu navegador para instalar" : "Lleva Suki en tu teléfono"}
              </Sheet.Heading>
              {reason === "download" && platform === "ios" ? (
                <p className="text-sm text-pretty text-muted">
                  Instala antes de descargar: en el navegador, iPhone puede borrar las Descargas tras 7 días sin uso.
                </p>
              ) : null}
            </Sheet.Header>
            <Sheet.Body className="flex flex-col gap-5">
              <Rows
                rows={[
                  [OFFLINE, "Lee sin internet"],
                  [BELL, "Te avisamos de capítulos nuevos"],
                  [TAP, "Entra con un toque"],
                ]}
              />
              {platform === "in-app" ? (
                <p className="text-sm text-pretty text-muted">
                  Aquí no se puede instalar. Copia el enlace y pégalo en Chrome o Safari.
                  {copied === "error" ? <span className="mt-2 block select-all break-all text-foreground">{window.location.href}</span> : null}
                </p>
              ) : null}
              {platform === "ios" || (platform === "android" && !promptable) ? (
                <div className="flex flex-col gap-3 border-t border-separator pt-4">
                  <p className="text-sm text-muted">Para instalarla:</p>
                  <Rows
                    rows={
                      platform === "ios"
                        ? [
                            [SHARE, "1. Toca Compartir en el navegador"],
                            [ADD, "2. Elige «Añadir a pantalla de inicio»"],
                          ]
                        : [
                            [MENU, "1. Abre el menú del navegador"],
                            [ADD, "2. Elige «Instalar app» o «Añadir a pantalla de inicio»"],
                          ]
                    }
                  />
                </div>
              ) : null}
            </Sheet.Body>
            <Sheet.Footer className="flex-col gap-2">
              {platform === "in-app" ? (
                <Button fullWidth size="lg" onPress={copy}>
                  {copied === "ok" ? "Enlace copiado" : "Copiar enlace"}
                </Button>
              ) : platform === "android" && promptable ? (
                <Button fullWidth size="lg" onPress={install}>
                  Instalar
                </Button>
              ) : (
                <Button fullWidth size="lg" onPress={closeInvite}>
                  Entendido
                </Button>
              )}
              {proceed ? (
                <Button
                  fullWidth
                  variant="tertiary"
                  onPress={() => {
                    closeInvite();
                    proceed();
                  }}
                >
                  Descargar de todos modos
                </Button>
              ) : platform === "ios" || (platform === "android" && !promptable) ? null : (
                <Button fullWidth variant="tertiary" onPress={closeInvite}>
                  Ahora no
                </Button>
              )}
            </Sheet.Footer>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}
