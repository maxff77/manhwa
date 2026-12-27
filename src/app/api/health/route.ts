import { prisma } from "@/lib/db";

// Consulta una tabla real y no `SELECT 1`: una base sin migraciones no está sana.
export async function GET() {
  try {
    await prisma.series.findFirst({ select: { id: true } });
    return Response.json({ ok: true });
  } catch (error) {
    console.error("health", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
