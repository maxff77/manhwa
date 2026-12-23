// `web-push` es CJS sin export default: bajo ESM real (tsx corre el script)
// el import default lanza «does not provide an export named 'default'».
import * as webPush from "web-push";
import type { AlertPayload, PushSender } from "@/ingest/alerts";

/** Envíos capturados por el emisor falso; solo existe cuando PUSH_SENDER=fake. */
export const sentPushes: { endpoint: string; payload: AlertPayload }[] = [];

/**
 * Emisor real de Web Push (#33). VAPID desde el entorno; TTL 24 h y urgencia
 * normal (alerts.md §Envío del aviso). El icono es el de la app.
 *
 * `web-push` lanza `WebPushError` con `statusCode`: el job borra la
 * suscripción ante 404/410 y conserva el resto.
 */
export function createPushSender(): PushSender {
  return async (subscription, payload: AlertPayload) => {
    if (process.env.PUSH_SENDER === "fake") {
      sentPushes.push({ endpoint: subscription.endpoint, payload });
      return;
    }
    // Las claves se leen en el envío, no al construir: el composition root
    // arma el emisor al arrancar la app, que nunca envía Alertas. Sin ellas
    // el primer envío lanza y el job lo registra como fallo de esa pasada.
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT;
    if (!publicKey || !privateKey || !subject) {
      throw new Error("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT son obligatorias");
    }
    await webPush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify({ ...payload, icon: "/icon-192.png" }),
      {
        vapidDetails: { subject, publicKey, privateKey },
        TTL: 24 * 60 * 60,
        urgency: "normal",
        // El tag por Serie también coalesce en el servicio push.
        topic: payload.tag.slice(0, 32),
      },
    );
  };
}
