-- =============================================================================
-- ISSM-OS — Rollback for 20261210120000_placements_multi_campus_membership.sql
-- Developer: NIKHILESH
-- Restores grant_user_campus_access and revoke_user_campus_access to exact
-- 20261209120000_user_campus_multi_membership.sql definitions.
-- DO NOT APPLY WITHOUT OPERATOR APPROVAL.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- SECTION 0: PRE-ROLLBACK AUDIT QUERY (READ-ONLY — RUN BEFORE ROLLBACK)
-- Identifies Placements staff (PLACEMENT_COORDINATOR or PLACEMENTS module role)
-- holding >1 currently-effective ACTIVE row in public.user_campus_access.
-- -----------------------------------------------------------------------------
-- with placements_users as (
--   select distinct ur.user_id
--   from public.user_roles ur
--   join public.roles r on r.id = ur.role_id
--   where ur.status = 'ACTIVE'
--     and r.code = 'PLACEMENT_COORDINATOR'
--   union
--   select distinct umr.user_id
--   from public.user_module_roles umr
--   join public.modules m on m.id = umr.module_id
--   where umr.status = 'ACTIVE'
--     and m.code = 'PLACEMENTS'
-- )
-- select
--   u.id as user_id,
--   u.email,
--   u.institution_id,
--   count(uca.id) as active_campus_count,
--   string_agg(c.code || ' (' || uca.campus_id::text || ')', ', ' order by uca.effective_from asc, uca.created_at asc, uca.id asc) as ordered_campuses
-- from placements_users pu
-- join public.users u
--   on u.id = pu.user_id
-- join public.user_campus_access uca
--   on uca.user_id = pu.user_id
--  and uca.status = 'ACTIVE'
--  and uca.effective_from <= now()
--  and (uca.effective_to is null or uca.effective_to > now())
-- join public.campuses c
--   on c.id = uca.campus_id
-- group by u.id, u.email, u.institution_id
-- having count(uca.id) > 1
-- order by u.email;

