# Oral Surgery I application boundary

Routes handle HTTP parsing, verified actors and response serialization. The application service validates clinical content through transport-independent actions. Production routes use the service, and existing repository-based callers remain supported.

The refactor preserves permissions, role checks, field allowlists, parser and guard order, error responses and PDF handling. PostgreSQL queries, atomic checks, lock and transaction ownership, and schema are unchanged.

## Paper confirmation

- `DraftService.declareConsent` requires `paper_signed === true`.
- `authorizeSurgery` requires `paper_consent_verified === true`.

Each action checks confirmation before parsing draft, version or declaration decimals. Missing or invalid confirmation prevents persistence even for direct callers. HTTP tests verify error precedence when multiple fields are invalid. Direct service tests verify that rejection makes no repository calls.

## Verification

- The missing service initially failed the architecture check. After extraction, 6 architecture checks, 70 focused tests, 13 targeted architecture, application and PDF checks, and 921 database-free tests passed.
- Four direct-service tests initially exposed missing confirmation checks. After the fix, 57 module tests, 14 targeted checks and 925 database-free tests passed. All 132 decimal validation comparisons preserved values and errors.
- TypeScript and diff checks passed. No live PostgreSQL or manual browser testing was performed.
