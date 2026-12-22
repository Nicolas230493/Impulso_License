import { Prisma } from '@prisma/client';
import { vigentesEnIntervalo } from '../cargos/vigencia';

type Tx = Prisma.TransactionClient;

async function leerAgenda(tx: Tx, institucionId: string, anio: number, sedeId?: string) {
  const desde = new Date(Date.UTC(anio, 0, 1));
  const hasta = new Date(Date.UTC(anio, 11, 31));
  return tx.designacion.findMany({
    where: { docente: { institucionId }, sedeId, periodos: { some: vigentesEnIntervalo(desde, hasta) } },
    select: {
      id: true, docenteId: true, sedeId: true,
      docente: { select: { id: true, apellido: true, nombre: true, legajo: true } },
      sede: { select: { nombre: true, institucionId: true } },
      periodos: { select: {
        id: true, alta: true, baja: true, dispAlta: true, revista: true, horas: true,
        contexto: true, ofertaId: true, revision: true,
      } },
      ediciones: { select: { id: true, revision: true, desde: true, excepcion: true } },
      horarios: true,
    },
    orderBy: [{ docente: { apellido: 'asc' } }, { id: 'asc' }],
  });
}

/**
 * Solo para lecturas RepeatableRead de una misma instancia de Prisma. Compartir una consulta
 * entre peticiones requiere la misma visibilidad de transacciones en PostgreSQL. Una escritura
 * confirmada cambia la instantánea incluso si el proceso que escribe es otro. El plazo acota
 * la retención en memoria. Los hechos, las licencias y los reemplazos se leen en cada petición.
 */
export class AgendaDiaria {
  private ultima?: { clave: string; datos: ReturnType<typeof leerAgenda> };
  private vencimiento?: NodeJS.Timeout;

  async leer(tx: Tx, institucionId: string, fecha: Date, sedeId?: string) {
    const anio = fecha.getUTCFullYear();
    const [vista] = await tx.$queryRaw<{ snapshot: string }[]>`SELECT pg_current_snapshot()::text AS snapshot`;
    const clave = JSON.stringify([institucionId, sedeId, anio, vista.snapshot]);
    if (this.ultima?.clave === clave) return this.ultima.datos;
    const entrada = { clave, datos: leerAgenda(tx, institucionId, anio, sedeId) };
    clearTimeout(this.vencimiento);
    this.ultima = entrada;
    this.vencimiento = setTimeout(() => { this.ultima = undefined; }, 30_000).unref();
    try {
      return await entrada.datos;
    } catch (error) {
      if (this.ultima === entrada) this.ultima = undefined;
      throw error;
    }
  }
}
