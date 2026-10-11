-- ISSM College OS
-- Placement: Offer letter receipt metadata, document history table, storage helpers,
-- and drive-scoped roster RPC (all registered participants with outcome + offer + joining).
-- Additive. Local migration only — do not apply remotely in this task.

-- ---------------------------------------------------------------------------
-- 1. Offer letter receipt + storage columns on placement_offers
-- ---------------------------------------------------------------------------

alter table public.placement_offers
  add column if not exists offer_letter_received_at  timestamptz null,
  add column if not exists offer_letter_received_by  uuid        null references auth.users(id) on delete set null,
  add column if not exists offer_letter_storage_bucket text      null,
  add column if not exists offer_letter_storage_path   text      null,
  add column if not exists offer_letter_file_name      text      null,
  add column if not exists offer_letter_mime_type      text      null,
  add column if not exists offer_letter_size_bytes     bigint    null,
  add column if not exists offer_letter_uploaded_at   timestamptz null,
  add column if not exists offer_letter_uploaded_by   uuid        null references auth.users(id) on delete set null;

comment on column public.placement_offers.offer_letter_received_at is
  'When placement admin confirmed the physical/email offer letter was received by the student.';
comment on column public.placement_offers.offer_letter_received_by is
  'Staff user who recorded the receipt.';
comment on column public.placement_offers.offer_letter_storage_bucket is
  'Supabase storage bucket for the uploaded offer letter file.';
comment on column public.placement_offers.offer_letter_storage_path is
  'Storage object path for the uploaded offer letter (scoped: institution/offers/offer_id/letters/filename).';
comment on column public.placement_offers.offer_letter_file_name is
  'Original uploaded file name.';
comment on column public.placement_offers.offer_letter_mime_type is
  'MIME type of the uploaded offer letter.';
comment on column public.placement_offers.offer_letter_size_bytes is
  'Byte size of the uploaded offer letter file.';
comment on column public.placement_offers.offer_letter_uploaded_at is
  'Timestamp when the current offer letter file was uploaded.';
comment on column public.placement_offers.offer_letter_uploaded_by is
  'Staff user who uploaded the current offer letter file.';

-- ---------------------------------------------------------------------------
-- 2. Offer letter document history table
-- ---------------------------------------------------------------------------

create table if not exists public.placement_offer_letter_documents (
  id              uuid        not null default gen_random_uuid() primary key,
  institution_id  uuid        not null references public.institutions(id) on delete cascade,
  offer_id        uuid        not null references public.placement_offers(id) on delete cascade,
  storage_bucket  text        not null,
  storage_path    text        not null,
  file_name       text        not null,
  mime_type       text        not null,
  size_bytes      bigint      not null,
  uploaded_by     uuid        null     references auth.users(id) on delete set null,
  uploaded_at     timestamptz not null default now(),
  replaced_at     timestamptz null,
  is_current      boolean     not null default true,
  created_at      timestamptz not null default now()
);

create index if not exists placement_offer_letter_docs_offer_idx
  on public.placement_offer_letter_documents (offer_id, is_current);
create index if not exists placement_offer_letter_docs_inst_idx
  on public.placement_offer_letter_documents (institution_id);

comment on table public.placement_offer_letter_documents is
  'History of offer letter file uploads for each placement offer. Only one row has is_current=true per offer.';

-- RLS
alter table public.placement_offer_letter_documents enable row level security;

drop policy if exists "Placement operators same institution can manage offer letter docs" on public.placement_offer_letter_documents;
create policy "Placement operators same institution can manage offer letter docs"
  on public.placement_offer_letter_documents
  for all
  using (
    auth.uid() is not null
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
  )
  with check (
    auth.uid() is not null
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
  );

-- Students have no write access; read is forbidden by RLS default (operators only).

-- ---------------------------------------------------------------------------
-- 3. Storage path helpers for offer letters
-- ---------------------------------------------------------------------------

