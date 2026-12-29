import NextLink from "next/link";

const LINK = "relative after:absolute after:-inset-x-2 after:-inset-y-3 rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:status-focused";

/** Pie con contacto, privacidad (#94) y términos (#104). No va en el lector. */
export function SiteFooter() {
  return (
    <footer className="mt-auto flex justify-center gap-6 border-t border-separator px-4 py-6 text-sm text-muted [body:has([data-testid=descarga-barra])_&]:pb-40">
      <NextLink href="/contacto" className={LINK}>
        Contacto
      </NextLink>
      <NextLink href="/privacidad" className={LINK}>
        Privacidad
      </NextLink>
      <NextLink href="/terminos" className={LINK}>
        Términos
      </NextLink>
    </footer>
  );
}
