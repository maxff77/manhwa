"use client";

import { Alert, Button, Description, FieldError, Form, Input, Label, TextField } from "@heroui/react";
import NextLink from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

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
      <Alert status="danger">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>El enlace no es válido o ya caducó</Alert.Title>
          <Alert.Description>
            Los enlaces duran una hora y solo sirven una vez.{" "}
            <NextLink className="underline" href="/recuperar">
              Pedir otro enlace
            </NextLink>
          </Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }

  if (done) {
    return (
      <Alert status="success">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Contraseña actualizada</Alert.Title>
          <Alert.Description>
            Cerramos tus sesiones en todos los dispositivos.{" "}
            <NextLink className="underline" href="/entrar">
              Entrar
            </NextLink>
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
      <TextField
        isRequired
        fullWidth
        name="newPassword"
        type="password"
        minLength={8}
        maxLength={128}
        autoComplete="new-password"
      >
        <Label>Contraseña nueva</Label>
        <Input />
        <Description>Mínimo 8 caracteres.</Description>
        <FieldError />
      </TextField>
      <Button fullWidth isPending={pending} type="submit">
        Guardar contraseña
      </Button>
    </Form>
  );
}
