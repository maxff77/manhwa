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
  | { kind: "no-key" };

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** iOS/iPadOS: Web Push exige la app en la pantalla de inicio (16.4+). */
function iosWithoutInstall(): boolean {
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

  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    }));
  const json = subscription.toJSON();
  await fetch("/api/push/subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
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
