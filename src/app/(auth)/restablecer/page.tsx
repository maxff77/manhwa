import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetForm } from "@/components/reset-form";

export const metadata: Metadata = { title: "Restablecer contraseña" };

export default function RestablecerPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Restablecer contraseña</h1>
      <Suspense>
        <ResetForm />
      </Suspense>
    </div>
  );
}
