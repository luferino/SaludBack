# Oral Surgery I clinical drafts

Oral Surgery I is an Odontology-specific form. Patient identity and the longitudinal clinical record remain shared; clinical content does not use the Kinesiology API.

## Enable a subject

An authenticated administrator explicitly enables each Odontology subject:

```http
POST /oral-surgery-subjects
Content-Type: application/json
Authorization: Bearer <admin-token>

{"subject_id":"10000000-0000-4000-8000-000000000001"}
```

- Returns 201 with `subject_id`, `career_id`, `created_by` and `created_at`.
- `GET /oral-surgery-subjects` returns `{"items":[...]}`, ordered by subject ID.
- Both operations require the administrator role and their exact respective permissions: `oral-surgery-subjects:write` or `oral-surgery-subjects:read`.
- A subject's name never enables the form. Multiple subjects can be enabled explicitly.
- Unknown subjects and non-Odontology subjects return 404 `odontology subject was not found`.
- Duplicate links return 409 `subject is already enabled for oral surgery`; they do not change the original actor/timestamp.
- POST accepts only a UUID `subject_id`; malformed/extra fields return 400.
- There is no remove, replace or automatic-enable operation in this delivery.
- Migration 038 adds the association and career constraints; migration 039 seeds admin-only permission grants. No existing subject is enabled automatically.

## Discover own enabled contexts

Authenticated students and teachers can discover the subject/group pairs currently enabled for Oral Surgery I:

```http
GET /oral-surgery-subjects/mine
Authorization: Bearer <student-or-teacher-token>
```

- Requires `oral-surgery-drafts:read`, a verified UUID actor, and role `estudiante` or `teacher`. Administrators are not allowed, even when they hold the permission.
- Returns exactly `{"items":[{"subject_id":"…","academic_group_id":"…"}]}` with unique pairs ordered by subject and group ID. Only the authenticated role's own non-revoked habilitations intersecting enabled Oral Surgery subjects are returned.
- Query parameters are rejected; this discovery endpoint has no filters or pagination. Successful responses use `Cache-Control: no-store`.
- This enables form-context discovery only. It does not grant visibility to patients or clinical records; draft access rules remain unchanged.

## Clinical drafts

Each draft is one clinical encounter. Every deliberate `POST` creates a new encounter; an existing draft is resumed by its ID.

| Operation | Permission | Who |
| --- | --- | --- |
| `POST /oral-surgery-drafts` | `oral-surgery-drafts:write` | Student author (`estudiante` role) |
| `PATCH /oral-surgery-drafts/:id` | `oral-surgery-drafts:write` | The original student author only |
| `GET /oral-surgery-drafts/:id` | `oral-surgery-drafts:read` | Author, origin teacher, administrator |
| `GET /oral-surgery-drafts` | `oral-surgery-drafts:read` | Same visibility, filtered |

Migration 040 creates the draft table; migration 041 grants read to students, teachers and administrators and write to students only. Administrators consult globally but never edit clinical content.

### Create

```http
POST /oral-surgery-drafts
Content-Type: application/json
Authorization: Bearer <student-token>

{
  "patient_id": "…",
  "subject_id": "…",
  "academic_group_id": "…",
  "content": { "medical_history": { "hospitalized": false, "taking_medication": null } }
}
```

- `content` is optional; an empty draft is valid.
- The student needs an active habilitation in that subject and group, the subject must be enabled for Oral Surgery I, and the patient must have an active assignment to that habilitation. Otherwise the request returns 403 `an active enabled student context is required` or 404 `patient was not found`.
- The server records the author, the habilitation period, the subject and the group. Clients cannot set them, and they never change afterwards (a database trigger rejects changes).
- The draft is attached to the patient's shared clinical record, which is created on first use.
- Returns 201 with `id`, `clinical_record_id`, `patient_id`, `author_id`, `origin_student_habilitation_id`, `origin_subject_id`, `origin_group_id`, `content`, `status` (`draft`), `version`, `created_at` and `updated_at`.

### Edit

```http
PATCH /oral-surgery-drafts/1
Content-Type: application/json

{ "expected_version": "1", "content": { "treatment_plan": { "procedure": "…" } } }
```

- `content` is required and replaces the whole stored content. Send every answer you want to keep.
- `expected_version` is required. When another save happened first, the response is 409 `draft version changed; reload before saving` and nothing is stored.
- Only the original author can edit, and only while they again hold an active habilitation in the original subject and group plus an active assignment to the patient. The habilitation can be a newer period than the original one. When that access is missing, the response is the same 404 as for an unknown draft.
- Teachers and administrators receive 403 on `POST` and `PATCH`: without the write permission, `Permission 'oral-surgery-drafts:write' required`; with it, `student author role required`.

