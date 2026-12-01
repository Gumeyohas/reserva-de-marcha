# Reserva de Marcha

Sistema pessoal de gestão financeira. O nome vem da relojoaria: **reserva de marcha** é quanto tempo um relógio continua funcionando sem receber corda. Aqui, é quanto tempo você aguenta sem salário — e o app existe para fazer esse número crescer.

**Modo consulta:** o app organiza e acompanha. Nunca faz pagamentos, transferências, Pix, aplicações ou resgates.

## Stack

| Camada | Escolha | Por quê |
|---|---|---|
| App | Next.js 16 (App Router) + TypeScript, PWA | Um só projeto para tela e servidor; instala no celular |
| Banco | PostgreSQL (Supabase, região São Paulo) + Drizzle ORM | SQL padrão, migrável para qualquer Postgres |
| Autenticação | Supabase Auth (e-mail e senha) | Gratuito; sessões em cookie httpOnly |
| Validação | Zod | Toda entrada é validada no servidor |
| Estilo | Tailwind CSS 4 com tokens da paleta | Tema claro e escuro |
| Testes | Vitest + PGlite | Postgres real em memória, sem dados reais |

Custo: R$ 0 nos planos gratuitos de Supabase e Vercel.

## Rodar localmente

```bash
npm install
cp .env.example .env.local   # preencha com os dados do seu projeto Supabase
npm run db:migrate           # cria tabelas e políticas de acesso (RLS)
npm run dev                  # http://localhost:3000
```

Testes e verificações:

```bash
npm test          # regras de negócio contra Postgres em memória
npm run typecheck
npm run lint
```

Testes de ponta a ponta no navegador (Playwright, Auth falso e Postgres em memória, só dados fictícios):
veja [tests/e2e/README.md](tests/e2e/README.md). Suítes: `v10` (Apple Pay e resumo diário), `v09` (planejamento, verba, simulador, eventos,
reserva, exportação), `v07` (layout, benefícios, orçamento), `inicio`, `reset-senha` e `importar`.

## O que o app responde

- Quanto ainda posso gastar no cartão até a fatura fechar (verba fixa de gastos livres).
- Quanto sobra em cada mês, pelo mês em que cada conta vence, em três cenários.
- O menor saldo previsto, quando encosta na reserva e se falta caixa em algum dia.
- Se uma compra cabe, e se é melhor à vista ou parcelada (Simulador; nada é gravado sem confirmar).
- Quanto um evento vai custar, inclusive com valores ainda desconhecidos.
- Quantos meses a reserva cobre e quanto falta para recompor.

## Notificações e Apple Pay (v0.10)

As notificações usam Web Push, que é gratuito. Para isso, o app precisa de um par de chaves VAPID. Gere as chaves uma vez:

```bash
npx web-push generate-vapid-keys
```

Cadastre na Vercel (Settings → Environment Variables, ambiente Production) e faça um novo deploy:

| Variável | Valor |
|---|---|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | a chave pública |
| `VAPID_PRIVATE_KEY` | a chave privada (não compartilhe) |
| `VAPID_SUBJECT` | `mailto:` seguido de um e-mail seu |
| `CRON_SECRET` | um texto aleatório; a Vercel envia esse valor ao chamar o cron |

No iPhone, as notificações só funcionam com o app instalado: Safari → Compartilhar → Adicionar à Tela de
Início. Abra o app pelo ícone, vá em Ajustes → Automação e ligue as notificações.

A captura do Apple Pay está em Ajustes → Automação. Lá você cria a chave, liga os cartões pelo nome na Carteira
e segue o passo a passo do app Atalhos.

## Backup

Ajustes → Seus dados: backup completo em JSON e lançamentos em CSV. Para restaurar num banco **vazio**
(por exemplo, um projeto Supabase novo depois das migrações):

```bash
DATABASE_URL=... npm run db:restaurar -- caminho/do/backup.json
```

## Configurar o Supabase (uma vez)

1. Crie um projeto gratuito em supabase.com, região **South America (São Paulo)**.
2. Em **Authentication → Users**, crie seu usuário com e-mail e senha forte. Desligue o cadastro público em **Authentication → Providers → Email → Allow new users to sign up**.
3. Copie para `.env.local`: URL e chave `anon` (Project Settings → API) e a connection string (Project Settings → Database).
4. Defina `ALLOWED_EMAIL` com o seu e-mail. Qualquer outro é recusado, mesmo que exista no Supabase.
5. Rode `npm run db:migrate` usando a conexão **direta** (porta 5432).

## Publicar na Vercel

1. Importe o repositório na Vercel (plano Hobby).
2. Cadastre as mesmas variáveis de ambiente; use a connection string do **Session pooler** (porta 5432) em `DATABASE_URL`.
3. A cada push na `main`, a Vercel publica uma nova versão.

## Versionamento

SemVer (`MAJOR.MINOR.PATCH`). A versão vem do `package.json` e aparece no app. Toda mudança atualiza a versão e o [CHANGELOG](CHANGELOG.md).

## Estrutura

```
src/
  app/            telas e ações do servidor (inicio, planejamento, simulador, eventos, reserva, contas, cartões...)
  components/     componentes visuais (Mascote, BottomNav)
  db/             schema, cliente, seed
  lib/            regras puras: dinheiro, contas, validação, autenticação
  server/         acesso a dados, sempre filtrado pelo usuário
drizzle/          migrações SQL versionadas
supabase/rls.sql  políticas de acesso por linha
tests/            testes automatizados
docs/             arquitetura e decisões
```
