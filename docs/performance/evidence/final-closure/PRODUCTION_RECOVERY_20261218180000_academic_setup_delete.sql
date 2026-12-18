-- RECOVERY ONLY — Academic Setup recoverable soft-delete (Production: ulfpefapjpglqrqbmgxp)
-- Do NOT run during normal rollout. Use only if BLOCK 1 must be rolled back before client use.
-- Soft-deleted rows remain in the database (deleted_at set). This recovery does NOT wipe them.
-- Removes soft-delete / restore RPCs. Does not drop deleted_* columns (safe to leave).

begin;

drop function if exists public.soft_delete_academic_setup_record(text, uuid, text);
drop function if exists public.restore_academic_setup_record(text, uuid);
drop function if exists public.delete_academic_setup_record(text, uuid);

-- Keep institution-scope helper if other code may depend on it after partial apply.
-- drop function if exists public.current_app_user_can_manage_institution_academic_masters();

create or replace function public.protect_academic_house()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'HOUSE_DELETE_FORBIDDEN';
  end if;
  if new.code is distinct from old.code then
    raise exception 'HOUSE_CODE_IMMUTABLE';
  end if;
  if new.campus_id is distinct from old.campus_id
     or new.institution_id is distinct from old.institution_id then
    raise exception 'CAMPUS_IMMUTABLE';
  end if;
  return new;
end;
$$;

-- Optional: remove ledger row only if this migration was registered and must be re-applied later.
-- delete from supabase_migrations.schema_migrations where version = '20261218180000';

commit;

-- NOTE: Academics Admin write policies from this migration are intentionally retained on recovery
-- because they also restore required INSERT/UPDATE authority. Drop them only with a
-- separately authorized remediation if that write path must be reversed.
-- NOTE: Soft-deleted Academic Setup rows (deleted_at IS NOT NULL) stay recoverable via SQL
-- until restore RPC is re-applied: UPDATE ... SET deleted_at = NULL, deleted_by = NULL, deletion_reason = NULL.
