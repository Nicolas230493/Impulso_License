# SPEC-006 — Seguridad, calidad, rendimiento y verificación integral

**Proyecto:** Impulso License · Impulso Digital SGO  
**Versión:** 1.0 — 19/12/2026 | **Prioridad:** P1 (P0 ante vulnerabilidad grave confirmada)  
**Dependencias:** SPEC-001/001B y SPEC-002..005 aceptadas técnicamente.  
**Hallazgos:** H-013, H-015, H-016, RF-15/16 y regresión general RF-01..16.  
**Stack de referencia:** Node 22, NestJS 11, Prisma 6, PostgreSQL 16, React 19.

## 1. Objetivo y límites

Consolidar seguridad defensiva, control de acceso por función/objeto/institución, privacidad, pruebas reales, resiliencia y rendimiento antes de preparar un entorno de prueba externo. No certificar seguridad o cumplimiento legal por pasar suites.

R0: leer informes anteriores, cambios y esquema actual, dependencias y lockfile, roles/guards/auth, servicios y endpoints (AUD-001 registró seis roles ADMIN, DOCENTE, SECRETARIA, DIRECTIVO, RRHH, SUPERVISOR; verificar actuales), configuración de archivos/cron, CI y pruebas. Inventariar superficie de ataque y activos. Comparar versiones, resultados y riesgos.

Solo pruebas autorizadas sobre sistema aislado y datos sintéticos; no atacar servicios externos, cuentas reales, enviar correos reales, usar dumps reales ni imprimir secretos. No push/despliegue. Mantener DB-008, migraciones nuevas y pruebas upgrade, no modificar históricas. Si se confirma problema grave, priorizar contención/corrección local y comunicar sin exponer datos; no bajar protección para conseguir tests verdes.

## 2. SEG-001 — Autenticación y sesión

Verificar autenticación bcrypt u otro mecanismo vigente, política de hashing y actualización segura, errores indistinguibles de login, rate limiting por identidad/red con controles de proxy confiables, sesiones, expiración y revocación. Revisar JWT algoritmo/claims/audience/issuer según arquitectura, rotación de refresh tokens y detección de reutilización (según diseño existente). Cambio de contraseña, logout global, bloqueo/desactivación y cambios de rol deben invalidar acceso obsoleto según TTL/política documentada. No persistir access token en almacenamiento inseguro.

- Revisar 2FA TOTP: enrolamiento con confirmación, recuperación segura, no registrar semilla/códigos; protección frente a replay y fuerza bruta; recuperación administrativa auditada y roles privilegiados según política.
- Cookies: HttpOnly, Secure fuera de local, SameSite conforme a despliegue, alcance/path mínimo y expiración. CSRF para operaciones basadas en cookies; CORS específico con credenciales, nunca wildcard. TLS, headers y límites del cuerpo. No relajar cookies/CSRF para resolver pruebas cloud.
- Reset/invitaciones con token de alta entropía, expiración, uso único y almacenamiento protegido cuando aplique. Evitar enumeración masiva. No exponer contraseña ni hash en DTO, logs o errores.
- Auditar rutas públicas y pruebas negativas. Validar permisos tras cambios de sesión; probar refresh concurrente y revocación.

## 3. SEG-002 — Autorización y aislamiento

Matriz completa de permiso por endpoint, método, recurso, ámbito y acción, incluyendo descargas, exportaciones, importación, cierre/reapertura, auditoría y tareas internas. Deny-by-default. Guard de rol no reemplaza control de objeto: validar institutionId/sede y propietario desde sesión/servidor, no confiar en DTO. Verificar consultas Prisma y joins, filtros por búsqueda/IDs, agregaciones y storage.

| Acción | Política propuesta, confirmar con instituto |
|---|---|
| Usuarios/roles | Administración autorizada, sin privilegio clínico automático |
| Legajos y designaciones | Secretaría/RRHH autorizados; docente solo propios; dirección según función |
| Licencias | Docente propia, operador delegado identificado; autorización por circuito |
| Asistencia y cierre | Registro, cierre y reapertura con permisos separados |
| Certificados médicos | Permiso específico y necesidad funcional; no acceso por simple ADMIN |
| Documentos e importaciones | Permisos separados emitir, descargar, aplicar, compensar |
| Auditoría | Lectura acotada, sin edición/borrado ordinario |

