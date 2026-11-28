import { NextResponse } from "next/server";

import { getSession } from "@/lib/session";

/**
 * Progreso (#26 solo exige sesión; la escritura completa es #29).
 * Sin sesión validada en el servidor responde 401 JSON, nunca un redirect.
 */
export async function PUT() {
  if (!(await getSession())) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  return NextResponse.json({ error: "no implementado" }, { status: 501 });
}
