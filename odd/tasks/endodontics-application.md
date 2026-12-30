# Endodontics application boundary

The `endodontics-drafts` application service now handles clinical decisions and validation for drafts, treatment reports, attendance, approval and discharge. Routes retain HTTP parsing, normalization, field allowlists and verified actor handling.

Production routes receive only the service. The factory still accepts a repository alone for existing callers. Architecture tests reject direct repository calls from routes and mixed production dependencies.

The refactor preserves route paths, methods, targets, IDs, grants, roles, error order, response DTOs and idempotency. PostgreSQL authorization, queries, locks, transactions, repositories and migrations are unchanged.

## Verification

The architecture checks initially detected clinical validation in routes and then caught mixed dependencies in production. All 6 architecture checks, 68 focused tests and 918 database-free tests passed. TypeScript and diff checks passed. No live PostgreSQL or manual testing was performed.
