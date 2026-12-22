# SPEC-007 — Despliegue de pruebas: resultado

**Estado: PREPARADO LOCALMENTE (Fase A).** No se creó ningún recurso cloud, no se conectaron cuentas, no hubo push ni
despliegue y no se usaron datos reales. **Fase B queda bloqueada hasta la aprobación expresa de Nico** (§8).

Fecha: 20/12/2026. Entorno de ensayo: laboratorio efímero DB-008 (PostgreSQL 16.16 en tmpfs, rol sin privilegios, base
nueva por prueba, guard `test/destino.cjs`), Node 22.24.0, Docker local. Equipo: Intel Celeron N4020 (2 núcleos), 7,6 GB.

## 1. Matriz INF / H-014

| Requisito | Estado | Evidencia |
|---|---|---|
| R0 inventario | Hecho | §2 |
| INF-001 arquitectura | Propuesta, pendiente de aprobación | §3–§4; límites de proveedores **no verificados en página oficial de precios** (fuentes contradictorias) |
| INF-002 backend/frontend/config | Hecho en local | Health `vivo`/`listo`, `.env.example`, Dockerfile multi-etapa no root, migrador separado, plantillas de hosting sin autodeploy; F01, F02, F11 |
| INF-003 PostgreSQL/Prisma | Hecho en local; pooling cloud pendiente | Roles separados (existente), migración nueva + upgrade 20→21, seed sintético, guard DB-008; F03; F04 cloud pendiente |
| INF-004 almacenamiento | Interfaz + adaptador local; adaptador remoto pendiente de proveedor | `Almacenamiento` (escritura atómica/exclusiva/idempotente, anti-traversal); F06/F07 |
| INF-005 tareas | Hecho | `ejecuciones_tarea` con unicidad (tarea, ventana), lease renovable, reintentos 5/10/20 min, catch-up, atrasos en readiness, endpoint para planificador externo con credencial; F10 |
| INF-006 runbook | Hecho | `docs/RUNBOOK_STAGING.md` (aprobación, Fase B, rollback, retiro, RPO/RTO propuestos) |
| H-014 (despliegue de pruebas) | Fase A cerrada; Fase B bloqueada | Este documento |

## 2. R0 — inventario verificado

- Informes previos SPEC-001…005B presentes; sin P0/P1 abiertos documentados. SPEC-006 encontró y corrigió tres defectos (ver
  SPEC-006_RESULTADO §5).
- Versiones reales: NestJS 11, Prisma 6.19.3, PostgreSQL 16, React 19 + Vite 7, Node 22.24.0 (antes: engines admitían 20).
- Build: `nest build`, `vite build`; Docker: solo `docker-compose.yml` de desarrollo (sin Dockerfile de backend → agregado).
- CI: el paso E2E esperaba con `wait-on … || true` (H-016) → corregido.
- Auth: JWT HS256 en memoria + refresh en cookie `HttpOnly; SameSite=Strict; Path=/api/auth`, cabecera anti-CSRF.
  Frontend usa `/api` relativo y CSP `connect-src 'self'` → **la arquitectura debe ofrecer mismo origen**.
- Prisma: cliente único (`PrismaService`), `directUrl` = usuario dueño para migraciones.
- Almacenamiento: filesystem local (`STORAGE_DIR`), cifrado AES-256-GCM con `CLAVE_CIFRADO`, hash por archivo.
- **Seis tareas @Cron confirmadas** (zona America/Argentina/Buenos_Aires):

| Tarea | Cron | Efecto | Idempotencia de dominio previa |
|---|---|---|---|
| purgar-sesiones | 30 3 * * * | borra sesiones vencidas > 30 días | sí (delete); BullMQ con Redis |
| alertas-licencias | 0 7 * * * | avisos por finalizar / reincorporación | parcial: «ya notificado» leer-y-luego-insertar (carrera entre réplicas) |
| estadistica-mensual | 0 7 1 * * | recordatorio mensual | **no** (cada disparo duplicaba) |
| abandono-servicio | 30 7 * * * | avisos art. 328 | parcial (como alertas) |
| vencimiento-dictamen | 0 8 * * * | marca dictámenes vencidos | sí (condición en la actualización) |
| actas-inasistencia | 30 8 * * 1-5 | genera actas | parcial (excluye asistencias ya en acta; carrera entre réplicas) |

- PDF: pdfkit en proceso (IL-02 ~0,1 s de CPU); planilla mensual ~4,7 s de CPU por solicitud en este equipo.

## 3. INF-001 — comparación de arquitecturas

Requisitos que filtran: runtime **persistente** (crons, BullMQ, generación de PDF/XLSX en proceso, readiness), **mismo
origen** para la cookie `SameSite=Strict`, almacenamiento **persistente y privado**, PostgreSQL 16 con triggers PL/pgSQL,
constraint triggers diferidos y `pg_advisory_xact_lock`, y no reescribir auth ni Prisma.

