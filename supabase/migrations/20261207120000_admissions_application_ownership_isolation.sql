-- P0: Application ownership isolation (mirror lead portfolio rules).
-- Unassigned applications: Admissions Admin / module admin / GSA only.
-- Assigned applications: lead-ops managers institution-wide; counsellors only when owner.
-- Task exceptions: assigned interview panel seats retain application read access.
-- Apply on QA first. Do not apply to Production without explicit approval.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ---------------------------------------------------------------------------
-- 1. Ownership column + backfill from converted leads
-- ---------------------------------------------------------------------------
ALTER TABLE public.admission_applications
  ADD COLUMN IF NOT EXISTS assigned_to_user_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'admission_applications_assigned_to_user_id_fkey'
  ) THEN
    ALTER TABLE public.admission_applications
      ADD CONSTRAINT admission_applications_assigned_to_user_id_fkey
      FOREIGN KEY (assigned_to_user_id)
      REFERENCES public.users (id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS admission_applications_institution_assignee_idx
  ON public.admission_applications (institution_id, assigned_to_user_id);

COMMENT ON COLUMN public.admission_applications.assigned_to_user_id IS
  'Current admissions portfolio owner. Null = unassigned (admin-only). Follows the current lead assignee on conversion/reassignment; not historical creator.';

-- Reliable relationship: converted lead → application. Fail closed leaves nulls untouched.
UPDATE public.admission_applications app
SET assigned_to_user_id = lead.assigned_to_user_id
FROM public.admission_leads lead
WHERE lead.converted_application_id = app.id
  AND lead.institution_id = app.institution_id
  AND lead.deleted_at IS NULL
  AND lead.assigned_to_user_id IS NOT NULL
  AND app.assigned_to_user_id IS DISTINCT FROM lead.assigned_to_user_id;

-- ---------------------------------------------------------------------------
-- 2. Visibility helpers (InitPlan-wrapped; counsellor membership wins)
-- ---------------------------------------------------------------------------
-- Self-contained admin predicate (does not require 20261201120000 to already be on QA).
CREATE OR REPLACE FUNCTION public.is_admissions_unassigned_application_viewer()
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

REVOKE ALL ON FUNCTION public.is_admissions_unassigned_application_viewer() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_admissions_unassigned_application_viewer() TO authenticated;

COMMENT ON FUNCTION public.is_admissions_unassigned_application_viewer() IS
  'True for Global/Module Admissions Admin and staff ADMISSIONS_ADMIN only. Managers and counsellors cannot view unassigned applications.';

-- Keep lead helper aligned when present so lead/app admin predicates stay identical.
CREATE OR REPLACE FUNCTION public.is_admissions_unassigned_lead_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_admissions_unassigned_application_viewer();
$$;

REVOKE ALL ON FUNCTION public.is_admissions_unassigned_lead_viewer() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_admissions_unassigned_lead_viewer() TO authenticated;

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
    WHEN p_assigned_to_user_id IS NULL THEN
      (SELECT public.is_admissions_unassigned_application_viewer())
    WHEN (SELECT public.is_admissions_lead_ops_manager()) THEN true
    WHEN EXISTS (
      SELECT 1
      FROM public.admissions_staff_memberships m
      WHERE m.user_id = (SELECT auth.uid())
        AND m.institution_id = (SELECT public.current_app_user_institution_id())
        AND m.status = 'ACTIVE'
        AND m.role_code IN (
          'APPLICATION_REVIEWER',
          'SELECTION_COORDINATOR',
          'ADMISSIONS_AUDITOR'
        )
    ) THEN true
    ELSE p_assigned_to_user_id = (SELECT auth.uid())
  END;
$$;

REVOKE ALL ON FUNCTION public.admissions_application_row_visible(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admissions_application_row_visible(uuid) TO authenticated;

COMMENT ON FUNCTION public.admissions_application_row_visible(uuid) IS
  'Application portfolio visibility. Unassigned: admin viewers only. Assigned: lead-ops / workflow readers institution-wide; counsellors only when assigned_to_user_id = auth.uid(). Counsellor membership beats platform admin.';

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

COMMENT ON FUNCTION public.admissions_application_visible_to_current_user(uuid) IS
  'SECURITY DEFINER. True when the caller may read the application via ownership/workflow rules or an assigned interview panel seat. Preserves institution + admissions campus helper.';

-- ---------------------------------------------------------------------------
-- 3. Table policies
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admission_applications_select_reader ON public.admission_applications;
CREATE POLICY admission_applications_select_reader
  ON public.admission_applications
  FOR SELECT
  TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND (SELECT public.is_admissions_applications_reader())
    AND (SELECT public.admissions_operational_row_visible(campus_id))
    AND (
      (SELECT public.admissions_application_row_visible(assigned_to_user_id))
      OR (
        to_regprocedure('public.is_assigned_panel_for_application(uuid)') IS NOT NULL
        AND public.is_assigned_panel_for_application(id)
      )
    )
  );

DROP POLICY IF EXISTS admission_applications_update_writer ON public.admission_applications;
CREATE POLICY admission_applications_update_writer
  ON public.admission_applications
  FOR UPDATE
  TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND (SELECT public.is_admissions_applications_writer())
    AND (SELECT public.admissions_operational_row_visible(campus_id))
    AND (
      (SELECT public.admissions_application_row_visible(assigned_to_user_id))
      OR (
        to_regprocedure('public.is_assigned_panel_for_application(uuid)') IS NOT NULL
        AND public.is_assigned_panel_for_application(id)
      )
    )
  )
  WITH CHECK (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND (SELECT public.is_admissions_applications_writer())
    AND (SELECT public.admissions_operational_row_visible(campus_id))
  );

