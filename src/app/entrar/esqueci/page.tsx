import type { Metadata } from "next";
import Link from "next/link";
import { ForgotForm } from "./ForgotForm";

export const metadata: Metadata = { title: "Esqueci minha senha" };

export default function EsqueciPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <span className="font-pixel text-xs text-accent">RESERVA DE MARCHA</span>
        <h1 className="text-2xl font-extrabold tracking-tight">Esqueci minha senha</h1>
        <p className="text-sm text-muted">Informe o seu e-mail de acesso e enviaremos um link para criar uma senha nova. O link vale por 1 hora.</p>
      </div>
      <ForgotForm />
      <Link href="/entrar" className="self-center py-2 text-sm font-bold text-accent">
        Voltar para o login
      </Link>
    </main>
  );
}
