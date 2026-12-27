# Production maintenance and disk recommendation

**Date:** 27 December 2026  
**Project:** `ulfpefapjpglqrqbmgxp`  
**Mode:** prepare only. Do **not** run these commands on Production without explicit approval. Do **not** purchase or expand storage automatically. Do **not** delete records, truncate tables, or run `VACUUM FULL`.

## Observed capacity (27 Dec 2026 read-only)

| Signal | Value |
|---|---|
| Compute disk | 2 GB gp3, 3000 IOPS, 125 MiB/s |
| Utilization | 82% |
| Database size | 750 MB |
| Public tables / indexes | 370 MB / 304 MB |
| WAL directory | 688 MB, 44 files |
| Largest relations | `admission_leads` 127 MB, `admission_lead_import_rows` 99 MB, `admission_domain_events` 79 MB |

This is a small-volume problem. The 8 GB gp3 size included on Pro/Team is the first expansion target.

## Cost (Supabase published gp3 pricing, checked 27 Dec 2026)

- gp3: `$0.125` per GB-month after the included 8 GB.
- Current 2 GB provision is below the included 8 GB, so expanding to 8 GB should not add disk overage on Pro/Team.
- Extra IOPS beyond 3,000 and throughput beyond 125 MB/s are separate charges and are not required for this recommendation.
- Source: [Disk size usage](https://supabase.com/docs/guides/platform/manage-your-usage/disk-size), [Compute and Disk](https://supabase.com/docs/guides/platform/compute-and-disk).

## Proposed capacity

| Option | Size | Expected free after current 750 MB DB + 688 MB WAL | Notes |
|---|---|---|---|
| Minimum | **8 GB** | well above 40% free | Matches included Pro/Team disk. Removes the 82% alarm. |
| Headroom | 16 GB | extra import/WAL growth | `$1.00`/month overage after 8 GB if billed at `$0.125`/GB. |

Recommend **8 GB now**. Revisit 16 GB if lead import volume or WAL retention grows.

Disk expansion does not change schema, RLS, or backups. Size increases are not rolled back. Daily physical backups remain required. PITR stays a separate decision.

## Targeted ANALYZE (approval required)

Planner stats on Production were stale: `admission_leads.n_live_tup = 1720` versus 59,920 actual rows, with `last_analyze` and `last_autoanalyze` null.

```sql
-- Read-only pre-check
select relname, n_live_tup, n_dead_tup, last_analyze, last_autoanalyze, last_vacuum, last_autovacuum
from pg_stat_user_tables
where schemaname = 'public'
  and relname in (
    'admission_leads',
    'admission_lead_followups',
    'admission_lead_import_rows',
    'admission_domain_events',
    'notifications',
    'faculty_profiles',
    'student_profiles',
    'student_academic_enrolments',
    'user_campus_access'
  )
order by relname;

-- After approval only. ANALYZE does not rewrite tables.
analyze public.admission_leads;
analyze public.admission_lead_followups;
analyze public.admission_lead_import_rows;
analyze public.admission_domain_events;
analyze public.notifications;
analyze public.faculty_profiles;
analyze public.student_profiles;
analyze public.student_academic_enrolments;
analyze public.user_campus_access;
```

Do **not** run `VACUUM FULL`. Ordinary autovacuum remains enabled. After ANALYZE, re-check dead tuples before any further vacuum discussion.

## Autovacuum / autoanalyze review

Capture on Production only after approval to query settings:

```sql
select name, setting, unit, source
from pg_settings
where name in (
  'autovacuum',
  'autovacuum_analyze_threshold',
  'autovacuum_analyze_scale_factor',
  'autovacuum_vacuum_threshold',
  'autovacuum_vacuum_scale_factor',
  'autovacuum_naptime',
  'track_counts'
)
order by name;
```

If `admission_leads` still shows null `last_autoanalyze` after the next autovacuum cycle, raise that as a maintenance finding. Do not change autovacuum GUCs in this package.

## Connection pooling and backups

- Peak supplied connections: 29/60. Capture during investigation: 33. No pool increase in this package.
- Do not raise `statement_timeout` (authenticated remains 8s).
- WAL-G daily physical backups completed 20–26 Dec 2026. PITR was off.
- Expand disk before any QA-scale import rehearsal against Production-shaped volume.

## Forbidden in this package

- Production ANALYZE / VACUUM without approval
- Disk purchase or resize without approval
- Record deletion, table truncate, `VACUUM FULL`
- `pg_stat_statements` reset
