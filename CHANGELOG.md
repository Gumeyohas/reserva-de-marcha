# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versionamento [SemVer](https://semver.org/lang/pt-BR/).

## [0.10.0] — 2026-12-01

### Novo
- **Apple Pay pelo Atalho do iPhone** (Ajustes → Automação):
  - Uma automação do app Atalhos manda cada compra por aproximação para `/api/capturar`.
  - O app lança a compra na conta ligada ao nome do cartão na Carteira e responde quanto ainda pode gastar até
    a fatura fechar.
  - A chave é pessoal, aparece uma vez e só o hash fica guardado. Dá para trocar ou desligar.
  - Repetições do Atalho em até 15 minutos não duplicam a compra.
  - Compra sem categoria aprendida fica "a confirmar".
  - A importação da fatura continua reconhecendo essas compras como já lançadas.
- **Resumo diário no app**: todo dia por volta das 7h (Vercel Cron), o app monta o resumo com:
  - quanto ainda pode gastar;
  - o que vence nos próximos 3 dias;
  - alertas de caixa e de reserva;
  - gastos de ontem;
  - lançamentos para conferir;
  - a categoria gastando acima do normal para a altura do mês;
  - parcelamentos que terminam.

  O resumo aparece no Início e chega como **notificação** (Web Push, sem custo) nos aparelhos inscritos.
  No iPhone, funciona com o app instalado na tela de início.
- Ícones PNG e metadados para instalar o app na tela de início do iPhone.

### Mudou
- O cron diário passou a ser `/api/resumo-diario`, às 7h de Brasília. Ele também mantém o Supabase ativo.
- O backup não leva a chave do Atalho.

### Banco
- Migração 0009:
  - tabelas `push_subscriptions` e `daily_briefs`, com RLS;
  - coluna `accounts.wallet_name`;
  - colunas `user_settings.capture_token_hash`, `capture_token_hint` e `daily_brief`.

## [0.9.3] — 2026-11-30

### Novo
- **Quanto posso gastar** (Planejamento): você informa quanto aceita usar da reserva, e o app mostra, para cada
  cartão:
  - "Só neste ciclo": quanto dá para gastar uma vez até a fatura fechar;
  - "Todo mês": a verba fixa por fatura.

  Os dois mantêm o saldo em conta acima da reserva menos o que você aceita usar. A tela também diz quanto da
  reserva já será usado mesmo sem gastar mais nada, e em que dia isso acontece.

## [0.9.2] — 2026-11-30

### Corrigido
- **Sugestão da verba de gastos livres:** antes, ela era a menor sobra mensal. Bastava um mês negativo
  (por exemplo, com faturas já fechadas que a verba nem afeta) para a sugestão ir a zero. Agora ela é o maior
  valor por fatura que não deixa o saldo em conta abaixo da reserva em nenhum dia dos próximos 12 meses.
  A conta usa as datas em que cada fatura do cartão vence, e a folga de meses bons cobre os apertados.
- A sugestão aparece para cada cartão. Quando é zero porque o saldo já fica abaixo da reserva mesmo sem
  gastos livres, a tela diz em que mês isso acontece.

## [0.9.1] — 2026-11-30

### Corrigido
- **Compra parcelada antiga:** a sugestão de "parcelas já pagas" contava como paga a parcela da fatura já
  fechada que ainda vai vencer. Com isso, ela sumia dessa fatura e tudo andava uma fatura para a frente.
  Agora só contam as faturas que já venceram (no dia útil).
- O formulário de compra parcelada mostra e pede a fatura pelo mês do **vencimento**, como no resto do app.
- Compra parcelada antiga registrada depois do saldo conferido do cartão não altera mais o saldo de hoje.
  Isso vale também ao antecipar parcelas.

### Novo
- Cartões → parcelamento → **Corrigir parcelas pagas**: ajusta quantas parcelas já estavam pagas antes do app,
  sem precisar excluir e cadastrar de novo.

## [0.9.0] — 2026-11-30