No ampliar privilegios sin decisión; no introducir multi-tenancy ficticia si actual es mono-institución, pero probar controles reales de ámbito. Validar FK e integridad interinstitucional en base según esquema. Todos los endpoints que reciben IDs deben tener prueba de acceso a objeto ajeno y de ámbito incorrecto. No filtrar existencia por errores inconsistentes ni acceder por URL directa. Probar escalamiento por registro, modificación de rol, mass assignment y autorización sobre recursos anidados.

## 4. SEG-003 — Datos sensibles, adjuntos y auditoría

Minimizar DNI, certificados, causas y detalles médicos en APIs, reportes, analytics, notificaciones y logs. Identificar categorías, finalidad, accesos y retención pendientes de validación institucional/jurídica; no afirmar cumplimiento de Ley 25.326 ni fijar plazos no acreditados. La información de salud requiere especial cuidado. Separar cifrado de transporte y almacenamiento, gestión de llaves, acceso por servicio, backups y recuperación. No añadir criptografía casera.

- Adjuntos: validar tipo/estructura, tamaño y nombre; rutas internas aleatorias sin traversal; análisis seguro si hay infraestructura autorizada; quarantine/estado cuando se requiera; download autenticado y autorización objeto, enlaces de corta duración si se usan; no buckets públicos. Separar metadata de bytes, controlar integridad y huérfanos; SPEC-007 prepara adaptador persistente.
- Auditoría inmutable según modelo: actor, rol/ámbito, acción, objetivo, instante UTC, motivo, correlación, versión antes/después minimizada. Revisar trigger y permisos de BD; cuenta runtime no debe modificar auditoría por vías ordinarias. Auditoría de accesos a documentos confidenciales sin volcar contenido. Eventos sensibles deben sobrevivir a rectificaciones; decidir retención/depuración con autoridad. Nunca guardar tokens, passwords, certificados completos o diagnóstico en log.
- Validar DTO y límites de query/payload, consultas Prisma raw parametrizadas, inyección de fórmulas, XSS, SSRF solo si hay integraciones, path traversal, deserialización y errores sin stack sensible. Frontend no confía en texto HTML de observaciones. Revisión de uploads y exportaciones de SPEC-004/005.
- Verificar accidental .env de SPEC-001 según DB-008, revisar exposición en CI/artefactos. Si se confirma, plan de rotación por responsable; no rotar/consultar credenciales externas sin permiso.

## 5. CAL-001 — Línea base, CI y calidad

Unificar Node 22 (H-015), npm lockfile y versiones comprobadas; reproducibilidad desde checkout y dependencias fijadas. Revisar auditoría de dependencias con fuente actualizada autorizada; si red no disponible, marcar bloqueada. No npm audit fix --force ni actualizar mayor sin evaluar compatibilidad. Registrar severidad, dependencia directa/transitiva, alcance y remediación.

CI (H-016): readiness real de PostgreSQL y API con timeout acotado; fallo debe fallar job, no || true. Usar health liveness/readiness separados, sin secretos. Entornos efímeros por job, base y puerto aislados; guards DB-008 y ninguna credencial real. Compilar frontend/backend, lint, TypeScript, prisma validate/generate, migraciones desde cero y upgrade, unitarias, integración, E2E Smoke/Secretaría/Ley 647/Seguridad. Verificar cobertura temática y numérica real; umbrales propuestos se fijan tras baseline, no ocultar tests omitidos. No marcar verdes suites no ejecutadas. Añadir pruebas por defectos corregidos, fixtures aislados y manejo razonable de rate limit sin desactivarlo.

Verificar accesibilidad y UI: tabulación, formularios etiquetados, foco, contraste, errores, estados vacíos/carga, responsive, sesiones vencidas, red interrumpida y operaciones idempotentes. Validar endpoints críticos desde API y navegador de prueba.

## 6. CAL-002 — Rendimiento y resiliencia (H-013)

Perfil sintético parametrizable inicial de referencia (no datos reales ni SLA pactado): 200 agentes, 700 designaciones, 2 ciclos, 150.000 obligaciones/asistencias, 3.000 licencias, 12 cierres, importación de 5.000 filas. Agregar perfil pequeño y crecimiento 5x según recursos. Documentar entorno, hardware, concurrencia y semilla. No usar producción ni pruebas de carga sobre proveedores externos sin autorización.

