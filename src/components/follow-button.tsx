"use client";

import { Alert, Button, Switch, toast } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { pushMessage, subscribeToPush, type PushResult } from "@/lib/push-client";
import { track } from "@/lib/track";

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
  const send = (init: RequestInit) =>
    startTransition(async () => {
      const res = await fetch(`/api/series/${slug}/follow`, init).catch(() => null);
      if (!res?.ok) toast.danger("No se pudo guardar el cambio. Inténtalo de nuevo.");
      router.refresh();
    });

  /** Un solo camino para Seguir y para reactivar las alertas del interruptor. */
  const askPush = async () => {
    try {
      const result = await subscribeToPush();
      setPushNotice(result.kind === "subscribed" ? null : result);
    } catch {
      setPushNotice({ kind: "failed" });
    }
  };

  // El permiso se pide SOLO tras este clic, nunca al cargar la página
  // (alerts.md §Permiso). El Seguimiento se guarda igual si se deniega.
  const followAndAsk = () =>
    startTransition(async () => {
      const res = await fetch(`/api/series/${slug}/follow`, { method: "PUT" }).catch(() => null);
      if (res?.ok) {
        if (res.headers.has("Follow-Created")) track("seguimiento");
        await askPush();
      } else toast.danger("No se pudo seguir la Serie. Inténtalo de nuevo.");
      router.refresh();
    });

  if (!following) {
    return (
      // `contents`: el botón ocupa su celda junto a Colecciones; el texto y el aviso, la fila de debajo.
      <div className="contents">
        {/* alerts.md §Permiso: la explicación corta va ANTES del clic, para que
            el diálogo del navegador no llegue sin contexto. Nunca se pide al cargar. */}
        <p className="order-last col-span-full text-xs text-pretty text-muted max-lg:text-center">
          Al seguir, este dispositivo te avisa de los Capítulos nuevos. El navegador pedirá permiso.
        </p>
        <Button
          data-testid="seguir-serie"
          variant="secondary"
          size="lg"
          fullWidth
          isPending={pending}
          onPress={followAndAsk}
        >
          <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4z" /></svg>
          Seguir
        </Button>
        <PushNotice notice={pushNotice} />
      </div>
    );
  }

  return (
    <div className="contents">
      <Button
        data-testid="seguir-serie"
        variant="secondary"
        size="lg"
        fullWidth
        isPending={pending}
        onPress={() => send({ method: "DELETE" })}
      >
        <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4z" /><path d="m9 10 2 2 4-4" /></svg>
        Siguiendo
      </Button>
      <Switch
        className="order-last col-span-full py-1.5"
        isSelected={selected}
        isDisabled={pending}
        onChange={(next) => {
          setSelected(next);
          startTransition(async () => {
            const res = await fetch(`/api/series/${slug}/follow`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ alerts: next }),
            }).catch(() => null);
            if (!res?.ok) {
              setSelected(!next);
              toast.danger("No se pudo guardar el cambio. Inténtalo de nuevo.");
            }
            else if (next) await askPush(); // Encender vuelve a pedir el permiso (alerts.md §Permiso).
            // Sin respuesta no hay red: el refresh acaba en recarga completa y se lleva el aviso.
            if (res) router.refresh();
          });
        }}
      >
        {/* Anatomía documentada (switch.mdx): Control DENTRO de Content.
            Content es el SwitchButton que lleva el rol switch; sin él solo
            hay spans decorativos y ningún control accesible. */}
        <Switch.Content className="w-full justify-between text-sm lg:text-[0.8125rem]">
          Alertas de Capítulos nuevos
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
  if (!notice || notice.kind === "subscribed") return null;
  const text = pushMessage(notice);
  return (
    <Alert status="warning" role="status" className="order-last col-span-full">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description className="text-foreground">{text}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}
