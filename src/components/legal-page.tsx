import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

/** Armazón de las páginas de texto: contacto, privacidad (#94) y términos (#104). */
export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader back={{ href: "/catalogo", label: "Catálogo" }} />
      <main id="contenido" className="mx-auto w-full max-w-2xl px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <div className="mt-6 flex flex-col gap-4 text-pretty [&_a]:underline [&_a]:underline-offset-4 [&_a]:rounded-sm [&_a]:outline-none [&_a:focus-visible]:status-focused [&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-5">
          {children}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

export const CONTACT_EMAIL = "contacto@sukis.net";
