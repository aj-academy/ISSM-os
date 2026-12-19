-- BLOCK 3 — Migration ledger registration (Production: ulfpefapjpglqrqbmgxp)
-- Run ONLY after BLOCK 2 returns ready_for_ledger = true.
-- Does not touch 20261218180000.

do $$
begin
  if exists (
    select 1 from supabase_migrations.schema_migrations where version = '20261218200000'
  ) then
    raise notice 'Ledger already contains 20261218200000';
    return;
  end if;

  begin
    insert into supabase_migrations.schema_migrations (version, name)
    values ('20261218200000', 'academic_setup_single_campus_admin_soft_delete');
  exception
    when undefined_column then
      insert into supabase_migrations.schema_migrations (version)
      values ('20261218200000');
  end;
end $$;

select version
from supabase_migrations.schema_migrations
where version = '20261218200000';
