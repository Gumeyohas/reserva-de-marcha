-- Defesa em profundidade: mesmo que alguém use a API do Supabase com a chave pública,
-- cada linha só é visível para o próprio dono. O app também filtra por user_id em toda consulta.
-- (select auth.uid()) é avaliado uma vez por consulta, não por linha.
-- Aplicado por scripts/migrate.ts depois das migrações do Drizzle. Idempotente.

do $$
declare t text;
begin
  foreach t in array array['institutions', 'accounts', 'categories', 'audit_log', 'transactions', 'merchant_rules', 'attachments', 'installment_plans', 'user_settings', 'import_batches', 'reimbursements', 'budgets', 'commitments', 'events', 'planned_items', 'reserve_buckets', 'reserve_moves', 'asset_sales', 'push_subscriptions', 'daily_briefs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists dono_%1$s on public.%1$I', t);
    execute format(
      'create policy dono_%1$s on public.%1$I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t
    );
  end loop;
end $$;

-- O log de auditoria só aceita inserção pela API (nada de editar ou apagar o histórico)
drop policy if exists dono_audit_log on public.audit_log;
drop policy if exists auditoria_leitura on public.audit_log;
drop policy if exists auditoria_insercao on public.audit_log;
create policy auditoria_leitura on public.audit_log for select to authenticated using (user_id = (select auth.uid()));
create policy auditoria_insercao on public.audit_log for insert to authenticated with check (user_id = (select auth.uid()));
