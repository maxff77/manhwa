"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

/**
 * Cierra una sesión del Usuario por su id. El token de sesión nunca sale del
 * servidor: la lista de Ajustes solo conoce ids.
 */
export async function closeSession(id: string) {
  const session = await getSession();
  if (!session) return;
  // ponytail: borrar la fila revoca porque `cookieCache` está apagado en auth.ts;
  // si se enciende, pasar por auth.api.revokeSession con el token.
  await prisma.session.deleteMany({ where: { id, userId: session.user.id } });
  revalidatePath("/ajustes");
}
