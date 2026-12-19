-- BLOCK 3 — Migration ledger registration (Production: ulfpefapjpglqrqbmgxp)
-- Run ONLY after BLOCK 2 returns ready_for_ledger = true.
-- Idempotent: skips if version already present.

do $$
begin
  if exists (
    select 1 from supabase_migrations.schema_migrations where version = '20261218180000'
  ) then
    raise notice 'Ledger already contains 20261218180000';
    return;
  end if;

  begin
    insert into supabase_migrations.schema_migrations (version, name)
    values ('20261218180000', 'academic_setup_masters_admin_write');
  exception
    when undefined_column then
      insert into supabase_migrations.schema_migrations (version)
      values ('20261218180000');
  end;
end $$;

select version
from supabase_migrations.schema_migrations
where version = '20261218180000';
