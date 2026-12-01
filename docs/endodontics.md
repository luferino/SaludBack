# Endodontics drafts

This delivery adds explicit Endodontics subject links, an incomplete student-authored diagnostic draft, and one treatment report per draft that a teacher can close and lock. It does not submit, sign, classify, or execute clinical treatment. Patient identity and demographics are referenced through the existing `patient_id`; they are never copied into draft content.

## Permissions and access

- `endodontics-subjects:read` and `endodontics-subjects:write`: administrator-managed subject links (T1).
- `endodontics-drafts:write`: student creates and replaces their own draft. The repository checks the student's active Endodontics subject/group habilitation and active patient assignment transactionally. A current reactivated habilitation/assignment restores access for the original author.
- `endodontics-drafts:read`: students read their own drafts while active context and assignment remain valid; teachers read drafts only in their active subject/group context; administrators read globally. Teacher and administrator access is read-only.
- `endodontics-treatment-reports:close`: granted to `teacher` only (migration 070). The closing teacher and discharge author need an active habilitation in the draft's own subject/group. Students and administrators never hold it.
- Treatment reports have no separate read or write permission: the student author creates and edits with `endodontics-drafts:write`, and anyone who can read the draft reads its report with `endodontics-drafts:read`.

`GET /endodontics-subjects/mine` uses `endodontics-drafts:read`; it is available to students and teachers and returns only `{ subject_id, academic_group_id }` pairs for their active Endodontics contexts. It rejects other roles and query parameters and sends `Cache-Control: no-store`.

## Draft endpoints

All endpoints are authenticated. The server reloads the caller's permissions for the active role.

| Method | Path | Behavior |
| --- | --- | --- |
| `POST` | `/endodontics-drafts` | Create an incomplete draft; requires `endodontics-drafts:write` and student role. An optional `Idempotency-Key` header makes an identical create request replayable for 24 hours. |
| `GET` | `/endodontics-drafts` | List drafts visible under the caller's current access; requires `endodontics-drafts:read`. |
| `GET` | `/endodontics-drafts/:id` | Read a visible draft; requires `endodontics-drafts:read`. |
| `PATCH` | `/endodontics-drafts/:id` | Replace the full content of the author's draft if `expected_version` still matches; requires `endodontics-drafts:write` and student role. |
| `POST` | `/endodontics-drafts/:id/treatment-report` | Create the single treatment report for the draft; requires `endodontics-drafts:write` and student author role. A second report returns 409. |
| `GET` | `/endodontics-drafts/:id/treatment-report` | Read the draft's report with the draft read scope; requires `endodontics-drafts:read`. |
| `PATCH` | `/endodontics-drafts/:id/treatment-report` | Replace the report's full content while open if `expected_version` matches; requires `endodontics-drafts:write` and student author role. |
| `POST` | `/endodontics-drafts/:id/treatment-report/close` | Close and lock the report and its draft; requires `endodontics-treatment-reports:close` and the teacher role in the draft's context, `expected_version` and `expected_draft_version`. Either mismatch returns 409 and changes nothing. |
| `POST` | `/endodontics-drafts/:id/treatment-report/discharge` | Record one separate discharge after report closure; requires `endodontics-treatment-reports:close` and the teacher role in the draft's context. |
| `GET` | `/endodontics-drafts/:id/treatment-report/discharge` | Read the discharge using the existing draft read scope. |

Create body:

```json
{
  "patient_id": "<existing patient UUID>",
  "subject_id": "<linked subject UUID>",
  "academic_group_id": "<academic group UUID>",
  "content": {}
}
```

`content` may be empty or contain any subset of the fields below. It is not required to be clinically complete. The database reuses the shared `clinical_records` row for the referenced patient; draft content does not duplicate patient demographics.

Create idempotency is optional. `Idempotency-Key` must be one UUID v4 (case-insensitive); malformed or repeated headers return `400` with `Idempotency-Key must be a UUID v4`. The first keyed insertion returns `201`. The same student actor, key and validated request payload within 24 hours returns `200` with the same draft response shape and ID. Reusing an unexpired key with a different validated payload returns `409`. Authorization against the submitted patient/subject/group is rechecked before either replay or conflict is disclosed. Concurrent requests with the same actor/key serialize: after the first commits, the waiting request replays or conflicts according to its payload. If the first rolls back, the waiting request can create the draft instead. After 24 hours, the key is treated as unused; the retry creates a new draft and replaces that key's mapping atomically with the insert. No-key requests retain the existing `201` create behavior. Keys are scoped to actor and operation, and are not deduplicated by patient, context or payload alone; expired rows may remain physically stored until key reuse or draft deletion.

