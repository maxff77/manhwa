import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetForm } from "@/components/reset-form";

export const metadata: Metadata = { title: "Restablecer contraseña" };

export default function RestablecerPage() {
  return (
    <div className="flex flex-col gap-8">
      <hgroup className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Restablecer contraseña</h1>
        <p className="text-pretty text-muted">Al guardarla cerramos tu sesión en todos los dispositivos.</p>
      </hgroup>
      <Suspense>
        <ResetForm />
      </Suspense>
    </div>
  );
}