### Read and list

- Unknown drafts and drafts the caller cannot see both return 404 `oral surgery draft was not found`.
- Requests without a valid token return 401. Draft IDs and versions are positive integers sent as strings; malformed IDs, UUIDs, pagination values or unexpected fields return 400.
- Teachers see drafts from subject/group contexts where they have an active habilitation.
- Students see their own drafts while their access is active, as described for editing.
- `GET /oral-surgery-drafts` accepts optional `patient_id`, `subject_id`, `academic_group_id`, `limit` (1–100, default 50) and `offset` (default 0). It returns `{"items":[...]}`, newest first.

### Content

Every section and field is optional, so incomplete drafts can be saved. Unknown sections or fields return 400.

- Yes/No questions accept `true`, `false` or `null`. An omitted or `null` answer means *not answered*; `false` means *No*. Readback returns exactly what was stored.
- Text fields accept a string of at most 4000 Unicode characters, or `null`. The NUL character (`\u0000`) is rejected because PostgreSQL cannot store it in JSON text.
- `admission_date` accepts `YYYY-MM-DD` or `null`.

| Section | Yes/No fields | Text fields |
| --- | --- | --- |
| `medical_history` | `hospitalized`, `taking_medication`, `has_disease`, `cardiopathy`, `myocardial_infarction`, `angina`, `pacemaker`, `hypertension`, `asthma`, `sinusitis`, `dialysis`, `medication_allergy`, `anesthetic_allergy`, `food_allergy`, `previous_dental_anesthesia`, `anemia`, `hemorrhage`, `hematomas`, `epilepsy`, `convulsions`, `nervous_disease`, `tuberculosis`, `syphilis`, `hepatitis`, `pregnant`, `prenatal_care` | `consultation_reason`, `hospitalization_reason`, `medication`, `medication_duration`, `disease_description`, `other_anesthesia_procedures`, `nervous_disease_type`, `other_infectious_diseases`, `pregnancy_duration`, `other_diseases` |
| `complementary_tests` | `laboratory`, `periapical_radiographs`, `panoramic_radiographs`, `tomography` | `blood_group` |
| `extraoral_exam` | `facial_symmetry` | `skin`, `nose`, `eyes`, `ears`, `salivary_glands`, `lymph_nodes`, `maxillary_sinus` |
| `intraoral_exam` | — | `lips`, `periodontium`, `tongue`, `oral_mucosa`, `mouth_opening`, `prosthesis`, `other` |
| `preoperative` | `vital` | `tooth`, `cc_rr`, `multiple_teeth`, `crown_condition`, `root_condition`, `gingival_mucosa`, `tooth_diagnosis`, `systolic_pressure`, `diastolic_pressure`, `pulse_per_minute`, `temperature` |
| `treatment_plan` | — | `procedure`, `anomalies_or_pathology` |

`cc_rr` stores the form's CC/RR mark as written; the API does not interpret it.

## Signed paper consent

The student author attests that signed paper consent exists. This is **not a patient electronic signature**. The declaration itself does not upload a document; the separate PDF copy is optional.

```http
POST /oral-surgery-drafts/1/consent
Content-Type: application/json

{"expected_version":"1","paper_signed":true}
```

- Requires `oral-surgery-drafts:write`, the original student author, and the same current habilitation/assignment as editing. Teachers and administrators cannot declare for the student.
- Only `expected_version` and `paper_signed` are accepted. The latter must be literal `true`; missing, false or other values return 400. ID/version validation is the same as PATCH.
- Returns 201 with `id`, `draft_id`, `draft_version`, `plan_revision`, `treatment_plan`, `declared_by` and `declared_at`. Actor, timestamp and plan snapshot are server-owned.
- A stale version returns 409 `draft version changed; reload before saving`, with no declaration created. Declaring does not edit the draft or increment its version.
- `GET /oral-surgery-drafts/:id/consent` requires draft read permission and the same visibility as the draft. It returns `draft_version`, `plan_revision`, `current_declaration_id` (or null), and `declarations` ordered oldest first.
- Unrelated clinical edits preserve the declaration's applicability. Any change to the stored `treatment_plan` section (including clearing it) requires a new declaration. Changing back to the previous plan does not reactivate old consent.
- Previous declarations remain in history. There is no update/delete route. Unknown or inaccessible drafts return the same 404 as draft reads.
- Migration 042 adds the declaration history and monotonic plan revision. Existing draft responses and PATCH behavior are unchanged.

### Optional PDF copy — synthetic files only

