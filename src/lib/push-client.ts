"use client";

/**
 * Alta de la suscripción Web Push del dispositivo (#33, alerts.md).
 *
 * El permiso se pide SOLO tras el clic en Seguir, nunca al cargar la página.
 * En iOS sin la PWA instalada no existe Web Push: se devuelven instrucciones
 * de instalación en vez de pedir permiso.
 */
export type PushResult =
  | { kind: "subscribed" }
  | { kind: "denied" }
  | { kind: "unsupported" }
  | { kind: "ios-install" }
  | { kind: "no-key" }
  | { kind: "failed" };

/** Suscripción del navegador tal como la entrega `PushSubscription.toJSON()`. */
interface BrowserSubscription {
  endpoint?: string | null;
  keys?: { p256dh?: string; auth?: string };
}

/**
 * Por qué este dispositivo no puede recibir Alertas (#33, alerts.md §Permiso).
 * Un solo texto para la página de la Serie y para Ajustes: dos copias se
 * desincronizaban al retocar una.
 */
export function pushMessage(
  result: Exclude<PushResult, { kind: "subscribed" }>,
  /** El push de Comentarios no se llama Notificación: la campana sigue funcionando sin él. */
  comments = false,
): string {
  const [blocked, unconfigured, unsupported] = comments
    ? [
        "Este navegador tiene bloqueado el push. Permítelo",
        "El push de Respuestas y Menciones aún no está configurado",
        "Este navegador no admite Web Push.",
      ]
    : [
        "Este navegador tiene bloqueadas las Alertas. Permítelas",
        "Las Alertas aún no están configuradas",
        "Este navegador no admite Alertas Web Push.",
      ];
  switch (result.kind) {
    case "ios-install":
      return "En iPhone o iPad instala Suki en la pantalla de inicio: Compartir → Añadir a pantalla de inicio. Luego vuelve a intentarlo.";
    case "denied":
      return `${blocked} en los ajustes del sitio y vuelve a intentarlo.`;
    case "no-key":
      return `${unconfigured} en este servidor.`;
    case "failed":
      return "No se pudo activar. Inténtalo de nuevo.";
    default:
      return unsupported;
  }
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * Espera a que el registro tenga un worker ACTIVO.
 *
 * `register()` resuelve en cuanto el worker empieza a instalarse, y
 * `pushManager.subscribe()` rechaza con «no active Service Worker» hasta que
 * activa (medido con una sonda contra el build). Sin esta espera el primer
 * clic en Seguir de un dispositivo nuevo perdía la suscripción.
 */
async function waitActive(registration: ServiceWorkerRegistration): Promise<void> {
  if (registration.active) return;
  const worker = registration.installing ?? registration.waiting;
  if (!worker) throw new Error("El service worker no arrancó");
  await new Promise<void>((resolve, reject) => {
    const check = () => {
      if (worker.state === "activated") {
        worker.removeEventListener("statechange", check);
        resolve();
      } else if (worker.state === "redundant") {
        worker.removeEventListener("statechange", check);
        reject(new Error("El service worker quedó redundante"));
      }
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

/** iOS/iPadOS: Web Push exige la app en la pantalla de inicio (16.4+). */
export function iosWithoutInstall(): boolean {
  const ua = navigator.userAgent;
  const ios =
    /iPhone|iPad|iPod/.test(ua) ||
    // iPadOS se presenta como Mac con pantalla táctil.
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

/**
 * Pide permiso y registra la suscripción. Best-effort: un fallo aquí no
 * deshace el Seguimiento, que ya se guardó (alerts.md §Permiso).
 */
export async function subscribeToPush(): Promise<PushResult> {
  if (iosWithoutInstall()) return { kind: "ios-install" };
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    typeof Notification === "undefined"
  ) {
    return { kind: "unsupported" };
  }
  // La clave pública se pide al servidor en tiempo de ejecución. Un
  // `NEXT_PUBLIC_*` se hornea al construir: un build sin la clave dejaba al
  // cliente con «no-key» para siempre aunque el `.env` la tuviera.
  const keyResponse = await fetch("/api/push/vapid");
  if (!keyResponse.ok) return { kind: "no-key" };
  const { publicKey: key } = (await keyResponse.json()) as { publicKey?: string };
  if (!key) return { kind: "no-key" };

  if (Notification.permission === "default") {
    const answer = await Notification.requestPermission();
    if (answer !== "granted") return { kind: "denied" };
  } else if (Notification.permission !== "granted") {
    return { kind: "denied" };
  }

  // `ready` no resuelve si no hay SW registrado (medido: con los service
  // workers bloqueados el reintento de Ajustes se colgaba sin aviso). Se pide
  // el registro y, si no existe, se registra el mismo que usa la app.
  const registration =
    (await navigator.serviceWorker.getRegistration()) ??
    (await navigator.serviceWorker.register("/serwist/sw.js", { scope: "/", type: "module" }));
  // Registrar no basta: `subscribe()` rechaza con «no active Service Worker»
  // mientras el worker sigue instalando (medido con una sonda). Se espera a
  // que haya uno activo antes de suscribirse.
  await waitActive(registration);
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    }));
  const json = subscription.toJSON() as BrowserSubscription;
  // Sin comprobar la respuesta, un 401/500 se reportaba como «subscribed» y el
  // dispositivo nunca recibía nada. El alta en el servidor es el resultado.
  const saved = await fetch("/api/push/subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
  if (!saved.ok) return { kind: "failed" };
  return { kind: "subscribed" };
}

/** Baja de la suscripción del dispositivo: al cerrar sesión (alerts.md). */
export async function unsubscribeFromPush(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await fetch("/api/push/subscriptions", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  await subscription.unsubscribe();
}

/** Enciende o apaga el push de Respuestas y Menciones de la cuenta (#83). */
export async function setCommentPush(enabled: boolean): Promise<boolean> {
  const res = await fetch("/api/push/comments", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  return res.ok;
}

/** Permiso y suscripción del dispositivo, y después el interruptor de la cuenta. */
export async function enableCommentPush(): Promise<PushResult> {
  try {
    const result = await subscribeToPush();
    if (result.kind !== "subscribed") return result;
    return (await setCommentPush(true)) ? result : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}
