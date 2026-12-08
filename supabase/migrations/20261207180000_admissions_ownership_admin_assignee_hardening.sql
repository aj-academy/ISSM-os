-- P0 correction (forward): portfolio access = Admin/GSA + current assignee only.
-- Removes Manager/Reviewer/Coordinator/Auditor institution-wide portfolio browse.
-- Adds applicant ownership visibility. Hardens owner mutation path.
-- Preserves assigned interview panel task exceptions.
-- Do not rewrite 20261207120000. Apply on QA first.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ---------------------------------------------------------------------------
-- 1. Strict portfolio visibility (leads + applications)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admissions_portfolio_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.current_app_user_is_active()
    AND public.current_user_has_module('ADMISSIONS')
    AND (
      public.is_admissions_module_admin()
      OR EXISTS (
        SELECT 1
        FROM public.admissions_staff_memberships m
        WHERE m.user_id = (SELECT auth.uid())
          AND m.institution_id = (SELECT public.current_app_user_institution_id())
          AND m.status = 'ACTIVE'
          AND m.role_code = 'ADMISSIONS_ADMIN'
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_admissions_portfolio_admin() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_admissions_portfolio_admin() TO authenticated;

COMMENT ON FUNCTION public.is_admissions_portfolio_admin() IS
  'True for Global/Module Admissions Admin and staff ADMISSIONS_ADMIN only. Managers and other staff are excluded.';

CREATE OR REPLACE FUNCTION public.is_admissions_unassigned_application_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_admissions_portfolio_admin();
$$;

CREATE OR REPLACE FUNCTION public.is_admissions_unassigned_lead_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_admissions_portfolio_admin();
$$;

CREATE OR REPLACE FUNCTION public.admissions_lead_row_visible(p_assigned_to_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT CASE
    WHEN NOT (SELECT public.is_admissions_leads_reader()) THEN false
    WHEN EXISTS (
      SELECT 1
      FROM public.admissions_staff_memberships m
      WHERE m.user_id = (SELECT auth.uid())
        AND m.institution_id = (SELECT public.current_app_user_institution_id())
        AND m.status = 'ACTIVE'
        AND m.role_code = 'COUNSELLOR'
    ) THEN coalesce(p_assigned_to_user_id = (SELECT auth.uid()), false)
    WHEN (SELECT public.is_admissions_portfolio_admin()) THEN true
    WHEN p_assigned_to_user_id IS NULL THEN false
    ELSE p_assigned_to_user_id = (SELECT auth.uid())
  END;
$$;

COMMENT ON FUNCTION public.admissions_lead_row_visible(uuid) IS
  'Lead portfolio visibility. Admin/GSA: all rows. Others: only assigned_to_user_id = auth.uid(). Unassigned: admin only. Counsellor membership beats platform admin.';

CREATE OR REPLACE FUNCTION public.admissions_application_row_visible(p_assigned_to_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT CASE
    WHEN NOT (SELECT public.is_admissions_applications_reader()) THEN false
    WHEN EXISTS (
      SELECT 1
      FROM public.admissions_staff_memberships m
      WHERE m.user_id = (SELECT auth.uid())
        AND m.institution_id = (SELECT public.current_app_user_institution_id())
        AND m.status = 'ACTIVE'
        AND m.role_code = 'COUNSELLOR'
    ) THEN coalesce(p_assigned_to_user_id = (SELECT auth.uid()), false)
    WHEN (SELECT public.is_admissions_portfolio_admin()) THEN true
    WHEN p_assigned_to_user_id IS NULL THEN false
    ELSE p_assigned_to_user_id = (SELECT auth.uid())
  END;
$$;

COMMENT ON FUNCTION public.admissions_application_row_visible(uuid) IS
  'Application portfolio visibility. Admin/GSA: all rows. Others: only current assignee. Unassigned: admin only. No Manager/Reviewer institution-wide portfolio browse.';

CREATE OR REPLACE FUNCTION public.admissions_application_visible_to_current_user(
  p_application_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admission_applications application
    WHERE application.id = p_application_id
      AND application.institution_id = (SELECT public.current_app_user_institution_id())
      AND (SELECT public.admissions_operational_row_visible(application.campus_id))
      AND (
        (SELECT public.admissions_application_row_visible(application.assigned_to_user_id))
        OR (
          to_regprocedure('public.is_assigned_panel_for_application(uuid)') IS NOT NULL
          AND public.is_assigned_panel_for_application(application.id)
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Applicant ownership visibility
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admissions_applicant_row_visible(p_applicant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    CASE
      WHEN p_applicant_id IS NULL THEN false
      WHEN NOT (SELECT public.is_admissions_applications_reader()) THEN false
      WHEN (SELECT public.is_admissions_portfolio_admin()) THEN true
      WHEN (
        to_regprocedure('public.is_assigned_panel_for_applicant(uuid)') IS NOT NULL
        AND public.is_assigned_panel_for_applicant(p_applicant_id)
      ) THEN true
      WHEN EXISTS (
        SELECT 1
        FROM public.admission_applications app
        WHERE app.applicant_id = p_applicant_id
          AND app.institution_id = (SELECT public.current_app_user_institution_id())
          AND public.admissions_application_row_visible(app.assigned_to_user_id)
      ) THEN true
      WHEN EXISTS (
        SELECT 1
        FROM public.admission_leads lead
        WHERE lead.institution_id = (SELECT public.current_app_user_institution_id())
          AND lead.deleted_at IS NULL
          AND lead.converted_applicant_id = p_applicant_id
          AND public.admissions_lead_row_visible(lead.assigned_to_user_id)
      ) THEN true
      -- Staff who just created an applicant (pre-application) may read their own draft row.
      WHEN EXISTS (
        SELECT 1
        FROM public.admission_applicants a
        WHERE a.id = p_applicant_id
          AND a.institution_id = (SELECT public.current_app_user_institution_id())
          AND a.created_by = (SELECT auth.uid())
          AND public.is_admissions_applications_writer()
      ) THEN true
      ELSE false
    END;
$$;

REVOKE ALL ON FUNCTION public.admissions_applicant_row_visible(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admissions_applicant_row_visible(uuid) TO authenticated;

DROP POLICY IF EXISTS admission_applicants_select_reader ON public.admission_applicants;
CREATE POLICY admission_applicants_select_reader
  ON public.admission_applicants
  FOR SELECT
  TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND public.admissions_applicant_row_visible(id)
  );

-- ---------------------------------------------------------------------------
-- 3. Owner mutation guard (blocks direct counsellor UPDATE of assignee)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admissions_guard_application_owner_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.assigned_to_user_id IS DISTINCT FROM OLD.assigned_to_user_id
     AND coalesce(current_setting('admissions.allow_application_owner_change', true), '') IS DISTINCT FROM '1'
  THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: application ownership can only change through an authorized assign/reassign path'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT'
     AND NEW.assigned_to_user_id IS NOT NULL
     AND NEW.assigned_to_user_id IS DISTINCT FROM auth.uid()
     AND NOT public.is_admissions_portfolio_admin()
     AND coalesce(current_setting('admissions.allow_application_owner_change', true), '') IS DISTINCT FROM '1'
  THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: cannot assign application ownership to another user on insert'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS admissions_applications_guard_owner_mutation ON public.admission_applications;
CREATE TRIGGER admissions_applications_guard_owner_mutation
  BEFORE INSERT OR UPDATE OF assigned_to_user_id
  ON public.admission_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.admissions_guard_application_owner_mutation();

CREATE OR REPLACE FUNCTION public.admissions_sync_application_owner_from_lead()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.converted_application_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.assigned_to_user_id IS NOT DISTINCT FROM OLD.assigned_to_user_id
     AND NEW.converted_application_id IS NOT DISTINCT FROM OLD.converted_application_id THEN
    RETURN NEW;
  END IF;

  -- Fail closed on ambiguous multi-lead links to the same application.
  IF (
    SELECT count(*)::int
    FROM public.admission_leads l
    WHERE l.institution_id = NEW.institution_id
      AND l.deleted_at IS NULL
      AND l.converted_application_id = NEW.converted_application_id
  ) > 1 THEN
    RAISE EXCEPTION 'ADMISSIONS_CONFLICT: ambiguous lead ownership for application'
      USING ERRCODE = '23505';
  END IF;

  PERFORM set_config('admissions.allow_application_owner_change', '1', true);

  UPDATE public.admission_applications app
  SET assigned_to_user_id = NEW.assigned_to_user_id,
      updated_at = now()
  WHERE app.id = NEW.converted_application_id
    AND app.institution_id = NEW.institution_id
    AND app.assigned_to_user_id IS DISTINCT FROM NEW.assigned_to_user_id;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Hardened admin assign RPC + notifications-friendly audit
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admissions_assign_application_owner(
  p_application_id uuid,
  p_assignee_user_id uuid,
  p_reason text
)
RETURNS public.admission_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%ROWTYPE;
  v_prev uuid;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_lead_count int := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admissions_portfolio_admin() THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: only Admissions Admin can assign application ownership'
      USING ERRCODE = '42501';
  END IF;
  IF v_inst IS NULL OR p_application_id IS NULL OR p_assignee_user_id IS NULL THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: application and assignee are required';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason) < 3 THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: a written reason is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = p_assignee_user_id
      AND u.institution_id = v_inst
      AND u.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: assignee was not found in this institution';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.admissions_staff_memberships m
    WHERE m.user_id = p_assignee_user_id
      AND m.institution_id = v_inst
      AND m.status = 'ACTIVE'
      AND m.role_code IN (
        'ADMISSIONS_ADMIN',
        'ADMISSIONS_MANAGER',
        'COUNSELLOR',
        'APPLICATION_REVIEWER'
      )
  ) THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: assignee is not an operational Admissions staff member';
  END IF;

  SELECT * INTO v_app
  FROM public.admission_applications
  WHERE id = p_application_id
    AND institution_id = v_inst
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADMISSIONS_NOT_FOUND: application was not found';
  END IF;

  -- Preserve REAL/TEST isolation for the acting admin.
  IF NOT public.operational_scope_visible(v_app.scope_id) THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: application scope is not visible to the current actor'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.admissions_operational_row_visible(v_app.campus_id) THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: application campus is not visible to the current actor'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::int INTO v_lead_count
  FROM public.admission_leads l
  WHERE l.institution_id = v_inst
    AND l.deleted_at IS NULL
    AND l.converted_application_id = p_application_id;
  IF v_lead_count > 1 THEN
    RAISE EXCEPTION 'ADMISSIONS_CONFLICT: ambiguous linked lead ownership'
      USING ERRCODE = '23505';
  END IF;

  v_prev := v_app.assigned_to_user_id;
  IF v_prev IS NOT DISTINCT FROM p_assignee_user_id THEN
    RETURN v_app;
  END IF;

  PERFORM set_config('admissions.allow_application_owner_change', '1', true);

  UPDATE public.admission_applications
  SET assigned_to_user_id = p_assignee_user_id,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = p_application_id
    AND institution_id = v_inst
    AND assigned_to_user_id IS NOT DISTINCT FROM v_prev
  RETURNING * INTO v_app;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADMISSIONS_CONFLICT: application ownership changed concurrently'
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.admission_leads
  SET assigned_to_user_id = p_assignee_user_id,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE institution_id = v_inst
    AND converted_application_id = p_application_id
    AND deleted_at IS NULL
    AND assigned_to_user_id IS DISTINCT FROM p_assignee_user_id;

  PERFORM public.admissions_crm_write_required_audit(
    'APPLICATION_OWNER_ASSIGNED',
    'ADMISSION_APPLICATION',
    v_app.id,
    jsonb_build_object('assigned_to_user_id', v_prev),
    jsonb_build_object(
      'assigned_to_user_id', v_app.assigned_to_user_id,
      'reason', v_reason,
      'previous_owner_user_id', v_prev
    )
  );

  RETURN v_app;
END;
$$;

REVOKE ALL ON FUNCTION public.admissions_assign_application_owner(uuid, uuid, text)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admissions_assign_application_owner(uuid, uuid, text)
  TO authenticated;

-- Allow SECURITY DEFINER create/convert paths to stamp ownership.
CREATE OR REPLACE FUNCTION public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid,
  p_campus_id uuid
)
RETURNS public.admission_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_applications%ROWTYPE;
  v_number text;
  v_univ_id uuid := p_awarding_university_id;
  v_mapped_count integer;
  v_campus_status text;
  v_owner uuid := NULL;
BEGIN
  IF NOT public.is_admissions_applications_writer() THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: you do not have access';
  END IF;
  IF v_inst IS NULL OR p_applicant_id IS NULL OR p_admission_program_offering_id IS NULL THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: applicant and programme offering are required';
  END IF;

  IF p_campus_id IS NOT NULL THEN
    SELECT campus.status
      INTO v_campus_status
    FROM public.campuses campus
    WHERE campus.id = p_campus_id
      AND campus.institution_id = v_inst;
    IF v_campus_status IS NULL THEN
      RAISE EXCEPTION 'CAMPUS_NOT_FOUND';
    END IF;
    IF v_campus_status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'CAMPUS_INACTIVE';
    END IF;
  END IF;

  SELECT count(*)::int
  INTO v_mapped_count
  FROM public.admission_program_offering_universities m
  JOIN public.admission_awarding_universities u
    ON u.id = m.awarding_university_id
   AND u.institution_id = m.institution_id
  WHERE m.institution_id = v_inst
    AND m.admission_program_offering_id = p_admission_program_offering_id
    AND m.status = 'ACTIVE'
    AND u.status = 'ACTIVE';

  IF v_mapped_count = 0 THEN
    v_univ_id := NULL;
  ELSIF v_univ_id IS NOT NULL
     AND NOT public.admission_awarding_university_allowed_for_offering(
       v_inst, p_admission_program_offering_id, v_univ_id
     ) THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.admissions_staff_memberships m
    WHERE m.user_id = auth.uid()
      AND m.institution_id = v_inst
      AND m.status = 'ACTIVE'
      AND m.role_code = 'COUNSELLOR'
  ) THEN
    v_owner := auth.uid();
  END IF;

  v_number := public.admissions_next_application_number(v_inst);
  PERFORM set_config('admissions.allow_application_owner_change', '1', true);

  INSERT INTO public.admission_applications (
    institution_id,
    applicant_id,
    admission_program_offering_id,
    awarding_university_id,
    application_number,
    status,
    submitted_at,
    created_by,
    updated_by,
    campus_id,
    assigned_to_user_id
  ) VALUES (
    v_inst,
    p_applicant_id,
    p_admission_program_offering_id,
    v_univ_id,
    v_number,
    'DRAFT',
    NULL,
    auth.uid(),
    auth.uid(),
    p_campus_id,
    v_owner
  )
  RETURNING * INTO v_row;

  PERFORM public.admissions_crm_write_required_audit(
    'APPLICATION_CREATED',
    'ADMISSION_APPLICATION',
    v_row.id,
    NULL,
    jsonb_build_object(
      'id', v_row.id,
      'application_number', v_row.application_number,
      'applicant_id', v_row.applicant_id,
      'admission_program_offering_id', v_row.admission_program_offering_id,
      'awarding_university_id', v_row.awarding_university_id,
      'campus_id', v_row.campus_id,
      'assigned_to_user_id', v_row.assigned_to_user_id,
      'status', v_row.status
    )
  );

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
END;
$$;

REVOKE ALL ON FUNCTION public.create_admission_application(uuid, uuid, uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_admission_application(uuid, uuid, uuid, uuid) TO authenticated;
