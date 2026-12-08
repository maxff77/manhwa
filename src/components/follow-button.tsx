"use client";

import { Alert, Button, Switch } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { subscribeToPush, type PushResult } from "@/lib/push-client";

/**
 * Seguir / dejar de seguir una Serie (#30). El estado inicial lo resuelve el
 * servidor; tras cada cambio la página se vuelve a pintar desde él. Las
 * alertas solo se ofrecen mientras se sigue (alerts.md).
 */
export function FollowButton({
  slug,
  following,
  alerts,
}: {
  slug: string;
  following: boolean;
  alerts: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // El interruptor es controlado por el prop del servidor: sin copia local,
  // pulsarlo no lo movía hasta que llegaba el refresh y parecía muerto.
  const [selected, setSelected] = useState(alerts);
  useEffect(() => setSelected(alerts), [alerts]);
  const [pushNotice, setPushNotice] = useState<PushResult | null>(null);
  // ponytail: sin aviso de error; un fallo deja el estado como estaba tras refrescar.
  const send = (init: RequestInit) =>
    startTransition(async () => {
      await fetch(`/api/series/${slug}/follow`, init);
      router.refresh();
    });

  // El permiso se pide SOLO tras este clic, nunca al cargar la página
  // (alerts.md §Permiso). El Seguimiento se guarda igual si se deniega.
  const followAndAsk = () =>
    startTransition(async () => {
      await fetch(`/api/series/${slug}/follow`, { method: "PUT" });
      try {
        const result = await subscribeToPush();
        setPushNotice(result.kind === "subscribed" ? null : result);
      } catch {
        setPushNotice({ kind: "unsupported" });
      }
      router.refresh();
    });

  if (!following) {
    return (
      <div className="col-span-2 flex flex-col gap-2 lg:col-span-1">
        <Button
          data-testid="seguir-serie"
          variant="secondary"
          size="lg"
          fullWidth
          isPending={pending}
          onPress={followAndAsk}
          className="lg:w-auto lg:px-6"
        >
          <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4z" /></svg>
          Seguir
        </Button>
        <PushNotice notice={pushNotice} />
      </div>
    );
  }

  return (
    <div className="col-span-2 flex items-center gap-3 lg:col-span-1">
      <Button
        data-testid="seguir-serie"
        variant="secondary"
        size="lg"
        isPending={pending}
        onPress={() => send({ method: "DELETE" })}
        className="lg:px-6"
      >
        <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4z" /><path d="m9 10 2 2 4-4" /></svg>
        Siguiendo
      </Button>
      <Switch
        aria-label="Alertas de Capítulos nuevos"
        isSelected={selected}
        isDisabled={pending}
        onChange={(next) => {
          setSelected(next);
          startTransition(async () => {
            await fetch(`/api/series/${slug}/follow`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ alerts: next }),
            });
            // Reintentar desde Ajustes (alerts.md §Permiso): encender las
            // alertas vuelve a pedir el permiso y registra el dispositivo.
            if (next) {
              try {
                const result = await subscribeToPush();
                setPushNotice(result.kind === "subscribed" ? null : result);
              } catch {
                setPushNotice({ kind: "unsupported" });
              }
            }
            router.refresh();
          });
        }}
      >
        {/* Anatomía documentada (switch.mdx): Control DENTRO de Content.
            Content es el SwitchButton que lleva el rol switch; sin él solo
            hay spans decorativos y ningún control accesible. */}
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
      </Switch>
    </div>
  );
}

/**
 * Aviso cuando el dispositivo no puede recibir Alertas (#33). El Seguimiento
 * ya quedó guardado: esto explica qué falta, no deshace nada.
 */
function PushNotice({ notice }: { notice: PushResult | null }) {
  if (!notice) return null;
  const text =
    notice.kind === "ios-install"
      ? "Para recibir Alertas en iPhone o iPad, instala Suki en la pantalla de inicio: Compartir → Añadir a pantalla de inicio. Luego vuelve a activar las alertas."
      : notice.kind === "denied"
        ? "Este navegador tiene bloqueadas las Alertas. Puedes permitirlas en los ajustes del sitio y volver a activarlas."
        : notice.kind === "no-key"
          ? "Las Alertas aún no están configuradas en este servidor."
          : "Este navegador no admite Alertas Web Push. Seguirás viendo los Capítulos nuevos en tu Biblioteca.";
  return (
    <Alert status="warning" role="status" className="lg:max-w-md">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description className="text-foreground">{text}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}
