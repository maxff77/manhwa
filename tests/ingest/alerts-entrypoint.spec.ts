import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { generateVAPIDKeys } from "web-push";
import { prisma } from "../../src/lib/db";
import { expect, test } from "../support/db";

/**
 * Cableado del entrypoint de producción (#33): el script real corre con el
 * registry de Fuentes y el emisor VAPID, contra Postgres. El smoke que pide
 * v1.md §Decisiones de testing; la lógica del job se prueba en alerts.spec.ts.
 */
const run = promisify(execFile);
const vapid = generateVAPIDKeys();

const env = {
  ...process.env,
  SOURCE_ADAPTER: "fake",
  DATABASE_URL: process.env.DATABASE_URL!,
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "mailto:test@example.com",
};

function events(stdout: string): Array<Record<string, unknown>> {
  return stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

test("el entrypoint corre con la base limpia y sale 0", async () => {
  const { stdout } = await run("npm", ["run", "alerts:poll"], { env });
  const parsed = events(stdout);
  expect(parsed.at(-1)).toMatchObject({ event: "done", checked: 0, failed: 0 });
  expect(typeof parsed[0].ts).toBe("string");
});

test("con el lock tomado, el segundo proceso sale 0 sin sondear", async () => {
  const [{ locked }] = await prisma.$queryRaw<Array<{ locked: boolean }>>`
    SELECT pg_try_advisory_lock(hashtext('manhwa:alerts-poll')) AS locked
  `;
  expect(locked).toBe(true);
  try {
    const { stdout } = await run("npm", ["run", "alerts:poll"], { env });
    expect(events(stdout).at(-1)).toMatchObject({ event: "lock-busy" });
  } finally {
    await prisma.$executeRaw`
      SELECT pg_advisory_unlock(hashtext('manhwa:alerts-poll'))
    `;
  }
});

test("dos corridas secuenciales no se bloquean: el lock se libera al terminar", async () => {
  await run("npm", ["run", "alerts:poll"], { env });
  const segunda = await run("npm", ["run", "alerts:poll"], { env });
  expect(events(segunda.stdout).at(-1)).toMatchObject({ event: "done" });
});

test("sin SOURCE_ADAPTER el entrypoint sale 1 con log fatal", async () => {
  let failure: { code?: number; stdout?: string } | undefined;
  try {
    await run("npm", ["run", "alerts:poll"], { env: { ...env, SOURCE_ADAPTER: "" } });
  } catch (error) {
    failure = error as { code?: number; stdout?: string };
  }
  expect(failure?.code).toBe(1);
  expect(events(failure?.stdout ?? "").at(-1)).toMatchObject({ event: "fatal" });
});