-- ---------------------------------------------------------------------------
-- 4. Keep ownership in sync with lead portfolio changes
-- ---------------------------------------------------------------------------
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

  UPDATE public.admission_applications app
  SET assigned_to_user_id = NEW.assigned_to_user_id,
      updated_at = now()
  WHERE app.id = NEW.converted_application_id
    AND app.institution_id = NEW.institution_id
    AND app.assigned_to_user_id IS DISTINCT FROM NEW.assigned_to_user_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS admissions_leads_sync_application_owner ON public.admission_leads;
CREATE TRIGGER admissions_leads_sync_application_owner
  AFTER INSERT OR UPDATE OF assigned_to_user_id, converted_application_id
  ON public.admission_leads
  FOR EACH ROW
  EXECUTE FUNCTION public.admissions_sync_application_owner_from_lead();

COMMENT ON FUNCTION public.admissions_sync_application_owner_from_lead() IS
  'SECURITY DEFINER. Copies current lead assignee onto converted_application_id. Preserves history tables; only updates live ownership.';

-- ---------------------------------------------------------------------------
-- 5. Stamp ownership on application create (counsellor self-own; else null)
-- ---------------------------------------------------------------------------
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

  -- Counsellors always self-own staff-created applications. Admins leave null
  -- (admin-only unassigned queue) unless a later assign/convert stamps ownership.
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

