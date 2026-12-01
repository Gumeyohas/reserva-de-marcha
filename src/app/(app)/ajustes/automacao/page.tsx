import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { FormAcao } from "@/components/FormAcao";
import { Campo, dataCurta, Secao } from "@/components/plano";
import { db } from "@/db/client";
import { accountGroup } from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { listAccounts } from "@/server/accounts";
import { resumoDoDia } from "@/server/brief";
import { listarInscricoes } from "@/server/push";
import { getSettings } from "@/server/settings";
import { alternarResumo, nomeNaCarteira, removerAparelho, resumoAgora, revogarChave } from "./actions";
import { ChaveAtalho } from "./ChaveAtalho";
import { Notificacoes } from "./Notificacoes";

export const metadata: Metadata = { title: "Automação" };

export default async function AutomacaoPage() {
  const user = await requireUser();
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const [cfg, contas, aparelhos, hoje] = await Promise.all([getSettings(db, user.id), listAccounts(db, user.id), listarInscricoes(db, user.id), resumoDoDia(db, user.id, todayISO())]);
  const pagaveis = contas.filter((a) => !a.archived && (a.type === "cartao_credito" || accountGroup(a.type) === "livre" || a.type === "vale_refeicao"));
  const ligadas = pagaveis.filter((a) => a.walletName);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/ajustes" className="text-sm font-bold text-accent">
            Ajustes
          </Link>
          <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">Automação</h1>
          <p className="text-sm text-muted">Compras do Apple Pay entram sozinhas, e o resumo do dia chega como notificação.</p>
        </div>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Secao titulo="Resumo diário">
          <p className="text-sm">
            Todo dia por volta das 7h, o app monta o resumo: quanto ainda pode gastar, o que vence nos próximos 3 dias, alertas de caixa e reserva, gastos de ontem, lançamentos para conferir e categorias gastando acima do normal. O resumo aparece no Início e chega como notificação.
          </p>
          <Notificacoes chavePublica={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />
          {aparelhos.length > 0 && (
            <ul className="flex flex-col">
              {aparelhos.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm">
                  <span>
                    {a.device ?? "Aparelho"}
                    <span className="hint block">{a.lastOkAt ? `Última entrega ${dataCurta(a.lastOkAt.toISOString().slice(0, 10))}` : "Ainda sem entregas"}</span>
                  </span>
                  <FormAcao action={removerAparelho} botao="Remover" primario={false}>
                    <input type="hidden" name="endpoint" value={a.endpoint} />
                  </FormAcao>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <FormAcao action={alternarResumo} botao={cfg.dailyBrief ? "Desligar o resumo diário" : "Ligar o resumo diário"} primario={false}>
              <input type="hidden" name="ligar" value={cfg.dailyBrief ? "false" : "true"} />
            </FormAcao>
            <FormAcao action={resumoAgora} botao="Gerar e enviar agora" primario={false} />
          </div>
          <p className="hint">{hoje ? `Resumo de hoje: "${hoje.titulo}"${hoje.enviados ? `, enviado para ${hoje.enviados} aparelho(s)` : ""}.` : "O resumo de hoje ainda não foi gerado."}</p>
        </Secao>

        <Secao titulo="Apple Pay no iPhone">
          <p className="text-sm">
            Uma automação do app Atalhos manda cada compra por aproximação para o Marcha, que lança na conta certa e responde quanto ainda pode gastar. Compras online não passam pela Carteira: elas continuam vindo pela importação da fatura, que ignora as que já foram lançadas.
          </p>
          <h3 className="text-sm font-bold">1. Chave do Atalho</h3>
          <ChaveAtalho temChave={!!cfg.captureTokenHint} hint={cfg.captureTokenHint} />
          {cfg.captureTokenHint && (
            <FormAcao action={revogarChave} botao="Desligar a chave" primario={false} />
          )}

          <h3 className="text-sm font-bold">2. Ligue os cartões</h3>
          <p className="hint">Escreva o nome do cartão exatamente como aparece na Carteira do iPhone. Se errar, o Atalho avisa o nome que chegou.</p>
          <ul className="flex flex-col gap-2">
            {pagaveis.map((a) => (
              <li key={a.id}>
                <FormAcao action={nomeNaCarteira} botao="Salvar" primario={false}>
                  <input type="hidden" name="accountId" value={a.id} />
                  <Campo rotulo={a.name} className="min-w-48 flex-1">
                    <input name="walletName" defaultValue={a.walletName ?? ""} placeholder="Nome na Carteira" maxLength={80} className="input" />
                  </Campo>
                </FormAcao>
              </li>
            ))}
          </ul>
          {ligadas.length === 0 && <p className="hint">Nenhum cartão ligado ainda.</p>}
        </Secao>
      </div>

      <Secao titulo="3. Crie a automação no iPhone">
        <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm">
          <li>
            Abra o app <strong>Atalhos</strong> → aba <strong>Automação</strong> → <strong>+</strong> → <strong>Transação</strong> (no iOS 26 aparece como <strong>Carteira</strong>).
          </li>
          <li>
            Escolha os cartões ligados acima, marque <strong>Executar Imediatamente</strong> e toque em Avançar → <strong>Nova Automação em Branco</strong>.
          </li>
          <li>
            Adicione a ação <strong>Obter Conteúdo do URL</strong> e preencha:
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
              <li>
                URL: <code className="break-all rounded bg-surface-2 px-1.5 py-0.5">{base}/api/capturar</code>
              </li>
              <li>
                Método: <strong>POST</strong>
              </li>
              <li>
                Cabeçalhos: <code className="rounded bg-surface-2 px-1.5 py-0.5">Authorization</code> = a chave copiada (com o &quot;Bearer&quot;)
              </li>
              <li>
                Corpo da Solicitação: <strong>JSON</strong>, com três campos de texto: <code className="rounded bg-surface-2 px-1.5 py-0.5">valor</code> = Entrada do Atalho → <strong>Valor</strong>;{" "}
                <code className="rounded bg-surface-2 px-1.5 py-0.5">estabelecimento</code> = Entrada do Atalho → <strong>Comerciante</strong>;{" "}
                <code className="rounded bg-surface-2 px-1.5 py-0.5">cartao</code> = Entrada do Atalho → <strong>Cartão ou Passe</strong>
              </li>
            </ul>
          </li>
          <li>
            Adicione <strong>Obter Valor do Dicionário</strong> com a chave <code className="rounded bg-surface-2 px-1.5 py-0.5">mensagem</code> e, depois, <strong>Mostrar Notificação</strong> com esse valor. Assim cada compra
            responde, por exemplo: &quot;R$ 32,90 em Padaria · XP Crédito. Ainda pode gastar R$ 518,00 até 26/12.&quot;
          </li>
          <li>Faça uma compra pequena por aproximação e confira em Movimentações. Sem categoria aprendida, ela fica em &quot;A confirmar&quot; para você revisar.</li>
        </ol>
        <p className="hint">
          Repetições do Atalho em até 15 minutos não duplicam a compra. Se o iPhone estiver sem internet na hora, o Atalho pode falhar; nesse caso, a compra entra quando você importar a fatura.
        </p>
      </Secao>
    </>
  );
}
