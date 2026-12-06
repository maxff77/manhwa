import { FadeImg } from "@/components/deck-rail";

/**
 * Mini-mazo de una Colección (#49): la primera portada delante y hasta dos
 * asomando detrás, desplazadas arriba a la derecha y sin giros. Ocupa una caja
 * 2:3, la misma que una portada de Seguimientos. Sin portadas, un contorno
 * neutro con «Vacía»; `ghost` dibuja el mazo de ejemplo del estado vacío.
 */
export function MiniDeck({
  covers,
  eager = false,
  ghost = false,
  compact = false,
  className = "",
}: {
  covers: (string | null)[];
  eager?: boolean;
  ghost?: boolean;
  /** Tamaño miniatura (panel de la Serie): sin texto dentro. */
  compact?: boolean;
  className?: string;
}) {
  const layers = ghost ? [null, null, null] : covers.slice(0, 3);
  return (
    <div data-testid="mini-mazo" aria-hidden="true" className={`relative aspect-2/3 ${className}`}>
      {layers.length === 0 ? (
        <span
          className={`absolute inset-0 grid place-items-center border border-dashed border-border text-muted ${compact ? "rounded-md" : "rounded-lg text-sm"}`}
        >
          {compact ? null : "Vacía"}
        </span>
      ) : (
        // Detrás primero: la portada de delante se pinta la última.
        layers
          .map((cover, i) => (
            <span
              key={i}
              style={{ left: `${i * 6}%`, bottom: `${i * 6}%` }}
              className={`absolute h-[88%] w-[88%] overflow-hidden ${compact ? "rounded-sm" : "rounded-lg"} ${
                ghost
                  ? "border border-dashed border-border bg-background"
                  : `bg-surface-tertiary ring-1 ring-background ${i > 0 ? "brightness-75" : ""}`
              }`}
            >
              {cover ? (
<FadeImg src={cover} loading={eager ? "eager" : "lazy"} className="size-full object-cover" />
              ) : null}
            </span>
          ))
          .reverse()
      )}
    </div>
  );
}
