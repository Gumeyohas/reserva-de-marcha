import type { Metadata } from "next";
import { RecoveryClient } from "./RecoveryClient";

export const metadata: Metadata = { title: "Redefinir senha" };

export default function RecuperarPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <span className="font-pixel text-xs text-accent">RESERVA DE MARCHA</span>
        <h1 className="text-2xl font-extrabold tracking-tight">Redefinir senha</h1>
      </div>
      <RecoveryClient />
    </main>
  );
}