Medir p50/p95, errores, throughput, consultas, CPU/memoria y tamaño de exports para listado histórico, carga asistencia, aprobación simultánea, preview IL, emisión y staging. Propuesta inicial a revisar: p95 API lectura <= 800 ms y escritura simple <= 1.5 s con 10 clientes concurrentes / tasa de carga declarada; informe mensual <= 15 s en perfil inicial o procesamiento asíncrono con progreso; errores inesperados 0 bajo carga controlada. No declarar SLA garantizado; si recursos impiden medir, reportar.

- Paginación estable y límites; evitar consultas N+1, ordenar por claves estables, seleccionar mínimo necesario. Índices sobre claves temporales e institucionales según EXPLAIN ANALYZE en fixture; evitar índices ciegos y medir costo de escritura.
- Exportes/importaciones acotados, streaming o jobs cuando corresponda, concurrencia limitada, cancelación y timeout. Evitar agotar memoria; no mantener transacciones abiertas durante renders o llamadas externas.
- Definir retries y backoff acotados, idempotencia en side effects, recuperación de trabajos y errores observables. Correlación, métricas de salud, latencia, fallos y trabajos atrasados sin alta cardinalidad ni PII. Revisar cron para que no duplique efectos en instancias concurrentes; SPEC-007 define hosting.

## 7. CAL-003 — Backup y restauración

Definir procedimiento reproducible para backup cifrado/protegido de PostgreSQL y documentos, versión del esquema, metadata y hashes; secret storage separado. Establecer RPO/RTO propuestos y validar institucionalmente antes de producción. Ensayar en base/almacenamiento desechables: restaurar, comprobar FK, conteos, auditoría, licencias, cierres, documentos y hash, ejecutar smoke. Medir tiempos y pérdida tolerada simulada; reportar si falta espacio/herramienta. No tocar base real ni guardar dump con datos privados. Plan forward-fix y rollback por release, con compatibilidad y recuperación.

## 8. Matriz de verificación

| ID | Prueba / resultado |
|---|---|
| S01 | Login inválido, fuerza bruta y enumeración: controles efectivos. |
| S02 | Refresh concurrente/reutilizado, logout, cambio contraseña: revocación coherente. |
| S03 | 2FA enrolamiento, recuperación, repetición: protección y auditoría. |
| S04 | CSRF/CORS/cookies en entorno representativo: sin bypass. |
| S05 | Usuario normal modifica rol/id institución: rechazo. |
| S06 | Docente consulta otro legajo/licencia y adjunto: rechazo. |
| S07 | Roles administrativos y clínicos separados; permisos cierre/reapertura. |
| S08 | Acceso objeto/sede/institución ajena en cada módulo: rechazo. |
| S09 | SQL raw, DTO, filtros, XSS/export fórmula: entradas maliciosas controladas. |
| S10 | Archivo enorme, traversal, MIME falso e intento download directo: rechazo. |
| S11 | Auditoría protegida de modificación y datos sensibles redactados. |
| S12 | Secretos sintéticos excluidos de logs, build y artefactos. |
| Q01 | Node/versiones, instalación reproducible y CI falla si readiness falla. |
| Q02 | Unitarias/E2E completas; no skip inesperado; pruebas de concurrencia PostgreSQL. |
| Q03 | Migraciones limpia/upgrade y rollback/forward-fix ensayados. |
| Q04 | Filtros/paginación/reportes con fixture grande: resultados consistentes. |
| Q05 | Carga concurrente: métricas y recursos medidos contra objetivos. |
| Q06 | Caída worker/API y reintento: sin efectos duplicados. |
| Q07 | Backup/restore sintético con hash y datos relacionados verificados. |
| Q08 | UI teclado, móvil, errores, sesión expirada y permisos. |

## 9. Criterios de salida

docs/SPEC-006_RESULTADO.md: matriz RF-01..16 con evidencia por requisito sin porcentajes engañosos; SEG/CAL/H-013/015/016, vulnerabilidades confirmadas/riesgos, permisos por ruta, resultados completos, métricas y perfil, restauración, dependencias, CI, archivos y pendientes normativos. Cero P0/P1 técnicos abiertos, sin regresiones nuevas y pruebas obligatorias ejecutadas. Si faltan escaneo o pruebas críticas, declarar bloqueado, no afirmar que es seguro. Revisión del propietario antes de SPEC-007 y de cualquier infraestructura externa.
