# Arquitetura e decisões

## Princípios

1. **Precisão financeira antes de tudo.** Dinheiro é inteiro em centavos. Nada de float.
2. **Separar dinheiro livre de benefícios.** VR, VT e auxílio-saúde são contas do grupo `beneficio` e nunca entram no "dinheiro livre".
3. **Compra no cartão é despesa na data da compra; pagar a fatura é liquidação.** (Módulo 3.)
4. **Reembolso compensa a despesa médica, não é receita.** (Módulo 5.)
5. **Nada é inventado.** Dado ausente fica pendente de confirmação.
6. **Modo consulta.** O app não movimenta dinheiro.

## Camadas

- `lib/` — regras puras, sem banco. Fáceis de testar.
- `server/` — acesso a dados. **Toda função recebe `userId` e filtra por ele.** A UI nunca consulta o banco diretamente.
- `app/` — telas (Server Components) e ações do servidor. Toda ação chama `requireUser()` e valida a entrada com Zod.

## Segurança

| Ameaça | Mitigação |
|---|---|
| Outra pessoa entrar | Só `ALLOWED_EMAIL` passa; cadastro público desligado no Supabase |
| Acesso aos dados de outro usuário | Filtro por `user_id` no app + RLS no Postgres (`supabase/rls.sql`) |
| Roubo de sessão | Cookie httpOnly, `Secure`, `SameSite=Lax`; renovação no `proxy.ts` |
| XSS / clickjacking | CSP restritiva, `frame-ancestors 'none'`, React escapa conteúdo |
| CSRF | Server Actions do Next verificam a origem da requisição |
| Entrada maliciosa | Zod em toda ação; restrições `CHECK` no banco |
| Perda de dados | Categorias e contas são arquivadas, nunca apagadas; backup no módulo 11 |
| Rastro de alterações | `audit_log` registra criação, edição e arquivamento |

O app conecta ao Postgres com um usuário de servidor (que ignora RLS). Por isso o filtro por `user_id` na camada `server/` é a proteção principal, e os testes verificam que um usuário não lê nem altera dados de outro. O RLS protege o acesso direto pela API do Supabase.

## Dados de teste × dados reais

Os testes usam PGlite (Postgres em memória) e IDs fictícios. Dados reais (faturas, extratos) nunca entram no repositório (`.gitignore` bloqueia `dados-reais/` e `backups/`).

## Limites dos planos gratuitos

- **Supabase Free:** projeto pausa após ~7 dias sem acesso; 500 MB de banco; 1 GB de arquivos. Uso diário evita a pausa.
- **Vercel Hobby:** uso pessoal, sem custo.