-- -----------------------------------------------------------------------------
-- SECTION 1: DUAL-CAMPUS PLACEMENTS MEMBERSHIP RECONCILIATION (OPT-IN)
-- Why this is required when rolling back after dual-campus Placements usage:
--   1. After rollback restores 20261209120000, public.current_app_user_campus_id()
--      returns NULL for any Placements user who still holds >1 active effective campus.
--   2. Calling public.grant_user_campus_access(user_id, kept_campus_id) will NOT
--      close the extra campus because 20261209120000 returns early when the target
--      campus is already active (if v_has_target then return; end if;).
-- Keep this section commented so executing the rollback file never silently drops
-- a campus without explicit operator selection of Option A or Option B.
-- -----------------------------------------------------------------------------
--
-- OPTION A (Recommended — per-user GSA RPC before or after function restore):
-- Global Super Admin bypasses non-GSA module gates in revoke_user_campus_access,
-- enforces CAMPUS_LAST_MEMBERSHIP, and records USER_CAMPUS_ACCESS_CLOSED in audit_logs.
-- Run one statement per unwanted campus returned by Section 0:
--
--   select public.revoke_user_campus_access(
--     '<user_id>'::uuid,
--     '<campus_to_remove>'::uuid,
--     'Rollback reconciliation for 20261210120000'
--   );
--
-- OPTION B (Opt-in deterministic SQL block for DBA/service-role execution):
-- Keeps each dual-campus Placements user's earliest active membership (rn = 1),
-- guaranteeing zero users are ever left with 0 active campuses, closes rn > 1
-- memberships, and records USER_CAMPUS_ACCESS_CLOSED entries in public.audit_logs.
-- Uncomment only after reviewing Section 0 audit results:
--
-- with placements_users as (
--   select distinct ur.user_id
--   from public.user_roles ur
--   join public.roles r on r.id = ur.role_id
--   where ur.status = 'ACTIVE'
--     and r.code = 'PLACEMENT_COORDINATOR'
--   union
--   select distinct umr.user_id
--   from public.user_module_roles umr
--   join public.modules m on m.id = umr.module_id
--   where umr.status = 'ACTIVE'
--     and m.code = 'PLACEMENTS'
-- ),
-- ranked_memberships as (
--   select
--     uca.id,
--     uca.institution_id,
--     uca.user_id,
--     uca.campus_id,
--     row_number() over (
--       partition by uca.user_id
--       order by uca.effective_from asc, uca.created_at asc, uca.id asc
--     ) as rn
--   from public.user_campus_access uca
--   join placements_users pu on pu.user_id = uca.user_id
--   where uca.status = 'ACTIVE'
--     and uca.effective_from <= now()
--     and (uca.effective_to is null or uca.effective_to > now())
-- ),
-- to_close as (
--   select id
--   from ranked_memberships
--   where rn > 1
-- ),
-- closed as (
--   update public.user_campus_access uca
--   set status = 'INACTIVE',
--       effective_to = now(),
--       updated_at = now()
--   from to_close
--   where uca.id = to_close.id
--     and uca.status = 'ACTIVE'
--   returning uca.id, uca.institution_id, uca.user_id, uca.campus_id
-- )
-- insert into public.audit_logs (
--   institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
--   before_json, after_json, reason
-- )
-- select
--   closed.institution_id,
--   null,
--   'SYSTEM_ROLLBACK',
--   'USER_CAMPUS_ACCESS_CLOSED',
--   'user_campus_access',
--   closed.id,
--   jsonb_build_object('user_id', closed.user_id, 'campus_id', closed.campus_id, 'status', 'ACTIVE'),
--   jsonb_build_object('user_id', closed.user_id, 'campus_id', closed.campus_id, 'status', 'INACTIVE'),
--   'Rollback reconciliation for 20261210120000: retain earliest active Placements campus'
-- from closed;

-- -----------------------------------------------------------------------------
-- SECTION 2: RESTORE 20261209120000 FUNCTIONS AND GRANTS
-- -----------------------------------------------------------------------------

