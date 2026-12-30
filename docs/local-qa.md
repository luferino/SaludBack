# Disposable local QA (Windows)

From SaludBack with its Node dependencies installed, run:

```sh
node scripts/local-qa.mjs --help
node scripts/local-qa.mjs --disposable --smoke
node scripts/local-qa.mjs --disposable
node scripts/local-qa.mjs --disposable --smoke --fixtures endodontics
node scripts/local-qa.mjs --disposable --fixtures endodontics
node scripts/local-qa.mjs --disposable --smoke --fixtures oral-surgery-prereqs
node scripts/local-qa.mjs --disposable --fixtures oral-surgery-prereqs
```

This command is separate from the regular development and integration commands. It requires PostgreSQL 18 at `C:/Program Files/PostgreSQL/18/bin` and the Windows `whoami.exe` and `icacls.exe` under `C:/Windows/System32`. Use a clean shell without injected PostgreSQL, database URL, JWT, admin, or Node loader settings. The command does not read project environment files, accept a database URL, or connect to an existing PostgreSQL instance.

`--smoke` starts a new loopback-only PostgreSQL cluster and SaludBack API, applies all repository migrations, seeds two fictitious Hygiene II drafts in distinct subject/group pairs, then checks the unfiltered list, subject, group, matching pair, and empty crossed pair. It does not create a browser handoff file or wait for a tester. Treat the smoke run as successful only if it exits zero **and** prints `QA_STOPPED_AND_REMOVED`.

Without `--smoke`, wait for `QA_READY`. Use the displayed API URL with the frontend bound to `http://127.0.0.1:4610`. Open the displayed `QA_LOCAL_LOGIN_FILE` locally for manual login only; do not copy its contents into logs, screenshots, or chat. The window closes after 24 minutes. To end it sooner, create the empty file at the printed `QA_FINISH_MARKER` path or press Ctrl+C once and let the runner shut down. Do not forcibly terminate the process during cleanup.

For default Hygiene II, the restricted login file keeps the admin login first and adds only the student who owns the first draft. Sign in locally as that student, then open the relative `QA_HYGIENE_ROUTE` on the frontend. For browser coordination, share only the loopback API URL and this synthetic route, never the file, its path, or credentials. Smoke prints no route. Cleanup removes the login file.

If startup or a check fails, the command exits nonzero. If it cannot verify the cluster stopped, it reports `QA_STOP_UNVERIFIED` and leaves the restricted directory in place for operator inspection. Do not delete it or stop any other PostgreSQL service by guesswork. A hard process kill may prevent cleanup; inspect the exact temporary cluster identity before any manual intervention. No real data should be added to this environment.

## Running the API against a local QA environment file

`npm run qa` starts the SaludBack API with `tsx --env-file=.env.qa src/index.ts --qa-loopback`; this QA-only argument binds the API to IPv4 loopback (`127.0.0.1`). The ordinary `npm run dev` startup remains unchanged and does not opt into this bind. This command is unrelated to `scripts/local-qa.mjs`: it reads a local, untracked `.env.qa` that you prepare yourself and points the API at whatever database that file names. Never commit `.env.qa`, and never point it at a database holding real data.

## Oral Surgery prerequisites (`--fixtures oral-surgery-prereqs`)

Run the disposable preset; it never targets a development database:

```sh
node scripts/local-qa.mjs --disposable --smoke --fixtures oral-surgery-prereqs
node scripts/local-qa.mjs --disposable --fixtures oral-surgery-prereqs
```

- Smoke logs in as the bootstrapped admin, creates a generated Reception account with an Odontology grant, a teacher and student, an Odontology subject/group association, Oral Surgery enablement, and teacher/student habilitations. It logs in as all three generated roles, checks required token permissions and reads the grants, habilitations, and role-visible subject/group context back through public API routes. The teacher must have `oral-surgery-drafts:authorize`, `oral-surgery-drafts:close`, and `oral-surgery-drafts:grade` for walkthrough C2–C4; the preset only verifies existing seeded grants and never adds them. No patient, availability, assignment, clinical draft, consent, or upload is created.
- Treat smoke as successful only when it exits 0 and prints both `QA_SMOKE_OK fixtures=oral-surgery-prereqs` and `QA_STOPPED_AND_REMOVED`; it creates no login file or browser handoff.
- For the interactive command, wait for `QA_READY`, then open `QA_LOCAL_LOGIN_FILE` locally. It contains the bootstrapped synthetic admin and generated Reception, teacher, and student credentials; it is written after verified readback inside the restricted disposable directory and removed during cleanup. Keep the file operator-only: give each participant only their corresponding Reception, teacher, or student credentials; never distribute the full file or the admin credentials. Stdout contains only synthetic ids/context. Do not copy credentials into logs, screenshots, or chat.
- Use the displayed API with the frontend at `http://127.0.0.1:4610`. Finish with the printed empty `QA_FINISH_MARKER` file or Ctrl+C once; wait for `QA_STOPPED_AND_REMOVED`. If cleanup prints `QA_STOP_UNVERIFIED`, leave the restricted directory for operator inspection; do not delete it or stop another PostgreSQL service by guesswork.
- The preset adds only prerequisites to the fresh cluster; the tester creates the fictitious patient, availability, assignment, consent, and clinical work during the walkthrough. It has no persistent loader and does not alter the existing Hygiene or Endodontics defaults.

