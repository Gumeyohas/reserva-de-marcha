import type { Metadata } from "next";
import { Mascote } from "@/components/Mascote";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Entrar" };

export default function EntrarPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Mascote estado="trabalhando" tamanho={192} />
        <span className="font-pixel text-xs text-accent">RESERVA DE MARCHA</span>
        <h1 className="text-2xl font-extrabold tracking-tight">Quanto tempo seu dinheiro aguenta?</h1>
      </div>
      <LoginForm />
      <p className="text-center font-pixel text-[11px] text-muted">V{process.env.NEXT_PUBLIC_APP_VERSION}</p>
    </main>
  );
}