create or replace function public.grant_user_campus_access(
  p_user_id uuid,
  p_campus_id uuid,
  p_reason text default null,
  p_module text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_institution_id uuid;
  v_target_institution uuid;
  v_status text;
  v_has_target boolean;
  v_other_count integer;
  v_module text := upper(btrim(coalesce(p_module, '')));
  v_is_gsa boolean;
  v_new_id uuid;
begin
  if v_actor is null or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;
  if p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  v_is_gsa := public.is_global_super_admin();
  if not v_is_gsa
     and not public.is_academic_admin()
     and not public.is_admissions_module_admin()
     and not public.is_placements_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if exists (
    select 1
    from public.user_roles user_role
    join public.roles role on role.id = user_role.role_id
    where user_role.user_id = p_user_id
      and user_role.status = 'ACTIVE'
      and role.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  ) then
    raise exception 'GSA_CAMPUS_NOT_STORED';
  end if;

  if p_user_id = v_actor and not v_is_gsa then
    raise exception 'FORBIDDEN_SELF_ASSIGN';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  select users.institution_id
    into v_target_institution
  from public.users users
  where users.id = p_user_id;

  if v_target_institution is null then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_target_institution is distinct from v_institution_id then
    raise exception 'FORBIDDEN';
  end if;

  select campus.status
    into v_status
  from public.campuses campus
  where campus.id = p_campus_id
    and campus.institution_id = v_institution_id;

  if v_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  if not v_is_gsa then
    if not public.current_app_user_has_campus_access(p_campus_id) then
      raise exception 'CAMPUS_FORBIDDEN';
    end if;
    if v_module not in ('ACADEMICS', 'ADMISSIONS', 'PLACEMENTS') then
      raise exception 'CAMPUS_MODULE_REQUIRED';
    end if;
    if v_module = 'ACADEMICS' and not public.is_academic_admin() then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module = 'ADMISSIONS' and not public.is_admissions_module_admin() then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module = 'PLACEMENTS' and not public.is_placements_admin() then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if exists (
      select 1
      from public.user_module_roles module_role
      join public.roles role on role.id = module_role.role_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and role.code = 'MODULE_ADMIN'
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module <> 'ACADEMICS' and (
      exists (
        select 1
        from public.user_roles user_role
        join public.roles role on role.id = user_role.role_id
        where user_role.user_id = p_user_id
          and user_role.status = 'ACTIVE'
          and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
      )
      or exists (
        select 1
        from public.user_module_roles module_role
        join public.modules module on module.id = module_role.module_id
        where module_role.user_id = p_user_id
          and module_role.status = 'ACTIVE'
          and module.code = 'ACADEMICS'
      )
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module <> 'ADMISSIONS' and exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = p_user_id
        and membership.status = 'ACTIVE'
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module <> 'PLACEMENTS' and (
      exists (
        select 1
        from public.user_roles user_role
        join public.roles role on role.id = user_role.role_id
        where user_role.user_id = p_user_id
          and user_role.status = 'ACTIVE'
          and role.code = 'PLACEMENT_COORDINATOR'
      )
      or exists (
        select 1
        from public.user_module_roles module_role
        join public.modules module on module.id = module_role.module_id
        where module_role.user_id = p_user_id
          and module_role.status = 'ACTIVE'
          and module.code = 'PLACEMENTS'
      )
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
  end if;

  -- Serialize membership mutations per target user.
  perform 1 from public.users users where users.id = p_user_id for update;

  if not public.user_id_data_class_visible(p_user_id) then
    raise exception 'FORBIDDEN';
  end if;

  select exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = p_user_id
      and access_row.campus_id = p_campus_id
      and access_row.status = 'ACTIVE'
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
  )
  into v_has_target;

  select count(*)
    into v_other_count
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE'
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now())
    and access_row.campus_id is distinct from p_campus_id;

  if v_has_target then
    return;
  end if;

  -- Prevent mixed-module identities from acquiring multiple campuses.
  if v_other_count > 0 and (
    exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = p_user_id
        and membership.status = 'ACTIVE'
    )
    or exists (
      select 1
      from public.user_module_roles module_role
      join public.modules module on module.id = module_role.module_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and module.code in ('ADMISSIONS', 'PLACEMENTS')
    )
    or exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = p_user_id
        and user_role.status = 'ACTIVE'
        and role.code = 'PLACEMENT_COORDINATOR'
    )
  ) and (
    exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = p_user_id
        and user_role.status = 'ACTIVE'
        and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
    )
    or exists (
      select 1
      from public.user_module_roles module_role
      join public.modules module on module.id = module_role.module_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and module.code = 'ACADEMICS'
    )
    or exists (
      select 1
      from public.faculty_profiles fp
      where fp.user_id = p_user_id
        and fp.institution_id = v_institution_id
        and fp.status = 'ACTIVE'
    )
  ) then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  -- Multi-membership only for Academics-capable targets.
  -- Admissions/Placements stay single-campus (GSA reassigns by closing others).
  if not (
    exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = p_user_id
        and user_role.status = 'ACTIVE'
        and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
    )
    or exists (
      select 1
      from public.user_module_roles module_role
      join public.modules module on module.id = module_role.module_id
      join public.roles role on role.id = module_role.role_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and module.code = 'ACADEMICS'
        and role.code = 'MODULE_ADMIN'
    )
    or exists (
      select 1
      from public.faculty_profiles fp
      where fp.user_id = p_user_id
        and fp.institution_id = v_institution_id
        and fp.status = 'ACTIVE'
    )
  ) then
    if v_other_count > 0 then
      if not v_is_gsa then
        raise exception 'CAMPUS_MISMATCH';
      end if;
      with closed as (
        update public.user_campus_access access_row
        set status = 'INACTIVE',
            effective_to = now(),
            updated_at = now()
        where access_row.user_id = p_user_id
          and access_row.status = 'ACTIVE'
          and access_row.campus_id is distinct from p_campus_id
        returning access_row.id, access_row.campus_id
      )
      insert into public.audit_logs (
        institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
        before_json, after_json, reason
      )
      select
        v_institution_id,
        v_actor,
        'GLOBAL_SUPER_ADMIN',
        'USER_CAMPUS_ACCESS_CLOSED',
        'user_campus_access',
        closed.id,
        jsonb_build_object('user_id', p_user_id, 'campus_id', closed.campus_id, 'status', 'ACTIVE'),
        jsonb_build_object('user_id', p_user_id, 'campus_id', closed.campus_id, 'status', 'INACTIVE'),
        coalesce(p_reason, 'Single-campus reassignment for non-Academics staff')
      from closed;
    end if;
  elsif not v_is_gsa and v_module in ('ADMISSIONS', 'PLACEMENTS') and v_other_count > 0 then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  update public.user_campus_access access_row
  set status = 'INACTIVE',
      updated_at = now()
  where access_row.user_id = p_user_id
    and access_row.campus_id = p_campus_id
    and access_row.status = 'ACTIVE'
    and access_row.effective_to is not null
    and access_row.effective_to <= now();

  insert into public.user_campus_access (
    institution_id, user_id, campus_id, status, effective_from, assigned_by
  )
  values (
    v_institution_id, p_user_id, p_campus_id, 'ACTIVE', now(), v_actor
  )
  returning id into v_new_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  )
  values (
    v_institution_id,
    v_actor,
    case when v_is_gsa then 'GLOBAL_SUPER_ADMIN' else 'MODULE_ADMIN' end,
    'USER_CAMPUS_ASSIGNED',
    'user_campus_access',
    v_new_id,
    null,
    jsonb_build_object('user_id', p_user_id, 'campus_id', p_campus_id, 'status', 'ACTIVE'),
    p_reason
  );
