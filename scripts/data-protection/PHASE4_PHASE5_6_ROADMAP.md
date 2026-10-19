# Data Protection — Phase 5–6 prioritized roadmap

**Status:** Planning only. No production SQL / Storage / Gate B activation.

## Reuse first (already built)

| Capability | Location |
|---|---|
| Soft-delete / trash / restore (leads) | Phase 1–2 services + RPCs |
| Deletion requests & approvals | Phase 2 |
| Centralized trash registry | Phase 3 |
| Document quarantine/restore schema + Gate A lockdown | `20261016190000_…sql` |
| App dual-control half | `document-recovery-gate.ts` / flag |
| Gate B latch design + harness | `gate-b-latch-bootstrap.sql` + phase4 harness |
| Encrypted DB backup tooling | `issm-fresh-backup` / verify / offsite staging |
| Storage QA + isolated DB harness | `scripts/data-protection/phase4-*` |
| Audit log patterns | `data_protection_write_*_audit` |

Do **not** rebuild these; extend them.

## Priority order

### P0 — Finish Phase 4 production path (blocked outside this branch)

1. Gate A Session Pooler apply (owner-authorized; see handover plan).  
2. Confirm Vercel Production flag OFF + off-device key custody.  
3. Gate B activation PR: latch migration + server executor role wiring + dual-control tests (design already in `gate-b-latch-bootstrap.sql` / `PHASE4_GATE_B_ACTIVATION.md`).  
4. Critical failure QA already extended in isolated harness (interrupt, checksum reject, audit rollback, retry, Gate B latch).

### P1 — Phase 5: module expansion + retention

1. Recovery across Academics / Placements document types (reuse quarantine Storage helpers + per-module eligibility rules).  
2. Retention policies table + scheduler job (reuse audit + soft-hide patterns).  
3. Legal holds (block purge/quarantine finalize when hold active).  
4. Permanent deletion approval controls (extend Phase 2 deletion-request workflow).

### P2 — Phase 6: backup / DR platform

1. Automated encrypted database backups (schedule wrapper around existing ISSMENC1 tool).  
2. Supabase Storage **object-byte** backups (extend `issm-storage-objects` / indexes; include in VERIFY_OK).  
3. Offsite backup verification job (checksum vs Drive/staging without uploading keys).  
4. Disaster Recovery dashboard (status of last backup, restore drill, latch/flag state).  
5. Backup failure alerts (email/ops channel).  
6. Scheduled restore verification (isolated lab on D:).

## Explicit non-goals until authorized

- Production Gate B latch ON  
- `ISSM_DOCUMENT_RECOVERY_ENABLED=true` on Production  
- Live quarantine/restore against production documents  
- Claiming PITR or full Storage-byte DR before P2 item 2 ships  