| Criterio | A. Vercel + Neon (Nest serverless) | B. Netlify + Supabase | C. Vercel (estático) + Render (Docker) + Neon |
|---|---|---|---|
| Cambios de código | Adaptador serverless; crons y BullMQ fuera; límites de duración para planilla/plan de importación | Igual que A para la API (funciones); tentación de Supabase Auth/SDK (no aprobado) | **Ninguno**: la imagen ya ensayada |
| Tareas | Planificador externo + `TAREAS_MODO=externas` (soportado) | Ídem | `@Cron` interno + lease (ensayado) |
| Mismo origen | Sí (misma app) | Proxy de Netlify | Rewrite de Vercel a la API |
| Almacenamiento | Remoto obligatorio (adaptador pendiente) | Supabase Storage privado (adaptador pendiente) | Disco persistente (plan pago) o remoto |
| Base | Neon: PG gestionado, escala a cero (arranque en frío) | Supabase PG; proyecto gratis se pausa por inactividad | Neon (o PG del mismo proveedor de la API) |
| Riesgos | Duración de funciones vs. plan de importación (hasta 120 s) e informes; pools por invocación | Pausa por inactividad; límites de 500 MB/1 GB en el plan gratuito | Plan gratuito de Render se suspende a los 15 min y no tiene disco → requiere plan pago; IP real del cliente detrás de dos proxies (R-IP) |

**Recomendación: C**, con la API en plan pago (sin suspensión y con disco) o con almacenamiento remoto privado. Es la única
que no exige reescritura y conserva exactamente lo ensayado (imagen, migrador, crons con lease, readiness, cookies).
Alternativa equivalente: frontend servido por el mismo proveedor de la API (elimina un proxy y el riesgo R-IP).

## 4. Límites de proveedores consultados (20/12/2026)

Fuentes oficiales de cada proveedor consultadas por búsqueda; **las cifras deben reconfirmarse en la página de precios
vigente el día de la aprobación** (algunas páginas del mismo proveedor se contradicen). No se promete ningún costo.

| Proveedor | Dato relevado | Fuente | Estado |
|---|---|---|---|
| Render | Servicio web gratis: se suspende tras 15 min sin tráfico (~1 min en despertar), 750 h/mes; sin disco persistente; filesystem efímero; PG gratis 1 GB y vence a los 30 días | render.com/docs/faq, render.com/docs/your-first-deploy | Verificado en docs/FAQ; precio de planes pagos no verificado |
| Neon | Plan gratis: escala a cero a los 5 min; 0,5–1 GB por proyecto y 50–100 CU-h según página (contradicción); sin cargos por excedente | neon.com/faqs/free-plan-limits-and-quotas, neon.com/docs/introduction/cost-optimization | **No verificado** (fuentes en conflicto) |
| Vercel | Rewrites a origen externo como proxy; Hobby lista «Reverse Proxy»; política de uso justo para proxies solo vía foro (no página oficial) | vercel.com/docs/routing/rewrites, vercel.com/pricing | Uso no comercial de Hobby y uso justo **no verificados** |
| Supabase | Proyecto gratis se pausa por baja actividad semanal; 500 MB de base y 1 GB de storage | supabase.com/kb/faqs/platform/free-project-pausing, supabase.com/docs/guides/platform/manage-your-usage/storage-size | Verificado en KB/docs; precios no verificados |

**No se implementa keep-alive artificial** para evitar la suspensión: se elige un plan sin suspensión o tareas externas.

## 5. Archivos de configuración entregados

| Archivo | Propósito |
|---|---|
| `backend/Dockerfile`, `backend/.dockerignore` | Imagen runtime (no root, solo producción, HEALTHCHECK, SIGTERM) y etapa `migrador` |
| `backend/.env.example` | + `TAREAS_MODO`, `TAREAS_TOKEN` (sin valores) |
| `deploy/staging/render.yaml`, `deploy/staging/vercel.json` | Plantillas **inactivas** (fuera de las rutas que detectan los proveedores; `autoDeploy: false`, `deploymentEnabled: false`) |
| `backend/src/modules/salud/*` | `GET /api/salud/vivo` y `/api/salud/listo` |
| `backend/src/modules/tareas/*`, migración `20261227100000_ejecuciones_tarea` | Ejecución exclusiva de tareas |
| `backend/src/modules/archivos/almacenamiento.ts` | Interfaz de almacenamiento + adaptador local |
| `backend/test/esperar-listo.mjs`, `ci-laboratorio.sh` | Readiness real en CI; E2E con guard DB-008 |
| `docs/RUNBOOK_STAGING.md` | Runbook, puerta de aprobación, rollback, retiro |

## 6. Pruebas F01–F17

