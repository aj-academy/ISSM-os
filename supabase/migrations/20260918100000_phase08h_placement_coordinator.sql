-- ISSM College OS
-- Phase 8H: Placement Coordinator role + operational placements permissions
-- Additive only. Does not invent PLACEMENT_HEAD / PLACEMENT_ADMIN roles.
-- Placement Head remains MODULE_ADMIN (display label only).

-- ---------------------------------------------------------------------------
-- 1) Expand roles catalogue
-- ---------------------------------------------------------------------------
alter table public.roles
  drop constraint if exists roles_code_check;

alter table public.roles
  add constraint roles_code_check check (
    code in (
      'SUPER_ADMIN',
      'GLOBAL_SUPER_ADMIN',
      'MODULE_ADMIN',
      'FACULTY_COORDINATOR',
      'FACULTY',
      'STUDENT',
      'PLACEMENT_COORDINATOR'
    )
  );

insert into public.roles (code, name, role_scope, module_id, is_deprecated)
select
  'PLACEMENT_COORDINATOR',
  'Placement Coordinator',
  'MODULE',
  m.id,
  false
from public.modules m
where m.code = 'PLACEMENTS'
on conflict (code) do update
set
  name = excluded.name,
  role_scope = excluded.role_scope,
  module_id = excluded.module_id,
  is_deprecated = false;

-- ---------------------------------------------------------------------------
-- 2) Ensure operational Placement permissions exist (catalogue only)
-- ---------------------------------------------------------------------------
insert into public.permissions (key, description, scope, module_id)
select v.key, v.description, v.scope, m.id
from (
  values
    ('placements.dashboard.view', 'View placements dashboard', 'MODULE', 'PLACEMENTS'),
    ('placements.companies.manage', 'Manage placement companies', 'MODULE', 'PLACEMENTS'),
    ('placements.drives.manage', 'Manage placement drives', 'MODULE', 'PLACEMENTS'),
    ('placements.eligibility.manage', 'Manage placement eligibility', 'MODULE', 'PLACEMENTS'),
    ('placements.registrations.view', 'View placement drive registrations', 'MODULE', 'PLACEMENTS'),
    ('placements.attendance.manage', 'Manage placement drive attendance', 'MODULE', 'PLACEMENTS')
) as v(key, description, scope, module_code)
join public.modules m on m.code = v.module_code
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 3) Grant operational permissions to PLACEMENT_COORDINATOR (not global.*)
-- ---------------------------------------------------------------------------
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.code = 'PLACEMENT_COORDINATOR'
  and p.key in (
    'placements.dashboard.view',
    'placements.companies.manage',
    'placements.drives.manage',
    'placements.eligibility.manage',
    'placements.registrations.view',
    'placements.attendance.manage'
  )
on conflict (role_id, permission_id) do nothing;

-- MODULE_ADMIN already receives module permissions via earlier migrations where applicable;
-- ensure Placement operational keys are attached for Placement Head (MODULE_ADMIN).
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.code = 'MODULE_ADMIN'
  and p.key in (
    'placements.dashboard.view',
    'placements.companies.manage',
    'placements.drives.manage',
    'placements.eligibility.manage',
    'placements.registrations.view',
    'placements.attendance.manage'
  )
on conflict (role_id, permission_id) do nothing;
