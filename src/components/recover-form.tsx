"use client";

import { Alert, Button, Form, Input, Label, TextField } from "@heroui/react";
import NextLink from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/**
 * Solicitud de reset (#28). La respuesta es la misma exista o no la cuenta:
 * nunca se revela si el email está registrado (auth.md).
 */
export function RecoverForm() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await authClient.requestPasswordReset({
      email: String(data.get("email") ?? ""),
      redirectTo: "/restablecer",
    });
    setPending(false);
    if (result.error) {
      setError(
        result.error.status === 429
          ? "Demasiados intentos. Espera un minuto."
          : "No se pudo enviar el enlace. Inténtalo de nuevo.",
      );
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <Alert status="success">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Revisa tu email</Alert.Title>
          <Alert.Description>
            Si existe una cuenta con ese email, enviamos un enlace para elegir una contraseña nueva. Caduca en una hora.
          </Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }

  return (
    <Form className="flex flex-col gap-4" onSubmit={onSubmit}>
      {error ? (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{error}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      <TextField isRequired fullWidth name="email" type="email" autoComplete="email">
        <Label>Email</Label>
        <Input placeholder="tu@email.com" />
      </TextField>
      <Button fullWidth isPending={pending} type="submit">
        Enviar enlace
      </Button>
      <p className="text-sm text-muted">
        <NextLink className="underline" href="/entrar">
          Volver a entrar
        </NextLink>
      </p>
    </Form>
  );
}
