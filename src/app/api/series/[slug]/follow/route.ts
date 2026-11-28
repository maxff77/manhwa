import { NextResponse } from "next/server";

import { getSession } from "@/lib/session";

/**
 * Seguimiento (#26 solo exige sesión; el upsert completo es #30).
 * Sin sesión validada en el servidor responde 401 JSON, nunca un redirect.
 */
export async function PUT() {
  if (!(await getSession())) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  return NextResponse.json({ error: "no implementado" }, { status: 501 });
}
