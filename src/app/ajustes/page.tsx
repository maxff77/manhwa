import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { AccountSettings } from "@/components/account-settings";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Ajustes" };

export default async function AjustesPage() {
  const session = await getSession();
  if (!session) redirect("/entrar?next=/ajustes");
  return (
    <>
      <SiteHeader back={{ href: "/", label: "Catálogo" }} />
      <main id="contenido" className="mx-auto w-full max-w-md px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-6">
          <h1 className="text-2xl font-semibold tracking-tight">Ajustes</h1>
          <AccountSettings email={session.user.email} username={session.user.username ?? null} />
        </div>
      </main>
    </>
  );
}
