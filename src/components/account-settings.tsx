"use client";

import { Alert, Button, Card, Description, FieldError, Form, Input, Label, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/** Traduce los códigos del plugin username a mensajes del producto (#27). */
function mensaje(code: string | undefined): string {
  switch (code) {
    case "USERNAME_IS_ALREADY_TAKEN":
      return "Ese username ya está en uso.";
    case "USERNAME_IS_IMMUTABLE":
      return "El username no se puede cambiar una vez elegido.";
    case "INVALID_USERNAME":
      return "Username no válido: 3–20 caracteres, empieza por letra, sin palabras reservadas.";
    case "USERNAME_TOO_SHORT":
    case "USERNAME_TOO_LONG":
      return "El username mide entre 3 y 20 caracteres.";
    default:
      if (code?.startsWith("TOO_MANY")) return "Demasiados intentos. Espera un minuto.";
      return "No se pudo completar. Inténtalo de nuevo.";
  }
}

/**
 * Username del Usuario de OAuth (#27): entra sin username y lo elige una vez.
 * El plugin `username` lo hace inmutable después (`immutableUsername`).
 */
export function AccountSettings({ username }: { username: string | null }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onUsername(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending("username");
    setError(null);
    const result = await authClient.updateUser({ username: String(data.get("username") ?? "") });
    setPending(null);
    if (result.error) {
      setError(mensaje(result.error.code));
      return;
    }
    // La barra es un server component: sin refresh seguiría mostrando el nombre.
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{error}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {username === null ? (
        <Card>
          <Card.Header>
            <Card.Title>Username</Card.Title>
            <Card.Description>
              Elige tu username para poder comentar. Se elige una sola vez y no se puede cambiar.
            </Card.Description>
          </Card.Header>
          <Form onSubmit={onUsername}>
            <Card.Content>
              <TextField
                isRequired
                fullWidth
                name="username"
                minLength={3}
                maxLength={20}
                autoComplete="username"
              >
                <Label>Username</Label>
                <Input placeholder="ana_lectora" />
                <Description>3–20 caracteres: letras minúsculas, números y guion bajo.</Description>
                <FieldError />
              </TextField>
            </Card.Content>
            <Card.Footer className="mt-4">
              <Button type="submit" isPending={pending === "username"}>
                Guardar username
              </Button>
            </Card.Footer>
          </Form>
        </Card>
      ) : null}
    </div>
  );
}
