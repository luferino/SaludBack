# 5. Guion de pruebas: de Recepción al seguimiento de la atención

Usá este guion para recorrer Salud cambiando de rol en cada etapa. La prueba empieza cuando llega un paciente ficticio a Recepción y termina cuando podés identificar **qué quedó registrado, quién lo revisó y dónde consultarlo**. En Odontología hay dos recorridos distintos: **Cirugía Bucal I** e **Higiene y Preventiva II**.

> Hacé la práctica en un entorno de pruebas, con cuentas autorizadas y datos ficticios. Este guion verifica el uso del sistema, no la realización de procedimientos clínicos. No uses una firma real, ni anotes contraseñas o datos de pacientes como evidencia.

## Antes de empezar

- Prepará una cuenta de Administración, una de Recepción, una docente y una estudiantil. Si una cuenta tiene varios roles, confirmá el **rol activo** antes de cada etapa.
- Administración confirma que Recepción tiene acceso a la carrera de prueba y que el docente tiene una habilitación activa en la materia y grupo. El docente habilita al estudiante en ese mismo contexto. Para Odontología, confirmá que el formulario del módulo correspondiente está habilitado. Si falta algo, seguí el [manual de Administración](01-administracion.md).
- Elegí un paciente ficticio diferente para cada recorrido. Anotá carrera, materia y grupo de cada caso para no mezclar contextos. En cada fila, marcá **OK**, **Falló** o **Bloqueado** según lo que realmente veas.
- Para preparar únicamente los prerrequisitos de Cirugía Bucal I en una base descartable, Administración puede usar `node scripts/local-qa.mjs --disposable --fixtures oral-surgery-prereqs` (o `--smoke` para comprobarlos sin handoff). El preset entrega Administración (solo para el operador), Recepción, docente, estudiante y contexto habilitado; **no** crea paciente, disponibilidad, asignación ni registros clínicos. El operador comparte con cada participante solo sus credenciales correspondientes, nunca las del administrador ni el archivo completo. Consultá [QA local descartable](../local-qa.md) para handoff y cierre.

## 1. Llegada del paciente y derivación · común a los tres casos

Repetí estos pasos antes de cada recorrido clínico.

| Paso | Quién y qué hace | Qué comprobar |
| --- | --- | --- |
| 1 | **Recepción** atiende la llegada del paciente. En **Pacientes**, elige la carrera habilitada y busca por documento antes de darlo de alta. | Si no existe, **Registrar paciente** crea la ficha. Si ya existe en el padrón y falta incorporarlo a esa carrera, **Vincular** usa la ficha existente, sin duplicarla. Si ya figura en la carrera, se usa la misma ficha. |
| 2 | **Recepción** abre **Recepción** → **Disponibilidad**, busca al paciente por documento y habilita la disponibilidad para la materia y el grupo de esta prueba. | El historial operativo muestra el período activo en el contexto correcto. Este paso no crea una asignación ni registra atención. |
| 3 | **Docente autorizado**, desde su contexto activo, abre **Académico** → **Asignaciones de pacientes** → **Crear asignación de paciente**. Selecciona al paciente disponible y al estudiante habilitado y usa **Crear asignación**. | La asignación vincula al paciente y al estudiante en la materia y grupo correctos. No equivale a una atención iniciada. |
| 4 | **Estudiante** entra con su cuenta y abre **Mis pacientes asignados**. | Encuentra al paciente en el contexto correcto y puede entrar al módulo de la materia. A partir de acá, **el estudiante inicia el registro de la atención**. |

## 2. Kinesiología · ficha inicial, revisión y evolución

| Paso | Quién y qué hace | Qué comprobar |
| --- | --- | --- |
| K1 | **Estudiante** abre la asignación, elige **Crear nuevo borrador**, completa la ficha inicial ficticia y guarda. | La ficha aparece en **Borradores de ficha inicial**. Guardarla no crea una versión enviada. |
| K2 | **Docente del contexto de origen** registra la verificación del consentimiento ficticio en papel. Después, **el estudiante** envía la ficha inicial. | La verificación queda registrada antes del envío. La ficha aparece en **Fichas enviadas**, donde el docente autorizado puede abrir la versión enviada. |
| K3 | **Docente** abre la versión enviada y elige **Solicitar correcciones**. **Estudiante** corrige y vuelve a enviar. **Docente** revisa y elige **Validar esta versión**. | El estudiante puede identificar qué se pidió corregir. La versión nueva queda validada y las versiones enviadas se distinguen en el **Historial de versiones**. No aparece una versión nueva por cada guardado. |
| K4 | **Estudiante** registra una **Evolución kinésica** vinculada a la evaluación del caso y la envía cuando esté lista. **Docente** revisa la versión enviada desde su contexto. | La evolución corresponde a la evaluación y al paciente correctos. Volvé a abrir el registro y comprobá el estado de la ficha inicial, el de la evolución y las versiones enviadas. |

