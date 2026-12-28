# Odontology patient history

The clinical API now exposes `GET /odontology-patient-history/{patientUUID}?limit=50&offset=0` with bearer authentication. Authorized students and teachers receive HTTP 200 with exactly `{"items":[]}` when no entries are visible. Approved Hygiene procedures use `hygiene_procedure` and `approved`, with IDs encoded as positive decimal strings.

## Verification

All four HTTP tests initially returned 404. After integration, all four passed. TypeScript, 29 harness checks, 939 unit tests and 199 isolated PostgreSQL 18 tests passed with no skips.

Both clinical roles received HTTP 200 for empty histories and approved entries. Anonymous requests returned 401. An unrelated teacher received an empty history. Cleanup left no connections and removed the disposable environment.

Subsequent synthetic browser testing confirmed empty and approved timelines and navigation to the correct procedure for both roles. Follow-up areas include grant binding and isolation, unrelated Endodontics actors and ordering across modules when sort keys tie.