Use `POST /oral-surgery-drafts/:id/consent/:declarationId/attachment` with a raw
`application/pdf` body (up to 5 MiB). Not multipart or JSON. A successful upload
returns `201` with no body. Only the current student author with the existing
write grant, active origin habilitation, and patient assignment can upload. The
encounter must remain open and the declaration must belong to its current plan.
A duplicate copy, superseded plan, or closed encounter returns `409`. Unsupported
media returns `415`; invalid PDF markers return `400`; oversized body returns
`413`. These checks validate the transport and PDF markers, not document safety
or contents.

`GET` on the same path downloads the copy as `signed-consent.pdf` with no caching.
The active student author or teacher of the origin context needs the existing
read grant and live access; the administrator role alone cannot read the copy.
An absent or row-inaccessible copy returns `404`. An already-uploaded copy stays
bound to its original declaration after plan edits or closure. The endpoint does
not expose patient filenames, edit or replace files, or change the declaration,
teacher verification, or authorization rules.

Migration `075_create_oral_surgery_consent_attachments.sql` stores bytes and
upload audit fields in a separate row keyed by the declaration. **Do not process
real documents until the institutional retention and removal policy is set.**
This delivery does not define that policy, deploy the endpoint, or backfill closed
cases.

## Instructor authorization

An active teacher in the draft's original subject/group verifies the signed paper and authorizes the exact clinical version reviewed.

```http
POST /oral-surgery-drafts/1/authorizations
Content-Type: application/json

{"expected_version":"1","consent_declaration_id":"1","paper_consent_verified":true}
```

- Requires the separate `oral-surgery-drafts:authorize` permission and the `teacher` role. Migration 044 initially grants it only to teachers. Administrators do not authorize on their behalf, even with the permission.
- Only the three shown fields are accepted. IDs/versions must be positive BIGINT decimal strings and `paper_consent_verified` must be literal `true`; malformed/extra fields return 400 before storage.
- The specified consent must belong to this encounter and its current uninterrupted plan revision. Missing, foreign-encounter or obsolete consent returns 409 `current signed paper consent declaration is required`. A prior declaration for the same unchanged plan is still acceptable.
- A stale clinical version returns 409 `draft version changed; reload before saving`. Unknown encounters or missing current origin-context teacher habilitation return 404 `oral surgery draft was not found`.
- Returns 201 with `id`, `draft_id`, `draft_version`, `consent_declaration_id`, `reviewed_content`, `authorized_by`, `teacher_habilitation_id` and `authorized_at`. This immutable snapshot and its server-owned attribution preserve exactly what was authorized.
- This action also records that the instructor verified the paper consent. It does not edit the clinical content, advance the draft version, or act as the patient's signature.
- `GET /oral-surgery-drafts/:id/authorizations` uses the existing draft read permission/visibility. Returns `draft_version`, `current_authorization_id` (or null), and `authorizations` oldest first.
- Every successful PATCH, even saving identical content, advances the draft version and requires a new authorization. Old authorizations and their reviewed snapshots remain in history; there is no update/delete route.
- A changed treatment plan additionally requires a fresh student declaration. Unrelated edits need only renewed instructor authorization.
- Reads require current access, but later habilitation revocation does not erase historical authorizations or retroactively change the recorded clinical version. The current ID means version applicability, not a guarantee of clinical completeness or consent-law compliance.
- Migration 043 adds authorization history; migration 044 adds its enforced permission. The locks serialize instructor authorization with clinical edits and teacher revocation.

## Operative report and teacher closure

Each encounter may have one student-authored operative report, independent of preoperative content. Incomplete reports are valid; the teacher decides whether the report is ready to close. No clinical completeness rule or grading is applied by the API.

Accepted `content` keys (all optional):

| Key | Shape / fields |
| --- | --- |
| `narrative` | Text or `null` |
| `asepsis` | Object with optional `extraoral`, `intraoral` text fields |
| `anesthesia` | Object with optional `technique`, `drug`, `dose` text fields |
| `extraction` | Object with optional `teeth`, `technique`, `suture` text fields |
| `prescription` | Object with optional `medications`, `commercial_name`, `route`, `dose`, `frequency`, `duration` text fields |
| `postoperative_instructions` | Text or `null` |
| `operative_incident` | Text or `null` |

Every listed leaf accepts a string or `null`; strings may contain at most 4000 Unicode characters and must not contain NUL (`\u0000`). Section objects may be empty or partial. Unknown keys, non-object sections, and other value types return 400. Omitted fields remain omitted; the server does not fill or score them.

### Save and read

