# Teacher contexts for student habilitations
feat/student-habilitation-contexts | ask-on-risk | forecast: 300 lines
Node tests with disposable PostgreSQL

## Specs
S1. Solicito implementar y verificar localmente en SaludBack, en rama/worktree aislado, un catálogo de contextos para habilitar estudiantes, limitado al docente autenticado con habilitación activa, incluidos grupos sin estudiantes ni pacientes.
S2. QA en 7340ed4: /patient-assignment-options/contexts filtra por EXISTS de estudiante activo; B recién creado no aparece hasta que el docente activa al primer alumno mediante la acción directa. Administración ve B pero no puede activarlo.
S3. No ampliar permisos ni modificar el contrato de asignaciones ni la autoridad de escritura.
S4. Propuesta GET /student-habilitations/contexts con paginación y forma de respuesta de /patient-assignment-options/contexts.
S5. Confirmame por intercom primero el contrato (ruta, permisos, query, campos y errores) para integrar en SaludFrond; después enviame rama/worktree, SHA, pruebas y bloqueos.
S6. Cubrir grupo vacío, revocado, otro docente y regresión del catálogo de asignaciones con TDD.
S7. Solo datos ficticios descartables, sin npm run qa, QA persistente, cambios en main, publicación, PR ni despliegue. Aplicá tus reglas locales y pedí cualquier consentimiento necesario.

S8. Por favor confirmá que el docente del preset descartable oral-surgery-prereqs cumple ambos permisos de habilitaciones sin modificar el preset. No inicies la ventana manual; coordinaremos la prueba desde SaludFrond cuando estén validadas ambas ramas.

## Tasks
T1 | S1–S8 | gentle-ai-worker + parent coordination | done | 2079e0baa69b2fd7016178fa91db199abe61cbe0 | Risk: item 2 (teacher access)

## Log
L1. El usuario pidió «okey, coordina con una sesion del back esa correccion». Solicito implementar y verificar localmente en SaludBack, en rama/worktree aislado, un catálogo de contextos para habilitar estudiantes, limitado al docente autenticado con habilitación activa, incluidos grupos sin estudiantes ni pacientes. QA en 7340ed4: /patient-assignment-options/contexts filtra por EXISTS de estudiante activo; B recién creado no aparece hasta que el docente activa al primer alumno mediante la acción directa. Administración ve B pero no puede activarlo. No ampliar permisos ni modificar el contrato de asignaciones ni la autoridad de escritura. Propuesta GET /student-habilitations/contexts con paginación y forma de respuesta de /patient-assignment-options/contexts. Confirmame por intercom primero el contrato (ruta, permisos, query, campos y errores) para integrar en SaludFrond; después enviame rama/worktree, SHA, pruebas y bloqueos. Cubrir grupo vacío, revocado, otro docente y regresión del catálogo de asignaciones con TDD. Solo datos ficticios descartables, sin npm run qa, QA persistente, cambios en main, publicación, PR ni despliegue. Aplicá tus reglas locales y pedí cualquier consentimiento necesario.
L2. Contract sent: authenticated teacher, student-habilitations:read and :write, own active pairs only. Same paging and context response as assignment options. Parent handles coordination, smoke, full checks and review.
L3. 2026-12-31: Contrato recibido. SaludFrond está integrando GET /student-habilitations/contexts para el selector docente. Por favor confirmá que el docente del preset descartable oral-surgery-prereqs cumple ambos permisos de habilitaciones sin modificar el preset. No inicies la ventana manual; coordinaremos la prueba desde SaludFrond cuando estén validadas ambas ramas.
L4. RED: missing route 404 (3 unit, 2 integration). GREEN: 9 focused units, 2 disposable integration tests; independent verification PASS and tsc --noEmit clean. Scratch dependency junction corrected before integration RED.
L5. Full unit suite 956/956 (189 s after restoring Git to clean PATH), disposable integration 201/201 (173 s test time), CLEANUP_OK and QA_STOPPED_AND_REMOVED. Smoke in clean shell confirmed both teacher grants; no manual window.
L6. 2079e0b (344 changed lines) sent to SaludFrond. High risk, high_risk, granted; review-b64cd66585d13933 approved and acknowledged. R2-001/R3-001 suggest additional first-page assertions as separate work. Rollback boundary: catalog code, tests and docs in that commit; no migration.
