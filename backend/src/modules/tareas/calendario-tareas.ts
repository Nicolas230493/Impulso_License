/**
 * SPEC-007 · INF-005: inventario de tareas programadas y cálculo de ventanas en hora de Buenos Aires.
 * Una «ventana» identifica cada ejecución lógica (AAAA-MM-DD o AAAA-MM): la base garantiza una sola por tarea.
 */
export const ZONA_TAREAS = 'America/Argentina/Buenos_Aires';

export type Frecuencia = 'diaria' | 'habil' | 'mensual';
export interface DefinicionTarea {
  /** Expresión cron equivalente (documentación y @Cron). */
  cron: string;
  hora: number;
  minuto: number;
  frecuencia: Frecuencia;
  /** Duración del lease; se renueva mientras corre. Si la instancia muere, otra puede retomar al vencer. */
  leaseMin: number;
  /** Pasado este retraso sin ejecución exitosa, la tarea figura atrasada (readiness degradado y log de error). */
  maxRetrasoMin: number;
  descripcion: string;
}

export const TAREAS = {
  'purgar-sesiones': { cron: '30 3 * * *', hora: 3, minuto: 30, frecuencia: 'diaria', leaseMin: 10, maxRetrasoMin: 24 * 60, descripcion: 'Purga sesiones revocadas o vencidas hace más de 30 días' },
  'alertas-licencias': { cron: '0 7 * * *', hora: 7, minuto: 0, frecuencia: 'diaria', leaseMin: 15, maxRetrasoMin: 6 * 60, descripcion: 'Avisos de licencias por finalizar y reincorporaciones pendientes' },
  'estadistica-mensual': { cron: '0 7 1 * *', hora: 7, minuto: 0, frecuencia: 'mensual', leaseMin: 10, maxRetrasoMin: 3 * 24 * 60, descripcion: 'Recordatorio de la estadística mensual (se presenta del 1 al 10)' },
  'abandono-servicio': { cron: '30 7 * * *', hora: 7, minuto: 30, frecuencia: 'diaria', leaseMin: 30, maxRetrasoMin: 6 * 60, descripcion: 'Detección de posibles abandonos de servicio (art. 328)' },
  'vencimiento-dictamen': { cron: '0 8 * * *', hora: 8, minuto: 0, frecuencia: 'diaria', leaseMin: 15, maxRetrasoMin: 6 * 60, descripcion: 'Marca dictámenes vencidos' },
  'actas-inasistencia': { cron: '30 8 * * 1-5', hora: 8, minuto: 30, frecuencia: 'habil', leaseMin: 30, maxRetrasoMin: 6 * 60, descripcion: 'Genera actas de inasistencia con plazo de justificativo vencido' },
} as const satisfies Record<string, DefinicionTarea>;

export type NombreTarea = keyof typeof TAREAS;
export const NOMBRES_TAREAS = Object.keys(TAREAS) as NombreTarea[];
export const esNombreTarea = (x: string): x is NombreTarea => Object.prototype.hasOwnProperty.call(TAREAS, x);

const formato = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA_TAREAS, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});
const DIAS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function partesLocales(d: Date) {
  const p = Object.fromEntries(formato.formatToParts(d).map((x) => [x.type, x.value]));
  return { anio: +p.year, mes: +p.month, dia: +p.day, hora: +p.hour, minuto: +p.minute, diaSemana: DIAS.indexOf(p.weekday) };
}

/** Instante UTC de una hora local de Buenos Aires (sin asumir el desfase: se corrige con la zona real). */
export function instanteLocal(anio: number, mes: number, dia: number, hora: number, minuto: number) {
  const t = Date.UTC(anio, mes - 1, dia, hora, minuto);
  const p = partesLocales(new Date(t));
  const visto = Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto);
  return new Date(t - (visto - t));
}

const dos = (n: number) => String(n).padStart(2, '0');

/** Última ocurrencia programada (≤ ahora) de la tarea y su ventana. */
export function ventanaVigente(def: DefinicionTarea, ahora = new Date()) {
  const hoy = partesLocales(ahora);
  for (let atras = 0; atras < 40; atras++) {
    const base = new Date(Date.UTC(hoy.anio, hoy.mes - 1, hoy.dia - atras));
    const anio = base.getUTCFullYear(), mes = base.getUTCMonth() + 1, dia = base.getUTCDate(), diaSemana = base.getUTCDay();
    if (def.frecuencia === 'habil' && (diaSemana === 0 || diaSemana === 6)) continue;
    if (def.frecuencia === 'mensual' && dia !== 1) continue;
    const programada = instanteLocal(anio, mes, dia, def.hora, def.minuto);
    if (programada > ahora) continue;
    return { ventana: def.frecuencia === 'mensual' ? `${anio}-${dos(mes)}` : `${anio}-${dos(mes)}-${dos(dia)}`, programada };
  }
  throw new Error('Sin ventana en los últimos 40 días');
}