```http
POST /oral-surgery-drafts/1/operative-report
Content-Type: application/json

{"expected_draft_version":"1","content":{"asepsis":{"extraoral":"Recorded"}}}
```

```http
PATCH /oral-surgery-drafts/1/operative-report
Content-Type: application/json

{"expected_version":"1","expected_draft_version":"1","content":{"narrative":null}}
```

- Both writes require `oral-surgery-drafts:write` and the original student author with the current origin-subject habilitation and active patient assignment. Create returns 201; update returns 200. Each request replaces the complete report content supplied.
- A current instructor authorization for the exact current draft version is required on every create/save; the server stores that authorization ID. The response includes `draft_id`, `draft_version`, `authorization_id`, `content`, report `version`, `status`, `created_by`, `created_at`, and `updated_at`.
- `expected_draft_version` is required on both writes. Update also requires `expected_version`. Stale clinical versions return 409 `draft version changed; reload before saving`; stale/missing/closed report versions return 409 `operative report changed or is closed; reload before saving`. A second create returns 409 `operative report already exists; reload before saving`.
- Missing current authorization returns 409 `current instructor authorization is required`. An inactive/unknown author context is hidden as 404 `oral surgery draft was not found`.
- `GET /oral-surgery-drafts/:id/operative-report` requires `oral-surgery-drafts:read` and follows original draft visibility: author with active assignment/context, active origin teacher, and administrator consultation. Unknown/inaccessible reports return 404 `oral surgery operative report was not found`.

### Teacher closure

```http
POST /oral-surgery-drafts/1/operative-report/close
Content-Type: application/json

{"expected_version":"2","expected_draft_version":"1"}
```

- Requires `oral-surgery-drafts:close` and the `teacher` role, plus an active teacher habilitation in the encounter's original subject/group. Migration 050 grants this permission only to teachers.
- Both exact versions are required. Closure returns 200 and increments the report version; server-owned `closed_by`, `closed_at`, and `teacher_habilitation_id` are returned. The teacher, not an automated completeness check, confirms readiness.
- Stale draft versions return 409 `draft version changed; reload before saving`; stale/closed report versions return 409 `operative report changed or is closed; reload before saving`.
- If the report was not resaved against the current draft version, or its stored authorization does not belong to that exact encounter/version, closure returns 409 `operative report does not match current clinical version; save it before closing`. A later authorization for the same unchanged draft version does not invalidate the report's already-bound valid authorization.
- Missing reports and teachers without active original-context habilitation return 404 `oral surgery operative report was not found`. Wrong roles return 403 `teacher instructor role required`.
- Closure is irreversible through this API. Closed report content and preoperative clinical content cannot be edited, including by direct SQL updates; consent and authorization histories remain. No delete or reopen endpoint is provided.
- After closure, `PATCH /oral-surgery-drafts/:id`, `POST /oral-surgery-drafts/:id/consent` and `POST /oral-surgery-drafts/:id/authorizations` return 409 `closed oral surgery encounter is immutable` without writing; they still check access and the expected draft version first. Report writes return 409 as described above.
- Migration 049 stores one report per encounter and enforces closed-content immutability.

## Practical evaluation

After the operative report is closed, a teacher grades the encounter with the paper form's fixed rubric. The grade is stored separately from the clinical record: grading and corrections never change the draft, the operative report or the authorizations. Each encounter has append-only revisions: revision `1` is the initial grade and later revisions are corrections that carry a reason. The current grade is the highest revision.

Fixed rubric (12 scored keys, total 20). Bioseguridad is three 1-point sub-items; every key is required and must be an integer from 0 to its maximum.

| Key | Form item | Max |
| --- | --- | --- |
| `hand_washing` | Bioseguridad: hand washing | 1 |
| `barrier_elements` | Bioseguridad: barrier elements | 1 |
| `waste_disposal` | Bioseguridad: disposal of elements | 1 |
| `clinical_table_setup` | Clinical table set up properly and complete instruments | 2 |
| `asepsis` | Applies asepsis | 1 |
| `anamnesis_questionnaire` | Answers the instructor's questionnaire and performs anamnesis properly | 3 |
| `anesthetic_technique` | Knows and performs the anesthetic technique properly | 2 |
| `sindesmotomy_elevators` | Sindesmotomy and correct use of elevators | 2 |
| `surgical_procedure` | Sequential procedure; performs the extraction without instructor intervention | 3 |
| `curettage_suture` | Performs curettage and suture correctly | 2 |
| `record_and_equipment` | Records the procedure; leaves equipment and instruments in order | 1 |
| `relationship` | Appropriate relationship with teacher, patient and staff | 1 |

