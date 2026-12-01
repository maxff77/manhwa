"use client";

import { Button, Switch } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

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
  // ponytail: sin aviso de error; un fallo deja el estado como estaba tras refrescar.
  const send = (init: RequestInit) =>
    startTransition(async () => {
      await fetch(`/api/series/${slug}/follow`, init);
      router.refresh();
    });

  if (!following) {
    return (
      <Button
        data-testid="seguir-serie"
        variant="secondary"
        size="lg"
        fullWidth
        isPending={pending}
        onPress={() => send({ method: "PUT" })}
        className="lg:w-auto lg:px-6"
      >
        Seguir
      </Button>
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
        Siguiendo
      </Button>
      <Switch
        aria-label="Alertas de Capítulos nuevos"
        isSelected={selected}
        isDisabled={pending}
        onChange={(next) => {
          setSelected(next);
          send({
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ alerts: next }),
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