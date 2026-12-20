import { validarFilaIL, DatosFila, Hallazgo } from './il';
import { enLetras } from './pdf';
import { vencimientoJustificativo } from '../actas.service';

const f = (d: string) => new Date(`${d}T00:00:00Z`);
const base: DatosFila = {
  planilla: 'IL1', dni: '30123456', sexo: 'F', desde: f('2026-05-04'), hasta: f('2026-05-08'), establecimientoHasta: f('2026-05-08'),
  continua: false, sinRM: false, codigo: '1.1.1', articulo: '298 a', referencia: { articulo: '298-A', fuente: 'Fuente sintética de prueba' },
  revista: 'TITULAR', revistasVariante: ['TITULAR', 'INTERINO'], tramosCambiantes: false,
  escalafon: 'DOCENTE', codigoCargo: '166', cargo: 'Horas cátedra', instrumento: 'D 012/26', cruzaMes: false,
};
const il2: DatosFila = { ...base, planilla: 'IL2', codigo: '2.1', establecimientoHasta: null };
const bloqueos = (h: Hallazgo[]) => h.filter((x) => x.nivel === 'BLOQUEANTE');
const campos = (h: Hallazgo[]) => bloqueos(h).map((x) => x.campo);

describe('SPEC-004 · validación de filas del IL-01 / IL-02', () => {
  it('una fila correcta no tiene hallazgos', () => {
    expect(validarFilaIL(base)).toEqual([]);
    expect(validarFilaIL(il2)).toEqual([]);
  });
  it('cada hallazgo informa campo, nivel, fuente y acción', () => {
    for (const h of validarFilaIL({ ...base, dni: null, articulo: null }))
      expect(h).toEqual(expect.objectContaining({ campo: expect.any(String), nivel: expect.any(String), fuente: expect.any(String), accion: expect.any(String) }));
  });
  it.each([['IL-01', base], ['IL-02', il2]])('D01/D02 %s sin artículo o sin revista: bloqueante', (_n, fila) => {
    expect(campos(validarFilaIL({ ...fila, articulo: null }))).toContain('articulo');
    expect(campos(validarFilaIL({ ...fila, articulo: '  ' }))).toContain('articulo');
    expect(campos(validarFilaIL({ ...fila, revista: null }))).toContain('revista');
  });
  it('D03 artículo incompatible con el catálogo acreditado: error independiente del nomenclador', () => {
    const h = bloqueos(validarFilaIL({ ...base, articulo: '299' }));
    expect(h.map((x) => x.campo)).toEqual(['articulo']);
    expect(h[0].mensaje).toMatch(/298 A.*Fuente sintética/);
    // Mismo artículo en el nomenclador pero sin referencia acreditada: no se valida contra sí mismo, bloquea.
    expect(bloqueos(validarFilaIL({ ...base, referencia: null }))[0].mensaje).toMatch(/no tiene artículo acreditado/);
    // Formas equivalentes del artículo coinciden.
    expect(validarFilaIL({ ...base, articulo: '298A' })).toEqual([]);
  });
  it('código de otra planilla y revista no admitida por la variante', () => {
    expect(bloqueos(validarFilaIL({ ...base, codigo: '2.1' }))[0].mensaje).toMatch(/no corresponde al IL-01/);
    expect(bloqueos(validarFilaIL({ ...il2, codigo: '1.1.1' }))[0].mensaje).toMatch(/no corresponde al IL-02/);
    expect(bloqueos(validarFilaIL({ ...base, revista: 'SUPLENTE' }))[0].mensaje).toMatch(/revista suplente/);
  });
  it('D04 cargo no docente: omite el código sin inventarlo; docente o sin escalafón sin código: bloquea', () => {
    expect(validarFilaIL({ ...base, escalafon: 'NO_DOCENTE', codigoCargo: null })).toEqual([]);
    expect(validarFilaIL({ ...base, escalafon: 'NO_DOCENTE', codigoCargo: '155' }).map((x) => x.nivel)).toEqual(['ADVERTENCIA']);
    expect(campos(validarFilaIL({ ...base, escalafon: 'DOCENTE', codigoCargo: null }))).toEqual(['codigoCargo']);
    expect(campos(validarFilaIL({ ...base, escalafon: null, codigoCargo: null }))).toEqual(['codigoCargo']);
  });
  it('D05 IL-01: el "hasta" del establecimiento es obligatorio y se valida aparte del de RM', () => {
    expect(validarFilaIL({ ...base, establecimientoHasta: f('2026-05-20') })).toEqual([]);
    expect(campos(validarFilaIL({ ...base, establecimientoHasta: null }))).toEqual(['establecimientoHasta']);
    expect(campos(validarFilaIL({ ...base, sinRM: true }))).toEqual(['desde']);
  });
  it('D06 licencia que continúa: advertencia del criterio de mes de inicio, no bloquea', () => {
    const h = validarFilaIL({ ...base, cruzaMes: true });
    expect(h.map((x) => x.nivel)).toEqual(['ADVERTENCIA']);
  });
  it('D07 cambio de revista u horas durante la licencia: bloquea hasta aprobar la regla', () => {
    expect(bloqueos(validarFilaIL({ ...base, tramosCambiantes: true, revista: null }))[0].mensaje).toMatch(/regla de presentación/);
  });
  it('D08 fecha desconocida, DNI ambiguo o sexo sin dato: error sin completar por defecto', () => {
    expect(campos(validarFilaIL({ ...il2, desde: null }))).toEqual(['desde']);
    expect(campos(validarFilaIL({ ...il2, hasta: new Date('x') }))).toEqual(['hasta']);
    expect(campos(validarFilaIL({ ...base, desde: f('1900-01-01') }))).toEqual(['desde']);
    expect(campos(validarFilaIL({ ...base, hasta: f('2026-05-01'), establecimientoHasta: f('2026-05-01') }))).toEqual(['hasta']);
    expect(campos(validarFilaIL({ ...base, dni: '30.123.456' }))).toEqual(['dni']);
    expect(campos(validarFilaIL({ ...base, dni: '123' }))).toEqual(['dni']);
    expect(campos(validarFilaIL({ ...base, dni: null }))).toEqual(['dni']);
    expect(campos(validarFilaIL({ ...base, sexo: null }))).toEqual(['sexo']);
    expect(campos(validarFilaIL({ ...il2, instrumento: null }))).toEqual(['instrumento']);
  });
  it('licencia continua no exige fecha hasta', () => expect(validarFilaIL({ ...il2, hasta: null, continua: true })).toEqual([]));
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

describe('SPEC-004B · instructivos IL', () => {
  it('el escalafón desconocido bloquea incluso con código de cargo', () => {
    expect(campos(validarFilaIL({ ...base, escalafon:null }))).toEqual(['codigoCargo']);
  });
  it.each(['PROVISIONAL','TRANSITORIO'])('no convierte %s en T/I/S', revista => {
    expect(campos(validarFilaIL({ ...base, revista, revistasVariante:[] }))).toEqual(['revista']);
  });
  it.each(['R ', 'D 2026-01-02', 'R 01/02/2026'])('rechaza el instrumento ambiguo %s', instrumento => {
    expect(campos(validarFilaIL({ ...il2, instrumento }))).toEqual(['instrumento']);
  });
  it('preserva códigos alfanuméricos de una agrupación explícita y números con barras', () => {
    expect(validarFilaIL({ ...il2, codigo:'002/A', agrupacion:2, instrumento:'R 001/26' })).toEqual([]);
  });
  it('el hasta de RM es obligatorio aun con continuidad en la escuela', () => {
    expect(campos(validarFilaIL({ ...base, continua:true, hasta:null }))).toEqual(['hasta']);
  });
});