PATCH body is a complete replacement, not a merge:

```json
{
  "expected_version": "1",
  "content": { "pain": { "intensity": 0 } }
}
```

A successful replacement increments `version`. Reload and retry after a version conflict; rejected validation and stale-version requests do not replace stored content.

## Content groups

JSON field names below are the API vocabulary. Omitted fields are not recorded. For yes/no answers, `null` means unanswered, `false` means No, and `true` means Yes. These states are not interchangeable.

- `tooth_or_region`: optional single text value identifying one tooth or region; `null` or omission means not recorded. The server does not parse or decide clinical tooth/region semantics.
- `patient_history`: `responsible_physician`, `physician_phone`, `general_health`, `last_medical_exam`, `blood_pressure`; yes/no/unanswered `current_treatment` with `current_treatment_reason`, `medication` with `medication_name_reason`, `medication_allergy` with `allergy_detail`, `recent_hospitalization` with `hospitalization_reason`, and `previous_operation` with `operation_reason`; habits as recorded text: `smoking_years`, `cigarettes_per_day`, `alcohol_type`, `alcohol_amount_per_day`, `other_habits`, `drugs_type`, `drug_dependency`. Printed yes/no/unanswered groups are `cardiovascular`, `hematologic`, `neurologic`, `respiratory`, `gastrointestinal`, `endocrine`, `urinary`, `musculoskeletal`, `eye_ear_nose_throat`, `social`, and `infectious`; each may have matching `<field>_detail` text (for example `cardiovascular_detail`).
- `complaint`: text `chief_complaint`, `reason_for_treatment`, `pain_location`, `onset`, `provoking_factor`, `relieving_factor`, `frequency`, `time_since_onset`, `expectations`; yes/no/unanswered `prior_anesthesia_reaction`, `treatment_trauma`, `prior_endodontic_treatment`, `dental_trauma`.
- `pain`: text `location`, `onset`, `provoking_factor`, `relieving_factor`, `frequency`, `time_since_onset`; optional integer `intensity` from 0 to 10; printed choices `distribution` (`localized`, `diffuse`), `trigger` (`provoked`, `spontaneous`), `duration` (`short`, `long`), and `pattern` (`intermittent`, `continuous`). Missing intensity is distinct from 0. No severity, band, or category is calculated.
- `examination`: `tooth_structure` (`intact`, `decayed`, `restored`, `fractured`); `color` (`normal`, `modified`); `edema` options (`local`, `diffuse`, `mucosal`, `cutaneous`); `fistula` options (`intraoral`, `extraoral`); `caries_depth` (`shallow`, `medium`, `deep`); yes/no/unanswered `protective_material` with optional text `protective_material_type`, `trauma`, `periodontal_pocket` with optional text `pocket_depth`, coronal/periapical palpation and percussion, vertical/horizontal mobility, ATM pain, mouth-opening pain, and midline deviation. `restorative_material` is `amalgam`, `resin`, or `other`; `wear` options are `erosion`, `abrasion`, `attrition`; `hygiene` is `good`, `regular`, or `poor`; `edema_evolution` is `evolving`, `absent`, or `evolved`; `observations` is text. Where the form's table alignment is unclear, use the yes/no/unanswered or free-text fields instead of implying a clinical mapping.
- `vitality`: `cold`, `heat`, and `electric` accept printed `relief` and/or `stimulus` marks. `cavity_test` and `anesthesia_test` are yes/no/unanswered; `observations` is recorded text only.
- `radiography`: multi-select `chamber`, `canals`, and `periapical` arrays use only printed choices. Chamber: `normal_wide`, `narrow`, `calcified`, `calculus`, `filled`, `decayed`, `absent`, `destroyed`. Canals: `normal_wide`, `narrow`, `internal_resorption`, `external_resorption`, `fully_filled`, `partly_filled`, `incomplete_rhizogenesis`, `osteosclerosis`. Periapical: `normal`, `widened_ligament_space`, `hypercementosis`, `periapical_bone_resorption`, `diffuse_rarefaction`, `circumscribed_rarefaction`, `condensing_osteitis`. `notes` is free text and may mention a canal; there is no separate per-canal record.
- `probable_diagnosis`: multi-select printed options: `normal_pulp_prosthetic_aesthetic`, `reversible_pulpitis_pulpal_wound`, `reversible_pulpitis_inflammatory`, `reversible_pulpitis_incipient`, `irreversible_pulpitis_acute`, `irreversible_pulpitis_acute_abscessed`, `irreversible_pulpitis_chronic_ulcerated`, `irreversible_pulpitis_hyperplastic`, `mortified_pulp_necrosis`, `mortified_pulp_gangrene`, `acute_apical_periodontitis`, `acute_dento_alveolar_abscess_initial`, `acute_dento_alveolar_abscess_evolving`, `acute_dento_alveolar_abscess_evolved`, `chronic_abscess_fistula`, `probable_cyst`, `probable_granuloma`, `chronic_process_exacerbation`, `apical_scar`, `prior_treatment_failure`, `iatrogenesis`, `other`. Optional `diagnosis_other_text` records the student's text for `other`.
- `proposed_plan`: multi-select printed options: `deep_caries_treatment`, `indirect_pulp_protection`, `direct_pulp_protection`, `intentional_extirpation`, `pulpotomy`, `partial_biopulpectomy`, `total_biopulpectomy`, `necropulpectomy`, `apexogenesis`, `apexification`, `retreatment`, `paraendodontic_surgery`, `clinical_control`, `radiographic_control`, `referral`, `other`. Optional `plan_other_text` records the student's text for `other`.
- `teacher_observations`: optional teacher-control observation text.

