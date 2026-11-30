"use client";

import {
  Button,
  FieldError,
  Form,
  Input,
  Label,
  TextField,
} from "@heroui/react";
import NextLink from "next/link";
import { useState } from "react";

import { AuthHeading, EmailSent, ErrorAlert } from "@/components/auth-parts";
import { authClient } from "@/lib/auth-client";

async function requestReset(email: string): Promise<string | null> {
  const result = await authClient.requestPasswordReset({
    email,
    redirectTo: "/restablecer",
  });
  if (!result.error) return null;
  return result.error.status === 429
    ? "Demasiados intentos. Espera un minuto."
    : "No se pudo enviar el enlace. Inténtalo de nuevo.";
}

/**
 * Solicitud de reset (#28). La respuesta es la misma exista o no la cuenta:
 * nunca se revela si el email está registrado (auth.md).
 */
export function RecoverForm() {
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setPending(true);
    setError(null);
    const failure = await requestReset(email);
    setPending(false);
    if (failure) {
      setError(failure);
      return;
    }
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <EmailSent
        title="Revisa tu email"
        onResend={() => requestReset(sentTo)}
        onReset={() => setSentTo(null)}
      >
        Si existe una cuenta con{" "}
        <strong className="font-medium text-foreground">{sentTo}</strong>,
        enviamos un enlace para elegir una contraseña nueva. Caduca en una hora.
      </EmailSent>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <AuthHeading
        title="Recuperar contraseña"
        lead="Te enviamos un enlace para elegir una contraseña nueva."
      />
      <div className="flex flex-col gap-6">
        {error ? <ErrorAlert>{error}</ErrorAlert> : null}
        <Form className="flex flex-col gap-4" onSubmit={onSubmit}>
          <TextField
            isRequired
            fullWidth
            name="email"
            type="email"
            autoComplete="email"
          >
            <Label>Email</Label>
            <Input
              placeholder="tu@email.com"
              spellCheck={false}
              autoCapitalize="none"
            />
            <FieldError />
          </TextField>
          <Button
            className="mt-2"
            fullWidth
            size="lg"
            isPending={pending}
            type="submit"
          >
            Enviar enlace
          </Button>
        </Form>
        <p className="text-center text-sm text-muted">
          ¿Te acordaste?{" "}
          <NextLink
            className="rounded-sm font-medium text-foreground underline underline-offset-4 outline-none focus-visible:status-focused"
            href="/entrar"
          >
            Volver a entrar
          </NextLink>
        </p>
      </div>
    </div>
  );
}
