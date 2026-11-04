import type { Metadata } from "next";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { sair } from "../../entrar/actions";

export const metadata: Metadata = { title: "Ajustes" };

async function definirTema(form: FormData) {
  "use server";
  await requireUser();
  const tema = form.get("tema");
  const jar = await cookies();
  if (tema === "claro" || tema === "escuro") {
    jar.set("tema", tema, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: true, httpOnly: true });
  } else {
    jar.delete("tema");
  }
  revalidatePath("/", "layout");
}

export default async function AjustesPage() {
  const user = await requireUser();
  const tema = (await cookies()).get("tema")?.value ?? "sistema";

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">Ajustes</h1>

      <section aria-label="Aparência" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-base font-bold">Aparência</h2>
        <form action={definirTema} className="grid grid-cols-3 gap-2">
          {[
            ["sistema", "Sistema"],
            ["claro", "Claro"],
            ["escuro", "Escuro"],
          ].map(([v, l]) => (
            <button
              key={v}
              name="tema"
              value={v}
              aria-pressed={tema === v}
              className={`min-h-11 rounded-xl text-sm font-bold ${tema === v ? "bg-ink text-ground" : "border border-line"}`}
            >
              {l}
            </button>
          ))}
        </form>
      </section>

      <section aria-label="Conta" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-base font-bold">Conta</h2>
        <p className="text-sm text-muted">{user.email}</p>
        <form action={sair}>
          <button className="h-11 w-full rounded-xl border border-line font-bold">Sair</button>
        </form>
      </section>

      <section aria-label="Privacidade" className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 text-sm text-muted">
        <h2 className="text-base font-bold text-ink">Privacidade</h2>
        <p>Modo consulta: o app nunca faz pagamentos, transferências, Pix, aplicações ou resgates.</p>
        <p>Seus dados ficam no seu projeto Supabase (São Paulo) e só você tem acesso.</p>
      </section>

      <p className="text-center font-pixel text-[11px] text-muted">RESERVA DE MARCHA V{process.env.NEXT_PUBLIC_APP_VERSION}</p>
    </>
  );
}