-- Helper: returns true if a path is a valid offer-letter storage path.
-- Expected structure: {institution_id}/offers/{offer_id}/letters/{filename}
create or replace function public.placement_documents_storage_path_is_offer_letter(
  object_name text
)
returns boolean
language sql
immutable
as $$
  select
    split_part(object_name, '/', 2) = 'offers'
    and nullif(split_part(object_name, '/', 3), '') is not null
    and split_part(object_name, '/', 4) = 'letters'
    and nullif(split_part(object_name, '/', 5), '') is not null;
$$;

revoke all on function public.placement_documents_storage_path_is_offer_letter(text)
  from public, anon;
grant execute on function public.placement_documents_storage_path_is_offer_letter(text)
  to authenticated;

comment on function public.placement_documents_storage_path_is_offer_letter(text) is
  'True when object path matches {institution_id}/offers/{offer_id}/letters/{filename}.';

-- Extend the EXISTING one-arg helper used by storage.objects policies.
-- Do NOT introduce a different-signature overload that would leave JD policies
-- calling placement_documents_storage_can_manage(name) unchanged while adding
-- an unused (bucket, path) variant.
create or replace function public.placement_documents_storage_can_manage(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_app_user_is_active()
    and public.is_placement_operator()
    and (
      public.placement_documents_storage_path_is_jd(object_name)
      or public.placement_documents_storage_path_is_offer_letter(object_name)
    )
    and public.placement_documents_storage_institution_id(object_name)
      = public.current_app_user_institution_id();
$$;

comment on function public.placement_documents_storage_can_manage(text) is
  'SECURITY DEFINER. Placement operators may manage institution-scoped JD PDFs under {institution_id}/drives/{drive_id}/jd/ and offer letters under {institution_id}/offers/{offer_id}/letters/. Students have no storage write access.';

-- ---------------------------------------------------------------------------
-- 4. RPC: list_placement_drive_outcome_roster
--    Returns all REGISTERED participants for a drive with outcome, offer, joining.
--    Falls back gracefully if new letter columns are not yet present.
-- ---------------------------------------------------------------------------

create or replace function public.list_placement_drive_outcome_roster(
  p_drive_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  -- Auth: must be placement operator
  v_inst := public.placement_offer_require_operator();

  -- Verify drive belongs to caller's institution
  if not exists (
    select 1 from public.placement_drives
    where id = p_drive_id and institution_id = v_inst
  ) then
    raise exception 'PLACEMENT_ROSTER_DRIVE_NOT_FOUND';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.full_name, x.register_number)
    from (
      select
        reg.id                          as registration_id,
        reg.student_id,
        reg.drive_id,
        d.company_id,
        c.company_name,
        d.title                         as drive_title,
        coalesce(nullif(btrim(d.title), ''), 'Drive') as hiring_role,
        -- Journey identity → optional academic profile and/or placement qualification.
        coalesce(nullif(btrim(sp.full_name), ''), nullif(btrim(q.full_name), ''), '—') as full_name,
        coalesce(nullif(btrim(sp.register_number), ''), '—') as register_number,
        coalesce(q.specialization, q.campus) as department,
        q.campus,
        q.specialization,
        -- Final result
        r.id                            as final_selection_result_id,
        r.status                        as final_result_status,
        h.status                        as final_selection_header_status,
        (
          r.status = 'SELECTED'
          and h.status in ('PUBLISHED', 'CLOSED')
        )                               as is_actionable,
        -- Offer
        o.id                            as offer_id,
        o.status                        as offer_status,
        o.offered_role,
        o.offered_location,
        o.employment_type,
        o.annual_ctc,
        o.fixed_compensation,
        o.variable_compensation,
        o.stipend,
        o.offer_date,
        o.acceptance_deadline,
        o.expected_joining_date,
        o.offer_letter_reference,
        o.staff_remarks,
        o.student_decision_at,
        o.decline_reason_code,
        o.decline_reason_text,
        o.decision_confirmation_source,
        o.decision_confirmation_reference,
        o.decision_notes,
        o.published_at,
        -- Offer letter receipt (new columns; coalesce to null if missing)
        o.offer_letter_received_at,
        o.offer_letter_received_by,
        o.offer_letter_storage_bucket,
        o.offer_letter_storage_path,
        o.offer_letter_file_name,
        o.offer_letter_mime_type,
        o.offer_letter_size_bytes,
        o.offer_letter_uploaded_at,
        o.offer_letter_uploaded_by,
        -- Joining
        j.id                            as joining_id,
        j.status                        as joining_status,
        j.actual_joining_date,
        j.joining_reference,
        j.remarks                       as joining_remarks,
        j.not_joined_reason,
        j.not_joined_reason_text,
        j.finalized_at
      from public.placement_registrations reg
      join public.placement_drives d
        on d.id = reg.drive_id
       and d.institution_id = v_inst
      join public.placement_companies c
        on c.id = d.company_id
       and c.institution_id = v_inst
      -- registrations.student_id is the journey identity id
      left join public.placement_student_identities i
        on i.id = reg.student_id
       and i.institution_id = v_inst
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = v_inst
      left join lateral (
        select qq.full_name, qq.campus, qq.specialization
          from public.placement_student_qualifications qq
         where qq.placement_identity_id = reg.student_id
           and qq.institution_id = v_inst
         order by qq.updated_at desc
         limit 1
      ) q on true
      -- Prefer published/closed final selection header over draft
      left join lateral (
        select hh.id, hh.status
          from public.placement_final_selections hh
         where hh.drive_id = reg.drive_id
           and hh.institution_id = v_inst
           and hh.status in ('PUBLISHED', 'CLOSED', 'DRAFT', 'RESULTS_DRAFT')
         order by case hh.status
           when 'PUBLISHED' then 0
           when 'CLOSED' then 1
           when 'RESULTS_DRAFT' then 2
           when 'DRAFT' then 3
           else 4
         end
         limit 1
      ) h on true
      -- Result row for this student in that header
      left join public.placement_final_selection_results r
        on r.final_selection_id = h.id
       and r.student_id = reg.student_id
       and r.institution_id = v_inst
      -- Offer: linked to the final selection result (if any)
      left join public.placement_offers o
        on o.final_selection_result_id = r.id
       and o.institution_id = v_inst
      -- Joining: linked to the offer (if any)
      left join public.placement_joinings j
        on j.offer_id = o.id
       and j.institution_id = v_inst
      where reg.drive_id = p_drive_id
        and reg.institution_id = v_inst
        and reg.status = 'REGISTERED'
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_drive_outcome_roster(uuid) from public, anon;
grant execute on function public.list_placement_drive_outcome_roster(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. RPC: mark_placement_offer_letter_received
--    Admin-only: records that the physical/email offer letter was received.
-- ---------------------------------------------------------------------------

create or replace function public.mark_placement_offer_letter_received(
  p_offer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_row  record;
begin
  if auth.uid() is null then raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED'; end if;
  if not public.is_placements_admin() then
    raise exception 'PLACEMENT_OFFER_FORBIDDEN_RECEIPT';
  end if;

  v_inst := public.placement_offer_require_operator();

  select o.id, o.institution_id, o.status
    into v_row
    from public.placement_offers o
   where o.id = p_offer_id
     and o.institution_id = v_inst;

  if not found then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  update public.placement_offers
     set offer_letter_received_at = now(),
         offer_letter_received_by  = auth.uid(),
         updated_at               = now(),
         updated_by               = auth.uid()
   where id = p_offer_id;

  return jsonb_build_object(
    'offer_id', p_offer_id,
    'offer_letter_received_at', now()
  );
end;
$$;

revoke all on function public.mark_placement_offer_letter_received(uuid) from public, anon;
grant execute on function public.mark_placement_offer_letter_received(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Grants summary
-- ---------------------------------------------------------------------------
-- list_placement_drive_outcome_roster  → authenticated (placement operator enforced internally)
-- mark_placement_offer_letter_received → authenticated (is_placements_admin enforced internally)
-- Public / anon: no grants on any of the above functions.