Multi-selects permit multiple printed selections without clinical exclusivity checks. Text fields are limited to 4,000 Unicode code points and reject NUL and lone UTF-16 surrogates. Unknown top-level or nested keys and non-printed enum values are rejected.

## Treatment report

The report records the treatment page of the paper form for one diagnostic draft. The student author completes it while it is open. A teacher in the draft's subject/group closes it, which locks the report and its draft. Patient identity is referenced through the draft's existing patient. The header (date, patient, professional, two contact pairs) and the footer (signature and date) are not stored.

Create body (`content` may be empty):

```json
{ "content": { "treated_teeth": ["16"], "session_count": 2 } }
```

PATCH is a complete replacement, not a merge: `{ "expected_version": "1", "content": { } }`. Each successful write increments `version`.

Close body: `{ "expected_version": "2", "expected_draft_version": "1" }`. Closing requires `expected_version` and `expected_draft_version`, so a draft edited after the teacher loaded it cannot be closed by a stale view. Closing sets `status` to `closed` and records `closed_by`, `closed_at`, and `teacher_habilitation_id`. Responses include `draft_id`, `content`, `version` (string), `status`, `created_by`, `created_at`, `updated_at`, `closed_by`, `closed_at`, and `teacher_habilitation_id`.

Content fields (API vocabulary; omitted fields are not recorded; no unit validation; no clinical inference):

- `treated_teeth`: array of up to 8 non-empty text entries. The server does not match these to the draft's `tooth_or_region`.
- `diagnosis`, `treatment_plan`, `accidents`, `observations`: text or `null`.
- `session_count`: integer 0 or greater, or `null`. The manual value applies only when no attendance is registered; see Attendance.
- `access_procedures`: fixed rows `access_cavity_preparation`, `canal_entry_preparation`, `anticurvature_wear`, and `other`. Each row takes text cells `high_speed_bur`, `low_speed_bur`, `rotary_file`, `manual_file`, and `other`.
- `technique_checklists`: printed multi-selects. Each entry is `{ "selected": [...], "other_text": text|null }` with unique printed options:
  - `instrumentation_technique`: `manual`, `rotary`, `oscillatory`, `hybrid`, `ultrasonic`, `laser`.
  - `rotary_system`: `Free Tip`, `Protaper`, `K3`, `RACE`, `Endo IZE`, `Injecta`. The printed spelling is kept because the scan is low resolution; alternatives go in `other_text`.
  - `modality`: `traditional`, `crown_down`, `step_back`, `stepped`, `double_stepped`, `goerig_et_al`.
  - `obturation_technique`: `lateral_condensation`, `vertical_condensation`, `thermomechanical`, `single_cone`, `injectable`, `cement_only`.
  - `irrigants`: `sodium_hypochlorite`, `detergent`, `edta`, `hydrogen_peroxide`, `chlorhexidine`, `lime_water`. Also `percentages` text for `sodium_hypochlorite`, `edta`, and `chlorhexidine`.
  - `intracanal_medication`: `calcium_hydroxide`, `pmcc`, `antibiotic`, `formocresol`, `corticosteroids`, `iodoform`.
  - `sealer`: `oze`, `calcium_hydroxide`, `glass_ionomer`, `resins`, `silicone`, `mta`.
