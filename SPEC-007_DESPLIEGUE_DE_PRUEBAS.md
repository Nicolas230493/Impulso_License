# SPEC-007 — Preparación del despliegue de pruebas

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 19/12/2026 | **Prioridad:** P1 operativa  
**Dependencias:** SPEC-001/001B y SPEC-002..006 aceptadas técnicamente.  
**Hallazgo:** H-014, operatividad y regresión global.  
**Objetivo:** entorno externo de pruebas reproducible con datos sintéticos, no producción.

## 1. Autorización y alcance

Esta especificación puede ejecutarse para preparar código, configuraciones, runbooks y pruebas locales. **No autoriza por sí sola crear recursos cloud, contratar servicios, conectar cuentas, publicar, cargar datos reales, modificar una base existente, hacer push ni desplegar.** Tras la preparación local, presentar la arquitectura y pedir autorización expresa para el paso cloud. Si se aprueba posteriormente, usar únicamente recursos aislados de pruebas y servicios/planes confirmados.

R0: verificar informes anteriores, riesgos P0/P1 sin resolver, versiones reales, build, scripts, Docker/CI, auth/cookies, acceso Prisma, almacenamiento, seis tareas Cron observadas (confirmar inventario), generación de PDF/XLSX, importaciones, workers y healthcheck. Node 22/PostgreSQL 16 como referencia. DB-008 siempre vigente. No alterar migraciones históricas; nuevas solo si justificadas e incluidas en pruebas de upgrade.

## 2. INF-001 — Selección fundamentada de arquitectura

Preferencia inicial del propietario: Vercel + Neon; alternativa Netlify + Supabase. Auditoría observó NestJS arrancado con app.listen, archivos locales, @Cron y documentos en memoria. Evitar asumir que backend persistente, serverless o plan gratuito cubre todo automáticamente.

| Opción | Uso a evaluar | Riesgo decisivo |
|---|---|---|
| Vercel (React y API si compatible) + Neon PostgreSQL | Preferida para prueba sencilla si el backend se adapta | Funciones efímeras, límites, tareas programadas, almacenamiento |
| Netlify (React y Functions si compatible) + Supabase PostgreSQL/Storage | Alternativa si facilita almacenamiento privado | Adaptación NestJS, pooler, cookies entre orígenes, jobs |
| Vercel + backend persistente (p. ej. Render) + Neon + storage privado | Recomendada provisionalmente si app requiere procesos largos | Suspensión/inactividad, costo, persistencia y cron no garantizados |

Codex debe verificar documentación oficial vigente de cada proveedor/plan antes de recomendar el alojamiento final: compatibilidad runtime, versiones PostgreSQL y pooling, conexiones, límites de ejecución/memoria/payload, regiones, discos, storage, límites de cron, red, cuotas, precios y posibles cargos. Si no hay acceso web documentar «no verificado» y no prometer gratuidad; no contratar. Presentar costo mensual estimado solo con evidencia y supuestos, incluidos servicios adicionales, topes, posibles cobros y alternativas. La recomendación se basa en capacidades reales, no en marca.

No sustituir Prisma por SDK ni autenticación NestJS por Supabase Auth sin aprobación. Mantener monolito modular; extraer worker/adaptador solo por necesidad comprobada. Preferir origen único o proxy same-origin para cookies/API si viable y seguro. No desplegar dos arquitecturas en paralelo por defecto.

## 3. INF-002 — Preparación de backend/frontend y configuración

- Frontend React/Vite: build reproducible, rutas SPA, URL API parametrizada y políticas de CSP/caché; no poner secretos en VITE_* o bundle. Verificar navegación profunda y error de API.
- NestJS: separar construcción app y arranque escucha si necesita adaptador serverless, reutilizar configuración/guards/pipes/prefix, manejar señales y readiness en persistente. No duplicar controladores ni desactivar protecciones. Mantener backend local existente funcionando.
- Variables tipadas y validadas al inicio: ambiente, DATABASE_URL (y conexión directa de migración si versión/proveedor lo exige), origen permitido, claves JWT/sesión/2FA según implementación, storage, jobs, límites, timezone, observabilidad. .env.example sin secretos; secretos por gestor del entorno, nunca frontend ni historial Git. Fail-closed si faltan valores o se detecta entorno/BD no permitidos.
- Health liveness sin información sensible; readiness verifica DB y dependencias esenciales con timeout; diferenciar degraded y tareas atrasadas, no retornar configuración interna. CI espera estado real.
- HTTPS, cookies Secure, HttpOnly, SameSite y CSRF/CORS explícitos según flujo elegido. Si cross-origin, probar cookies y preflight en navegador; no usar * ni deshabilitar CSRF. Rate limiter compartido si se requieren varias instancias; verificar headers de proxy y no confiar en IP aportada por cliente.
- Dockerfile/config revisados, usuario no root cuando corresponda, versiones fijadas y build de artefactos sin secretos. Scripts de inicio y shutdown reproducibles. No configurar CI para auto-deploy sin permiso.

