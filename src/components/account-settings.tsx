"use client";

import { Alert, AlertDialog, Avatar, Button, Chip, Description, FieldError, Form, Input, InputGroup, Label, Switch, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";

import { closeSession } from "@/app/ajustes/actions";
import { ErrorAlert, PasswordField } from "@/components/auth-parts";
import { authClient } from "@/lib/auth-client";
import { codeOf, mensaje } from "@/lib/auth-messages";
import { purgeDownloadQueue } from "@/lib/download-queue";
import { purgeDownloads } from "@/lib/downloads";
import { installPlatform, offerInstall, subscribeInstall } from "@/lib/install";
import { purgeProgressQueue } from "@/lib/progress-queue";
import { enableCommentPush, pushMessage, setCommentPush, subscribeToPush, unsubscribeFromPush } from "@/lib/push-client";

const PROVIDER: Record<string, string> = { credential: "Contraseña", google: "Google", discord: "Discord" };

type Notice = { tone: "success" | "danger"; text: string } | null;

/** Aviso junto a la acción que lo provocó, no arriba del todo. */
function Feedback({ notice }: { notice: Notice }) {
  if (!notice) return null;
  if (notice.tone === "danger") return <ErrorAlert>{notice.text}</ErrorAlert>;
  return (
    <Alert status="success" role="status" className="bg-success-soft shadow-none">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description className="text-foreground">{notice.text}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

function Section({
  id,
  title,
  description,
  children,
  className = "",
}: {
  id: string;
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={`flex flex-col gap-4 ${className}`}>
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        <p className="text-sm text-pretty text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

function DeviceIcon({ device }: { device: string }) {
  const phone = /iPhone|Android/.test(device);
  return (
    <svg
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
      className="size-5 shrink-0 text-muted"
    >
      {phone ? (
        <>
          <rect width="14" height="20" x="5" y="2" rx="2" />
          <path d="M12 18h.01" />
        </>
      ) : (
        <>
          <rect width="20" height="14" x="2" y="3" rx="2" />
          <path d="M8 21h8M12 17v4" />
        </>
      )}
    </svg>
  );
}

export type SessionRow = { id: string; device: string; started: string; current: boolean };

/**
 * Gestión de cuenta (#28): quién eres y cómo entras, sesiones por dispositivo,
 * enlace de contraseña y borrado permanente. El cambio de contraseña sigue
 * siendo por email; aquí solo se pide el enlace.
 */
export function AccountSettings({
  email,
  username,
  name,
  providers,
  sessions,
  commentPush,
}: {
  email: string;
  username: string | null;
  name: string;
  providers: string[];
  sessions: SessionRow[];
  commentPush: boolean;
}) {
  const router = useRouter();
  const installable = useSyncExternalStore(subscribeInstall, () => installPlatform() !== null, () => false);
  const [pending, setPending] = useState<"username" | "signout" | "others" | "password" | "delete" | "alertas" | "comentarios" | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [sessionsNotice, setSessionsNotice] = useState<Notice>(null);
  const [passwordNotice, setPasswordNotice] = useState<Notice>(null);
  const [alertasNotice, setAlertasNotice] = useState<Notice>(null);
  const [pushComentarios, setPushComentarios] = useState(commentPush);
  const [comentariosNotice, setComentariosNotice] = useState<Notice>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [emailMismatch, setEmailMismatch] = useState(false);

  const hasPassword = providers.includes("credential");
  const social = providers.filter((p) => p !== "credential").map((p) => PROVIDER[p] ?? p);
  const others = sessions.filter((s) => !s.current).length;
  const display = username ? `@${username}` : name;

  async function onUsername(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending("username");
    setUsernameError(null);
    const result = await authClient.updateUser({ username: String(data.get("username") ?? "") });
    setPending(null);
    if (result.error) {
      setUsernameError(mensaje(codeOf(result.error)));
      return;
    }
    // La barra es un server component: sin refresh seguiría mostrando el nombre.
    router.refresh();
  }

  async function signOut() {
    setPending("signout");
    // alerts.md: al cerrar sesión se da de baja la suscripción push del
    // dispositivo. Antes del signOut: después ya no hay sesión y el DELETE
    // respondería 401, dejando el endpoint apuntando a esta cuenta.
    try {
      await unsubscribeFromPush();
    } catch {
      // ponytail: best-effort; el cierre de sesión no se bloquea por esto.
    }
    // offline-pwa.md: cerrar sesión explícitamente purga las Descargas y su
    // manifiesto. Best-effort: un fallo del almacenamiento local no bloquea el
    // cierre de sesión.
    try {
      await purgeDownloads();
    } catch {
      // ponytail: best-effort, igual que la baja push.
    }
    // Aparte: si la purga de Descargas falla, las colas igual se descartan.
    await purgeDownloadQueue();
    await purgeProgressQueue();
    await authClient.signOut();
    // Navegación de cliente: una recarga completa desconecta el documento.
    router.push("/");
    router.refresh();
  }

  function close(row: SessionRow) {
    setClosing(row.id);
    setSessionsNotice(null);
    startTransition(async () => {
      await closeSession(row.id);
      setClosing(null);
      setSessionsNotice({ tone: "success", text: `Sesión cerrada en ${row.device}.` });
    });
  }

  async function closeOthers() {
    setPending("others");
    setSessionsNotice(null);
    const result = await authClient.revokeOtherSessions();
    setPending(null);
    if (result.error) {
      setSessionsNotice({ tone: "danger", text: mensaje(codeOf(result.error)) });
      return;
    }
    setSessionsNotice({ tone: "success", text: "Las demás sesiones quedaron cerradas. Este dispositivo sigue con la sesión iniciada." });
    // La lista viene del servidor: refresh la vuelve a leer.
    router.refresh();
  }

  /**
   * Reintento del permiso de Alertas desde Ajustes (#33, alerts.md §Permiso):
   * si el navegador lo denegó al seguir, aquí se vuelve a pedir y el
   * dispositivo queda registrado sin tocar los Seguimientos.
   */
  async function retryAlertas() {
    setPending("alertas");
    setAlertasNotice(null);
    try {
      const result = await subscribeToPush();
      setAlertasNotice(
        result.kind === "subscribed"
          ? { tone: "success", text: "Este dispositivo ya recibe las Alertas de tus Series." }
          : { tone: "danger", text: pushMessage(result) },
      );
    } catch {
      setAlertasNotice({ tone: "danger", text: "No se pudo activar. Inténtalo de nuevo." });
    }
    setPending(null);
  }

  /** Push de Respuestas y Menciones (#83). Apagar no da de baja el dispositivo: lo usan las Alertas. */
  async function toggleCommentPush(enabled: boolean) {
    setPending("comentarios");
    setComentariosNotice(null);
    let error: string | null = null;
    if (enabled) {
      const result = await enableCommentPush();
      if (result.kind !== "subscribed") error = pushMessage(result, true);
    } else if (!(await setCommentPush(false).catch(() => false))) {
      error = "No se pudo guardar el cambio. Inténtalo de nuevo.";
    }
    if (error) setComentariosNotice({ tone: "danger", text: error });
    else setPushComentarios(enabled);
    // Sin refresh, volver a Ajustes mostraría el valor anterior.
    router.refresh();
    setPending(null);
  }

  async function sendPasswordLink() {
    setPending("password");
    setPasswordNotice(null);
    const result = await authClient.requestPasswordReset({ email, redirectTo: "/restablecer" });
    setPending(null);
    setPasswordNotice(
      result.error
        ? { tone: "danger", text: result.error.status === 429 ? "Demasiados intentos. Espera un minuto." : "No se pudo enviar el enlace. Inténtalo de nuevo." }
        : { tone: "success", text: `Enviamos un enlace a ${email}. Caduca en una hora.` },
    );
  }

  /** El borrado es irreversible: el diálogo pide el email (y la contraseña, si la hay) antes de llamar al servidor. */
  async function onDelete(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setDeleteError(null);
    // auth.md: la UI pide escribir el email y la contraseña. Cuentas solo
    // OAuth no tienen contraseña: basta una sesión fresca (<1 día).
    if (String(data.get("email") ?? "").trim().toLowerCase() !== email.toLowerCase()) {
      setEmailMismatch(true);
      return;
    }
    const password = String(data.get("password") ?? "");
    setPending("delete");
    const result = await authClient.deleteUser(password ? { password } : {});
    if (result.error) {
      setPending(null);
      setDeleteError(mensaje(codeOf(result.error)));
      return;
    }
    // Navegación de cliente: una recarga completa desconecta el documento.
    router.push("/");
    router.refresh();
  }

  return (
    <div className="mt-8 flex flex-col gap-12">
      <section aria-label="Tu cuenta" className="flex flex-col gap-5 rounded-2xl bg-surface p-5 shadow-surface sm:p-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-5">
          <Avatar size="lg">
            <Avatar.Fallback className="text-lg font-semibold">{(username ?? name ?? email).charAt(0).toUpperCase()}</Avatar.Fallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">{display}</p>
            {/* Sin truncar: el dominio es lo que dice con qué cuenta estás. Corta antes de la @ si no cabe. */}
            <p className="text-sm text-muted [overflow-wrap:anywhere]">
              {email.slice(0, email.indexOf("@"))}
              <wbr />
              {email.slice(email.indexOf("@"))}
            </p>
          </div>
          <Button className="max-sm:w-full" variant="outline" isPending={pending === "signout"} onPress={signOut}>
            Cerrar sesión
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-4 text-sm text-muted">
          <span>Entras con</span>
          {providers.map((p) => (
            <Chip key={p} size="sm" variant="soft">
              {PROVIDER[p] ?? p}
            </Chip>
          ))}
        </div>
        {username === null ? (
          <Form className="flex flex-col gap-3 border-t border-separator pt-4" onSubmit={onUsername}>
            <div className="flex flex-col gap-1">
              <p className="font-medium">Elige tu nombre de usuario</p>
              <p className="text-sm text-pretty text-muted">Es tu nombre público en Suki. Se elige una sola vez y no se puede cambiar.</p>
            </div>
            {usernameError ? <ErrorAlert>{usernameError}</ErrorAlert> : null}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <TextField isRequired fullWidth className="sm:flex-1" name="username" minLength={3} maxLength={20} autoComplete="username" variant="secondary">
                <Label>Nombre de usuario</Label>
                <InputGroup fullWidth variant="secondary">
                  <InputGroup.Prefix>@</InputGroup.Prefix>
                  <InputGroup.Input placeholder="ana_lectora" spellCheck={false} autoCapitalize="none" />
                </InputGroup>
                <Description>3–20 caracteres: minúsculas, números y guion bajo.</Description>
                <FieldError />
              </TextField>
              <Button className="sm:mt-6" type="submit" isPending={pending === "username"}>
                Guardar nombre de usuario
              </Button>
            </div>
          </Form>
        ) : null}
      </section>

      <Section id="sesiones" title="Sesiones" description="Dispositivos con tu sesión iniciada. Si no reconoces uno, ciérralo.">
        <ul className="divide-y divide-separator overflow-hidden rounded-2xl bg-surface shadow-surface">
          {sessions.map((s) => (
            <li key={s.id} className="flex min-h-16 items-center gap-4 px-5 py-3">
              <DeviceIcon device={s.device} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                  {s.device}
                  {s.current ? (
                    <Chip size="sm" variant="primary" color="accent">
                      Este dispositivo
                    </Chip>
                  ) : null}
                </p>
                <p className="text-sm text-muted">Iniciada {s.started}</p>
              </div>
              {s.current ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Cerrar sesión en ${s.device}`}
                  isPending={closing === s.id}
                  onPress={() => close(s)}
                >
                  Cerrar
                </Button>
              )}
            </li>
          ))}
        </ul>
        {others > 0 ? (
          <div>
            <Button variant="outline" isPending={pending === "others"} onPress={closeOthers}>
              Cerrar las demás sesiones
            </Button>
          </div>
        ) : null}
        <Feedback notice={sessionsNotice} />
      </Section>

      <Section
        id="alertas"
        title="Alertas"
        description="Avisos de Capítulos nuevos de las Series que sigues, en este dispositivo. Si el navegador los bloqueó al seguir, aquí puedes volver a intentarlo."
      >
        <div>
          <Button variant="outline" isPending={pending === "alertas"} onPress={retryAlertas}>
            Activar Alertas en este dispositivo
          </Button>
        </div>
        <Feedback notice={alertasNotice} />
      </Section>

      {installable ? (
        <Section id="instalar" title="App" description="Instala Suki en este teléfono para abrirla con un toque y leer sin internet.">
          <div>
            <Button variant="outline" onPress={() => offerInstall("settings")}>
              Instalar app
            </Button>
          </div>
        </Section>
      ) : null}

      <Section
        id="comentarios"
        title="Comentarios"
        description="La campana siempre te muestra tus Respuestas y Menciones. Con el push, además te llegan a tus dispositivos con las Alertas permitidas."
      >
        <Switch isSelected={pushComentarios} isReadOnly={pending === "comentarios"} onChange={toggleCommentPush}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            Push de Respuestas y Menciones
          </Switch.Content>
        </Switch>
        <Feedback notice={comentariosNotice} />
      </Section>

      <Section
        id="contrasena"
        title="Contraseña"
        description={
          hasPassword
            ? `Te enviamos un enlace a ${email} para elegir una contraseña nueva. Al guardarla se cierra tu sesión en todos los dispositivos.`
            : `Entras con ${social.join(" y ")} y aún no tienes contraseña. Te enviamos un enlace a ${email} para crear una.`
        }
      >
        <div>
          <Button variant="outline" isPending={pending === "password"} onPress={sendPasswordLink}>
            {hasPassword ? "Cambiar contraseña" : "Crear contraseña"}
          </Button>
        </div>
        <Feedback notice={passwordNotice} />
      </Section>

      <Section
        id="borrar"
        title="Borrar cuenta"
        className="border-t border-separator pt-12"
        description="Borra tu cuenta, tus Seguimientos, tu Progreso, tus Capítulos Leídos y tus Colecciones para siempre. Las Series del Catálogo no se tocan."
      >
        <div>
          <Button variant="danger-soft" onPress={() => setConfirmOpen(true)}>
            Borrar mi cuenta
          </Button>
        </div>
      </Section>

      <AlertDialog.Backdrop
        isOpen={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open);
          if (!open) {
            setDeleteError(null);
            setEmailMismatch(false);
          }
        }}
      >
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[440px]">
            <AlertDialog.CloseTrigger />
            <Form onSubmit={onDelete}>
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger" />
                <AlertDialog.Heading>¿Borrar tu cuenta definitivamente?</AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="flex flex-col gap-4">
                <p>Se borran tu cuenta, tus Seguimientos, tu Progreso, tus Capítulos Leídos y tus Colecciones. No se puede deshacer.</p>
                {deleteError ? <ErrorAlert>{deleteError}</ErrorAlert> : null}
                <TextField
                  isRequired
                  fullWidth
                  name="email"
                  type="email"
                  autoComplete="off"
                  variant="secondary"
                  isInvalid={emailMismatch || undefined}
                  onChange={() => setEmailMismatch(false)}
                >
                  <Label>Confirma tu email</Label>
                  <Input placeholder={email} spellCheck={false} autoCapitalize="none" />
                  <FieldError>{emailMismatch ? "Escribe el email de tu cuenta para confirmar." : undefined}</FieldError>
                </TextField>
                {hasPassword ? (
                  <PasswordField label="Confirma tu contraseña" autoComplete="current-password" variant="secondary" />
                ) : (
                  <p className="text-sm text-pretty text-muted">
                    Entras con {social.join(" y ")}: no hace falta contraseña si entraste hace menos de un día.
                  </p>
                )}
              </AlertDialog.Body>
              <AlertDialog.Footer>
                <Button slot="close" variant="tertiary">
                  Cancelar
                </Button>
                <Button type="submit" variant="danger" isPending={pending === "delete"}>
                  Borrar definitivamente
                </Button>
              </AlertDialog.Footer>
            </Form>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}
