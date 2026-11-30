"use client";

import { Alert, Button, Description, FieldError, Form, Input, Label, Separator, TextField } from "@heroui/react";
import NextLink from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { authClient } from "@/lib/auth-client";

/** Traduce los códigos de Better Auth y del callback OAuth a mensajes del producto (#26, #27). */
function mensaje(code: string | undefined): string {
  switch (code) {
    case "email_not_found":
      return "Tu cuenta del proveedor no tiene email. Entra con otro método.";
    case "account_not_linked":
      return "Ese email ya tiene cuenta y no se puede vincular automáticamente. Entra con tu contraseña o verifica tu email primero.";
    case "EMAIL_NOT_VERIFIED":
      return "Verifica tu email antes de entrar. Te reenviamos el enlace.";
    case "USER_ALREADY_EXISTS":
      return "Ya existe una cuenta con ese email.";
    case "USERNAME_IS_ALREADY_TAKEN":
      return "Ese username ya está en uso.";
    case "USERNAME_REQUIRED":
      return "Elige un username.";
    case "INVALID_USERNAME":
      return "Username no válido: 3–20 caracteres, empieza por letra, sin palabras reservadas.";
    case "USERNAME_TOO_SHORT":
    case "USERNAME_TOO_LONG":
      return "El username mide entre 3 y 20 caracteres.";
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
      return "Email o contraseña incorrectos.";
    default:
      if (code?.startsWith("TOO_MANY")) return "Demasiados intentos. Espera un minuto.";
      return "No se pudo completar. Inténtalo de nuevo.";
  }
}

export function AuthForm({ mode }: { mode: "registro" | "login" }) {
  const registro = mode === "registro";
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // El callback OAuth vuelve con ?error=<código> cuando no pudo entrar (#27).
  const searchParams = useSearchParams();
  useEffect(() => {
    const code = searchParams.get("error");
    if (code) {
      setErrorCode(code);
      setError(mensaje(code));
    }
  }, [searchParams]);

  /**
   * `account_not_linked` deja al visitante sin salida: el mensaje dice
   * «verifica tu email» pero no había cómo pedirlo. Este botón pide el enlace
   * para el email que ya escribió en el formulario.
   */
  async function resendVerification() {
    // El botón vive en el Alert, fuera del <form>: se lee el input por nombre.
    const input = document.querySelector<HTMLInputElement>('input[name="email"]');
    const email = input?.value ?? "";
    if (!email) {
      setError("Escribe tu email arriba y vuelve a pulsar el botón.");
      return;
    }
    setPending(true);
    const result = await authClient.sendVerificationEmail({
      email,
      callbackURL: new URLSearchParams(window.location.search).get("next") ?? "/",
    });
    setPending(false);
    if (result.error) {
      setError(mensaje(result.error.code ?? (result.error.status === 429 ? "TOO_MANY" : undefined)));
      return;
    }
    setSent(true);
  }

  async function signInSocial(provider: "google" | "discord") {
    const params = new URLSearchParams(window.location.search);
    setPending(true);
    setError(null);
    // El viaje OAuth cruza documentos por diseño: ida al proveedor y vuelta
    // por el callback. No hay navegación de cliente posible; el error vuelve
    // a esta pantalla con ?error= y se traduce arriba.
    await authClient.signIn.social({
      provider,
      callbackURL: params.get("next") ?? "/",
      errorCallbackURL: window.location.pathname,
    });
    setPending(false);
  }

  async function onSubmit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    // Volver a la página que inició el registro (auth.md).
    const callbackURL = new URLSearchParams(window.location.search).get("next") ?? "/";
    setPending(true);
    setError(null);
    const result = registro
      ? await authClient.signUp.email({
          email,
          password,
          name: String(data.get("name") ?? ""),
          username: String(data.get("username") ?? ""),
          callbackURL,
        })
      : // Sin callbackURL en la petición: Better Auth responde `redirect: true`
        // y su cliente hace window.location.href, una recarga completa que
        // desconecta el documento. La navegación la hace el router abajo.
        await authClient.signIn.email({ email, password });
    setPending(false);
    if (result.error) {
      // El rate limit responde 429 sin código de dominio.
      setError(mensaje(result.error.code ?? (result.error.status === 429 ? "TOO_MANY" : undefined)));
      return;
    }
    if (registro) {
      setSent(true);
      return;
    }
    // Navegación de cliente: una recarga completa desconecta el documento y
    // Reticle no puede juzgar el paso (DocumentLostDuringReplay). refresh()
    // re-lee los server components para que la barra muestre la sesión.
    router.push(callbackURL);
    router.refresh();
  }

  if (sent) {
    return (
      <Alert status="success">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Revisa tu email</Alert.Title>
          <Alert.Description>
            Enviamos un enlace de verificación. Ábrelo para iniciar sesión; caduca en una hora.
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
            {errorCode === "account_not_linked" ? (
              <Button className="mt-2 sm:hidden" size="sm" variant="danger" isPending={pending} onPress={() => resendVerification()}>
                Enviar enlace de verificación
              </Button>
            ) : null}
          </Alert.Content>
          {errorCode === "account_not_linked" ? (
            <Button className="hidden sm:block" size="sm" variant="danger" isPending={pending} onPress={() => resendVerification()}>
              Enviar enlace de verificación
            </Button>
          ) : null}
        </Alert>
      ) : null}
      <TextField isRequired fullWidth name="email" type="email" autoComplete="email">
        <Label>Email</Label>
        <Input placeholder="tu@email.com" />
        <FieldError />
      </TextField>
      {registro ? (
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
      ) : null}
      <TextField
        isRequired
        fullWidth
        name="password"
        type="password"
        minLength={8}
        maxLength={128}
        autoComplete={registro ? "new-password" : "current-password"}
      >
        <Label>Contraseña</Label>
        <Input />
        <Description>Mínimo 8 caracteres.</Description>
        <FieldError />
      </TextField>
      {registro ? (
        <TextField fullWidth name="name" autoComplete="name">
          <Label>Nombre (opcional)</Label>
          <Input />
          <Description>Si lo dejas vacío usamos la parte local de tu email.</Description>
        </TextField>
      ) : null}
      <Button fullWidth isPending={pending} type="submit">
        {registro ? "Crear cuenta" : "Entrar"}
      </Button>
      <div className="flex items-center gap-3">
        <Separator className="flex-1" />
        <span className="text-sm text-muted">o</span>
        <Separator className="flex-1" />
      </div>
      <Button
        fullWidth
        variant="outline"
        isPending={pending}
        onPress={() => signInSocial("google")}
      >
        Continuar con Google
      </Button>
      <Button
        fullWidth
        variant="outline"
        isPending={pending}
        onPress={() => signInSocial("discord")}
      >
        Continuar con Discord
      </Button>
      <p className="text-sm text-muted">
        {registro ? (
          <>
            ¿Ya tienes cuenta?{" "}
            <NextLink className="underline" href="/entrar">
              Entrar
            </NextLink>
          </>
        ) : (
          <>
            ¿Sin cuenta?{" "}
            <NextLink className="underline" href="/registro">
              Crear cuenta
            </NextLink>
            {" · "}
            <NextLink className="underline" href="/recuperar">
              ¿Olvidaste tu contraseña?
            </NextLink>
          </>
        )}
      </p>
    </Form>
  );
}