### Novo
- **Planejamento** (tela nova): sobra de cada um dos próximos 12 meses pelo mês em que cada conta **vence**,
  com o detalhe de cada fatura (lançado, parcelas, compromissos, previstos e verba). Saldo dia a dia com o
  **menor saldo**, o dia em que o dinheiro encosta na reserva e o primeiro dia sem caixa. Cenários
  **conservador, provável e otimista** pelo grau de certeza de cada entrada.
- **Verba de gastos livres no cartão**: um valor fixo por fatura e o cartão. Mostra quanto **ainda pode gastar
  até a fatura fechar** (Planejamento e Início) e entra inteira nas faturas futuras. Não gastam a verba:
  despesas das classes obrigatório e assinatura, compromissos cadastrados e parcelas de compras antigas.
  Sugestão automática: a menor sobra dos próximos 6 meses sem a verba, arredondada para baixo.
- **Compromissos recorrentes** (dia do mês ou N-ésimo dia útil, em conta ou cartão, com início e fim).
  Encerrar uma assinatura tira só as cobranças futuras.
- **Entradas e saídas previstas** com grau de certeza (certa, provável, incerta), parcelas, valor desconhecido
  e opção de ir direto para a reserva.
- **Simulador**: compara à vista e parcelado (com juros, se houver) sem gravar nada: parcela, faturas, uso
  extra da reserva, menor saldo, limite depois e sobra mês a mês. Recomenda pela estratégia (cabe no limite →
  menos reserva → menos juros → mais parcelas sem juros; desejo que usa a reserva → adiar). "Registrar" grava
  a opção escolhida.
- **Eventos**: itens com quem paga, valor a definir, simulação de R$ 1, 2, 3 ou 5 mil, confirmar, pagar e
  cancelar; totais previsto, confirmado, pago e pago por outras pessoas.
- **Reserva protegida**: reservas com meta, guardar e usar sempre com motivo, histórico, autonomia em meses e
  quanto falta para recompor. O "livre de verdade" desconta a reserva.
- **Venda de bens**: a receber, recebida (receita extraordinária, fora da renda do mês, podendo ir para a
  reserva) ou cancelada; ganho ou perda e as parcelas que ainda restam da compra original.
- **Classe da despesa** nas categorias: obrigatório, essencial, livre ou assinatura (a subcategoria herda da mãe).
- **Antecipar parcelas** em Cartões, com desconto.
- **Aviso de limite** na compra parcelada: o cartão prende o total, não só a parcela.
- **Início** responde: quanto ainda pode gastar no cartão, reserva e autonomia, mês mais apertado, próximo
  vencimento, fim das parcelas, menor saldo e alertas de falta de caixa ou de uso da reserva.
- **Exportar dados** em Ajustes: backup completo em JSON (restaurável com `npm run db:restaurar` num banco
  vazio) e lançamentos em CSV.

### Mudou
- Faturas são nomeadas pelo **mês de vencimento** ("Fatura de dezembro" vence em 05/12). Vencimento em fim de
  semana ou feriado passa para o próximo dia útil; a fatura só fica "vencida" depois disso. Nova situação
  "Paga em parte".
- Orçamento e resumo do mês contam a compra parcelada **pela parcela** da fatura que vence no mês, e não pelo
  total na data da compra. Receitas extraordinárias ficam fora das receitas do mês.
- Lançamento com data anterior ao saldo conferido da conta não altera mais o saldo de hoje (é compensado no
  saldo inicial).
- Menu: Planejamento, Simulador, Reserva e Eventos. No celular, a barra de baixo tem "Planejar"; Benefícios foi
  para "Mais".
- Testes e documentação usam apenas dados fictícios.

### Banco
- Migração 0008: tabelas `commitments`, `events`, `planned_items`, `reserve_buckets`, `reserve_moves` e
  `asset_sales` (com RLS); `categories.expense_class`, `transactions.extraordinary`,
  `installment_plans.settled_statement` e `settled_discount_cents`, `user_settings.free_spending_cents` e
  `free_spending_card_id`; índices nas chaves estrangeiras apontadas pelo Supabase.

## [0.8.0] — 2026-11-22

