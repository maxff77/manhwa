import { expect } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

import { prisma } from "../../src/lib/db";

/**
 * El emisor falso (`EMAIL_SENDER=fake`) guarda los mensajes en memoria del
 * proceso de la app, no del test: se leen por HTTP con `/api/test/emails`.
 */
export interface SentEmail {
  to: string;
  subject: string;
  html: string;
}

export async function readEmails(request: APIRequestContext): Promise<SentEmail[]> {
  const response = await request.get("/api/test/emails");
  expect(response.status()).toBe(200);
  return (await response.json()).emails as SentEmail[];
}

/** Último email enviado a esa dirección; falla si no hay ninguno. */
export async function lastEmailTo(
  request: APIRequestContext,
  to: string,
): Promise<SentEmail> {
  const emails = await readEmails(request);
  const found = [...emails].reverse().find((email) => email.to === to.toLowerCase());
  if (!found) {
    throw new Error(`Sin email para ${to}; enviados: ${emails.map((e) => e.to).join(", ")}`);
  }
  return found;
}

/** Extrae el href del botón de la plantilla React Email. */
export function linkFrom(email: SentEmail): string {
  const match = /href="([^"]+)"/.exec(email.html);
  if (!match) throw new Error(`El email no trae enlace: ${email.subject}`);
  return match[1].replaceAll("&amp;", "&");
}

export interface SignUpInput {
  email: string;
  password: string;
  username: string;
  name?: string;
  callbackURL?: string;
}

export function signUp(request: APIRequestContext, input: SignUpInput) {
  return request.post("/api/auth/sign-up/email", { data: { name: "", ...input } });
}

export function signIn(
  request: APIRequestContext,
  input: { email: string; password: string; callbackURL?: string },
) {
  return request.post("/api/auth/sign-in/email", { data: input });
}

/**
 * Better Auth valida el Origin en todo POST que lleva cookie (CSRF). El
 * `request` de Playwright no manda Origin, así que se añade el del arnés.
 */
export const ORIGIN = { Origin: "http://127.0.0.1:3100" };

export function signOut(request: APIRequestContext) {
  return request.post("/api/auth/sign-out", { data: {}, headers: ORIGIN });
}

/** Da por respondido el paso de gustos (#91), para pruebas que no tratan de él. */
export async function skipTastes(email: string) {
  await prisma.user.update({ where: { email: email.toLowerCase() }, data: { tastesAt: new Date() } });
}

/**
 * Registra, verifica el email con el enlace real y deja la sesión iniciada.
 * La cuenta queda con el paso de gustos ya respondido (#91).
 */
export async function verifiedUser(
  request: APIRequestContext,
  input: SignUpInput,
): Promise<void> {
  const created = await signUp(request, input);
  expect(created.status()).toBe(200);
  const url = linkFrom(await lastEmailTo(request, input.email));
  const verified = await request.get(url);
  expect(verified.status()).toBe(200);
  const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
  expect(user?.emailVerified).toBe(true);
  await skipTastes(input.email);
}
