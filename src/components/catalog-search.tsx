"use client";

import { Label, SearchField } from "@heroui/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { track } from "@/lib/track";

/**
 * Buscador del Catálogo: la consulta vive en la URL (`/catalogo?q=...`), así que se
 * comparte y sobrevive a recargar. Conserva los filtros activos y descarta la
 * página: cambiar cualquier criterio invalida la paginación (catalog.md).
 */
export function CatalogSearch() {
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const [, startTransition] = useTransition();
  // Estado local de escritura: el valor viaja a la URL al enviar (Enter o limpiar),
  // no en cada tecla. Se sincroniza con la URL cuando esta cambia (atrás/adelante).
  const [value, setValue] = useState(q);
  // Repetir Enter con el mismo texto no es otra Búsqueda (#117).
  const searched = useRef(q);
  useEffect(() => {
    setValue(q);
    searched.current = q;
  }, [q]);

  function submit(next: string) {
    setValue(next);
    if (next.trim() && next.trim() !== searched.current.trim()) track("busqueda");
    searched.current = next;
    startTransition(() => {
      const query = new URLSearchParams(params.toString());
      query.delete("cursor");
      query.delete("page");
      if (next.trim()) query.set("q", next);
      else query.delete("q");
      // sort no aplica en modo búsqueda (search.md): fuera al buscar.
      if (next.trim()) query.delete("sort");
      const qs = query.toString();
      router.push(qs ? `/catalogo?${qs}` : "/catalogo", { scroll: false });
    });
  }

  return (
    <div className="px-4 sm:px-6">
      <SearchField
        fullWidth
        aria-label="Buscar Series"
        value={value}
        onChange={setValue}
        onSubmit={submit}
        onClear={() => submit("")}
      >
        <Label className="sr-only">Buscar Series</Label>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder="Buscar Series…" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
    </div>
  );
}
