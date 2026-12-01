# Testes de ponta a ponta (navegador)

Rodam o app de verdade no Chromium (Playwright), com um Auth falso que imita o Supabase e,
na importação, um Postgres local (PGlite) com as migrações reais. Nenhum dado real é usado.

```bash
# 1. Build apontando para os serviços de teste
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 NEXT_PUBLIC_SUPABASE_ANON_KEY=anon \
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres npx next build

# 2. App (uma conexão de banco: o PGlite não multiplexa consultas paralelas)
DB_POOL_MAX=1 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 NEXT_PUBLIC_SUPABASE_ANON_KEY=anon \
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres ALLOWED_EMAIL=teste@exemplo.com \
NEXT_PUBLIC_SITE_URL=http://localhost:3460 PORT=3460 npx next start &

# 3. Testes
APP_URL=http://localhost:3460 node tests/e2e/reset-senha.e2e.mjs
node tests/e2e/v10.e2e.mjs        # Apple Pay pelo Atalho e resumo diário
node tests/e2e/v09.e2e.mjs        # planejamento, verba, simulador, eventos, reserva, exportação
node tests/e2e/v07.e2e.mjs        # layout computador/celular, benefícios, reembolsos e orçamento
node tests/e2e/inicio.e2e.mjs     # Início de usuário novo e aviso de senha alterada
node tests/e2e/importar.e2e.mjs   # usa FATURA_PDF e PLUXEE_PDF: gere com python3 tests/e2e/gerar-pdfs.py
```
