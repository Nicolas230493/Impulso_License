import { ConflictException } from '@nestjs/common';
import { consumoNeto } from '../licencias/saldos';
import { canonico, comparar, huella, Resumen } from './cierres.service';
import { claveMes, diasPorMes, exigirMesesAbiertos, intervaloEfectivo, limitesMes, mesCerrado, mesTerminado } from './periodo';

const d = (x: string) => new Date(x + 'T00:00:00Z');

describe('SPEC-003 · períodos mensuales', () => {
  it('reparte días civiles por mes (corte entre meses, bisiesto y año)', () => {
    expect(diasPorMes(d('2026-03-28'), d('2026-04-03'))).toEqual([{ mes: '2026-03', dias: 4 }, { mes: '2026-04', dias: 3 }]);
    expect(diasPorMes(d('2028-02-27'), d('2028-03-01'))).toEqual([{ mes: '2028-02', dias: 3 }, { mes: '2028-03', dias: 1 }]);
    expect(diasPorMes(d('2026-12-31'), d('2027-01-01')).map((x) => x.mes)).toEqual(['2026-12', '2027-01']);
    expect(diasPorMes(d('2026-05-02'), d('2026-05-01'))).toEqual([]);
  });

  it('límites, clave y mes terminado', () => {
    expect(claveMes(2026, 3)).toBe('2026-03');
    expect(limitesMes(2026, 2)).toEqual({ desde: d('2026-02-01'), hasta: d('2026-02-28') });
    expect(mesTerminado(2026, 11, d('2026-12-01'))).toBe(true);
    expect(mesTerminado(2026, 11, d('2026-11-30'))).toBe(false);
  });

  it('intervalo efectivo: estados efectivos, reincorporación y cese sin días', () => {
    const base = { fechaDesde: d('2026-03-02'), fechaHasta: d('2026-03-10'), diasComputados: 9 };
    expect(intervaloEfectivo({ ...base, estado: 'EN_REVISION' })).toBeNull();
    expect(intervaloEfectivo({ ...base, estado: 'AUTORIZADA' })).toEqual({ desde: d('2026-03-02'), hasta: d('2026-03-10') });
    expect(intervaloEfectivo({ ...base, estado: 'FINALIZADA' }, d('2026-03-06'))?.hasta).toEqual(d('2026-03-05'));
    expect(intervaloEfectivo({ ...base, estado: 'FINALIZADA' }, d('2026-03-02'))).toBeNull();
    expect(intervaloEfectivo({ ...base, estado: 'CANCELADA_CESE', diasComputados: 0 })).toBeNull();
  });

  it('consumo neto: solo solicitudes efectivas del nomenclador', () => {
    const s = { estado: 'AUTORIZADA' as const, diasComputados: 4, motivoId: 'm', origen: 'SOLICITUD' as const };
    expect(consumoNeto(s)).toBe(4);
    expect(consumoNeto({ ...s, estado: 'ANULADA' })).toBe(0);
    expect(consumoNeto({ ...s, origen: 'AUTOMATICA' })).toBe(0);
    expect(consumoNeto({ ...s, motivoId: null })).toBe(0);
  });

  it('traduce la invariante de la base a 409 con el período', async () => {
    expect(mesCerrado(new Error('ERROR: MES_CERRADO 2026-02'))).toBe('2026-02');
    expect(mesCerrado({ meta: { message: 'MES_CERRADO 2025-12' } })).toBe('2025-12');
    expect(mesCerrado(new Error('otro'))).toBeNull();
    const tx = { $executeRaw: jest.fn().mockRejectedValue(new Error('MES_CERRADO 2026-02')) };
    await expect(exigirMesesAbiertos(tx as never, 'i', d('2026-02-01'), d('2026-02-02'))).rejects.toBeInstanceOf(ConflictException);
    await expect(exigirMesesAbiertos(tx as never, 'i', null, null)).resolves.toBeUndefined();
  });
});

describe('SPEC-003 · resumen del cierre', () => {
  it('huella independiente del orden de claves (JSONB)', () => {
    expect(canonico({ b: 1, a: [{ d: 2, c: null }] })).toBe('{"a":[{"c":null,"d":2}],"b":1}');
    expect(huella({ a: 1, b: { c: 2 } })).toBe(huella({ b: { c: 2 }, a: 1 }));
    expect(huella({ a: 1 })).not.toBe(huella({ a: 2 }));
  });

  it('diferencias entre revisiones: totales, licencias y fuentes', () => {
    const r = (licencias: { id: string; numero: string; diasEnMes: number }[], presentes: number, eventos: string[] = []) =>
      ({ obligaciones: { presentes }, licencias, fuentes: { eventos, asistencias: { huella: String(presentes) } } }) as unknown as Resumen;
    const x = comparar(r([{ id: '1', numero: 'A', diasEnMes: 2 }, { id: '2', numero: 'B', diasEnMes: 1 }], 3),
      r([{ id: '1', numero: 'A', diasEnMes: 1 }, { id: '3', numero: 'C', diasEnMes: 4 }], 4, ['e@2']));
    expect(x.obligaciones).toEqual({ presentes: { antes: 3, despues: 4 } });
    expect(x.licencias).toEqual({ agregadas: ['C'], quitadas: ['B'], modificadas: ['A'] });
    expect([x.asistencias, x.calendario, x.requiereRectificacion]).toEqual([true, true, true]);
  });
});
