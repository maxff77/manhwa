"use client";

import { Alert, Button, Description, FieldError, InputGroup, Label, TextField } from "@heroui/react";
import { useState } from "react";

/** Piezas compartidas de las pantallas de cuenta y de Ajustes. */

/** Error de formulario: `role="alert"` para que el lector de pantalla lo anuncie (Alert de HeroUI no lo pone). */
export function ErrorAlert({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    // Plano sobre danger-soft: la tarjeta blanca con sombra de Alert parecía una notificación, no un error.
    <Alert status="danger" role="alert" className="bg-danger-soft shadow-none">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description className="text-foreground">{children}</Alert.Description>
        {action}
      </Alert.Content>
    </Alert>
  );
}

/** Cabecera de las pantallas de cuenta. Vive en el formulario para que «Revisa tu email» la sustituya. */
export function AuthHeading({ title, lead }: { title: string; lead: React.ReactNode }) {
  return (
    <hgroup className="flex flex-col gap-2">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
      <p className="text-pretty text-muted">{lead}</p>
    </hgroup>
  );
}

const icon = {
  "aria-hidden": true,
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  strokeWidth: 1.75,
  viewBox: "0 0 24 24",
  className: "size-4",
} as const;

export function CheckIcon() {
  return (
    <svg {...icon}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** Contraseña con botón de mostrar/ocultar. `labelAction` va a la derecha de la etiqueta. */
export function PasswordField({
  label = "Contraseña",
  name = "password",
  autoComplete,
  description,
  minLength,
  isRequired = true,
  labelAction,
  variant = "primary",
}: {
  label?: string;
  name?: string;
  autoComplete: "current-password" | "new-password";
  description?: string;
  minLength?: number;
  isRequired?: boolean;
  labelAction?: React.ReactNode;
  /** `secondary` dentro de superficies (diálogos, tarjetas), como pide HeroUI. */
  variant?: "primary" | "secondary";
}) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      isRequired={isRequired}
      fullWidth
      name={name}
      type={visible ? "text" : "password"}
      minLength={minLength}
      maxLength={128}
      autoComplete={autoComplete}
      variant={variant}
    >
      <div className="flex items-baseline justify-between gap-3">
        {/* Envuelta en el div, la etiqueta ya no es hija directa del campo: el asterisco se pide a mano. */}
        <Label isRequired={isRequired}>{label}</Label>
        {labelAction}
      </div>
      <InputGroup fullWidth variant={variant}>
        <InputGroup.Input spellCheck={false} autoCapitalize="none" />
        <InputGroup.Suffix className="pe-0">
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
            onPress={() => setVisible((v) => !v)}
          >
            {visible ? (
              <svg {...icon}>
                <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
                <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
                <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
                <path d="m2 2 20 20" />
              </svg>
            ) : (
              <svg {...icon}>
                <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </Button>
        </InputGroup.Suffix>
      </InputGroup>
      {description ? <Description>{description}</Description> : null}
      <FieldError />
    </TextField>
  );
}

/**
 * «Revisa tu email»: sustituye al formulario cuando el enlace salió. Nombra el
 * email y deja reenviar (respeta el rate limit) o volver a escribirlo.
 * `onResend` devuelve el mensaje de error, o null si salió.
 */
export function EmailSent({
  title,
  children,
  onResend,
  onReset,
}: {
  title: string;
  children: React.ReactNode;
  onResend: () => Promise<string | null>;
  onReset: () => void;
}) {
  const [state, setState] = useState<"idle" | "pending" | "resent">("idle");
  const [error, setError] = useState<string | null>(null);

  async function resend() {
    setState("pending");
    setError(null);
    const failure = await onResend();
    setError(failure);
    setState(failure ? "idle" : "resent");
  }

  return (
    <div className="flex flex-col gap-8">
      <div role="status">
        <AuthHeading title={title} lead={children} />
      </div>
      {error ? <ErrorAlert>{error}</ErrorAlert> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" isPending={state === "pending"} onPress={resend}>
          Reenviar enlace
        </Button>
        <Button variant="ghost" onPress={onReset}>
          Usar otro email
        </Button>
        {state === "resent" ? (
          <p role="status" className="flex items-center gap-1.5 text-sm text-foreground">
            <CheckIcon />
            Enlace reenviado
          </p>
        ) : null}
      </div>
    </div>
  );
}