- `canal_measurements`: up to 64 rows. Each row has text cells `tooth`, `canal`, `reference_point`, `real_tooth_length`, `real_working_length`, `apical_patency_instrument`, `initial_instrument`, `memory_instrument`, `final_instrument`, `main_gutta_percha`, and `accessory_gutta_percha`, plus `obturation_cut: { "option": "canal_entry" | "apex_mm" | null, "apex_mm": text|null }`. The 64-row bound is a technical limit, not a clinical rule (8 treated teeth × up to 8 canals each); the printed form does not state a row count.

Text follows the draft rules: at most 4,000 Unicode code points, no NUL, and no lone UTF-16 surrogates. Unknown keys at any level are rejected, which also blocks patient demographics and header fields.

Lock behavior:

- Student writes take locks in this order: the active student period, the patient row, the active assignment, the draft row, then the report row. Closing takes the teacher's active period, then the draft row, then the report row. Draft edits take the draft row lock first, then run a separate closed-state check on the report. A closing transaction holds the same draft lock until it commits, so the check cannot miss a close that committed while the edit was waiting.
- Closing runs in one transaction: `status`, the audit fields, and `version` change together. After the draft row lock, the server compares `expected_draft_version` with the draft version; then it compares `expected_version` with the report version. Either mismatch, or an already closed report, returns 409 and writes nothing.
- A closed report cannot change or be deleted. Its draft cannot change `content` or `version`. The repository returns 409 first, and database triggers reject the same change with SQLSTATE 23514 as a second guard. `draft_id`, `created_by`, and `created_at` never change.

## Attendance

Attendance is an append-only list of dated visits under an open treatment report. `POST /endodontics-drafts/:id/treatment-report/attendance` requires the existing student-author write access and accepts `{ "session_date": "YYYY-MM-DD", "interventions": [{ "tooth": "16", "treatment": "recorded text" }] }`. A visit requires one to 64 interventions; each has non-empty bounded tooth and treatment text. `GET /endodontics-drafts/:id/treatment-report/attendance` uses the existing draft read scope. Multiple interventions in one row count as one visit; visits are never grouped by date and dates are not inferred.

When any attendance exists, report GET, PATCH, and close responses return its row count as `content.session_count`; the derived count is not written into report JSON. PATCH preserves the previously stored manual `session_count` exactly (including `null` or absence) and ignores any replacement count while visits exist. Without attendance, existing manually recorded `session_count` behavior is unchanged. Registering attendance holds the student context locks, then the draft row and report row, inserts the visit, and advances the report version. A teacher closing with an older report version therefore conflicts. Closed reports reject attendance writes, and attendance rows cannot be updated or deleted. Direct SQL attendance inserts also lock and require the existing open report, serializing with closure.

A teacher from the active origin subject/group context can record one immutable, audited approval per visit while the report is open. `POST /endodontics-drafts/:id/treatment-report/attendance/:attendanceId/approve` requires the existing `endodontics-treatment-reports:close` grant, the teacher role, and an empty/no request body. It does not alter attendance, report content or version, or the diagnostic draft. The database guard serializes with report closure using teacher period → draft → report locks; an approval after closure conflicts, while closure can proceed with zero or pending visits. The authorized attendance GET adds `teacher_approval`, either `null` or `{ "approved_by", "approved_at", "teacher_habilitation_id" }`; the existing attendance registration response remains unchanged.

## Discharge

