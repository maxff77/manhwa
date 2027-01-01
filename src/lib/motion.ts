/** Lo que tarda en salir algo de la pantalla; con movimiento reducido no hay salida. */
export const exitMs = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200);
