import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomBytes, randomUUID } from 'crypto';
import { hostname } from 'os';
import { PrismaService } from '../../prisma/prisma.service';
import { entorno } from '../../config/entorno';
import { NOMBRES_TAREAS, NombreTarea, TAREAS, ventanaVigente, ZONA_TAREAS } from './calendario-tareas';

export const MAX_INTENTOS_TAREA = 3;
/** Espera antes de reintentar una ventana fallida: 5, 10, 20 minutos. */
const esperaReintentoMin = (intentos: number) => 5 * 2 ** Math.max(0, intentos - 1);

export type Origen = 'interno' | 'externo' | 'revision' | 'manual';
type Resultado = Record<string, number> | number | void;
export type Desenlace = { tarea: NombreTarea; ventana: string; estado: 'ejecutada' | 'omitida' | 'fallida'; motivo?: string };

/** Mensaje de error apto para registrar: una línea, sin stack, acotado. */
const redactar = (e: unknown) => `${(e as Error)?.name ?? 'Error'}: ${String((e as Error)?.message ?? e).split('\n')[0]}`.slice(0, 300);

/**
 * SPEC-007 · INF-005 / SPEC-006 · CAL-002: ejecución exclusiva e idempotente de tareas programadas.
 * - Una fila por (tarea, ventana) en ejecuciones_tarea: dos réplicas o dos disparos de la misma ventana no duplican efectos.
 * - Lease con renovación: si la instancia muere, otra retoma al vencer; si falla, reintento acotado con espera creciente.
 * - Revisión periódica: recupera ventanas no ejecutadas (servicio dormido o reiniciado) y señala las atrasadas.
 */
@Injectable()
export class TareasService implements OnModuleDestroy {
  private log = new Logger('Tareas');
  readonly instancia = `${hostname().slice(0, 60)}-${process.pid}-${randomBytes(4).toString('hex')}`;
  private manejadores = new Map<NombreTarea, () => Promise<Resultado>>();
  private renovaciones = new Set<NodeJS.Timeout>();

  constructor(private prisma: PrismaService) {}

  registrar(nombre: NombreTarea, fn: () => Promise<Resultado>) {
    this.manejadores.set(nombre, fn);
  }

  /** Punto de entrada de los @Cron: con TAREAS_MODO=externas no hace nada (dispara el planificador externo). */
  async programada(nombre: NombreTarea) {
    if (entorno().TAREAS_MODO !== 'internas') return null;
    return this.ejecutar(nombre, 'interno');
  }

