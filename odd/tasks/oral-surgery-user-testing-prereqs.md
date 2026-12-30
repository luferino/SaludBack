# Oral Surgery I user testing prerequisites

The disposable `--fixtures oral-surgery-prereqs` preset prepares synthetic accounts, an enabled subject and group, and the required grants and eligibility records. It provides a protected four-role handoff after verifying the setup through the API.

The walkthrough in `docs/manuales/05-guion-pruebas.md` covers readiness, role transitions and expected evidence. Participants register a fictitious patient, make the patient available, create the assignment and complete the clinical scenario. The preset performs none of these writes. The optional PDF workflow is outside this scenario.

## Offline verification

- Initial tests detected the missing preset and later missing teacher grants for C2–C4. The fixture passed 7 initial cases and then all 8 expanded cases.
- All 16 scoped checks passed without skips, covering the fixture, shared CLI and Endodontics defaults. All 9 existing parser forms retained their behavior. The diff check passed.
- API shapes, grants and handoff restrictions were checked offline. A subsequent disposable smoke check and synthetic role walkthrough verified startup, patient registration, assignment, treatment and cleanup.

## Persistent testing remains deferred

A reusable environment would require a dedicated synthetic cluster with separate provisioning and reopening. A loopback address alone cannot establish database identity. Writes would require verified ownership of the data directory, process, connection, cluster, database and authenticated role.

Reopening would check prior seed state to prevent duplicate records. The design retains data between runs without automatic retries after partial creation, reseeding, resets or deletion of clinical history.
