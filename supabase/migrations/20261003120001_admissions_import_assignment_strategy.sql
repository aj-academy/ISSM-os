-- Persist import assignment strategy chosen at preview time.
-- UNASSIGNED | FIXED_STAFF | COUNSELLOR_COLUMN

alter table public.admission_lead_import_batches
  add column if not exists assignment_strategy text not null default 'COUNSELLOR_COLUMN';

alter table public.admission_lead_import_batches
  add column if not exists fixed_assignee_user_id uuid references public.users (id) on delete restrict;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_lead_import_batches_assignment_strategy_check'
  ) then
    alter table public.admission_lead_import_batches
      add constraint admission_lead_import_batches_assignment_strategy_check
      check (
        assignment_strategy in ('UNASSIGNED', 'FIXED_STAFF', 'COUNSELLOR_COLUMN')
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_lead_import_batches_fixed_assignee_strategy_check'
  ) then
    alter table public.admission_lead_import_batches
      add constraint admission_lead_import_batches_fixed_assignee_strategy_check
      check (
        (assignment_strategy = 'FIXED_STAFF' and fixed_assignee_user_id is not null)
        or (assignment_strategy <> 'FIXED_STAFF' and fixed_assignee_user_id is null)
      );
  end if;
end $$;

comment on column public.admission_lead_import_batches.assignment_strategy is
  'How newly created import leads are owned: UNASSIGNED, FIXED_STAFF, or COUNSELLOR_COLUMN.';

comment on column public.admission_lead_import_batches.fixed_assignee_user_id is
  'When assignment_strategy = FIXED_STAFF, every newly created lead is assigned to this staff user.';