CREATE OR REPLACE FUNCTION public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid DEFAULT NULL
)
RETURNS public.admission_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RETURN public.create_admission_application(
    p_applicant_id,
    p_admission_program_offering_id,
    p_awarding_university_id,
    NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_admission_application(uuid, uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_admission_application(uuid, uuid, uuid) TO authenticated;

-- After lead conversion, stamp the live lead owner onto the new application.
CREATE OR REPLACE FUNCTION public.convert_admission_lead(
  p_lead_id uuid,
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_create_applicant boolean,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_alternate_mobile text,
  p_date_of_birth date,
  p_awarding_university_id uuid DEFAULT NULL
)
RETURNS public.admission_leads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%ROWTYPE;
  v_applicant public.admission_applicants%ROWTYPE;
  v_application public.admission_applications%ROWTYPE;
  v_offering_id uuid;
BEGIN
  IF NOT public.is_admissions_leads_writer() THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: you do not have access';
  END IF;
  IF NOT public.is_admissions_applications_writer() THEN
    RAISE EXCEPTION 'ADMISSIONS_FORBIDDEN: you do not have access to create applications';
  END IF;

  SELECT * INTO v_lead
  FROM public.admission_leads
  WHERE id = p_lead_id
    AND institution_id = v_inst
    AND deleted_at IS NULL
    AND public.admissions_lead_row_visible(assigned_to_user_id)
    AND public.operational_scope_visible(scope_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADMISSIONS_NOT_FOUND: lead was not found';
  END IF;

  IF v_lead.status = 'CONVERTED' THEN
    RETURN v_lead;
  END IF;

  IF v_lead.status NOT IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED') THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: only open leads can be converted';
  END IF;

  v_offering_id := coalesce(p_admission_program_offering_id, v_lead.admission_program_offering_id);
  IF v_offering_id IS NULL THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: a programme offering is required for conversion';
  END IF;

  IF p_create_applicant THEN
    IF length(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))) = 0 THEN
      RAISE EXCEPTION 'ADMISSIONS_VALIDATION: email is required to create an applicant';
    END IF;
    INSERT INTO public.admission_applicants (
      institution_id, first_name, middle_name, last_name,
      email, mobile, alternate_mobile, date_of_birth, status,
      created_by, updated_by
    ) VALUES (
      v_inst,
      btrim(coalesce(nullif(btrim(coalesce(p_first_name, '')), ''), v_lead.first_name)),
      nullif(btrim(coalesce(p_middle_name, coalesce(v_lead.middle_name, ''))), ''),
      btrim(coalesce(nullif(btrim(coalesce(p_last_name, '')), ''), v_lead.last_name)),
      lower(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))),
      btrim(coalesce(nullif(btrim(coalesce(p_mobile, '')), ''), v_lead.mobile)),
      nullif(btrim(coalesce(p_alternate_mobile, coalesce(v_lead.alternate_mobile, ''))), ''),
      p_date_of_birth,
      'ACTIVE',
      auth.uid(), auth.uid()
    )
    RETURNING * INTO v_applicant;

    PERFORM public.admissions_crm_write_required_audit(
      'APPLICANT_CREATED',
      'ADMISSION_APPLICANT',
      v_applicant.id,
      NULL,
      jsonb_build_object(
        'id', v_applicant.id,
        'email', v_applicant.email,
        'mobile', v_applicant.mobile,
        'status', v_applicant.status
      )
    );
  ELSE
    IF p_applicant_id IS NULL THEN
      RAISE EXCEPTION 'ADMISSIONS_VALIDATION: applicant is required when not creating a new applicant';
    END IF;
    SELECT * INTO v_applicant
    FROM public.admission_applicants
    WHERE id = p_applicant_id
      AND institution_id = v_inst
      AND status = 'ACTIVE';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ADMISSIONS_VALIDATION: applicant was not found in this institution';
    END IF;
  END IF;

  v_application := public.create_admission_application(
    v_applicant.id,
    v_offering_id,
    p_awarding_university_id
  );

  IF nullif(btrim(v_application.application_number), '') IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admission_program_offerings o
    JOIN public.programmes p ON p.id = o.programme_id AND p.institution_id = o.institution_id
    WHERE o.id = v_application.admission_program_offering_id
      AND o.institution_id = v_inst AND nullif(btrim(p.name), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'ADMISSIONS_VALIDATION: application number and programme are required';
  END IF;

  -- Ownership follows the current lead assignee (not the converting actor).
  UPDATE public.admission_applications
  SET assigned_to_user_id = v_lead.assigned_to_user_id,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = v_application.id
    AND institution_id = v_inst
  RETURNING * INTO v_application;

  UPDATE public.admission_leads
  SET status = 'CONVERTED',
      converted_applicant_id = v_applicant.id,
      converted_application_id = v_application.id,
      converted_at = now(),
      admission_program_offering_id = v_offering_id,
      programme_id = coalesce(programme_id, (
        SELECT programme_id FROM public.admission_program_offerings WHERE id = v_offering_id
      )),
      next_follow_up_at = NULL,
      updated_by = auth.uid()
  WHERE id = v_lead.id
    AND institution_id = v_inst
  RETURNING * INTO v_lead;

  UPDATE public.admission_domain_events
  SET payload = payload || jsonb_build_object('converted_from_lead', true, 'lead_id', v_lead.id)
  WHERE institution_id = v_inst
    AND event_key = 'APPLICATION_CREATED:' || v_application.id::text;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application creation event was not recorded';
  END IF;

  PERFORM public.admissions_crm_write_required_audit(
    'LEAD_CONVERTED',
    'ADMISSION_LEAD',
    v_lead.id,
    NULL,
    jsonb_build_object(
      'id', v_lead.id,
      'converted_applicant_id', v_lead.converted_applicant_id,
      'converted_application_id', v_lead.converted_application_id,
      'converted_at', v_lead.converted_at,
      'awarding_university_id', v_application.awarding_university_id,
      'assigned_to_user_id', v_application.assigned_to_user_id
    )
  );

  RETURN v_lead;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Admin-only application ownership assignment (no duplicate lead/applicant)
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
BEGIN
  IF NOT public.is_admissions_unassigned_application_viewer() THEN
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

  v_prev := v_app.assigned_to_user_id;
  IF v_prev IS NOT DISTINCT FROM p_assignee_user_id THEN
    RETURN v_app;
  END IF;

  UPDATE public.admission_applications
  SET assigned_to_user_id = p_assignee_user_id,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = p_application_id
    AND institution_id = v_inst
  RETURNING * INTO v_app;

  -- Keep linked converted lead ownership aligned when present (single portfolio).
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
      'reason', v_reason
    )
  );

  RETURN v_app;
END;
$$;

REVOKE ALL ON FUNCTION public.admissions_assign_application_owner(uuid, uuid, text)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admissions_assign_application_owner(uuid, uuid, text)
  TO authenticated;

COMMENT ON FUNCTION public.admissions_assign_application_owner(uuid, uuid, text) IS
  'Admin-only application ownership assignment. Does not create leads or applicants. Aligns linked converted lead assignee when present.';
