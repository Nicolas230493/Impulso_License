# Runbook de staging (SPEC-007 · INF-006)

**Estado:** Fase A preparada y ensayada en local. **Nada de este documento se ejecuta en la nube sin la aprobación
expresa de Nico** (puerta de aprobación, §2). No contiene secretos: solo nombres de variables.

## 1. Arquitectura propuesta (detalle y comparación en `docs/SPEC-007_RESULTADO.md`)

```
Navegador ──HTTPS──▶ Frontend estático (Vite build)        ── mismo origen ──┐
                      /api/* reescrito (proxy) ─────────────────────────────▶ API NestJS (contenedor Docker persistente,
                                                                              usuario no root, /api/salud/vivo|listo)
                                                                                 │  Prisma (pool por instancia)
                                                                                 ▼
                                                               PostgreSQL 16 gestionado (base NUEVA, solo datos ficticios)
                                                               Adjuntos: disco persistente o almacenamiento privado remoto
                                                               Redis (throttling compartido) · ClamAV (antivirus)
                                                               Tareas: @Cron interno + lease en ejecuciones_tarea
```

Mismo origen para el navegador: la cookie de refresh sigue `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`, la CSP
mantiene `connect-src 'self'` y no hace falta abrir CORS a otro dominio.

## 2. Puerta de aprobación (antes de crear, contratar, conectar o publicar)

Presentar a Nico y obtener aprobación escrita de:

| Punto | Propuesta / pendiente |
|---|---|
| Proveedores y planes exactos | Ver §4 de SPEC-007_RESULTADO. Precios y límites a reconfirmar en la página oficial el día de la aprobación |
| Región | La más cercana a Argentina que ofrezca cada proveedor (a confirmar) |
| Recursos a crear | 1 servicio web Docker (API), 1 sitio estático, 1 base PostgreSQL 16, Redis, ClamAV, disco o bucket privado |
| Costos y cobros posibles | Plan pago para la API (el gratuito se suspende y no tiene disco). Tope de gasto/alertas en cada cuenta |
| Dominios / orígenes | Un único origen HTTPS del frontend; la API sin dominio público propio si el proveedor lo permite |
| Secretos (solo nombres) | `DATABASE_URL`, `DATABASE_URL_MIGRACIONES`, `JWT_ACCESS_SECRET`, `CLAVE_CIFRADO`, `REDIS_URL`, `TAREAS_TOKEN` (si tareas externas) |
| Acceso | Staging privado: protección por contraseña/SSO del proveedor o lista de IP; `X-Robots-Tag: noindex` |
| Datos | 100 % ficticios (seed + fixtures sintéticos). Prohibido cargar expedientes Drive, datos 2025 o dumps reales |
| Tareas | `TAREAS_MODO=internas` con instancia persistente; correos y WhatsApp reales deshabilitados |
| Backup | Backup del proveedor + ensayo `respaldo006` adaptado; `CLAVE_CIFRADO` respaldada aparte |
| Retiro | Borrado de servicios, base, disco/bucket y secretos al terminar; inventario de recursos creados |

Los secretos **no se piden ni se envían por chat**: Nico los genera y carga directamente en el gestor de cada proveedor.

## 3. Fase A (local, ya ensayada)

| Paso | Comando | Evidencia |
|---|---|---|
| Node fijado | `.nvmrc` = 22.24.0; engines `>=22.12.0 <23` | Laboratorio y CI con 22.24.0 |
| Build reproducible | `npm ci --ignore-scripts` + `npx prisma generate` + `npm run build` (backend y frontend) | `ci-laboratorio.sh` |
| Imagen | `docker build --target runtime -t impulso-backend .` (en `backend/`) | `contenedor007` F01 |
| Migrador | `docker build --target migrador -t impulso-migrador .` | `contenedor007` F03 |
| E2E con guard DB-008 | `bash backend/test/ci-laboratorio.sh` (`NAVEGADOR=1` para Chrome) | §9 de SPEC-006_RESULTADO |
| Tareas dobles | suite `tareas007` | F10 |
| Backup/restore | `respaldo006.mjs preparar|verificar` con `lab backup/restaurar` | F13 |

## 4. Fase B (solo tras aprobación)

1. **Cuentas:** Nico confirma la cuenta de cada proveedor y activa límites de gasto/alertas. No se conectan cuentas personales
   del equipo sin su decisión.
