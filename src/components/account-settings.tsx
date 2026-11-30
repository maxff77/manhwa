"use client";

import { Alert, AlertDialog, Button, Card, Description, FieldError, Form, Input, Label, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/** Traduce los códigos de Better Auth a mensajes del producto (#27, #28). */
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
    case "INVALID_PASSWORD":
      return "Contraseña incorrecta.";
    case "SESSION_EXPIRED":
      return "Tu sesión es demasiado antigua para borrar la cuenta. Vuelve a entrar e inténtalo de nuevo.";
    case "CREDENTIAL_ACCOUNT_NOT_FOUND":
      return "Esta cuenta no tiene contraseña; entra de nuevo para confirmar que eres tú.";
    default:
      if (code?.startsWith("TOO_MANY")) return "Demasiados intentos. Espera un minuto.";
      return "No se pudo completar. Inténtalo de nuevo.";
  }
}

/**
 * Gestión de cuenta (#28): cerrar sesiones y borrado permanente. El reset de
 * contraseña vive en /recuperar; aquí solo se enlaza.
 */
export function AccountSettings({ email, username }: { email: string; username: string | null }) {
  const router = useRouter();
  const [pending, setPending] = useState<"username" | "others" | "all" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");

  async function onUsername(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending("username");
    setError(null);
    setDone(null);
    const result = await authClient.updateUser({ username: String(data.get("username") ?? "") });
    setPending(null);
    if (result.error) {
      setError(mensaje(result.error.code));
      return;
    }
    // La barra es un server component: sin refresh seguiría mostrando el nombre.
    router.refresh();
  }

  async function revoke(all: boolean) {
    setPending(all ? "all" : "others");
    setError(null);
    setDone(null);
    const result = all ? await authClient.revokeSessions() : await authClient.revokeOtherSessions();
    setPending(null);
    if (result.error) {
      setError(mensaje(result.error.code));
      return;
    }
    if (all) {
      // Esta sesión también cayó: Ajustes ya no tiene sesión que mostrar.
      router.push("/entrar");
      router.refresh();
      return;
    }
    setDone("Las demás sesiones quedaron cerradas");
    // La barra es un server component: sin refresh seguiría mostrando la sesión.
    router.refresh();
  }

  /**
   * El formulario solo valida y abre el diálogo: el borrado es irreversible,
   * así que la petición sale del botón de confirmación, no de este submit.
   */
  function onDelete(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    setDone(null);
    const typedEmail = String(data.get("email") ?? "").trim().toLowerCase();
    // auth.md: la UI pide escribir el email y la contraseña. Cuentas solo
    // OAuth no tienen contraseña: basta una sesión fresca (<1 día).
    if (typedEmail !== email.toLowerCase()) {
      setError("Escribe el email de tu cuenta para confirmar.");
      return;
    }
    setDeletePassword(String(data.get("password") ?? ""));
    setConfirmOpen(true);
  }

  async function confirmDelete() {
    setConfirmOpen(false);
    setPending("delete");
    setError(null);
    const result = await authClient.deleteUser(deletePassword ? { password: deletePassword } : {});
    setPending(null);
    if (result.error) {
      setError(mensaje(result.error.code));
      return;
    }
    // Navegación de cliente: una recarga completa desconecta el documento.
    router.push("/");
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
      {done ? (
        <Alert status="success">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{done}</Alert.Title>
            <Alert.Description>
              Este dispositivo sigue con la sesión iniciada.
            </Alert.Description>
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

      <Card>
        <Card.Header>
          <Card.Title>Sesiones</Card.Title>
          <Card.Description>
            Cierra la sesión en los dispositivos que ya no uses. «Cerrar todas» también cierra este.
          </Card.Description>
        </Card.Header>
        <Card.Footer className="flex flex-wrap gap-2">
          <Button variant="outline" isPending={pending === "others"} onPress={() => revoke(false)}>
            Cerrar las demás sesiones
          </Button>
          <Button variant="secondary" isPending={pending === "all"} onPress={() => revoke(true)}>
            Cerrar todas las sesiones
          </Button>
        </Card.Footer>
      </Card>

      <Card>
        <Card.Header>
          <Card.Title>Contraseña</Card.Title>
          <Card.Description>
            Te enviamos un enlace a {email} para elegir una contraseña nueva.
          </Card.Description>
        </Card.Header>
        <Card.Footer>
          <Button variant="outline" onPress={() => router.push("/recuperar")}>
            Cambiar contraseña
          </Button>
        </Card.Footer>
      </Card>

      <Card>
        <Card.Header>
          <Card.Title>Borrar cuenta</Card.Title>
          <Card.Description>
            Borra tu cuenta, tus Seguimientos, tu Progreso y tus Colecciones de forma permanente. Las Series del Catálogo no se tocan. Escribe tu contraseña para confirmar; si entraste con Google o Discord, basta una sesión reciente.
          </Card.Description>
        </Card.Header>
        <Form onSubmit={onDelete}>
          <Card.Content>
            <div className="flex flex-col gap-4">
              <TextField isRequired fullWidth name="email" type="email" autoComplete="off">
                <Label>Confirma tu email</Label>
                <Input placeholder={email} />
                <FieldError />
              </TextField>
              <TextField fullWidth name="password" type="password" autoComplete="current-password">
                <Label>Confirma tu contraseña</Label>
                <Input />
                <Description>Si entraste con Google o Discord, déjala vacía.</Description>
                <FieldError />
              </TextField>
            </div>
          </Card.Content>
          <Card.Footer className="mt-4">
            <Button variant="danger" type="submit" isPending={pending === "delete"}>
              Borrar mi cuenta
            </Button>
          </Card.Footer>
        </Form>
      </Card>

      <AlertDialog.Backdrop isOpen={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.CloseTrigger />
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <AlertDialog.Heading>¿Borrar tu cuenta definitivamente?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>
                Se borran tu cuenta, tus Seguimientos, tu Progreso y tus Colecciones. No se puede
                deshacer.
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button variant="danger" onPress={confirmDelete}>
                Borrar definitivamente
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}
