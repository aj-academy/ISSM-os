# Prompt 06 — Lead Desk Audit

| Section | Classification | Notes |
| --- | --- | --- |
| Prompt 04 filter panel / search / chips / URL `hrefFor` | KEEP | Reused; chips reset labelled Clear all |
| Queue summary cards + quick queues | KEEP | Existing semantics |
| Desktop table columns | REDESIGN | Contact cluster via shared actions; columns unchanged |
| Mobile list | REDESIGN | Dedicated cards: Call/Copy/WhatsApp/Email + View/Profile |
| Call action | REDESIGN | `tel:` + PHONE open log; Copy number fallback; not mark completed |
| WhatsApp | KEEP / DEFER | `wa.me` + open log; in-app Business API composer deferred |
| Email | KEEP / DEFER | `mailto:` + open log; in-app composer deferred |
| Assignment / bulk assign / archive | KEEP | Existing dialogs and actions |
| Add / Import lead | KEEP | Discoverable header actions |
| Pagination / server listLeads | KEEP | No query changes |
| Full Lead Profile | DEFER | Prompt 07 |

## Communication honesty

- Opening dialer / WhatsApp / mail logs channel **opened** only.
- Call outcomes remain a separate CRM action on the full lead page.
