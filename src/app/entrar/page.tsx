import type { Metadata } from "next";
import Link from "next/link";
import { Mascote } from "@/components/Mascote";
import { getClima } from "@/server/weather";
import { LoginForm } from "./LoginForm";
import { RecoveryHashRedirect } from "./RecoveryHashRedirect";

export const metadata: Metadata = { title: "Entrar" };

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const [clima, { erro }] = await Promise.all([getClima(), searchParams]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <RecoveryHashRedirect />
      <div className="flex flex-col items-center gap-3 text-center">
        <Mascote estado="trabalhando" tamanho={200} clima={clima} />
        <span className="font-pixel text-xs text-accent">RESERVA DE MARCHA</span>
        <h1 className="text-2xl font-extrabold tracking-tight">Quanto tempo seu dinheiro aguenta?</h1>
      </div>
      {erro === "link" && (
        <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn-text">
          O link é inválido ou expirou. Peça um novo em “Esqueci minha senha”.
        </p>
      )}
      <LoginForm />
      <Link href="/entrar/esqueci" className="-mt-2 self-center py-2 text-sm font-bold text-accent">
        Esqueci minha senha
      </Link>
      <p className="text-center font-pixel text-[11px] text-muted">V{process.env.NEXT_PUBLIC_APP_VERSION}</p>
    </main>
  );
}