## Endodontics fixtures (`--fixtures endodontics`)

`--fixtures endodontics` is opt-in and additive. The default (no option) seeds the two Hygiene II drafts; the Endodontics mode seeds only the set below in the same fresh cluster and API. It works with and without `--smoke`. Only the ids and page paths are printed; credentials never reach stdout or logs.

Seeded through the public API, except the docente account (no public route creates a role other than `estudiante` and `teacher`, so it is inserted with SQL and the API's bcrypt hash):

- One Endodontics subject and academic group, enabled with `POST /endodontics-subjects`. Both `GET /endodontics-subjects/mine` for the STUDENT and the TEACHER return this pair.
- STUDENT (role `estudiante`), with an active student habilitation and a patient assignment in the pair.
- TEACHER (role `teacher`), with an active teacher habilitation in the same pair.
- docente (role `docente`), with no grants: it must get 403 on reads and approval.
- Drafts A–G, all authored by STUDENT:

| Draft | State |
| --- | --- |
| A | no treatment report |
| B | draft report, 0 visits |
| C | draft report, 2 visits; one approved by TEACHER, one pending |
| D | closed report, 1 pending visit, no discharge |
| E | closed report, discharge with `return_date` null |
| F | closed report, discharge with `return_date` equal to `discharge_date` |
| G | closed report, discharge with `return_date` 14 days after `discharge_date` |

Before seeding, the command checks the permission claims in the issued tokens. STUDENT needs `endodontics-drafts:read` and `endodontics-drafts:write`. TEACHER needs `endodontics-drafts:read`, `endodontics-treatment-reports:close`, `patient-assignments:read` and `kinesiology-evaluations:read`. A missing grant stops the run with `QA_MISSING_GRANTS` (permission names only) and `QA_FAILED ... kind=SEED_GRANT_MISSING`. The command never adds grants.

### What the smoke proves

`--smoke --fixtures endodontics` re-reads the seeded state through the public API as STUDENT and TEACHER, and checks the docente account:

- A: report `GET` returns 404.
- B: attendance `items` is `[]`.
- C: 2 visits, exactly one with a non-null `teacher_approval`, which names the seeded teacher habilitation.
- D: report status `closed`, one visit with `teacher_approval` null, discharge `GET` 404.
- E, F, G: `days_until_return` is `null`, `0` and `14`.
- Each role sees the pair in `/endodontics-subjects/mine`.
- docente gets 403 on the draft read and on approving D's pending visit (no change is made).

Success prints `QA_SMOKE_OK fixtures=endodontics drafts=7 endodontics_checks=<n>` followed by `QA_STOPPED_AND_REMOVED`, with exit 0. The same readback also runs before the browser window opens, so a window never starts on an unverified fixture set.

### Browser handoff

Without `--smoke`, the command prints `QA_READY api=<url> fixtures=endodontics drafts=7 expires_minutes=24`, then `QA_LOCAL_LOGIN_FILE` and `QA_FINISH_MARKER`, then one line per draft and the page templates:

- `QA_ENDODONTICS assignment id=<id>`
- `QA_ENDODONTICS pages student=/endodontics-drafts/{draft_id}?assignment_id={assignment_id} teacher=/teacher-clinical/endodontics/{draft_id}`
- `QA_ENDODONTICS draft <A-G> id=<id> state=<state> student_page=... teacher_page=...`

The login file is written only after the readback passes. It holds `Role`, `Username` and `Password` for the student (`estudiante`), the teacher (`teacher`) and the docente (`docente`). The admin account used for setup is not handed over. Passwords are generated per run. The file is created with mode 0600 inside the restricted directory, and it is removed during cleanup as well. Open it locally for manual login only.

Assumptions: E–G carry no visits; the discharge date is the fixed synthetic date `2026-03-10`; the return interval is 14 days.
