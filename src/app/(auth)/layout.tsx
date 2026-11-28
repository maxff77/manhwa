import { SiteHeader } from "@/components/site-header";

/** Pantallas de cuenta: misma barra que el resto, con «‹ Catálogo» para subir. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader back={{ href: "/", label: "Catálogo" }} />
      <main id="contenido" className="mx-auto w-full max-w-md px-4 py-10 sm:px-6">
        {children}
      </main>
    </>
  );
}