2. **Base:** crear una base PostgreSQL 16 **nueva y vacía** (nunca una rama/copia de producción). Verificar versión,
   extensiones disponibles y TLS. Crear dos roles: dueño del esquema (migraciones) y aplicación (solo DML), como en
   `docker/postgres/01-usuario-app.sh`. Usar la URL con pooler para la app si el proveedor lo ofrece y la directa para migrar.
3. **Presupuesto de conexiones:** instancias × `connection_limit` de Prisma + 1 migrador + 2 de operación ≤ límite del plan.
   Empezar con 1 instancia y `connection_limit=5` en `DATABASE_URL`.
4. **Secretos:** Nico genera (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) y carga en el
   gestor: `JWT_ACCESS_SECRET`, `CLAVE_CIFRADO` (guardar copia en el gestor de contraseñas del responsable: sin ella los
   adjuntos no se leen tras un restore), `TAREAS_TOKEN` si se usan tareas externas.
5. **Configuración:** copiar `deploy/staging/render.yaml` y `deploy/staging/vercel.json` a su lugar, reemplazar los
   marcadores `<…>` y mantener `autoDeploy: false` / `deploymentEnabled: false`. `CORS_ORIGINS` = origen exacto del frontend.
   `TRUSTED_PROXIES` = rango del balanceador del proveedor (verificar en su documentación; ver riesgo R-IP).
6. **Migración controlada:** con la base comprobada (nombre, host y que esté vacía), correr una sola vez
   `docker run --rm -e DATABASE_URL -e DATABASE_URL_MIGRACIONES impulso-migrador` (o `npx prisma migrate deploy` con las
   mismas variables). Nunca `db push`, `migrate reset` ni migración al arrancar la app.
7. **Seed sintético:** solo con `NODE_ENV` distinto de production en un proceso aparte, contraseñas generadas y entregadas
   por canal privado. Verificar que los nombres/DNI sean los ficticios del seed.
8. **Despliegue manual** de la imagen revisada (tag inmutable). Esperar `GET /api/salud/listo` = 200 con
   `node backend/test/esperar-listo.mjs https://<origen>/api/salud/listo 120`.
9. **Smoke:** login con primer cambio de clave, 2FA para ADMIN/SUPERVISOR, CSRF (refresh sin cabecera → 403), CORS desde
   otro origen sin ACAO, subida/descarga de adjunto ficticio y mismo SHA-256 tras reiniciar la instancia, IL-01/02,
   importación sintética, cierre/reapertura, `tareas` (estado en `ejecuciones_tarea`).
10. **Backup:** backup del proveedor + `pg_dump -Fc` cifrado del responsable; restaurar en una base desechable y comparar
    conteos/md5 (`respaldo006`).
11. **Registro:** anotar recursos creados, planes, región, costos observados y responsables.

## 5. Rollback y forward-fix

- **Aplicación:** volver a desplegar el tag anterior. Es seguro mientras la migración nueva sea aditiva (la de SPEC-007 solo
  agrega `ejecuciones_tarea`; el código anterior la ignora).
- **Base:** no se revierte SQL destructivamente. Ante un defecto de esquema: forward-fix con una migración nueva. Ante
  corrupción de datos: restaurar el último backup en una base nueva, verificar (`respaldo006`) y apuntar la app.
- **Detener** ante: falla de integridad (triggers, hashes), exposición de datos, costo inesperado o comportamiento de
  seguridad degradado. Documentar y avisar a Nico sin incluir datos.

## 6. Retiro

Eliminar servicio web, sitio estático, base, Redis, ClamAV, disco/bucket y secretos; revocar tokens de despliegue;
confirmar en cada panel que no quedan recursos facturables. Registrar fecha y responsable.

## 7. Objetivos propuestos (a validar institucionalmente, no son SLA)

- **RPO** propuesto: 24 h para staging (backup diario del proveedor); producción: ≤ 1 h con PITR si el plan lo ofrece.
- **RTO** propuesto: 2 h. Medido en local con el perfil inicial (296 MB): `pg_dump` 6,4 s (13 MiB), restore 13,8 s; el
  tiempo dominante real será obtener `CLAVE_CIFRADO`, provisionar la base y verificar.
