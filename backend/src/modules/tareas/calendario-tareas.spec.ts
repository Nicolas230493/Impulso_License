import { instanteLocal, NOMBRES_TAREAS, TAREAS, ventanaVigente } from './calendario-tareas';

const ba = (s: string) => new Date(s + '-03:00');

describe('ventanas de tareas (SPEC-007 INF-005)', () => {
  it('Buenos Aires es UTC-3', () => expect(instanteLocal(2026, 12, 20, 7, 0).toISOString()).toBe('2026-12-20T10:00:00.000Z'));
  it('diaria: antes de la hora usa el día anterior; después, el actual', () => {
    const d = TAREAS['alertas-licencias'];
    expect(ventanaVigente(d, ba('2026-12-20T06:59:00')).ventana).toBe('2026-12-19');
    expect(ventanaVigente(d, ba('2026-12-20T07:00:00')).ventana).toBe('2026-12-20');
    expect(ventanaVigente(d, ba('2026-12-20T07:00:00')).programada.toISOString()).toBe('2026-12-20T10:00:00.000Z');
  });
  it('hábil: el fin de semana sigue siendo la ventana del viernes', () => {
    const d = TAREAS['actas-inasistencia'];
    expect(ventanaVigente(d, ba('2026-12-19T12:00:00')).ventana).toBe('2026-12-18'); // sábado
    expect(ventanaVigente(d, ba('2026-12-21T08:00:00')).ventana).toBe('2026-12-18'); // lunes antes de 8:30
    expect(ventanaVigente(d, ba('2026-12-21T08:30:00')).ventana).toBe('2026-12-21');
  });
  it('mensual: ventana AAAA-MM desde el día 1 a la hora', () => {
    const d = TAREAS['estadistica-mensual'];
    expect(ventanaVigente(d, ba('2027-01-01T06:00:00')).ventana).toBe('2026-12');
    expect(ventanaVigente(d, ba('2027-01-01T07:00:00')).ventana).toBe('2027-01');
    expect(ventanaVigente(d, ba('2027-01-31T23:00:00')).ventana).toBe('2027-01');
  });
  it('medianoche UTC no cambia el día local', () => {
    expect(ventanaVigente(TAREAS['purgar-sesiones'], new Date('2026-12-21T01:00:00Z')).ventana).toBe('2026-12-20');
  });
  it('inventario: seis tareas con cron coherente', () => {
    expect(NOMBRES_TAREAS).toHaveLength(6);
    for (const n of NOMBRES_TAREAS) {
      const t = TAREAS[n];
      const [m, h] = t.cron.split(' ');
      expect([+m, +h]).toEqual([t.minuto, t.hora]);
    }
  });
});
