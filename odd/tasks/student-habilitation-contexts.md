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
T1 | S1–S8 | gentle-ai-worker + parent coordination | in progress | commit pending | Risk: item 2 (teacher access)

## Log
L1. El usuario pidió «okey, coordina con una sesion del back esa correccion». Solicito implementar y verificar localmente en SaludBack, en rama/worktree aislado, un catálogo de contextos para habilitar estudiantes, limitado al docente autenticado con habilitación activa, incluidos grupos sin estudiantes ni pacientes. QA en 7340ed4: /patient-assignment-options/contexts filtra por EXISTS de estudiante activo; B recién creado no aparece hasta que el docente activa al primer alumno mediante la acción directa. Administración ve B pero no puede activarlo. No ampliar permisos ni modificar el contrato de asignaciones ni la autoridad de escritura. Propuesta GET /student-habilitations/contexts con paginación y forma de respuesta de /patient-assignment-options/contexts. Confirmame por intercom primero el contrato (ruta, permisos, query, campos y errores) para integrar en SaludFrond; después enviame rama/worktree, SHA, pruebas y bloqueos. Cubrir grupo vacío, revocado, otro docente y regresión del catálogo de asignaciones con TDD. Solo datos ficticios descartables, sin npm run qa, QA persistente, cambios en main, publicación, PR ni despliegue. Aplicá tus reglas locales y pedí cualquier consentimiento necesario.
L2. Contract sent: authenticated teacher, student-habilitations:read and :write, own active pairs only. Same paging and context response as assignment options. Parent handles coordination, smoke, full checks and review.
L3. 2026-12-31: Contrato recibido. SaludFrond está integrando GET /student-habilitations/contexts para el selector docente. Por favor confirmá que el docente del preset descartable oral-surgery-prereqs cumple ambos permisos de habilitaciones sin modificar el preset. No inicies la ventana manual; coordinaremos la prueba desde SaludFrond cuando estén validadas ambas ramas.
