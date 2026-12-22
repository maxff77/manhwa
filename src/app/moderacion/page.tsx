import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ModerationQueue } from "@/components/moderation-queue";
import { SiteHeader } from "@/components/site-header";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Moderación" };

export default async function ModeracionPage() {
  if ((await getSession())?.user.role !== "MODERATOR") notFound();
  return (
    <>
      <SiteHeader back={{ href: "/ajustes", label: "Ajustes" }} />
      <main id="contenido" className="mx-auto w-full max-w-2xl px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
        <h1 className="text-3xl font-semibold tracking-tight">Cola de Reportes</h1>
        <ModerationQueue />
      </main>
    </>
  );
}