## 4. INF-003 — PostgreSQL de pruebas y Prisma

Diseñar separación absoluta de dev/test/staging/producción, usuario runtime con mínimo privilegio y credenciales de migración separadas. Validar pooling y reutilización de PrismaClient según runtime; presupuestar conexiones totales (instancias x pool más migración/operación). No crear pools por petición ni exponer URI.

- Probar PostgreSQL 16 local; verificar versión y extensiones en proveedor seleccionado antes de aplicar. Si no admite restricciones/extensiones necesarias (por ejemplo btree_gist si existe), resolver compatibilidad y revalidar garantías antes de migrar, no desactivarlas por conveniencia.
- En despliegue aprobado, aplicar migraciones con proceso controlado y destino comprobado, no al arrancar cada instancia. Usar comando Prisma apropiado a versión real y conexión soportada; no db push, migrate reset, seed sobre BD desconocida ni migraciones concurrentes.
- Generar dataset sintético reproducible y seed idempotente reservado a pruebas: múltiples roles, materias/designaciones, licencias y tramos, calendario extendido, cierres, incidencias, reportes y adjuntos ficticios rotulados. Cuentas de prueba con claves generadas y canal privado; sin credenciales predeterminadas públicas. No cargar expedientes Drive ni datos 2025.
- Separar scripts de limpieza con confirmación/guard de destino DB-008. Backup/restaurar fixture y medir. Neon branch u otra separación se considera solo si garantiza aislamiento y **no** se crea a partir de producción con datos reales.
- Preflight de red, TLS, pooling, migraciones y latencia; validar fallos transitorios, retry acotado y conexiones agotadas.

## 5. INF-004 — Archivos persistentes y documentación

Sustituir dependencia de filesystem efímero por interfaz de almacenamiento existente o adaptador (local en desarrollo, privado remoto en staging aprobado). Opciones: almacenamiento privado compatible S3 o Supabase Storage, según arquitectura y verificación. No crear bucket público ni exponer service role al frontend.

- Metadata en PostgreSQL (clave interna, institución, versión, hash, tamaño, MIME y estado), bytes en almacenamiento privado; comprobación de permisos antes de cargar/descargar. Usar enlaces firmados breves si corresponde; controlar filtración por caché/logs y revocación según política.
- Escritura recuperable: crear estado pendiente, subir de forma idempotente, comprobar hash, confirmar listo; si falla, limpiar huérfanos de recursos propios según política sin borrar evidencia. Mantener bytes originales de documentos emitidos y snapshots. Pruebas con reinicio y otra instancia: descarga idéntica.
- Archivos temporales de generación limitados y limpieza; procesos largos pasan a trabajo recuperable si límites serverless no lo permiten. No guardar estado definitivo en RAM/disco efímero.
- Verificar retención, backup y restauración conjunta de metadata/objetos, costo y límites. No alojar documentación sensible real en staging.

## 6. INF-005 — Tareas programadas y trabajos

Inventariar tareas observadas: notificaciones diarias/mensuales/adicionales, purga sesiones, actas de inasistencia y circuitos de licencias (confirmar funciones reales). Definir frecuencia, zona horaria, ventana, máximo retraso y efectos, propietario, clave idempotente y política de retry. No asumir @Cron dentro de función efímera o servicio suspendido ejecutará puntualmente.

- Persistir ejecución/lease, última exitosa, siguiente, error y estado; bloqueo distribuido o unicidad por tarea/ventana para evitar ejecución simultánea, con recuperación cuando vence lease. La lógica de dominio debe ser idempotente también.
- Si runtime persistente permanece despierto, scheduler interno con exclusión; si duerme o es serverless, scheduler externo autorizado + endpoint privado autenticado/worker según límites. Validar origen y credencial de servicio, no endpoint cron público; rotación sin exponer token.
- Detectar jobs atrasados y notificar al operador, ofrecer catch-up controlado y no duplicar actas/notificaciones. No enviar correos ni WhatsApp reales en pruebas; fake transport o sandbox autorizado. Pruebas de reinicio, doble invocación, desconexión y fallas parciales.
- Registrar correlación sin PII, duración, reintentos, fallos y alertas. No implementar keep-alive artificial para evadir condiciones del servicio.

