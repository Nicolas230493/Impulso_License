import { validarFilaIL, FilaParaValidar } from './il';
import { enLetras } from './pdf';
import { vencimientoJustificativo } from '../actas.service';

const f = (d: string) => new Date(`${d}T00:00:00Z`);
const base: FilaParaValidar = {
  planilla: 'IL1', dni: '30123456', desde: f('2026-05-04'), hasta: f('2026-05-08'), continua: false,
  codigo: '1.1.1', articulo: '298 a', articuloVariante: '298 a', revista: 'TITULAR', revistasVariante: ['TITULAR', 'INTERINO'],
};

describe('validación de filas del IL-01 / IL-02', () => {
  it('una fila correcta no tiene problemas', () => expect(validarFilaIL(base)).toEqual([]));
  it('rechaza DNI con puntos o corto', () => {
    expect(validarFilaIL({ ...base, dni: '30.123.456' })[0]).toMatch(/DNI/);
    expect(validarFilaIL({ ...base, dni: '123' })[0]).toMatch(/DNI/);
  });
  it('rechaza fechas invertidas o fuera de rango', () => {
    expect(validarFilaIL({ ...base, hasta: f('2026-05-01') })).toContain('La fecha hasta es anterior a la fecha desde');
    expect(validarFilaIL({ ...base, desde: f('1900-01-01') })).toContain('Fecha desde inválida');
  });
  it('licencia continua no exige fecha hasta', () => expect(validarFilaIL({ ...base, hasta: null, continua: true })).toEqual([]));
  it('un código de agrupación 2 no va en el IL-01 (y viceversa)', () => {
    expect(validarFilaIL({ ...base, codigo: '2.1' }).join()).toMatch(/no corresponde al IL-01/);
    expect(validarFilaIL({ ...base, planilla: 'IL2' }).join()).toMatch(/no corresponde al IL-02/);
  });
  it('detecta artículo y revista incompatibles con el código', () => {
    expect(validarFilaIL({ ...base, articulo: '299' }).join()).toMatch(/artículo/);
    expect(validarFilaIL({ ...base, revista: 'SUPLENTE' }).join()).toMatch(/revista suplente/);
  });
});

describe('números en letras (constancias)', () => {
  it.each([[1, 'uno'], [16, 'dieciséis'], [21, 'veintiuno'], [31, 'treinta y uno'], [100, 'cien'], [101, 'ciento uno'], [500, 'quinientos'],
    [2026, 'dos mil veintiséis'], [1999, 'mil novecientos noventa y nueve']])('%i → %s', (n, t) => expect(enLetras(n)).toBe(t));
});

describe('plazo del justificativo', () => {
  it('cuenta días hábiles: ausencia del jueves con 2 días vence el lunes', () =>
    expect(vencimientoJustificativo(f('2026-05-07'), 2).toISOString().slice(0, 10)).toBe('2026-05-11'));
  it('saltea feriados', () =>
    expect(vencimientoJustificativo(f('2026-05-07'), 2, new Set(['2026-05-08'])).toISOString().slice(0, 10)).toBe('2026-05-12'));
});
