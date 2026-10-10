# Awarding University — Post-Deployment Configuration

**Do not seed production masters from application code.**

After migration apply (controlled apply-one), configure ISSM masters in Admissions Setup:

1. Create **Alagappa University** using the approved official display name.
2. Create the **Malaysian awarding university** using the approved legal name only (do not invent a name).
3. Map each ACTIVE university to the relevant programme offerings.
4. Set optional university-specific `seat_capacity` where business requires a quota.
5. Configure university-specific academic handover mappings (offering + university → batch/semester/section).

Until exact Malaysian legal name is supplied, leave that master uncreated in production.
