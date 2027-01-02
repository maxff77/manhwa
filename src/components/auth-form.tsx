"use client";

import {
  Button,
  Description,
  FieldError,
  Form,
  Input,
  InputGroup,
  Label,
  Separator,
  TextField,
} from "@heroui/react";
import NextLink from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import {
  AuthHeading,
  EmailSent,
  ErrorAlert,
  PasswordField,
} from "@/components/auth-parts";
import { TEXT_LINK } from "@/components/text-link";
import { authClient } from "@/lib/auth-client";
import { track } from "@/lib/track";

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
      return "Ese nombre de usuario ya está en uso.";
    case "USERNAME_REQUIRED":
      return "Elige un nombre de usuario.";
    case "INVALID_USERNAME":
      return "Nombre de usuario no válido: 3–20 caracteres, empieza por letra, sin palabras reservadas.";
    case "USERNAME_TOO_SHORT":
    case "USERNAME_TOO_LONG":
      return "El nombre de usuario mide entre 3 y 20 caracteres.";
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
      return "Email o contraseña incorrectos.";
    default:
      if (code?.startsWith("TOO_MANY"))
        return "Demasiados intentos. Espera un minuto.";
      return "No se pudo completar. Inténtalo de nuevo.";
  }
}

/** El rate limit responde 429 sin código de dominio. */
function codeOf(error: { code?: string; status: number }): string | undefined {
  return error.code ?? (error.status === 429 ? "TOO_MANY" : undefined);
}

function next(): string {
  return new URLSearchParams(window.location.search).get("next") ?? "/";
}

/** Un Usuario nuevo pasa por sus gustos (#91) antes de volver a donde iba. */
function throughTastes(): string {
  const to = next();
  return to === "/" ? "/gustos" : `/gustos?next=${encodeURIComponent(to)}`;
}

