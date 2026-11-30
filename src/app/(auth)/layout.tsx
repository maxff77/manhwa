import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/db";

// Por petición, como la home: estático, el build hornearía las portadas de su
// base y `useSearchParams` de los formularios pediría un Suspense.
export const dynamic = "force-dynamic";

/** Píxel transparente: por debajo de 1024 px el <picture> no descarga ninguna portada. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const DESKTOP = "(min-width: 1024px)";
/** Cada columna a su ritmo; las impares suben y las pares bajan. */
const DRIFT = ["150s", "190s", "170s", "210s"];

/**
 * Pantallas de cuenta. En escritorio, la mitad izquierda es la estantería:
 * columnas de portadas reales del Catálogo en deriva lenta. En móvil solo
 * queda el formulario, sin gastar datos en imágenes.
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const series = await prisma.series.findMany({
    where: { coverSourceUrl: { not: null }, erotic: false },
    orderBy: { updatedAt: "desc" },
    take: 32,
    select: { coverSourceUrl: true },
  });
  const covers = series.map((s) => s.coverSourceUrl as string);
  const columns = DRIFT.map((_, i) => covers.filter((_, j) => j % DRIFT.length === i));

  return (
    <>
      <SiteHeader back={{ href: "/", label: "Catálogo" }} account={false} wide />
      <div className="lg:grid lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <aside className="relative hidden overflow-hidden border-r border-separator bg-surface-secondary lg:flex lg:flex-col lg:justify-end">
          <div aria-hidden="true" className="absolute inset-0 grid grid-cols-4 gap-3 px-3">
            {columns.map((column, i) => (
              <div key={i} className={i % 2 ? "-mt-40" : "-mt-8"}>
                <div
                  className="flex animate-[cover-drift_160s_linear_infinite] flex-col gap-3 motion-reduce:animate-none"
                  style={{ animationDuration: DRIFT[i], animationDirection: i % 2 ? "reverse" : "normal" }}
                >
                  {[...column, ...column].map((url, k) => (
                    <picture key={k}>
                      {/* En srcset un espacio o una coma separan candidatos: ~1 de cada 9 portadas de la Fuente los lleva. */}
                      <source media={DESKTOP} srcSet={url.replaceAll(" ", "%20").replaceAll(",", "%2C")} />
                      <img
                        src={BLANK}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="aspect-2/3 w-full rounded-lg bg-surface-tertiary object-cover"
                      />
                    </picture>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="absolute inset-x-0 bottom-0 h-2/3 bg-linear-to-t from-background from-25% via-background/85 to-transparent" />
          <div className="relative flex flex-col gap-3 p-10 xl:p-14">
            <p className="text-6xl font-semibold tracking-tight">Manhwa</p>
            <p className="max-w-sm text-xl text-balance text-muted">Tu Progreso te sigue de un dispositivo a otro.</p>
          </div>
        </aside>
        <main id="contenido" className="flex justify-center px-4 pt-8 pb-16 sm:px-6 lg:items-center lg:py-16">
          <div className="w-full max-w-sm">{children}</div>
        </main>
      </div>
    </>
  );
}
