-- Next-Stage Production Performance Optimization:
-- 1) 4 missing composite covering indexes (run each CREATE INDEX CONCURRENTLY outside a transaction block)
-- 2) 5 scoped SECURITY DEFINER PostgreSQL aggregation RPCs (service_role only, fixed search_path)
--
-- Security model (matches count_admission_lead_queues_scoped):
--   - Every RPC requires p_institution_id IS NOT NULL.
--   - App layer verifies requireAdmissionsUser / requireAdmissionsReportsViewer + loadServiceLeadReadAccess
--     before invoking via service_role.
--   - REAL/TEST scope + counsellor assigned-lead isolation are enforced inside SQL predicates.
--   - REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role.
--
-- IMPORTANT FOR PRODUCTION EXECUTION (Supabase SQL Editor):
--   Run Section A statements ONE BY ONE outside any transaction block (CONCURRENTLY cannot run inside BEGIN/COMMIT).
--   Run Section B as a single script.

-- ===========================================================================
-- SECTION A: Missing Composite Covering Indexes (CONCURRENTLY — no table lock)
-- ===========================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_lead_assignment_events_inst_owner_perf_idx
  ON public.admission_lead_assignment_events (institution_id, new_owner_user_id, performed_at DESC)
  INCLUDE (lead_id, event_type)
  WHERE new_owner_user_id IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_lead_calls_inst_staff_called_idx
  ON public.admission_lead_calls (institution_id, staff_user_id, called_at DESC)
  INCLUDE (outcome, duration_seconds, lead_id, scope_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_lead_source_attributions_inst_last_seen_idx
  ON public.admission_lead_source_attributions (institution_id, last_seen_at DESC)
  INCLUDE (source_id, origin);

CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_active_prog_created_idx
  ON public.admission_leads (institution_id, programme_id, created_at DESC)
  INCLUDE (converted_application_id, scope_id)
  WHERE deleted_at IS NULL AND programme_id IS NOT NULL;

-- ===========================================================================
-- SECTION B: Scoped SECURITY DEFINER Aggregation RPCs (service_role only)
-- ===========================================================================

-- 1. Staff active workload counts (Team Management + Assignable Staff)
CREATE OR REPLACE FUNCTION public.admissions_staff_workload_counts_agg(
  p_institution_id uuid,
  p_user_ids uuid[],
  p_assigned_to_user_id uuid DEFAULT NULL,
  p_scope_ids uuid[] DEFAULT NULL,
  p_include_unscoped boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: institution required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_object_agg(assigned_to_user_id::text, cnt), '{}'::jsonb)
  INTO v_result
  FROM (
    SELECT l.assigned_to_user_id, count(*)::int AS cnt
    FROM public.admission_leads l
    WHERE l.institution_id = p_institution_id
      AND l.deleted_at IS NULL
      AND l.assigned_to_user_id IS NOT NULL
      AND l.status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
      AND (p_user_ids IS NULL OR l.assigned_to_user_id = ANY (p_user_ids))
      AND (p_assigned_to_user_id IS NULL OR l.assigned_to_user_id = p_assigned_to_user_id)
      AND (
        CASE
          WHEN coalesce(p_include_unscoped, false) = false THEN
            l.scope_id = ANY (coalesce(p_scope_ids, ARRAY[]::uuid[]))
          WHEN coalesce(cardinality(p_scope_ids), 0) = 0 THEN
            l.scope_id IS NULL
          ELSE
            l.scope_id IS NULL OR l.scope_id = ANY (p_scope_ids)
        END
      )
    GROUP BY l.assigned_to_user_id
  ) grouped;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admissions_staff_workload_counts_agg(uuid, uuid[], uuid, uuid[], boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admissions_staff_workload_counts_agg(uuid, uuid[], uuid, uuid[], boolean)
  TO service_role;

-- 2. Call Activity Summary Aggregation (zero row-limit truncation)
CREATE OR REPLACE FUNCTION public.admissions_calls_summary_agg(
  p_institution_id uuid,
  p_scope_ids uuid[] DEFAULT NULL,
  p_include_unscoped boolean DEFAULT true,
  p_staff_user_ids uuid[] DEFAULT NULL,
  p_outcomes text[] DEFAULT NULL,
  p_programme_id uuid DEFAULT NULL,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL,
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_result jsonb;
BEGIN
  IF p_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: institution required' USING ERRCODE = '42501';
  END IF;

  WITH filtered AS (
    SELECT
      c.outcome,
      c.duration_seconds,
      c.lead_id,
      c.staff_user_id,
      c.called_at
    FROM public.admission_lead_calls c
    JOIN public.admission_leads l
      ON l.id = c.lead_id
     AND l.institution_id = c.institution_id
    WHERE c.institution_id = p_institution_id
      AND l.deleted_at IS NULL
      AND (
        CASE
          WHEN coalesce(p_include_unscoped, false) = false THEN
            c.scope_id = ANY (coalesce(p_scope_ids, ARRAY[]::uuid[]))
          WHEN coalesce(cardinality(p_scope_ids), 0) = 0 THEN
            c.scope_id IS NULL
          ELSE
            c.scope_id IS NULL OR c.scope_id = ANY (p_scope_ids)
        END
      )
      AND (p_staff_user_ids IS NULL OR c.staff_user_id = ANY (p_staff_user_ids))
      AND (p_outcomes IS NULL OR c.outcome = ANY (p_outcomes))
      AND (p_programme_id IS NULL OR l.programme_id = p_programme_id)
      AND (p_from IS NULL OR c.called_at >= p_from)
      AND (p_to IS NULL OR c.called_at <= p_to)
      AND (
        v_search IS NULL
        OR l.lead_number ILIKE '%' || v_search || '%'
        OR l.first_name ILIKE '%' || v_search || '%'
        OR l.last_name ILIKE '%' || v_search || '%'
        OR l.mobile ILIKE '%' || v_search || '%'
      )
  ),
  totals AS (
    SELECT
      count(*)::int AS total_calls,
      count(*) FILTER (WHERE outcome = 'CONNECTED')::int AS connected,
      count(*) FILTER (WHERE outcome = 'NO_ANSWER')::int AS no_answer,
      count(*) FILTER (WHERE outcome = 'CALLBACK_REQUESTED')::int AS callback_required,
      count(DISTINCT lead_id)::int AS unique_leads,
      coalesce(sum(duration_seconds) FILTER (WHERE duration_seconds IS NOT NULL AND duration_seconds >= 0), 0)::bigint AS duration_sum,
      count(*) FILTER (WHERE duration_seconds IS NOT NULL AND duration_seconds >= 0)::int AS duration_count
    FROM filtered
  ),
  outcomes AS (
    SELECT coalesce(jsonb_object_agg(outcome, cnt), '{}'::jsonb) AS breakdown
    FROM (
      SELECT outcome, count(*)::int AS cnt
      FROM filtered
      GROUP BY outcome
    ) o
  ),
  counsellors AS (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'staffUserId', cs.staff_user_id,
          'staffName', coalesce(u.full_name, 'Unknown'),
          'calls', cs.calls,
          'connected', cs.connected,
          'callbackRequested', cs.callback_requested,
          'uniqueLeads', cs.unique_leads
        )
        ORDER BY cs.calls DESC, coalesce(u.full_name, 'Unknown') ASC
      ),
      '[]'::jsonb
    ) AS stats
    FROM (
      SELECT
        staff_user_id,
        count(*)::int AS calls,
        count(*) FILTER (WHERE outcome = 'CONNECTED')::int AS connected,
        count(*) FILTER (WHERE outcome = 'CALLBACK_REQUESTED')::int AS callback_requested,
        count(DISTINCT lead_id)::int AS unique_leads
      FROM filtered
      GROUP BY staff_user_id
    ) cs
    LEFT JOIN public.users u ON u.id = cs.staff_user_id
  ),
  daily AS (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object('date', d.day_key, 'calls', d.cnt)
        ORDER BY d.day_key ASC
      ),
      '[]'::jsonb
    ) AS trend
    FROM (
      SELECT to_char(called_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key, count(*)::int AS cnt
      FROM filtered
      GROUP BY 1
    ) d
  )
  SELECT jsonb_build_object(
    'totalCalls', t.total_calls,
    'connected', t.connected,
    'noAnswer', t.no_answer,
    'callbackRequired', t.callback_required,
    'uniqueLeads', t.unique_leads,
    'durationSum', t.duration_sum,
    'durationCount', t.duration_count,
    'outcomeBreakdown', o.breakdown,
    'counsellorStats', c.stats,
    'dailyTrend', d.trend
  )
  INTO v_result
  FROM totals t, outcomes o, counsellors c, daily d;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admissions_calls_summary_agg(uuid, uuid[], boolean, uuid[], text[], uuid, timestamptz, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admissions_calls_summary_agg(uuid, uuid[], boolean, uuid[], text[], uuid, timestamptz, timestamptz, text)
  TO service_role;

-- 3. Counsellor Performance Report Aggregation (zero truncation, single SQL pass)
CREATE OR REPLACE FUNCTION public.admissions_report_counsellor_agg(
  p_institution_id uuid,
  p_counsellor_ids uuid[],
  p_assigned_to_user_id uuid DEFAULT NULL,
  p_scope_ids uuid[] DEFAULT NULL,
  p_include_unscoped boolean DEFAULT true,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL,
  p_programme_ids uuid[] DEFAULT NULL,
  p_source text DEFAULT NULL,
  p_offering_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: institution required' USING ERRCODE = '42501';
  END IF;

  WITH c_list AS (
    SELECT unnest(coalesce(p_counsellor_ids, ARRAY[]::uuid[])) AS counsellor_id
  ),
  scoped_leads AS (
    SELECT l.id, l.assigned_to_user_id, l.converted_application_id, l.created_at
    FROM public.admission_leads l
    WHERE l.institution_id = p_institution_id
      AND l.deleted_at IS NULL
      AND (p_assigned_to_user_id IS NULL OR l.assigned_to_user_id = p_assigned_to_user_id)
      AND (p_programme_ids IS NULL OR l.programme_id = ANY (p_programme_ids))
      AND (p_source IS NULL OR l.source = p_source)
      AND (p_offering_ids IS NULL OR l.admission_program_offering_id = ANY (p_offering_ids))
      AND (
        CASE
          WHEN coalesce(p_include_unscoped, false) = false THEN
            l.scope_id = ANY (coalesce(p_scope_ids, ARRAY[]::uuid[]))
          WHEN coalesce(cardinality(p_scope_ids), 0) = 0 THEN
            l.scope_id IS NULL
          ELSE
            l.scope_id IS NULL OR l.scope_id = ANY (p_scope_ids)
        END
      )
  ),
  counsellor_leads AS (
    SELECT DISTINCT e.new_owner_user_id AS counsellor_id, l.id AS lead_id, l.converted_application_id
    FROM public.admission_lead_assignment_events e
    JOIN scoped_leads l ON l.id = e.lead_id
    WHERE e.institution_id = p_institution_id
      AND e.new_owner_user_id = ANY (coalesce(p_counsellor_ids, ARRAY[]::uuid[]))
      AND e.event_type IN ('LEAD_ASSIGNED', 'LEAD_REASSIGNED', 'ASSIGNMENT_ENGINE_APPLIED')
      AND (p_from IS NULL OR e.performed_at >= p_from)
      AND (p_to IS NULL OR e.performed_at <= p_to)
    UNION
    SELECT l.assigned_to_user_id AS counsellor_id, l.id AS lead_id, l.converted_application_id
    FROM scoped_leads l
    WHERE l.assigned_to_user_id = ANY (coalesce(p_counsellor_ids, ARRAY[]::uuid[]))
      AND (p_from IS NULL OR l.created_at >= p_from)
      AND (p_to IS NULL OR l.created_at <= p_to)
  ),
  lead_metrics AS (
    SELECT
      cl.counsellor_id,
      count(DISTINCT cl.lead_id)::int AS assigned_leads,
      count(DISTINCT cl.converted_application_id) FILTER (WHERE cl.converted_application_id IS NOT NULL)::int AS applications,
      count(DISTINCT sd.application_id)::int AS selected,
      count(DISTINCT ac.application_id)::int AS confirmed
    FROM counsellor_leads cl
    LEFT JOIN public.admission_selection_decisions sd
      ON sd.institution_id = p_institution_id
     AND sd.application_id = cl.converted_application_id
     AND sd.decision = 'SELECTED'
    LEFT JOIN public.admission_confirmations ac
      ON ac.institution_id = p_institution_id
     AND ac.application_id = cl.converted_application_id
     AND ac.status = 'CONFIRMED'
    GROUP BY cl.counsellor_id
  ),
  call_metrics AS (
    SELECT
      c.staff_user_id AS counsellor_id,
      count(*)::int AS calls_logged,
      count(*) FILTER (WHERE c.outcome = 'CONNECTED')::int AS connected_calls
    FROM public.admission_lead_calls c
    WHERE c.institution_id = p_institution_id
      AND c.staff_user_id = ANY (coalesce(p_counsellor_ids, ARRAY[]::uuid[]))
      AND (p_from IS NULL OR c.called_at >= p_from)
      AND (p_to IS NULL OR c.called_at <= p_to)
    GROUP BY c.staff_user_id
  ),
  followup_metrics AS (
    SELECT
      f.created_by AS counsellor_id,
      count(*) FILTER (WHERE f.status = 'COMPLETED')::int AS followups_completed,
      count(*) FILTER (WHERE f.status = 'OPEN' AND f.due_at IS NOT NULL AND f.due_at < now())::int AS overdue_followups
    FROM public.admission_lead_followups f
    WHERE f.institution_id = p_institution_id
      AND f.created_by = ANY (coalesce(p_counsellor_ids, ARRAY[]::uuid[]))
      AND (p_from IS NULL OR f.created_at >= p_from)
      AND (p_to IS NULL OR f.created_at <= p_to)
    GROUP BY f.created_by
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'counsellorUserId', cl.counsellor_id,
        'assignedLeads', coalesce(lm.assigned_leads, 0),
        'callsLogged', coalesce(cm.calls_logged, 0),
        'connectedCalls', coalesce(cm.connected_calls, 0),
        'followUpsCompleted', coalesce(fm.followups_completed, 0),
        'overdueFollowUps', coalesce(fm.overdue_followups, 0),
        'applications', coalesce(lm.applications, 0),
        'selected', coalesce(lm.selected, 0),
        'confirmedAdmissions', coalesce(lm.confirmed, 0)
      )
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM c_list cl
  LEFT JOIN lead_metrics lm ON lm.counsellor_id = cl.counsellor_id
  LEFT JOIN call_metrics cm ON cm.counsellor_id = cl.counsellor_id
  LEFT JOIN followup_metrics fm ON fm.counsellor_id = cl.counsellor_id;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admissions_report_counsellor_agg(uuid, uuid[], uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admissions_report_counsellor_agg(uuid, uuid[], uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid[])
  TO service_role;

-- 4. Primary Lead Source Performance Report Aggregation (uses last_seen_at, zero truncation)
CREATE OR REPLACE FUNCTION public.admissions_report_source_agg(
  p_institution_id uuid,
  p_assigned_to_user_id uuid DEFAULT NULL,
  p_scope_ids uuid[] DEFAULT NULL,
  p_include_unscoped boolean DEFAULT true,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL,
  p_programme_ids uuid[] DEFAULT NULL,
  p_source text DEFAULT NULL,
  p_offering_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: institution required' USING ERRCODE = '42501';
  END IF;

  WITH lead_buckets AS (
    SELECT
      coalesce(ps.code, nullif(btrim(l.source), ''), 'OTHER') AS source_code,
      count(*)::int AS leads,
      count(l.converted_application_id)::int AS applications,
      count(*) FILTER (
        WHERE l.status = 'CONVERTED'
          AND cs.code IS NOT NULL
          AND cs.code = coalesce(ps.code, nullif(btrim(l.source), ''), 'OTHER')
      )::int AS closing_conversions,
      count(DISTINCT sd.application_id)::int AS selected,
      count(DISTINCT ac.application_id)::int AS confirmed
    FROM public.admission_leads l
    LEFT JOIN public.admission_lead_sources ps
      ON ps.id = l.primary_source_id AND ps.institution_id = p_institution_id
    LEFT JOIN public.admission_lead_sources cs
      ON cs.id = l.closing_source_id AND cs.institution_id = p_institution_id
    LEFT JOIN public.admission_selection_decisions sd
      ON sd.institution_id = p_institution_id
     AND sd.application_id = l.converted_application_id
     AND sd.decision = 'SELECTED'
    LEFT JOIN public.admission_confirmations ac
      ON ac.institution_id = p_institution_id
     AND ac.application_id = l.converted_application_id
     AND ac.status = 'CONFIRMED'
    WHERE l.institution_id = p_institution_id
      AND l.deleted_at IS NULL
      AND (p_assigned_to_user_id IS NULL OR l.assigned_to_user_id = p_assigned_to_user_id)
      AND (p_from IS NULL OR l.created_at >= p_from)
      AND (p_to IS NULL OR l.created_at <= p_to)
      AND (p_programme_ids IS NULL OR l.programme_id = ANY (p_programme_ids))
      AND (p_source IS NULL OR l.source = p_source)
      AND (p_offering_ids IS NULL OR l.admission_program_offering_id = ANY (p_offering_ids))
      AND (
        CASE
          WHEN coalesce(p_include_unscoped, false) = false THEN
            l.scope_id = ANY (coalesce(p_scope_ids, ARRAY[]::uuid[]))
          WHEN coalesce(cardinality(p_scope_ids), 0) = 0 THEN
            l.scope_id IS NULL
          ELSE
            l.scope_id IS NULL OR l.scope_id = ANY (p_scope_ids)
        END
      )
    GROUP BY 1
  ),
  touchpoints AS (
    SELECT
      coalesce(s.code, 'OTHER') AS source_code,
      count(*)::int AS touchpoints,
      count(*) FILTER (WHERE upper(coalesce(s.category, '')) IN ('VENDOR', 'PARTNER'))::int AS vendor_submissions
    FROM public.admission_lead_source_attributions a
    LEFT JOIN public.admission_lead_sources s
      ON s.id = a.source_id AND s.institution_id = p_institution_id
    WHERE a.institution_id = p_institution_id
      AND (p_from IS NULL OR a.last_seen_at >= p_from)
      AND (p_to IS NULL OR a.last_seen_at <= p_to)
    GROUP BY 1
  ),
  duplicates AS (
    SELECT source_code, sum(dups)::int AS duplicates
    FROM (
      SELECT coalesce(nullif(btrim(fixed_source), ''), 'OTHER') AS source_code, coalesce(duplicate_rows, 0)::int AS dups
      FROM public.admission_lead_import_batches
      WHERE institution_id = p_institution_id
        AND (p_from IS NULL OR uploaded_at >= p_from)
        AND (p_to IS NULL OR uploaded_at <= p_to)
      UNION ALL
      SELECT coalesce(nullif(btrim(source_code), ''), 'OTHER') AS source_code, 1 AS dups
      FROM public.admission_lead_duplicate_submissions
      WHERE institution_id = p_institution_id
        AND (p_from IS NULL OR created_at >= p_from)
        AND (p_to IS NULL OR created_at <= p_to)
    ) d
    GROUP BY 1
  ),
  all_keys AS (
    SELECT source_code FROM lead_buckets
    UNION
    SELECT source_code FROM touchpoints
    UNION
    SELECT source_code FROM duplicates
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'source', k.source_code,
        'label', coalesce(nullif(btrim(s.name), ''), k.source_code),
        'category', nullif(upper(btrim(coalesce(s.category, ''))), ''),
        'leads', coalesce(lb.leads, 0),
        'touchpoints', coalesce(tp.touchpoints, 0),
        'vendorSubmissions', coalesce(tp.vendor_submissions, 0),
        'duplicates', coalesce(dp.duplicates, 0),
        'closingSourceConversions', coalesce(lb.closing_conversions, 0),
        'applications', coalesce(lb.applications, 0),
        'selected', coalesce(lb.selected, 0),
        'confirmedAdmissions', coalesce(lb.confirmed, 0)
      )
      ORDER BY coalesce(lb.leads, 0) DESC, k.source_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM all_keys k
  LEFT JOIN lead_buckets lb ON lb.source_code = k.source_code
  LEFT JOIN touchpoints tp ON tp.source_code = k.source_code
  LEFT JOIN duplicates dp ON dp.source_code = k.source_code
  LEFT JOIN public.admission_lead_sources s
    ON s.institution_id = p_institution_id AND s.code = k.source_code;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admissions_report_source_agg(uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admissions_report_source_agg(uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid[])
  TO service_role;

-- 5. Programme Performance Report Aggregation (zero truncation, single SQL pass)
CREATE OR REPLACE FUNCTION public.admissions_report_programme_agg(
  p_institution_id uuid,
  p_assigned_to_user_id uuid DEFAULT NULL,
  p_scope_ids uuid[] DEFAULT NULL,
  p_include_unscoped boolean DEFAULT true,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL,
  p_programme_ids uuid[] DEFAULT NULL,
  p_source text DEFAULT NULL,
  p_offering_id uuid DEFAULT NULL,
  p_offering_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: institution required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'programmeId', g.programme_id,
        'label', coalesce(p.code || ' — ' || p.name, 'Unknown'),
        'leads', g.leads,
        'applications', g.applications,
        'eligible', g.eligible,
        'interviewed', g.interviewed,
        'selected', g.selected,
        'offers', g.offers,
        'confirmed', g.confirmed
      )
      ORDER BY g.leads DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT
      l.programme_id,
      count(*)::int AS leads,
      count(l.converted_application_id)::int AS applications,
      count(DISTINCT er.application_id)::int AS eligible,
      count(DISTINCT iv.application_id)::int AS interviewed,
      count(DISTINCT sd.application_id)::int AS selected,
      count(DISTINCT ofr.application_id)::int AS offers,
      count(DISTINCT ac.application_id)::int AS confirmed
    FROM public.admission_leads l
    LEFT JOIN public.admission_eligibility_reviews er
      ON er.institution_id = p_institution_id
     AND er.application_id = l.converted_application_id
     AND er.status IN ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE')
    LEFT JOIN public.admission_interviews iv
      ON iv.institution_id = p_institution_id
     AND iv.application_id = l.converted_application_id
     AND iv.status = 'COMPLETED'
    LEFT JOIN public.admission_selection_decisions sd
      ON sd.institution_id = p_institution_id
     AND sd.application_id = l.converted_application_id
     AND sd.decision = 'SELECTED'
    LEFT JOIN public.admission_offers ofr
      ON ofr.institution_id = p_institution_id
     AND ofr.application_id = l.converted_application_id
     AND ofr.status IN ('ISSUED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN')
    LEFT JOIN public.admission_confirmations ac
      ON ac.institution_id = p_institution_id
     AND ac.application_id = l.converted_application_id
     AND ac.status = 'CONFIRMED'
    WHERE l.institution_id = p_institution_id
      AND l.deleted_at IS NULL
      AND l.programme_id IS NOT NULL
      AND (p_assigned_to_user_id IS NULL OR l.assigned_to_user_id = p_assigned_to_user_id)
      AND (p_from IS NULL OR l.created_at >= p_from)
      AND (p_to IS NULL OR l.created_at <= p_to)
      AND (p_programme_ids IS NULL OR l.programme_id = ANY (p_programme_ids))
      AND (p_source IS NULL OR l.source = p_source)
      AND (p_offering_id IS NULL OR l.admission_program_offering_id = p_offering_id)
      AND (p_offering_ids IS NULL OR l.admission_program_offering_id = ANY (p_offering_ids))
      AND (
        CASE
          WHEN coalesce(p_include_unscoped, false) = false THEN
            l.scope_id = ANY (coalesce(p_scope_ids, ARRAY[]::uuid[]))
          WHEN coalesce(cardinality(p_scope_ids), 0) = 0 THEN
            l.scope_id IS NULL
          ELSE
            l.scope_id IS NULL OR l.scope_id = ANY (p_scope_ids)
        END
      )
    GROUP BY l.programme_id
  ) g
  LEFT JOIN public.programmes p
    ON p.id = g.programme_id AND p.institution_id = p_institution_id;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admissions_report_programme_agg(uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admissions_report_programme_agg(uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid, uuid[])
  TO service_role;
