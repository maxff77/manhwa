/** El símbolo de Suki: una S de tres viñetas. Toma el color del texto. */
export function SukiMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="128 96 256 320" fill="currentColor" className={className}>
      <path d="M128 174C128 131 167 96 216 96H384V174ZM128 206H296L384 306H216ZM128 338H384C384 381 345 416 296 416H128Z" />
    </svg>
  );
}