## 7. INF-006 — Runbook y aprobaciones

### Fase A (autorizada en local)
Entregar diagrama de arquitectura, decisión comparativa, .env.example seguro, scripts build/test/migrate con guard, configuración de hosting en archivos sin activar autodespliegue, runbook paso a paso, seed sintético y procedimiento de rollback. Simular con local/containers; probar adaptación, cookies, storage y jobs dobles. Registrar costos/limitaciones pendientes de verificar.

### Puerta de aprobación cloud
Presentar a Nico: proveedor y plan exactos, región, recursos a crear, costo y posibles cobros, dominios/orígenes, secretos requeridos (nombres, no valores), política de acceso, datos 100% ficticios, cron, storage, backup, proceso de limpieza/retiro. Solicitar aprobación **antes** de crear, publicar, contratar o conectar cuentas; no pedir secretos por chat.

### Fase B (solo tras aprobación expresa posterior)
Crear recursos staging privados/protegidos bajo cuenta autorizada; restringir acceso de prueba, configurar secretos directamente en gestor y orígenes exactos; migrar base nueva con guard, seed sintético, desplegar artefactos revisados. Health y smoke, probar navegador, almacenamiento, cron y backup; probar rollback de release compatible con estado de BD, evitar revertir SQL destructivamente. Detener ante fallo de integridad o seguridad o costo inesperado, documentar recursos creados y plan de retirada. No pasar a producción ni cargar datos personales.

## 8. Pruebas y UAT

| ID | Caso / resultado esperado |
|---|---|
| F01 | Entorno local desde checkout con Node, lockfiles y builds reproducibles. |
| F02 | Variable requerida faltante o base no autorizada: falla antes de escritura. |
| F03 | Migraciones desde cero/upgrade y seed repetido: íntegros, sin duplicación. |
| F04 | TLS/pooling y conexiones concurrentes: límites verificados (cloud si autorizado). |
| F05 | Login/2FA/sesión/CSRF/CORS desde navegador: correcto, sin relajar seguridad. |
| F06 | Reinicio/otra instancia descarga adjunto autorizado con mismo hash. |
| F07 | URL directa/objeto ajeno: rechazo; storage privado. |
| F08 | Generar IL-01/02 y export/constancia con fixture, descarga y revisión. |
| F09 | Importación sintética, conciliación y cierre/reapertura completos. |
| F10 | Cron doble invocación, retraso y reinicio: idempotencia y alerta. |
| F11 | Servicio no listo: CI falla; health redactado. |
| F12 | Rate limiting entre instancias según diseño; permisos no degradados. |
| F13 | Backup/restore de base y objetos sintéticos: hashes/IDs correctos. |
| F14 | Fallo release y recuperación: runbook ensayado, sin pérdida. |
| F15 | Límites de archivo, duración, memoria y cuotas medidos donde autorizado. |
| F16 | Sin secretos en frontend/logs y costos/recursos inventariados. |
| F17 | Pruebas de usuarios Secretaría/Dirección/Docente con datos ficticios, observaciones y firma de aceptación si participan. |

UAT propuesta: Secretaría carga y corrige asistencia y licencia de un docente multid­esignación, Dirección autoriza y cierra/reabre con motivo, docente consulta solo propios, Secretaría emite documentos de prueba y revisa versiones, se simula una importación conflictiva. Acta por escenario, resultado, observación y responsable. Documentos de pruebas rotulados como no oficiales. Sin uso institucional real.

## 9. Entregables y estado final

docs/SPEC-007_RESULTADO.md: matriz INF-001..006/H-014, decisión arquitectura y límites verificados, archivos de configuración, runbook, pruebas F01..F17 con evidencia, costos/políticas pendientes, recuperación, riesgos, acciones y recursos creados si autorizados. Repetir RF-01..16 con evidencia, todas las suites, builds y Prisma/migraciones.

Estados diferenciados: PREPARADO LOCALMENTE / BLOQUEADO / STAGING VERIFICADO CON DATOS SINTÉTICOS (solo si fase B autorizada y comprobada). No declarar despliegue si solo hay configuración; no declarar apto para producción. Cero P0/P1 pendientes y pruebas críticas ejecutadas para proponer aceptación staging. Aprobación institucional, normativa, protección de datos y producción requieren etapa posterior explícita. Detenerse al completar fase A o fase B autorizada y solicitar revisión.
