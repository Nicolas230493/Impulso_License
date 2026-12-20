/**
 * Adecuación a la documentación de Secretaría: normalización de los datos tipeados a mano, estados del trámite y
 * tramos de largo tratamiento (criterios de aceptación del spec).
 */
import { parseFecha } from '../../common/fechas';
import {
  candidatosCodigoPegado, claveArticulo, formatoArticulo, letraRevista, motivoDeSigla, normalizarDni, numeroInterno, numeroRRHH,
  obligacionesMes, parsearCodigo, revistaDeTexto, serieDeMotivo,
} from './normalizacion';
import { etiquetasTramite, resumenTramos, SolicitudParaTramite } from './tramite';

type Regla = Parameters<typeof etiquetasTramite>[1]['regla'];

describe('DNI de las planillas', () => {
  it.each([12345678.5,'12.3.45678','-12345678'])('no normaliza una identidad ambigua %p',x=>{
    expect(normalizarDni(x).dni).toBeNull();
  });
  it.each([
    ['21.622.572.', '21622572'],
    ['21,622,572', '21622572'],
    [' 30 123 456 ', '30123456'],
    [21622572, '21622572'],
    ['8.123.456', '8123456'],
  ])('%p → %s', (entrada, dni) => expect(normalizarDni(entrada)).toEqual({ dni }));

  it('con un dígito de más va a revisión (no se corrige solo)', () => {
    expect(normalizarDni('227.324.272')).toEqual({ dni: null, problema: expect.stringContaining('dígitos de más') });
  });
  it('vacío, incompleto o con letras → problema', () => {
    expect(normalizarDni('').problema).toMatch(/Falta/);
    expect(normalizarDni('12.345').problema).toMatch(/incompleto/);
    expect(normalizarDni('DNI 21622572').problema).toMatch(/inválidos/);
  });
});

describe('código del nomenclador', () => {
  it('se guarda por niveles y se muestra con puntos', () => {
    expect(parsearCodigo('1.1.3')).toEqual({ agrupacion: 1, motivo: 1, variante: 3 });
    expect(parsearCodigo('2.13')).toEqual({ agrupacion: 2, motivo: 13, variante: undefined });
  });
  it('el formato pegado se rechaza', () => expect(parsearCodigo('111')).toBeNull());
  it('un código pegado ambiguo da varios candidatos (va a revisión)', () => {
    const existentes = ['1.11.3', '11.1.3', '1.1.1', '2.11.3', '2.1.13'];
    expect(candidatosCodigoPegado('1113', existentes).sort()).toEqual(['1.11.3', '11.1.3']);
    expect(candidatosCodigoPegado('111', existentes)).toEqual(['1.1.1']);
    expect(candidatosCodigoPegado('2113', existentes).sort()).toEqual(['2.1.13', '2.11.3']);
  });
});

describe('artículo', () => {
  it('las variantes tipeadas son el mismo artículo', () => {
    const claves = ['309 B1', '309-B1', '309B1', '309 -B1', '309 b1'].map(claveArticulo);
    expect(new Set(claves).size).toBe(1);
    expect(claveArticulo('304-D')).not.toBe(claveArticulo('309-D'));
  });
  it('formato de los informes', () => {
    expect(formatoArticulo('309-B1')).toBe('309 B1');
    expect(formatoArticulo('331A')).toBe('331 A');
    expect(formatoArticulo('323')).toBe('323');
  });
});

describe('siglas de la planilla mensual', () => {
  it.each([['EC', '1.1'], ['AF', '1.5'], ['LT', '1.2'], ['NAT.', '3.11'], ['pap', '2.16'], ['EXA', '2.9'], ['DEPORTIVA', '2.18']])('%s → %s', (sigla, motivo) =>
    expect(motivoDeSigla(sigla)?.motivo).toBe(motivo));
  it('CD queda sin traducir hasta que Secretaría confirme qué es', () => expect(motivoDeSigla('CD')).toBeNull());
});

describe('libro de disposiciones', () => {
  it('las justificadas (2.13) van a su propia serie', () => {
    expect(serieDeMotivo('2.13')).toBe('JUSTIFICADAS');
    expect(serieDeMotivo('1.1')).toBe('LICENCIAS');
    expect(serieDeMotivo(null)).toBe('LICENCIAS');
  });
  it('formatos interno y de RR.HH.', () => {
    expect(numeroInterno(492, 2025)).toBe('492/25');
    expect(numeroRRHH('1449', 136, 2024)).toBe('1449-136-2024');
    expect(numeroRRHH(null, 136, 2024)).toBe('136/24');
  });
});

describe('designación', () => {
  it('obligaciones del mes: horas × 4; cargo = 4', () => {
    expect(obligacionesMes({ horasCatedra: 6, esCargo: false })).toBe(24);
    expect(obligacionesMes({ horasCatedra: null, esCargo: true })).toBe(4);
  });
  it('revista en letra y desde texto', () => {
    expect(['TITULAR', 'INTERINO', 'TRANSITORIO', 'SUPLENTE'].map(letraRevista)).toEqual(['T', 'I', 'I', 'S']);
    expect(['T', 'Tit.', 'I', 'INT', 'S', 'Sup', 'x'].map(revistaDeTexto)).toEqual(['TITULAR', 'TITULAR', 'INTERINO', 'INTERINO', 'SUPLENTE', 'SUPLENTE', null]);
  });
});