### Novo
- **Conta de outra pessoa** (tipo "Conta de outra pessoa", ex.: a conta do pai): o saldo não entra no dinheiro livre e
  os gastos nela aparecem em Movimentações, mas ficam fora das despesas e do orçamento (mostrados à parte).
- Importar **extrato CSV do Bradesco**: acha o cabeçalho depois das linhas de título, lê as colunas Crédito/Débito,
  datas com ano de 2 dígitos e ignora linhas de saldo e total.

### Corrigido
- **CSV do cartão Nubank**: "Pagamento recebido" agora é pagamento da fatura (vem desmarcado), não receita;
  parcelas ("- Parcela 6/10", "Pix no Crédito … - 2/2") viram parcelamento na fatura certa; "Limite convertido em
  saldo" vem desmarcado com explicação.
- Cartão: o valor devido é digitado positivo (ex.: 1.250,00) e vira dívida. Antes, positivo virava crédito.

### Banco
- Migração 0007: novo valor `terceiros` no tipo de conta.

## [0.7.1] — 2026-11-22

### Novo
- Contas: botão **Editar** em cada conta. Dá para trocar o nome e informar o **saldo de hoje** de uma conta
  já criada (o app recalcula o saldo inicial para bater com esse valor, sem mexer nos lançamentos). No cartão,
  também limite, fechamento e vencimento. Arquivar passou para dentro da edição.

## [0.7.0] — 2026-11-17

### Novo
- **Módulo 5 — Benefícios e reembolsos** (tela Benefícios):
  - Auxílio-saúde com limite mensal ajustável (padrão R$ 2.000), usado, disponível e a receber.
  - Pedido de reembolso a partir de uma despesa de saúde: valor elegível, envio ao RH, previsão
    (enviado até o dia 20 → 1º dia útil do mês seguinte; depois → do outro mês), recebimento e "RH negou".
  - O crédito do reembolso entra no saldo mas **não é receita**: abate a despesa original no mês dela.
    Se a receita já veio no extrato importado, ela é aproveitada em vez de duplicar.
  - VR: saldo, gasto e recarga do mês, valor por dia até a próxima recarga. VT: créditos, uso e
    transporte pago com dinheiro próprio.
- **Módulo 6 — Orçamento** (tela Orçamento):
  - Limite mensal por categoria, usado (já sem reembolsos), disponível, percentual e projeção no ritmo atual.
  - Aviso a partir de 80% do limite, também no Início.
  - Saldo projetado para o fim do mês: dinheiro livre − despesas previstas + entradas previstas − faturas
    que vencem no mês.
  - Poupança possível: o menor entre a meta (padrão R$ 760, ajustável em Ajustes) e o saldo projetado —
    nunca sugere guardar dinheiro já comprometido.

### Mudou
- Layout para computador: menu lateral fixo, telas em colunas (Início, Movimentações em tabela com painel
  de categorias, Contas com formulário ao lado, Cartões, Categorias, Ajustes). No celular, barra de baixo
  com Início, Movimentos, Orçamento, Benefícios e Mais.
- Filtros de Movimentações quebram linha: nada de arrastar para o lado.
- Contas: "Data do saldo" virou "Saldo de hoje", com explicação; a data só aparece em "Saldo de outro dia?".
- Botões sobem no hover, afundam ao apertar e mostram um giro enquanto salvam; avisos de sucesso no canto.
- Carregamento: barra fina no topo no instante do clique e esqueleto no formato da tela.
- Funções da Vercel fixadas em São Paulo (gru1), perto do banco.

### Banco
- Migração 0006: tabelas `reimbursements` e `budgets` (com RLS), coluna `transactions.reimburses_id`,
  `user_settings.health_allowance_cents` e `savings_goal_cents`.

## [0.6.1] — 2026-11-16

### Corrigido
- Início (e outras telas) carregando para sempre em produção: o pooler de transações do
  Supabase deixava presas as consultas paralelas (o banco ficava em `ClientRead`). O app agora
  usa o modo de sessão do pooler (porta 5432) automaticamente; `DB_POOLER_MODE=transaction`
  volta ao modo anterior.
