import type { Metadata } from "next";
import NextLink from "next/link";
import { redirect } from "next/navigation";

import { AccountSettings } from "@/components/account-settings";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/db";
import { deviceLabel, timeAgo } from "@/lib/format";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Ajustes" };

export default async function AjustesPage() {
  const session = await getSession();
  if (!session) redirect("/entrar?next=/ajustes");
  const userId = session.user.id;
  const [{ commentPush }, accounts, sessions] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { commentPush: true } }),
    prisma.account.findMany({ where: { userId }, select: { providerId: true } }),
    prisma.session.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { id: true, userAgent: true, createdAt: true },
    }),
  ]);
  const now = Date.now();
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader back={{ href: "/catalogo", label: "Catálogo" }} />
      <main id="contenido" className="mx-auto w-full max-w-2xl px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
        <h1 className="text-3xl font-semibold tracking-tight">Ajustes</h1>
        {session.user.role === "MODERATOR" ? (
          <NextLink href="/moderacion" className="mt-4 inline-block font-medium underline underline-offset-4">
            Cola de Reportes
          </NextLink>
        ) : null}
        <AccountSettings
          commentPush={commentPush}
          email={session.user.email}
          username={session.user.username ?? null}
          name={session.user.name}
          providers={accounts.map((a) => a.providerId)}
          sessions={sessions
            .map((s) => ({
              id: s.id,
              device: deviceLabel(s.userAgent),
              // `updatedAt` solo se renueva una vez al día (updateAge): el inicio es el dato fiable.
              started: timeAgo(s.createdAt, now),
              current: s.id === session.session.id,
            }))
            // La sesión de este dispositivo, primero.
            .sort((a, b) => Number(b.current) - Number(a.current))}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
