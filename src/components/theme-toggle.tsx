"use client";

import { Button, Radio, RadioGroup } from "@heroui/react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

function MoonIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
    </svg>
  );
}

/** En el servidor no se sabe el tema: `mounted` avisa de cuándo ya se puede leer. */
function useMountedTheme() {
  const [mounted, setMounted] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();

  useEffect(() => setMounted(true), []);

  return { mounted, resolvedTheme, setTheme };
}

export function ThemeToggle() {
  const { mounted, resolvedTheme, setTheme } = useMountedTheme();

  if (!mounted) {
    return (
      <Button
        data-testid="theme-toggle"
        isIconOnly
        isDisabled
        size="lg"
        variant="ghost"
        aria-label="Cambiar tema"
      >
        <MoonIcon />
      </Button>
    );
  }

  const isDark = resolvedTheme === "dark";

  return (
    <Button
      // El nombre accesible cambia con el tema: los flujos anclan por testid.
      data-testid="theme-toggle"
      isIconOnly
      size="lg"
      variant="ghost"
      aria-label={isDark ? "Usar tema claro" : "Usar tema oscuro"}
      onPress={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <SunIcon /> : <MoonIcon />}
    </Button>
  );
}

/** El mismo cambio claro/oscuro de la barra, como control de Ajustes. */
export function ThemeChoice() {
  const { mounted, resolvedTheme, setTheme } = useMountedTheme();

  return (
    <RadioGroup
      aria-label="Tema"
      orientation="horizontal"
      // La variante primaria casi no se ve sin marcar sobre el fondo de la página.
      variant="secondary"
      // Sin marcar hasta montar.
      value={mounted ? (resolvedTheme ?? null) : null}
      isDisabled={!mounted}
      onChange={setTheme}
    >
      {[
        ["light", "Claro"],
        ["dark", "Oscuro"],
      ].map(([value, label]) => (
        <Radio key={value} value={value}>
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            {label}
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}