- Conexões ociosas são fechadas após 20 s e renovadas a cada 5 min, para não reaproveitar
  sockets mortos depois que a função da Vercel fica parada.

## [0.6.0] — 2026-11-16

### Módulo 4 — Importação e conciliação

- **Importar** (em Movimentações): fatura do cartão Nubank (PDF), extrato Pluxee (PDF), extratos de banco em OFX e CSV (Nubank conta, Nubank cartão, Bradesco/Itaú em Latin-1, genérico).
- Conta detectada pelo arquivo (fatura → cartão Nubank; Pluxee → VR).
- **Tela de conferência** antes de gravar: marcar/desmarcar, categoria sugerida (aprendida ou por palavra-chave), conta de origem/destino das transferências.
- **Duplicatas:** cada lançamento tem uma impressão digital; reimportar o mesmo arquivo não duplica. Lançamentos feitos à mão com mesmo valor e data próxima aparecem desmarcados.
- **Parcelas da fatura viram parcelamentos** (ex.: uma compra em 4/10 → 3 parcelas já pagas antes do app). A fatura seguinte reconhece o parcelamento já cadastrado.
- Pagamento de fatura no extrato do banco vira **transferência para o cartão** (não é gasto); na fatura, vem desmarcado para não contar duas vezes.
- IOF vai para "Juros e tarifas"; estornos abatem a fatura; crédito com juros (limite convertido em saldo) vem desmarcado para decisão.
- Conferência da soma lida com o total da fatura; aviso se não bater.
- Ajuste do saldo inicial para bater com o saldo do extrato (Pluxee, OFX).
- Histórico de importações com **desfazer**.

### Corrigido

- **Esqueci minha senha:** o link agora funciona em qualquer navegador (inclusive o do Outlook/Gmail). Antes, o fluxo PKCE exigia abrir o link no mesmo navegador e levava de volta ao login. Link expirado/já usado mostra aviso e botão para pedir outro.

### Testes

- 98 testes automatizados + testes de ponta a ponta no navegador (reset de senha: 6 cenários; importação: 9 passos pela interface).

## [0.5.2] — 2026-11-16

### Corrigido

- O Supabase gratuito pausa o projeto após ~7 dias sem uso, deixando o app travado. Tarefa diária da Vercel (`/api/manter-ativo`, 08:17 em Brasília) faz uma consulta mínima para mantê-lo ativo.

## [0.5.1] — 2026-11-16

### Desempenho

- Sessão validada pela assinatura do token (`getClaims`), sem ir ao servidor de Auth a cada clique; antes eram até 3 chamadas por tela.
- Verificação de usuário, contas, cartões, categorias e renda memorizadas por requisição: o Início deixou de repetir as mesmas consultas (de ~16 para ~8 idas ao banco, metade em paralelo).
- Estrutura inicial (seed) conferida uma vez por instância do servidor, não a cada tela.
- Tela de carregamento imediata (mascote "pensando") ao navegar.
- Previsão do tempo espera no máximo 1,5 s.
- Ao salvar o nome em Ajustes, a sessão é renovada para ele aparecer na hora.

## [0.5.0] — 2026-11-08

### Módulo 3 — Cartões, faturas e parcelas

- **Faturas por ciclo:** compra antes do dia de fechamento entra na fatura do mês; no dia ou depois, na seguinte. Vencimento calculado pelo dia de vencimento (mês seguinte quando é menor que o fechamento).
- **Tela de cartões:** fatura atual, situação (aberta, fechada, paga, vencida), fechamento, vencimento e limite usado/disponível.
- **Fatura detalhada** com navegação entre meses: compras à vista, parcelas (k/n) e estornos; pagamentos reconhecidos pelas transferências para o cartão.
- **Compra parcelada:** por valor total ou da parcela; centavos que sobram na 1ª parcela; prévia das faturas; suporte a parcelamentos antigos ("parcelas já pagas antes do app" não viram dívida).
- A compra parcelada continua sendo **uma despesa na data da compra**; as parcelas só distribuem o compromisso entre as faturas.
- **Renda comprometida:** parcelas das próximas 6 faturas, em % da renda líquida (alerta acima de 30%), total a pagar e parcelamentos ativos.
- **Assinaturas:** despesas recorrentes do cartão, com total mensal.
- "Registrar pagamento" abre uma transferência já preenchida (conta → cartão, valor que falta).
- Ajustes: renda líquida mensal e acesso às Categorias. Menu: Início, Movimentos, Cartões, Contas, Ajustes.