| ID | Resultado | Evidencia |
|---|---|---|
| F01 | **OK local** | Builds con lockfiles y Node 22.24.0 (`ci-laboratorio.sh`); imagen: usuario `node` (uid 1000), solo `dist` + dependencias de producción, motor Prisma debian-openssl-3.0.x, sin `.env` ni variables sensibles (`contenedor007`) |
| F02 | **OK local** | Sin `JWT_ACCESS_SECRET` no arranca; `NODE_ENV=production` con cookie insegura, sin Redis/ClamAV u orígenes http → no arranca; mensajes sin valores. `destino.cjs` bloquea bases no autorizadas antes de escribir |
| F03 | **OK local** | Desde cero: 21 migraciones vía contenedor migrador + seed. Upgrade 20→21 con datos (tras smoke): md5 de docentes, solicitudes, auditoría, designaciones y notificaciones idénticos; `tareas007` 10/10 sobre la base actualizada |
| F04 | **Pendiente (cloud)** | TLS/pooling del proveedor solo en Fase B. Local: pool por instancia, sin pools por petición |
| F05 | **OK local** | `seguridad006` (S01–S04) + suites de navegador (ver SPEC-006 §9) |
| F06 | **OK local** | Mismo SHA-256 tras reinicio y desde otra instancia con el volumen; sin volumen → 404 «no disponible» (prueba de que el filesystem del contenedor es efímero) |
| F07 | **OK local** | Objeto ajeno 403/404; traversal 400; `/storage` no se sirve; bytes cifrados en reposo |
| F08 | **OK local** | `documentos004` (IL-01/02, constancias, descarga verificada) |
| F09 | **OK local** | `importacion005b`, `secretaria`, `cierre003` |
| F10 | **OK local** | 5 disparos HTTP simultáneos → 1 ejecutada + 4 omitidas y notificaciones sin duplicar; 2 instancias con pools distintos → 1 efecto; lease renovado; instancia caída → otra retoma; reintentos con espera; atrasos señalados |
| F11 | **OK local** | `/listo` 503 redactado con almacenamiento caído (`/vivo` 200); `esperar-listo.mjs` sale 1 → CI falla; sin URLs/rutas/secretos en las sondas |
| F12 | **Parcial** | Throttler real en todas las pruebas; Redis compartido entre réplicas no ensayado (ya obligatorio en producción). Permisos no degradados (`seguridad006`) |
| F13 | **OK local** | `respaldo006`: 78 tablas idénticas (conteo + md5), 0 FK sin validar, 92 triggers, objetos idénticos; a escala: dump 6,4 s / 13 MiB, restore 13,8 s |
| F14 | **Ensayado parcialmente** | Upgrade/rollback de aplicación compatible (migración aditiva); restore en base nueva. Release cloud fallido: Fase B |
| F15 | **Medido local** | Subida de 10 MB aceptada y de 11 MB rechazada con 413. El 22/12 se analizaron 5.000 filas de datos en 7,6 s. Validar las primeras 300 tomó 20 s y aplicarlas 49,5 s. La API alcanzó 971 MiB de memoria residente. |
| F16 | **OK local** | Sin secretos en `dist` del frontend ni del backend, ni en logs del contenedor; inventario de recursos/costos: ninguno creado |
| F17 | **Pendiente** | Pruebas con usuarios de Secretaría/Dirección/Docente sobre staging (Fase B) |

## 7. Riesgos y pendientes

- **R-IP:** detrás de rewrite (Vercel) + balanceador (Render), `req.ip` puede ser la IP del proxy: el límite por IP sería
  compartido por todos. El límite por cuenta no depende de la IP. Antes de Fase B: verificar qué cabecera confiable entrega
  cada proveedor y configurar `TRUSTED_PROXIES` en consecuencia, o servir el frontend desde el mismo proveedor que la API.
- **Producción exige Redis y ClamAV** (fail-closed): staging con `NODE_ENV=production` necesita ambos servicios (costo y
  recursos a aprobar).
- Adaptador de almacenamiento remoto: depende del proveedor elegido; se implementa contra la interfaz ensayada.
- Antes de elegir el servidor, revisar el margen de memoria sobre los 971 MiB observados, los tiempos máximos
  de petición y la posibilidad de importaciones simultáneas. En el ensayo de 500 filas con otras pruebas en
  ejecución, una petición de aplicación duró 68,3 s. Falta medir los 17 bloques de una planilla de
  5.000 filas hasta el final. La grilla diaria superó el objetivo de 800 ms con diez clientes
  (p95 de 1.492 ms). Ver SPEC-006_RESULTADO §7.

## 8. Puerta de aprobación (pregunta para Nico)

Para pasar a Fase B se necesita su decisión sobre: proveedores y plan exacto (recomendada C con API en plan pago), región,
recursos y costo máximo aceptado, cómo resolver R-IP, Redis/ClamAV en staging, dominio/origen y política de acceso
privado. Hasta entonces no se crea, contrata, conecta ni publica nada.
