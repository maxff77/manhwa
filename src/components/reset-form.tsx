"use client";

import { Alert, Button, Form } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import NextLink from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { ErrorAlert, PasswordField } from "@/components/auth-parts";
import { authClient } from "@/lib/auth-client";

/** Resultado final del reset: texto y una sola salida, como botón. */
function Outcome({
  status,
  title,
  children,
  href,
  action,
}: {
  status: "success" | "danger";
  title: string;
  children: React.ReactNode;
  href: string;
  action: string;
}) {
  return (
    <div className="flex flex-col gap-6">
      <Alert status={status} role={status === "danger" ? "alert" : "status"}>
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>{title}</Alert.Title>
          <Alert.Description>{children}</Alert.Description>
        </Alert.Content>
      </Alert>
      <NextLink href={href} className={buttonVariants({ size: "lg", fullWidth: true })}>
        {action}
      </NextLink>
    </div>
  );
}

/**
 * Elección de contraseña nueva (#28). El token llega en la query tras el
 * callback del enlace; `error=INVALID_TOKEN` significa caducado o consumido.
 */
export function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token");
  const invalido = !token || params.get("error") === "INVALID_TOKEN";
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await authClient.resetPassword({
      newPassword: String(data.get("newPassword") ?? ""),
      token: token ?? "",
    });
    setPending(false);
    if (result.error) {
      setError(
        result.error.code === "INVALID_TOKEN"
          ? "El enlace no es válido o ya caducó. Pide otro."
          : "No se pudo guardar la contraseña. Inténtalo de nuevo.",
      );
      return;
    }
    setDone(true);
  }

  if (invalido) {
    return (
      <Outcome status="danger" title="El enlace no es válido o ya caducó" href="/recuperar" action="Pedir otro enlace">
        Los enlaces duran una hora y solo sirven una vez.
      </Outcome>
    );
  }

  if (done) {
    return (
      <Outcome status="success" title="Contraseña actualizada" href="/entrar" action="Entrar">
        Cerramos tus sesiones en todos los dispositivos. Entra con tu contraseña nueva.
      </Outcome>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? <ErrorAlert>{error}</ErrorAlert> : null}
      <Form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <PasswordField
          label="Contraseña nueva"
          name="newPassword"
          autoComplete="new-password"
          minLength={8}
          description="Mínimo 8 caracteres."
        />
        <Button className="mt-2" fullWidth size="lg" isPending={pending} type="submit">
          Guardar contraseña
        </Button>
      </Form>
    </div>
  );
}