**Resultado esperado:** la ficha inicial de prueba queda validada y el seguimiento queda registrado mediante una evolución vinculada. Validar una versión no da por terminada toda la atención del paciente ni cierra la asignación.

## 3. Odontología · Cirugía Bucal I

| Paso | Quién y qué hace | Qué comprobar |
| --- | --- | --- |
| C1 | **Estudiante** abre la asignación, prepara el borrador preoperatorio y registra la declaración de consentimiento de prueba firmado en papel. | El borrador y la declaración quedan asociados al caso. La declaración del estudiante todavía no es verificación ni autorización docente. |
| C2 | **Docente del contexto de origen** verifica el consentimiento y autoriza la versión preoperatoria que revisó. | Se puede identificar la versión autorizada. La autorización todavía no cierra el caso. |
| C3 | **Estudiante** registra la parte operatoria sobre la autorización vigente; luego **el docente** revisa y cierra el informe. | Volvé a abrir el informe con la cuenta docente y confirmá que quedó cerrado. Haber guardado la parte operatoria no equivale al cierre docente. |
| C4 | **Docente autorizado** registra la nota práctica del caso cerrado. **Estudiante** consulta el resultado. | El estudiante ve la nota vigente. El docente de origen puede consultar el historial de declaraciones, autorizaciones y notas que le corresponde; no esperes el historial de notas en la vista estudiantil. |

**Resultado esperado:** el informe queda cerrado por el docente. La nota, cuando se registra, se comprueba por separado; no sustituye el cierre.

## 4. Odontología · Higiene y Preventiva II

| Paso | Quién y qué hace | Qué comprobar |
| --- | --- | --- |
| H1 | **Estudiante** abre **Higiene y Preventiva II** desde la asignación, crea o abre el borrador y guarda la ficha ficticia. | Al volver a entrar, la ficha corresponde al mismo paciente y contexto. Guardarla no aprueba ningún procedimiento. |
| H2 | **Estudiante** registra la declaración de consentimiento de prueba en la ficha y luego registra un procedimiento ficticio. | El procedimiento aparece en la ficha como pendiente, separado del registro de consentimiento. |
| H3 | **Docente autorizado** abre la ficha en **Acceso clínico docente**, verifica el procedimiento pendiente y usa **Aprobar procedimiento**. | Al volver a consultar la ficha, el procedimiento probado figura aprobado. La acción no aprueba toda la ficha ni otros procedimientos, ni permite al docente editar la ficha. |
| H4 | Para simular el seguimiento, **el estudiante** vuelve a abrir la misma ficha y registra otro procedimiento de prueba. **El docente** vuelve a consultar. | El primer procedimiento conserva su aprobación y el segundo se comprueba por separado como pendiente. No hace falta abrir una ficha nueva para este paso. |

**Resultado esperado:** podés identificar qué procedimiento quedó aprobado y cuál sigue pendiente. Este recorrido verifica el resultado por procedimiento, no un cierre global de la ficha.

## 5. Cómo dar la prueba por terminada

- Desde **Recepción**, verificá la disponibilidad en su historial operativo. No busques ahí fichas clínicas ni resultados docentes.
- Desde **Estudiante** y **Docente**, volvé a abrir el caso y contrastá el resultado de cada recorrido: **versión validada y evolución** en Kinesiología, **informe cerrado y nota vigente si se registró** en Cirugía Bucal I, **estado de cada procedimiento** en Higiene y Preventiva II. Para saber qué historial corresponde a cada rol, usá la [guía de Historial](04-historial.md).
- Si una acción no aparece, anotá el paso y el estado observable. Revisá primero el rol activo, la habilitación, la asignación y la materia/grupo. No cambies permisos ni dupliques la ficha para seguir la prueba.

| Caso y paso | Rol y contexto ficticio | Resultado esperado | Qué observaste | Estado |
| --- | --- | --- | --- | --- |
| Ejemplo: C3 | Docente · Cirugía Bucal I · grupo de prueba | Informe cerrado al volver a abrirlo | Completá durante la prueba | OK / Falló / Bloqueado |

[Volver al índice](README.md)
