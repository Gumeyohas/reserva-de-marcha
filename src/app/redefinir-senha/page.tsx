import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { NewPasswordForm } from "./NewPasswordForm";

export const metadata: Metadata = { title: "Nova senha" };

/** Aberta pelo link do e-mail, que já autentica o usuário por um tempo curto. */
export default async function RedefinirSenhaPage() {
  const user = await requireUser();
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <span className="font-pixel text-xs text-accent">RESERVA DE MARCHA</span>
        <h1 className="text-2xl font-extrabold tracking-tight">Crie uma senha nova</h1>
        <p className="text-sm text-muted">Para {user.email}</p>
      </div>
      <NewPasswordForm />
    </main>
  );
}
