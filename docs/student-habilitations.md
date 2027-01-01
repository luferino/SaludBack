# Elegir dónde habilitar al primer estudiante

Usá `GET /student-habilitations/contexts` para mostrar las materias y grupos donde el docente autenticado tiene una habilitación activa. Incluye grupos sin estudiantes ni pacientes. Para asignar pacientes, seguí usando `GET /patient-assignment-options/contexts`: ese catálogo exige al menos un estudiante activo.

## Consulta

Requiere rol `teacher` y ambos permisos: `student-habilitations:write` y `student-habilitations:read`. El docente se obtiene de la sesión, no de la consulta.

`GET /student-habilitations/contexts?limit=50&offset=0` devuelve `200` con `Cache-Control: no-store`:

```json
{
  "items": [
    {
      "subject_id": "10000000-0000-4000-8000-000000000001",
      "subject_name": "Anatomía",
      "academic_group_id": "20000000-0000-4000-8000-000000000001",
      "academic_group_name": "B",
      "academic_year": 2026,
      "curriculum_semester": 1
    }
  ],
  "limit": 50,
  "offset": 0
}
```

El orden ascendente es nombre e ID de materia, luego nombre e ID de grupo. Una página sin resultados devuelve `items: []`.

| Estado | Motivo |
| --- | --- |
| `400 BAD_REQUEST` | Parámetro repetido, no entero o fuera de rango: `limit` 1–100 (por defecto 50), `offset` 0–10000 (por defecto 0). |
| `401 UNAUTHORIZED` | Falta autenticación válida o el actor no tiene un UUID verificado. |
| `403 FORBIDDEN` | Rol distinto de `teacher` o falta algún permiso. |

Para activar, enviá `subject_id` y `academic_group_id` del mismo elemento junto con `student_id` a `POST /student-habilitations`. El catálogo no concede permisos: la operación vuelve a comprobar la habilitación docente.