end;
$$;

create or replace function public.revoke_user_campus_access(
  p_user_id uuid,
  p_campus_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_institution_id uuid;
  v_target_institution uuid;
  v_is_gsa boolean;
  v_old_id uuid;
begin
  if v_actor is null or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;
  if p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  v_is_gsa := public.is_global_super_admin();
  if not v_is_gsa and not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if p_user_id = v_actor and not v_is_gsa then
    raise exception 'FORBIDDEN_SELF_ASSIGN';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  select users.institution_id
    into v_target_institution
  from public.users users
  where users.id = p_user_id
  for update;

  if v_target_institution is null then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_target_institution is distinct from v_institution_id then
    raise exception 'FORBIDDEN';
  end if;

  if not public.user_id_data_class_visible(p_user_id) then
    raise exception 'FORBIDDEN';
  end if;

  if exists (
    select 1
    from public.user_roles user_role
    join public.roles role on role.id = user_role.role_id
    where user_role.user_id = p_user_id
      and user_role.status = 'ACTIVE'
      and role.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  ) then
    raise exception 'GSA_CAMPUS_NOT_STORED';
  end if;

  -- Academics Module Admin may revoke only Academics staff within authorized campuses.
  if not v_is_gsa then
    if not public.current_app_user_has_campus_access(p_campus_id) then
      raise exception 'CAMPUS_FORBIDDEN';
    end if;
    if exists (
      select 1
      from public.user_module_roles module_role
      join public.roles role on role.id = module_role.role_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and role.code = 'MODULE_ADMIN'
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = p_user_id
        and membership.status = 'ACTIVE'
    ) or exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = p_user_id
        and user_role.status = 'ACTIVE'
        and role.code = 'PLACEMENT_COORDINATOR'
    ) or exists (
      select 1
      from public.user_module_roles module_role
      join public.modules module on module.id = module_role.module_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and module.code = 'PLACEMENTS'
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if not (
      exists (
        select 1
        from public.user_roles user_role
        join public.roles role on role.id = user_role.role_id
        where user_role.user_id = p_user_id
          and user_role.status = 'ACTIVE'
          and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
      )
      or exists (
        select 1
        from public.user_module_roles module_role
        join public.modules module on module.id = module_role.module_id
        join public.roles role on role.id = module_role.role_id
        where module_role.user_id = p_user_id
          and module_role.status = 'ACTIVE'
          and module.code = 'ACADEMICS'
          and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
      )
      or exists (
        select 1
        from public.faculty_profiles fp
        where fp.user_id = p_user_id
          and fp.institution_id = v_institution_id
          and fp.status = 'ACTIVE'
      )
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
  end if;

  -- Lock every ACTIVE membership for this user before counting/closing.
  perform 1
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE'
  for update;

  select access_row.id
    into v_old_id
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.campus_id = p_campus_id
    and access_row.status = 'ACTIVE'
  limit 1;

  if v_old_id is null then
    return;
  end if;

  if not exists (
    select 1
    from public.user_campus_access other
    where other.user_id = p_user_id
      and other.id <> v_old_id
      and other.status = 'ACTIVE'
      and other.effective_from <= now()
      and (other.effective_to is null or other.effective_to > now())
  ) then
    raise exception 'CAMPUS_LAST_MEMBERSHIP';
  end if;

  update public.user_campus_access
  set status = 'INACTIVE',
      effective_to = now(),
      updated_at = now()
  where id = v_old_id
    and status = 'ACTIVE';

  if not found then
    raise exception 'CAMPUS_LAST_MEMBERSHIP';
  end if;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  )
  values (
    v_institution_id,
    v_actor,
    case when v_is_gsa then 'GLOBAL_SUPER_ADMIN' else 'MODULE_ADMIN' end,
    'USER_CAMPUS_ACCESS_CLOSED',
    'user_campus_access',
    v_old_id,
    jsonb_build_object('user_id', p_user_id, 'campus_id', p_campus_id, 'status', 'ACTIVE'),
    jsonb_build_object('user_id', p_user_id, 'campus_id', p_campus_id, 'status', 'INACTIVE'),
    p_reason
  );
end;
$$;

revoke all on function public.grant_user_campus_access(uuid, uuid, text, text) from public, anon;
grant execute on function public.grant_user_campus_access(uuid, uuid, text, text) to authenticated;
revoke all on function public.revoke_user_campus_access(uuid, uuid, text) from public, anon;
grant execute on function public.revoke_user_campus_access(uuid, uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- SECTION 3: POST-ROLLBACK VERIFICATION QUERY (READ-ONLY)
-- Confirm zero Placements users retain >1 currently-effective ACTIVE campus.
-- -----------------------------------------------------------------------------
-- with placements_users as (
--   select distinct ur.user_id
--   from public.user_roles ur
--   join public.roles r on r.id = ur.role_id
--   where ur.status = 'ACTIVE'
--     and r.code = 'PLACEMENT_COORDINATOR'
--   union
--   select distinct umr.user_id
--   from public.user_module_roles umr
--   join public.modules m on m.id = umr.module_id
--   where umr.status = 'ACTIVE'
--     and m.code = 'PLACEMENTS'
-- )
-- select
--   uca.user_id,
--   count(*) as active_campus_count
-- from public.user_campus_access uca
-- join placements_users pu on pu.user_id = uca.user_id
-- where uca.status = 'ACTIVE'
--   and uca.effective_from <= now()
--   and (uca.effective_to is null or uca.effective_to > now())
-- group by uca.user_id
-- having count(*) > 1;
