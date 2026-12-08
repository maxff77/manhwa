import "dotenv/config";
import { createJobClient } from "../src/lib/db";
import { createComposition } from "../src/composition";
import { pollAlerts } from "../src/ingest/alerts";

/**
 * Poller de alertas (#33): el timer systemd lo corre cada 5 minutos.
 *
 * Un advisory lock evita que dos pasadas se solapen; si está tomado, sale 0
 * y el siguiente tick reintenta. La conexión lo libera al cerrarse.
 */
const log = (event: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...event }));

async function main(): Promise<number> {
  // Cliente de job: una conexión sin eviction para que el lock de sesión
  // sobreviva los silencios de DB durante un stall del adapter.
  const db = createJobClient();
  try {
    const [{ locked }] = await db.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_lock(hashtext('manhwa:alerts-poll')) AS locked
    `;
    if (!locked) {
      log({ event: "lock-busy" });
      return 0;
    }
    // El composition root cablea la Fuente y el emisor (v1.md); el job
    // aporta su propio cliente de una conexión para el advisory lock.
    const { source, push } = createComposition();
    const result = await pollAlerts({ db, source, push, log });
    log({ event: "done", ...result });
    return 0;
  } finally {
    await db.$disconnect();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    log({ event: "fatal", message: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  });
