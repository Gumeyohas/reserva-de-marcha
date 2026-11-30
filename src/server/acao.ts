import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/FormAcao";
import { requireUser } from "@/lib/auth";
import { parseBRL } from "@/lib/money";
import { DomainError } from "./errors";

/** Roda uma ação do usuário logado, traduz erros para a tela e revalida as telas afetadas. */
export async function executar(fn: (userId: string) => Promise<unknown>, ok: string, paths: string[]): Promise<EstadoForm> {
  const user = await requireUser();
  try {
    await fn(user.id);
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    if (err instanceof z.ZodError) return { ok: false, message: err.issues[0]?.message ?? "Dados inválidos" };
    console.error(err);
    return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  }
  for (const p of paths) revalidatePath(p);
  return { ok: true, message: ok };
}

export const TELAS_PLANO = ["/inicio", "/planejamento", "/simulador", "/eventos", "/reserva", "/orcamento", "/cartoes", "/movimentacoes"];

/** Campos de formulário. */
export const campo = {
  texto: (f: FormData, k: string) => String(f.get(k) ?? "").trim(),
  opcional: (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null,
  data: (f: FormData, k: string) => {
    const v = String(f.get(k) ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new DomainError("Informe a data");
    return v;
  },
  mes: (f: FormData, k: string, obrigatorio = true) => {
    const v = String(f.get(k) ?? "").trim();
    if (!v && !obrigatorio) return null;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new DomainError("Informe o mês (AAAA-MM)");
    return v;
  },
  valor: (f: FormData, k: string, obrigatorio = true) => {
    const v = String(f.get(k) ?? "").trim();
    if (!v) {
      if (obrigatorio) throw new DomainError("Informe o valor");
      return null;
    }
    const c = parseBRL(v);
    if (c === null || c < 0) throw new DomainError("Valor inválido");
    return c;
  },
  inteiro: (f: FormData, k: string, padrao: number) => {
    const v = String(f.get(k) ?? "").trim();
    if (!v) return padrao;
    const n = Number(v);
    if (!Number.isInteger(n)) throw new DomainError("Número inválido");
    return n;
  },
  uuid: (f: FormData, k: string) => z.uuid("Escolha uma opção").parse(String(f.get(k) ?? "")),
  uuidOpcional: (f: FormData, k: string) => {
    const v = String(f.get(k) ?? "").trim();
    return v ? z.uuid().parse(v) : null;
  },
  sim: (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "true",
};