describe('estados del trámite', () => {
  const base = (extra: Partial<SolicitudParaTramite> = {}): SolicitudParaTramite => ({
    estado: 'EN_REVISION', reservada: false, continua: false, fechaSolicitud: parseFecha('2026-10-01'), fechaDesde: parseFecha('2026-10-01'),
    fechaHasta: parseFecha('2026-10-05'), fechaEvento: null, motivoNomenclador: { agrupacion: 1 }, instrumentos: [], documentos: [], ...extra,
  });
  const reglaSalud: Regla = { dictamenRM: true, documentacion: [{ nombre: 'Dictamen de Reconocimientos Médicos', plazoHoras: 24, desde: 'REINTEGRO', obligatoria: true }] };
  const codigos = (s: SolicitudParaTramite, regla: Regla = reglaSalud, ahora = parseFecha('2026-10-03')) =>
    etiquetasTramite(s, { regla, ahora }).map((e) => e.codigo);

  it('licencia de salud sin SR-01 → Falta RM; con dictamen favorable, no', () => {
    expect(codigos(base())).toContain('FALTA_RM');
    expect(codigos(base({ instrumentos: [{ tipo: 'DICTAMEN', favorable: true }] }))).not.toContain('FALTA_RM');
    expect(codigos(base({ instrumentos: [{ tipo: 'DICTAMEN', favorable: false }] }))).toContain('FALTA_RM');
  });
  it('un borrador o una anulada no figuran como Falta RM', () => {
    expect(codigos(base({ estado: 'BORRADOR' }))).toEqual([]);
    expect(codigos(base({ estado: 'ANULADA' }))).toEqual([]);
  });
  it('el dictamen no se exige como adjunto: va como SR-01', () => {
    expect(codigos(base({ instrumentos: [{ tipo: 'DICTAMEN', favorable: true }] }))).toEqual([]);
  });
  it('documentación incompleta y fuera de término (examen: constancia a los 5 días del examen)', () => {
    const regla = { dictamenRM: false, documentacion: [{ nombre: 'Constancia del examen', plazoHoras: 120, desde: 'EVENTO' as const, obligatoria: true }] };
    const s = base({ motivoNomenclador: { agrupacion: 2 }, fechaEvento: parseFecha('2026-10-02') });
    expect(codigos(s, regla, parseFecha('2026-10-04'))).toEqual(['DOCUMENTACION_INCOMPLETA']);
    expect(codigos(s, regla, parseFecha('2026-10-10'))).toEqual(['DOCUMENTACION_INCOMPLETA', 'FUERA_DE_TERMINO']);
    const tarde = { ...s, documentos: [{ tipoDocumento: 'constancia del examen', createdAt: parseFecha('2026-10-09') }] };
    expect(codigos(tarde, regla)).toEqual(['FUERA_DE_TERMINO']);
    const enTermino = { ...s, documentos: [{ tipoDocumento: 'Constancia del examen', createdAt: parseFecha('2026-10-05') }] };
    expect(codigos(enTermino, regla, parseFecha('2026-10-10'))).toEqual([]);
  });
  it('reservado y continúa', () => {
    expect(codigos(base({ motivoNomenclador: { agrupacion: 2 }, reservada: true, continua: true }), null)).toEqual(['RESERVADO', 'CONTINUA']);
  });
});

describe('largo tratamiento en tramos', () => {
  const tramos = (n: number, dias = 30) => Array.from({ length: n }, (_, i) => ({
    numero: `LIC-${i + 1}`, tramo: i + 1, desde: new Date(Date.UTC(2026, 0, 1 + i * dias)), hasta: new Date(Date.UTC(2026, 0, i * dias + dias)),
    dias, estado: 'AUTORIZADA', sr01: `SR-${i + 1}`, disposicion: `${i + 1}/26`,
  }));

  it('13 tramos de 30 días: 390 acumulados, todos al 100 %', () => {
    const r = resumenTramos(tramos(13));
    expect(r.acumulado).toBe(390);
    expect(r.filas.map((f) => f.acumulado)).toEqual(Array.from({ length: 13 }, (_, i) => (i + 1) * 30));
    expect(r.pctVigente).toBe(100);
    expect(r.diasAl100).toBe(340);
  });
  it('pasado los dos años el tramo vigente es 50 %, y después del tercero excede (art. 347)', () => {
    expect(resumenTramos(tramos(1), 715).filas[0]).toMatchObject({ pctHaberes: 100, pctAlFinal: 50 });
    expect(resumenTramos(tramos(1), 715).pctVigente).toBe(50);
    expect(resumenTramos(tramos(2), 1080)).toMatchObject({ pctVigente: 0, excede: true });
  });
  it('un tramo anulado no acumula', () => {
    const t = tramos(3);
    t[1].estado = 'ANULADA';
    expect(resumenTramos(t).acumulado).toBe(60);
  });
});
