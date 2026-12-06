"use client";

import { Button, InputGroup, Label, Popover, Switch, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

/**
 * Panel «Compartir» de la Colección (#48, #49): activar el enlace lo crea,
 * desactivarlo lo mata y reactivarlo da uno nuevo. «Copiar» confirma con
 * «Copiado»; en el móvil, «Enviar…» abre el menú de compartir del teléfono.
 */
export function CollectionShare({ id, name, shareId }: { id: string; name: string; shareId: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // El servidor manda el shareId tras cada refresh; copia local para que el
  // interruptor y la URL respondan al instante.
  const [share, setShare] = useState(shareId);
  useEffect(() => setShare(shareId), [shareId]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  // El origen y el menú nativo solo existen en el navegador: leerlos durante el
  // render rompe el SSR. Hasta montar, el campo muestra la ruta relativa.
  const [origin, setOrigin] = useState("");
  const [canSend, setCanSend] = useState(false);
  useEffect(() => {
    setOrigin(window.location.origin);
    setCanSend(typeof navigator.share === "function");
  }, []);

  const toggle = (next: boolean) =>
    startTransition(async () => {
      setError(null);
      const response = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shared: next }),
      });
      if (!response.ok) {
        setError("No se pudo actualizar el enlace");
        return;
      }
      const body = (await response.json()) as { shareId: string | null };
      setShare(body.shareId);
      setCopied(false);
      router.refresh();
    });

  const url = share ? `${origin}/compartida/${share}` : null;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setError(null);
      setCopied(true);
    } catch {
      // El navegador niega el portapapeles sin foco o sin permiso: el enlace
      // sigue en un campo de solo lectura, así que se puede copiar a mano.
      setError("No se pudo copiar; selecciona el enlace y cópialo a mano");
    }
  };

  // Fundido cruzado con 2 px de desenfoque entre «Copiar» y «Copiado».
  const swap = "col-start-1 row-start-1 transition-[opacity,filter] duration-200 ease-out motion-reduce:transition-none";

  return (
    <Popover>
      <Button variant="secondary" data-testid="compartir-coleccion">
        Compartir
      </Button>
      <Popover.Content placement="bottom end" className="w-[min(24rem,calc(100vw-2rem))]">
        <Popover.Dialog className="flex flex-col gap-4">
          <Popover.Heading className="text-base font-semibold">Compartir «{name}»</Popover.Heading>
          <Switch data-testid="interruptor-compartir" isSelected={Boolean(share)} isReadOnly={pending} onChange={toggle}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              Compartir con enlace
            </Switch.Content>
          </Switch>
          {url ? (
            <>
              <TextField fullWidth value={url} isReadOnly>
                <Label className="sr-only">Enlace público de la Colección</Label>
                <InputGroup fullWidth>
                  <InputGroup.Input data-testid="enlace-compartido" />
                  <InputGroup.Suffix className="pe-0">
                    <Button size="sm" variant="ghost" data-testid="copiar-enlace" onPress={() => copy(url)}>
                      <span className="grid">
                        <span aria-hidden={copied} className={`${swap} ${copied ? "opacity-0 blur-[2px]" : ""}`}>
                          Copiar
                        </span>
                        <span aria-hidden={!copied} className={`${swap} ${copied ? "" : "opacity-0 blur-[2px]"}`}>
                          Copiado
                        </span>
                      </span>
                    </Button>
                  </InputGroup.Suffix>
                </InputGroup>
              </TextField>
              {canSend ? (
                <Button
                  variant="secondary"
                  fullWidth
                  onPress={() => navigator.share({ title: name, url }).catch(() => {})}
                >
                  Enviar…
                </Button>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted">Solo tú la ves. Con el enlace, cualquiera puede verla sin cuenta.</p>
          )}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