/** `alta` avisa a /gustos de que la cuenta es nueva (#117). */
function asNewAccount(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}alta=1`;
}

async function sendVerification(email: string): Promise<string | null> {
  const result = await authClient.sendVerificationEmail({
    email,
    callbackURL: throughTastes(),
  });
  return result.error ? mensaje(codeOf(result.error)) : null;
}

type Pending = "email" | "google" | "discord" | "verify" | null;

export function AuthForm({ mode }: { mode: "registro" | "login" }) {
  const registro = mode === "registro";
  const router = useRouter();
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  // Email al que salió el enlace de verificación; con valor, el formulario cede su sitio.
  const [sentTo, setSentTo] = useState<string | null>(null);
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
    // El botón vive en el Alert, fuera de los campos: se lee el input por nombre.
    const email =
      document.querySelector<HTMLInputElement>('input[name="email"]')?.value ??
      "";
    if (!email) {
      setError("Escribe tu email abajo y vuelve a pulsar el botón.");
      return;
    }
    setPending("verify");
    const failure = await sendVerification(email);
    setPending(null);
    if (failure) {
      setError(failure);
      return;
    }
    setSentTo(email);
  }

  async function signInSocial(provider: "google" | "discord") {
    setPending(provider);
    setError(null);
    // El viaje OAuth cruza documentos por diseño: ida al proveedor y vuelta
    // por el callback. No hay navegación de cliente posible; el error vuelve
    // a esta pantalla con ?error= y se traduce arriba.
    await authClient.signIn.social({
      provider,
      callbackURL: next(),
      newUserCallbackURL: asNewAccount(throughTastes()),
      errorCallbackURL: window.location.pathname,
    });
    setPending(null);
  }

  async function onSubmit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    // Volver a la página que inició el registro (auth.md).
    const callbackURL = next();
    setPending("email");
    setError(null);
    setErrorCode(null);
    const result = registro
      ? await authClient.signUp.email({
          email,
          password,
          // Sin nombre, el servidor guarda la parte local del email (auth.ts).
          name: "",
          username: String(data.get("username") ?? ""),
          callbackURL: throughTastes(),
        })
      : // Sin callbackURL en la petición: Better Auth responde `redirect: true`
        // y su cliente hace window.location.href, una recarga completa que
        // desconecta el documento. La navegación la hace el router abajo.
        await authClient.signIn.email({ email, password });
    if (result.error) {
      setPending(null);
      setError(mensaje(codeOf(result.error)));
      return;
    }
    if (registro) {
      track("cuenta-creada");
      setPending(null);
      setSentTo(email);
      return;
    }
    // Navegación de cliente: una recarga completa desconecta el documento y
    // Reticle no puede juzgar el paso (DocumentLostDuringReplay). refresh()
    // re-lee los server components para que la barra muestre la sesión.
    // `pending` sigue activo hasta que la página cambia.
    router.push(callbackURL);
    router.refresh();
  }

  if (sentTo) {
    return (
      <EmailSent
        title="Revisa tu email"
        onResend={() => sendVerification(sentTo)}
        onReset={() => setSentTo(null)}
      >
        Enviamos un enlace de verificación a{" "}
        <strong className="font-medium text-foreground">{sentTo}</strong>.
        Ábrelo para entrar; caduca en una hora.
      </EmailSent>
    );
  }

  const busy = pending !== null;
  // Cambiar entre Entrar y Crear cuenta conserva la vuelta a la página de origen.
  const nextParam = searchParams.get("next");
  const keepNext = nextParam ? `?next=${encodeURIComponent(nextParam)}` : "";

  return (
    <div className="flex flex-col gap-8">
      {registro ? (
        <AuthHeading
          title="Crear cuenta"
          lead="Leer no exige cuenta. Con una, guardas tu Progreso y sigues tus Series."
        />
      ) : (
        <AuthHeading
          title="Entrar"
          lead="Retoma tu lectura donde la dejaste, en cualquier dispositivo."
        />
      )}
      <div className="flex flex-col gap-6">
        {error ? (
          <ErrorAlert
            action={
              errorCode === "account_not_linked" ? (
                <Button
                  className="mt-3"
                  size="sm"
                  variant="danger"
                  isPending={pending === "verify"}
                  onPress={resendVerification}
                >
                  Enviar enlace de verificación
                </Button>
              ) : null
            }
          >
            {error}
          </ErrorAlert>
        ) : null}

        <div className="flex flex-col gap-3">
          <Button
            fullWidth
            size="lg"
            variant="outline"
            isPending={pending === "google"}
            isDisabled={busy && pending !== "google"}
            onPress={() => signInSocial("google")}
          >
            {/* «G» oficial de Google: sus guías de marca piden el logotipo a color. */}
            <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5">
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            Continuar con Google
          </Button>
          <Button
            fullWidth
            size="lg"
            variant="outline"
            isPending={pending === "discord"}
            isDisabled={busy && pending !== "discord"}
            onPress={() => signInSocial("discord")}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="size-5"
            >
              <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
            </svg>
            Continuar con Discord
          </Button>
        </div>

        <div className="flex items-center gap-3">
          <Separator className="flex-1" />
          <span className="text-sm text-muted">o con tu email</span>
          <Separator className="flex-1" />
        </div>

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
          {registro ? (
            <TextField
              isRequired
              fullWidth
              name="username"
              minLength={3}
              maxLength={20}
              autoComplete="username"
            >
              <Label>Nombre de usuario</Label>
              <InputGroup fullWidth>
                <InputGroup.Prefix>@</InputGroup.Prefix>
                <InputGroup.Input
                  placeholder="ana_lectora"
                  spellCheck={false}
                  autoCapitalize="none"
                />
              </InputGroup>
              <Description>
                3–20 caracteres: minúsculas, números y guion bajo. No se puede
                cambiar después.
              </Description>
              <FieldError />
            </TextField>
          ) : null}
          {registro ? (
            <PasswordField
              autoComplete="new-password"
              minLength={8}
              description="Mínimo 8 caracteres."
            />
          ) : (
            <PasswordField
              autoComplete="current-password"
              labelAction={
                <NextLink
                  href="/recuperar"
                  className={`text-sm text-muted ${TEXT_LINK}`}
                >
                  ¿Olvidaste tu contraseña?
                </NextLink>
              }
            />
          )}
          <Button
            className="mt-2"
            fullWidth
            size="lg"
            type="submit"
            isPending={pending === "email"}
            isDisabled={busy && pending !== "email"}
          >
            {registro ? "Crear cuenta" : "Entrar"}
          </Button>
        </Form>

        {/* #104: la aceptación es solo este aviso; cubre también Google y Discord. */}
        <p className="text-center text-sm text-pretty text-muted">
          Al continuar aceptas los{" "}
          <NextLink href="/terminos" className={TEXT_LINK}>
            Términos
          </NextLink>{" "}
          y la{" "}
          <NextLink href="/privacidad" className={TEXT_LINK}>
            Privacidad
          </NextLink>
          .
        </p>

        <p className="text-center text-sm text-muted">
          {registro ? "¿Ya tienes cuenta? " : "¿No tienes cuenta? "}
          <NextLink
            href={`${registro ? "/entrar" : "/registro"}${keepNext}`}
            className={`font-medium text-foreground ${TEXT_LINK}`}
          >
            {registro ? "Entrar" : "Crear cuenta"}
          </NextLink>
        </p>
      </div>
    </div>
  );
}
