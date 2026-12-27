import { prisma } from "@/lib/db";

// Consulta una tabla real y no `SELECT 1`: una base sin migraciones no está sana.
export async function GET() {
  try {
    // Con límite: una base colgada no contesta ni falla, y la salud tiene que responder.
    await Promise.race([
      prisma.series.findFirst({ select: { id: true } }),
      new Promise((_, reject) => setTimeout(reject, 3000, new Error("la base no contesta"))),
    ]);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("health", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
