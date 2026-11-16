/**
 * Ajusta a URL do banco para o modo de sessão do pooler do Supabase.
 *
 * No modo de transação (porta 6543), o Supavisor às vezes deixa travadas as
 * consultas que o postgres-js envia em paralelo na mesma conexão: o banco fica
 * esperando o resto da mensagem (wait_event = ClientRead) e a página carrega
 * para sempre. O modo de sessão (porta 5432, mesmo host e mesmo usuário) não
 * tem esse problema. Para voltar ao modo de transação, defina
 * DB_POOLER_MODE=transaction.
 */
export function urlDoBanco(url: string, modo = process.env.DB_POOLER_MODE): string {
  if (modo === "transaction") return url;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.hostname.endsWith(".pooler.supabase.com") && u.port === "6543") {
    u.port = "5432";
    return u.toString();
  }
  return url;
}