A discharge is a separate, one-per-report immutable record; closing a report does not create it. Only an authorized teacher in the draft's active subject/group context can register it, and the treatment report must already be closed. Students and other existing draft readers can read it but cannot change it. Create body: `{ "discharge_date": "2026-04-01", "return_date": "2026-04-08" }`; `return_date` may be omitted or `null`. Dates must be real `YYYY-MM-DD` calendar dates (year 0000 is invalid), and a return date cannot precede discharge. Responses include the audit author, time, and teacher habilitation. `days_until_return` is derived from the two local calendar dates, including zero for same-day return; it is `null` when there is no return date and is never stored. A return date records a plan only, not an appointment or confirmation of attendance. Creation leaves the closed report, diagnostic, and their versions unchanged; duplicates return 409.

## Errors

Errors use `{ "error": { "code": "...", "message": "..." } }`.

- `400 BAD_REQUEST`: invalid body/UUID/version syntax, unknown fields, invalid types/options, text bounds, or pain outside integer 0–10. Examples include `pain.intensity must be an integer from 0 to 10, or null`, `patient_history.medication must be boolean or null`, and `unknown content section: patient_name`.
- `401 UNAUTHORIZED`: authentication is missing/invalid or a verified UUID actor is unavailable.
- `403 FORBIDDEN`: missing permission (for example `Permission 'endodontics-drafts:read' required`) or a role cannot perform the operation (`student author role required`).
- `404 NOT_FOUND`: draft is missing or outside the reader's live context (`endodontics draft was not found`); an unavailable patient returns `patient was not found`. A visible draft with no report returns `endodontics treatment report was not found`.
- `409 CONFLICT`: an unexpired `Idempotency-Key` used with another payload (`Idempotency-Key was already used with a different request`); stale version (`draft version changed; reload before saving`); a second report for a draft (`treatment report already exists; reload before saving`); a stale or closed report (`treatment report changed or is closed; reload before saving`); or a draft locked by a closed report (`endodontics draft is locked by a closed treatment report`).
- Unexpected failures return a generic `500 INTERNAL_SERVER_ERROR`.

## Live PostgreSQL coverage

`tests/integration/endodontics-attendance-approvals.test.js` is discovered by the disposable integration runner. It runs only with the explicit `DISPOSABLE_INTEGRATION_TARGET=true` opt-in and the verified disposable target; without it, its cases skip like the sibling suites. Setup uses public routes for the subject enablement, draft, report, visit, approval and close; SQL seeds only users, contexts, habilitations and patient assignments.

What it is designed to prove, once the owner runs the live suite:

- Direct SQL cannot change an approval. `UPDATE` and `DELETE` on `endodontics_treatment_attendance_approvals` raise SQLSTATE `23514` with the migration message `endodontics treatment attendance approvals are immutable` from `guard_endodontics_treatment_attendance_approval()`, and the catalog trigger `endodontics_treatment_attendance_approval_immutable` (enabled, row-level, BEFORE INSERT/UPDATE/DELETE) is checked first. The approved row is identical afterwards. A second `INSERT` for the same visit passes the trigger and fails with SQLSTATE `23505` on `endodontics_treatment_attendance_approvals_pkey`, leaving the count at one. The public second approval returns `409 attendance already has teacher approval`.
- Approval and teacher closure of one open report, sent concurrently through HTTP over a few bounded rounds, end in one of two states. Either the approval returns `201` and is recorded before the close (`200`), or it returns `409 treatment report changed or is closed; reload before saving` and no approval is listed. Close is always `200` here, so no `500` is accepted. The draft version is unchanged, the report version advances by one only for the close, and attendance rows are unchanged apart from `teacher_approval`.
- Approval after closure returns the same `409` and creates no row.

It does not prove exhaustive lock scheduling, the full integration suite, browser behavior, or later migrations. Source-text schema tests and repository doubles are not evidence of these PostgreSQL behaviors.

## Deferred / out of scope

No automatic diagnosis, combinations validation, severity/category calculation, copied identity/demographics, demographic edits, or changes to other patient histories. No signed patient authorization or consent, signature capture, final teacher approval, return visit, submissions, or clinical-completeness gate. Treatment-report fields are stored as recorded text, with no unit checks, no tooth matching against the diagnostic draft, and no clinical inference. No screen or deployment/publishing work is included.
