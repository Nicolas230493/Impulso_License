import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../src/prisma/prisma.service';
import { Actor } from '../../src/common/actor';
import type Fixture from '../../../DATOS_INICIALES_IMPULSO_LICENSE.json';

const bytes = readFileSync(require.resolve('../../../DATOS_INICIALES_IMPULSO_LICENSE.json'));
// Lista cerrada. Cambiar el conjunto exige revisar procedencia y expectativas de la demo.
assert(createHash('sha256').update(bytes.toString().replace(/\r\n/g, '\n')).digest('hex') ===
  '8a3d33cbaa03a73732e65ace1a5fcc5f2a555333e0dd8b616839bb350dbaeccd');
export const datos: typeof Fixture = JSON.parse(bytes.toString());
export type Tx = Prisma.TransactionClient;
export const fecha = (s: string) => new Date(s + 'T00:00:00Z');
export const correo = (rol: string) => rol.toLowerCase() + '@example.invalid';

export function destino(prueba: boolean, persistente = false) {
  const e = process.env;
  assert(e.NODE_ENV === 'test' && e.MODO === 'DEMO' && datos.metadata.prohibidoProduccion);
  assert(/^[a-f0-9]{64}$/.test(e.DEMO_MARCA ?? ''));
  const url = e.DATABASE_URL ?? '';
  if (persistente) {
    const db = 'impulso_mantovani_demo008';
    assert(!prueba && e.CONFIRMAR_DESTINO === '127.0.0.1:55458/'+db && url === e.DATABASE_URL_MIGRACIONES);
    assert(/^postgresql:\/\/demo_app:[a-f0-9]{64}@127\.0\.0\.1:55458\/impulso_mantovani_demo008$/.test(url));
    return db;
  }
  const m = /^postgresql:\/\/demo_app:[a-f0-9]{64}@127\.0\.0\.1:55449\/(impulso_mantovani_demo(_copia_[a-f0-9]{8})?)$/.exec(url);
  assert(m && Boolean(m[2]) === prueba && url === e.DATABASE_URL_MIGRACIONES);
  assert(e.CONFIRMAR_DESTINO === '127.0.0.1:55449/' + m[1]);
  return m[1];
}

export async function verificar(db: Tx, nombre: string) {
  const [r] = await db.$queryRaw<{nombre:string; marca:string}[]>`
    SELECT current_database() AS nombre, shobj_description(d.oid,'pg_database') AS marca
    FROM pg_database d JOIN pg_roles r ON r.rolname=current_user
    WHERE d.datname=current_database() AND current_user='demo_app'
      AND pg_get_userbyid(datdba)='demo_owner' AND NOT (rolsuper OR rolcreatedb OR rolcreaterole)
      AND current_setting('server_version_num')::int/10000=16`;
  assert(r?.nombre === nombre && r.marca === process.env.DEMO_MARCA);
}

export async function actor(db: Tx, codigo: string): Promise<Actor> {
  const u = await db.usuario.findUniqueOrThrow({where:{email:correo(codigo)}, include:{
    roles:{include:{rol:{include:{permisos:{include:{permiso:true}}}}}},
  }});
  assert(u.activo && u.roles.length === 1);
  const {rol} = u.roles[0];
  assert(rol.codigo === codigo && rol.institucionId === u.institucionId);
  return {usuarioId:u.id, institucionId:u.institucionId, email:u.email, docenteId:null,
    roles:[{id:rol.id,codigo}], permisos:rol.permisos.map(p => p.permiso.codigo)};
}

// Las transacciones interactivas de los servicios se anidan con savepoints PostgreSQL.
// Es indispensable revertir también el ensayo que ImportacionService.plan aborta a propósito.
export function unidad(tx: Tx) {
  let ensayos = false;
  const prisma = new Proxy(tx, {
    get(target, key) {
      // La conexión la administra el cliente exterior, incluso al cerrar el módulo de Nest.
      if (key === 'onModuleDestroy' || key === 'onModuleInit') return undefined;
      if (key !== '$transaction') return Reflect.get(target, key);
      return async (fn: (t:Tx) => Promise<unknown>) => {
        // El trigger horario_propio comprueba xmin contra el ID de la transacción principal.
        // Durante el alta estructural cualquier error aborta la carga completa.
        if (!ensayos) return fn(tx);
        await tx.$executeRaw`SAVEPOINT servicio`;
        try {
          return await fn(tx);
        } catch (error) {
          await tx.$executeRaw`ROLLBACK TO SAVEPOINT servicio`;
          throw error;
        } finally {
          await tx.$executeRaw`RELEASE SAVEPOINT servicio`;
        }
      };
    },
  }) as PrismaService;
  return {prisma, iniciarEnsayos() { ensayos = true; }};
}

export async function servicios(db: PrismaService) {
  const { AppModule } = await import('../../src/app.module');
  return Test.createTestingModule({imports:[AppModule]}).overrideProvider(PrismaService).useValue(db).compile();
}
export type Servicios = Awaited<ReturnType<typeof servicios>>;

// Se incluyen IDs y valores de negocio. El inicio de sesión no invalida la carga.
export async function inventario(db: Tx) {
  const hash = createHash('sha256');
  const cantidades: Record<string,number> = {};
  for (const modelo of Prisma.dmmf.datamodel.models) {
    if (modelo.name === 'Sesion') continue;
    const tabla = modelo.dbName ?? modelo.name;
    assert(/^\w+$/.test(tabla));
    const fila = modelo.name === 'Usuario'
      ? Prisma.sql`jsonb_build_array(id,email,institucion_id,docente_id,activo,nombre,apellido)`
      : Prisma.sql`to_jsonb(t)`;
    const [r] = await db.$queryRaw<{n:number; sello:string}[]>`
      SELECT count(*)::int n, encode(sha256(convert_to(coalesce(jsonb_agg(f ORDER BY f)::text,''),'UTF8')),'hex') sello
      FROM (SELECT ${fila} AS f FROM ${Prisma.raw('"'+tabla+'"')} t) filas`;
    cantidades[modelo.name] = r.n;
    if (modelo.name !== 'Auditoria') hash.update(tabla + ':' + r.sello);
  }
  return {cantidades, huella:hash.digest('hex')};
}