The server computes `total` as the sum of the items and `outcome` as `approved` when the total is 15 or more, otherwise `annulled`. Annulment only records the outcome; the clinical record is unchanged and the student repeats the practical in another encounter.

### Bodies

```http
POST /oral-surgery-drafts/1/practical-evaluation
Content-Type: application/json

{"items":{"hand_washing":1,"barrier_elements":1,"waste_disposal":1,"clinical_table_setup":2,"asepsis":1,"anamnesis_questionnaire":3,"anesthetic_technique":2,"sindesmotomy_elevators":2,"surgical_procedure":3,"curettage_suture":2,"record_and_equipment":1,"relationship":1}}
```

```http
POST /oral-surgery-drafts/1/practical-evaluation/corrections
Content-Type: application/json

{"expected_revision":"1","reason":"Loaded wrong item","items":{...all 12 keys...}}
```

- Initial grading returns 201 with one revision. A correction returns 201 with the next revision; it needs the complete corrected `items`, the current `expected_revision`, and a non-empty `reason` of at most 4000 Unicode characters without NUL.
- Both writes need the `oral-surgery-drafts:grade` permission (migration 052, granted only to the `teacher` role) and an active teacher habilitation in the encounter's original subject and group, the same rule as closure. Admins and students cannot grade.
- Responses include `revision`, `items`, `total`, `outcome`, `reason`, `graded_by`, `teacher_habilitation_id` and `graded_at`.
- `GET /oral-surgery-drafts/:id/practical-evaluation` requires `oral-surgery-drafts:read` and the existing draft visibility. The student author receives only `current`, with `items`, `total`, `outcome` and `graded_at`. Teachers and administrators receive `current` with all revision fields plus `history`, the full list of revisions with reasons, `graded_by`, `teacher_habilitation_id` and `graded_at`.

### Errors

- Locks are taken in one transaction: teacher habilitation, then draft, then closed operative report, then latest revision. Concurrent grades and corrections serialize on the draft.
- Unknown, inaccessible or non-habilitated encounters return 404 `oral surgery draft was not found`, and nothing is written.
- Grading before closure, including with no operative report, returns 409 `operative report must be closed before practical evaluation`.
- A second initial grade returns 409 `practical evaluation already exists; reload before grading`. A correction whose `expected_revision` is not the current revision returns 409 `practical evaluation changed; reload before correcting`.
- Non-teacher roles return 403 `teacher instructor role required`. Callers without the grade permission return 403 `Permission 'oral-surgery-drafts:grade' required`.
- Invalid items return 400 `missing practical item: <key>`, `unknown practical item: <key>`, or `<key> must be an integer from 0 to <max>`. Unknown body fields return 400 `allowed fields: items` (grade) or `allowed fields: expected_revision, reason, items` (correction). An invalid reason returns 400 `reason must be non-empty text of at most 4000 characters without NUL`.
- `GET` with no grade yet returns 404 `oral surgery practical evaluation was not found`.
- Revisions are append-only at the database level: migration 051 rejects any `UPDATE` on evaluation rows and checks item bounds, the total, the outcome, and that revision 1 has no reason while later revisions have one. Migration 053 rejects any `DELETE` on evaluation rows, consent declarations and instructor authorizations (`clinical history rows cannot be deleted from <table>`). No endpoint updates or deletes evaluation rows.
- Migration 051 creates the table; migration 052 seeds the grade permission.

## Scope

Medical evaluation, clinical examination, treatment-plan drafts, signed-paper consent declarations, version-bound instructor authorization, operative reports, teacher closure and the practical evaluation (with audited corrections) are included in the backend API. The optional PDF attachment is for synthetic validation only. Patient electronic signatures, shared critical-antecedent aggregation and frontend are not included.

## Verification

Use database-free tests directly, never `pnpm test` (its pretest runs configured-database migrations):

```sh
node --import tsx --test --test-concurrency=1 tests/unit/oral-surgery-practical-evaluation.test.js tests/unit/oral-surgery-operative-report.test.js tests/unit/oral-surgery-authorization.test.js tests/unit/oral-surgery-consent.test.js tests/unit/oral-surgery-drafts.test.js tests/unit/clean-db.test.js
pnpm exec tsc --noEmit
```

`tests/integration/oral-surgery-drafts.test.js` exercises the public API against PostgreSQL, including concurrent edits and access restoration. It runs only through the disposable-database runner (`node tests/helpers/run-isolated-integration.mjs --disposable` with `DISPOSABLE_INTEGRATION_TARGET=true`) and is skipped otherwise.

Synthetic SQL and migration-structure checks are not proof of live PostgreSQL constraints or concurrency. Real database verification requires a separately authorized disposable target.