  async ejecutar(nombre: NombreTarea, origen: Origen, ahora = new Date()): Promise<Desenlace> {
    const fn = this.manejadores.get(nombre);
    if (!fn) throw new Error(`Tarea sin manejador: ${nombre}`);
    const def = TAREAS[nombre];
    const { ventana } = ventanaVigente(def, ahora);
    const id = randomUUID();
    const lease = `${def.leaseMin} minutes`;
    // Toma atómica: inserta la ventana o la retoma si falló (con espera y tope de intentos) o si su lease venció.
    const tomada = await this.prisma.$queryRaw<{ id: string; intentos: number }[]>`
      INSERT INTO ejecuciones_tarea (id, tarea, ventana, estado, dueno, lease_hasta, iniciada_en, origen)
      VALUES (${id}::uuid, ${nombre}, ${ventana}, 'EJECUTANDO', ${this.instancia}, now() + ${lease}::interval, now(), ${origen})
      ON CONFLICT (tarea, ventana) DO UPDATE SET
        estado = 'EJECUTANDO', dueno = EXCLUDED.dueno, lease_hasta = EXCLUDED.lease_hasta, iniciada_en = now(),
        intentos = ejecuciones_tarea.intentos + 1, origen = EXCLUDED.origen, error = NULL, finalizada_en = NULL, duracion_ms = NULL
      WHERE (ejecuciones_tarea.estado = 'FALLIDA' AND ejecuciones_tarea.intentos < ${MAX_INTENTOS_TAREA}
             AND ejecuciones_tarea.finalizada_en < now() - make_interval(mins => 5 * power(2, ejecuciones_tarea.intentos - 1)::int))
         OR (ejecuciones_tarea.estado = 'EJECUTANDO' AND ejecuciones_tarea.lease_hasta < now())
      RETURNING id::text, intentos`;
    if (!tomada.length) return { tarea: nombre, ventana, estado: 'omitida', motivo: 'ventana ya ejecutada, en curso o sin reintentos disponibles' };
    const fila = tomada[0];
    const t0 = Date.now();
    const renovar = setInterval(() => {
      this.prisma.$executeRaw`UPDATE ejecuciones_tarea SET lease_hasta = now() + ${lease}::interval
        WHERE id = ${fila.id}::uuid AND dueno = ${this.instancia} AND estado = 'EJECUTANDO'`
        .catch((e) => this.log.warn(`No se pudo renovar el lease de ${nombre}: ${redactar(e)}`));
    }, (def.leaseMin * 60_000) / 3);
    renovar.unref();
    this.renovaciones.add(renovar);
    try {
      const r = await fn();
      const resultado = typeof r === 'number' ? { cantidad: r } : r ?? null;
      const n = await this.prisma.$executeRaw`UPDATE ejecuciones_tarea SET estado = 'EXITOSA', finalizada_en = now(),
          duracion_ms = ${Date.now() - t0}, resultado = ${resultado === null ? null : JSON.stringify(resultado)}::jsonb
        WHERE id = ${fila.id}::uuid AND dueno = ${this.instancia}`;
      if (!n) this.log.warn(`Tarea ${nombre} (${ventana}) terminó pero había perdido el lease`);
      this.log.log(`Tarea ${nombre} ${ventana} exitosa en ${Date.now() - t0} ms (intento ${fila.intentos}, origen ${origen})`);
      return { tarea: nombre, ventana, estado: 'ejecutada' };
    } catch (e) {
      const error = redactar(e);
      await this.prisma.$executeRaw`UPDATE ejecuciones_tarea SET estado = 'FALLIDA', finalizada_en = now(), duracion_ms = ${Date.now() - t0}, error = ${error}
        WHERE id = ${fila.id}::uuid AND dueno = ${this.instancia}`.catch(() => undefined);
      const resta = MAX_INTENTOS_TAREA - fila.intentos;
      this.log.error(`Tarea ${nombre} ${ventana} falló (intento ${fila.intentos}): ${error}. ${resta > 0 ? `Reintento en ${esperaReintentoMin(fila.intentos)} min` : 'Sin reintentos automáticos: requiere intervención'}`);
      return { tarea: nombre, ventana, estado: 'fallida', motivo: error };
    } finally {
      clearInterval(renovar);
      this.renovaciones.delete(renovar);
    }
  }

  /** Estado por tarea: última exitosa, ventana vigente y si está atrasada. Sin datos personales ni configuración. */
  async estado(ahora = new Date()) {
    const filas = await this.prisma.ejecucionTarea.findMany({
      where: { OR: NOMBRES_TAREAS.map((t) => ({ tarea: t, ventana: ventanaVigente(TAREAS[t], ahora).ventana })) },
    });
    const ultimas = await this.prisma.ejecucionTarea.groupBy({ by: ['tarea'], where: { estado: 'EXITOSA' }, _max: { finalizadaEn: true } });
    return NOMBRES_TAREAS.map((tarea) => {
      const def = TAREAS[tarea];
      const { ventana, programada } = ventanaVigente(def, ahora);
      const f = filas.find((x) => x.tarea === tarea);
      const atrasada = f?.estado !== 'EXITOSA' && ahora.getTime() - programada.getTime() > def.maxRetrasoMin * 60_000;
      return {
        tarea, ventana, programada, estado: f?.estado ?? 'PENDIENTE', intentos: f?.intentos ?? 0, atrasada,
        ultimaExitosa: ultimas.find((u) => u.tarea === tarea)?._max.finalizadaEn ?? null,
      };
    });
  }

  /**
   * Recupera ventanas vencidas sin ejecución exitosa dentro del retraso máximo (catch-up controlado: una vez por ventana,
   * con los mismos guardas). Las atrasadas no se ejecutan solas: se informan para que el operador decida.
   */
  async revisar(ahora = new Date()) {
    const salida: Desenlace[] = [];
    for (const e of await this.estado(ahora)) {
      if (!this.manejadores.has(e.tarea) || e.estado === 'EXITOSA') continue;
      if (e.atrasada) {
        this.log.error(`Tarea atrasada: ${e.tarea} (ventana ${e.ventana}, estado ${e.estado}). Ejecutar manualmente tras revisar la causa.`);
        continue;
      }
      salida.push(await this.ejecutar(e.tarea, 'revision', ahora));
    }
    return salida;
  }

  @Cron('*/10 * * * *', { timeZone: ZONA_TAREAS })
  async revisionPeriodica() {
    if (entorno().TAREAS_MODO !== 'internas') return;
    await this.revisar().catch((e) => this.log.error(`Revisión de tareas: ${redactar(e)}`));
  }

  onModuleDestroy() {
    for (const t of this.renovaciones) clearInterval(t);
  }
}