## [0.4.0] — 2026-11-07

### Módulo 2 — Movimentações

- Lançamentos de **receita, despesa e transferência**, com conta, categoria, forma de pagamento, situação (pago/pendente), recorrência, observações e "a confirmar".
- **Saldo das contas calculado pelos lançamentos pagos** (saldo inicial + movimentos).
- **Transferência nunca é gasto.** Pagar a fatura = transferência da conta para o cartão: a compra conta uma vez só.
- Data opcional quando marcado "a confirmar" (nunca inventamos datas); filtros "A confirmar" e "Sem data".
- **Categorização inteligente:** sugere pela descrição (palavras-chave conhecidas) e **aprende com as suas escolhas** por estabelecimento.
- **Comprovantes:** PDF ou foto até 4 MB, tipo verificado pelos bytes, guardados em pasta privada do Supabase Storage; abertos por link temporário de 60 s.
- Tela de movimentações com navegação por mês, busca, filtros e resumo (entradas, despesas, transferido).
- Início com o mês real: entradas, despesas, para onde foi o dinheiro e pendências a confirmar.
- Exclusão lógica com confirmação (sai do saldo, fica na auditoria).

## [0.3.1] — 2026-11-07

### Adicionado

- Botão **Sair** visível no topo do Início (além de Ajustes → Segurança).

## [0.3.0] — 2026-11-07

### Adicionado

- **Esqueci minha senha:** pedido do link por e-mail, rota `/auth/confirm` (aceita `token_hash` e `code`) e tela para criar a nova senha (10+ caracteres, letras e números). A resposta não revela se o e-mail existe.
- **Janela do mascote:** céu em pixel art que segue a hora do aparelho (amanhecer, dia, entardecer, noite), com sol ou lua andando, estrelas, nuvens, chuva, garoa, neblina e relâmpagos.
- **Previsão do tempo** do Rio de Janeiro pela Open-Meteo (gratuita, sem chave), com nascer e pôr do sol reais; legenda com temperatura, mínima e máxima no Início.

## [0.2.0] — 2026-11-07

### Adicionado

- Início: saudação com o seu nome, data completa e cartão do próximo salário (1º dia útil, com feriados nacionais e do RJ) com o progresso do ciclo.
- Tipo de conta **Conta salário** (conta como dinheiro livre).
- Ajustes reorganizados em grupos: Perfil (nome de exibição), Aparência, Calendário financeiro, Segurança e privacidade, Sobre.

### Alterado

- Ícone de Ajustes agora é uma engrenagem.

## [0.1.1] — 2026-11-04

### Alterado

- Índices nas chaves estrangeiras `accounts.institution_id` e `categories.parent_id`.
- Políticas RLS usam `(select auth.uid())`, avaliado uma vez por consulta (recomendação do Supabase).

## [0.1.0] — 2026-11-04

### Módulo 1 — Base

- Projeto Next.js 16 + TypeScript, PWA instalável, tema claro/escuro.
- Banco: instituições, contas, categorias (com subcategorias) e log de auditoria. Valores em centavos.
- Tipos de conta separam dinheiro livre de benefícios (VR, VT, auxílio-saúde), cartões e investimentos.
- Estrutura inicial: Bradesco, Nubank, XP, Pluxee e 23 categorias (com subcategorias), sem valores financeiros.
- Categorias marcadas como essenciais (base da reserva de emergência); arquivar em vez de apagar.
- Login restrito a um único e-mail; sessão em cookie httpOnly; RLS no Supabase.
- Cabeçalhos de segurança (CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy).
- Mascote em pixel art com estados trabalhando, pensando e comemorando.
- 33 testes automatizados.
