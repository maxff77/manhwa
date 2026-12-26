"use client";

import { Label, ListBox, Select } from "@heroui/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useOptimistic, useTransition } from "react";

const OPTIONS = [
  { id: "ongoing", label: "En emisión" },
  { id: "completed", label: "Completada" },
  { id: "hiatus", label: "En pausa" },
  { id: "cancelled", label: "Cancelada" },
];

/**
 * Filtro de estado de varios a la vez: la selección vive en la URL
 * (`/catalogo?status=ongoing&status=completed`). Conserva la Búsqueda y los géneros,
 * y descarta la página: cambiar un criterio invalida la paginación (catalog.md).
 */
export function StatusFilter({ selected }: { selected: string[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [, startTransition] = useTransition();
  const [current, setCurrent] = useOptimistic(selected);

  return (
    <div className="px-4 sm:px-6">
      <Select
        className="w-full sm:w-56"
        placeholder="Todos"
        selectionMode="multiple"
        value={current}
        onChange={(keys) => {
          const next = OPTIONS.map((o) => o.id).filter((id) => (keys as string[]).includes(id));
          startTransition(() => {
            setCurrent(next);
            const query = new URLSearchParams(params.toString());
            query.delete("cursor");
            query.delete("page");
            query.delete("status");
            for (const id of next) query.append("status", id);
            const qs = query.toString();
            router.push(qs ? `/catalogo?${qs}` : "/catalogo", { scroll: false });
          });
        }}
      >
        <Label>Estado</Label>
        <Select.Trigger>
          <Select.Value />
          <Select.ClearButton />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox selectionMode="multiple">
            {OPTIONS.map((option) => (
              <ListBox.Item key={option.id} id={option.id} textValue={option.label}>
                {option.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </div>
  );
}
