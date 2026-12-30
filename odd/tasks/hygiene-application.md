# Hygiene II application boundary

The `hygiene-preventive-drafts` service handles drafts, clinical content, procedures, teacher approval and consent. Each public action validates clinical rules without requiring a separate validation call.

Routes retain HTTP parsing and field allowlists. Production injects only the service, while the factory still accepts a repository alone. Architecture tests guard against direct repository calls from routes.

Actor checks, grants, roles, clinical rules, error order, statuses, messages and response DTOs are unchanged. Repository ports, atomic operations, live authorization, access scope, queries, locks, transactions and schema are unchanged.

## Verification

The architecture check initially failed because the service was missing. All 55 focused tests and 918 database-free tests passed without skips. TypeScript and diff checks passed. No live PostgreSQL or browser testing was performed.
