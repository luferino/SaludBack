# Hygiene II synthetic student handoff

The disposable fixture provides access for one synthetic student who owns a draft. A protected temporary file keeps login details separate from the relative route used to test the return to a filtered draft.

## Route contract

`/hygiene-preventive-drafts/<draft_id>?assignment_id=<assignment_id>&list_limit=25&list_offset=0&list_patient_id=<patient_uuid>&list_student_id=<student_uuid>`

- Draft and assignment IDs are positive BIGINTs. Patient and student UUIDs come from the same assignment, not the login account.
- Optional `list_subject_id` and `list_academic_group_id` UUIDs must match that assignment. Each parameter appears once, without brackets.
- The limit of 25 distinguishes a restored filter from the default of 50.

## Verification

Initial failures exposed a missing `seedPair`. All 30 focused tests and 953 offline tests passed, with 8 CLI checks unchanged. A noninteractive disposable smoke test verified file access restrictions, migrations, two drafts, five filter checks, shutdown and removal.

Subsequent disposable browser QA confirmed that student login returned to the correct draft with all five parameters and retained filters and pagination on the detail link. Follow-ups include more specific invariant diagnostics and distinct authenticated subjects in mocks.
