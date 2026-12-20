/**
 * Importadores de Secretaría con archivos sintéticos (sin datos personales reales): planilla mensual y constancias.
 */
import ExcelJS from 'exceljs';
import { crc32, deflateRawSync } from 'zlib';
import { analizarPlanilla, ContextoAnalisis } from './analisis';
import { anioDivision, fechaEnTexto, leerPlanillaMensual, separarNombre } from './planilla-mensual';
import { claveCarrera, interpretarCargo, interpretarConstancia, leerDocx, separarDisposiciones, separarFechas } from './constancia';

/** ZIP mínimo (deflate) para armar un .docx de prueba. */
export function crearZip(entradas: Record<string, string>): Buffer {
  const locales: Buffer[] = [], centrales: Buffer[] = [];
  let offset = 0;
  for (const [nombre, contenido] of Object.entries(entradas)) {
    const datos = Buffer.from(contenido, 'utf8'), comp = deflateRawSync(datos), n = Buffer.from(nombre);
    const crc = crc32(datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(datos.length, 24); central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locales.push(local, n, comp); centrales.push(central, n);
    offset += 30 + n.length + comp.length;
  }
  const dir = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(Object.keys(entradas).length, 8); fin.writeUInt16LE(Object.keys(entradas).length, 10);
  fin.writeUInt32LE(dir.length, 12); fin.writeUInt32LE(offset, 16);
  return Buffer.concat([...locales, dir, fin]);
}

const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const celda = (...parrafos: string[]) => `<w:tc>${parrafos.map(p).join('')}</w:tc>`;
const fila = (...celdas: string[]) => `<w:tr>${celdas.join('')}</w:tr>`;
export const docx = (cuerpo: string) => crearZip({
  '[Content_Types].xml': '<?xml version="1.0"?><Types/>',
  'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="w"><w:body>${cuerpo}</w:body></w:document>`,
});

async function planilla(filas: (string | number | null)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('OCTUBRE 2026');
  filas.forEach((f) => ws.addRow(f));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('planilla mensual', () => {
  const ENC = ['Nombre y apellido', 'DNI', 'Cant. Cargo', 'Sit. Rev.', 'Disposición', 'Unidad Curricular', 'Año', 'Carrera', 'Días'];

  it('lee los dos listados por el texto del encabezado, no por la posición', async () => {
    const buf = await planilla([
      ['Instituto de Educación Superior Prueba'],
      ['CUE: 220000000', null, 'CUOF: 9999'],
      ['Mes: octubre 2026', null, 'Días hábiles: 21'],
      ['LISTADO DE ASISTENCIA POR CARGOS'],
      ['Nombre y apellido', 'DNI', 'Cant. Cargo', 'Sit. Rev.', 'Disposición', 'Cargo'],
      ['PÉREZ, Ana', '30.111.222', 1, 'T', '0054/23', 'Bedel'],
      [],
      ['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA'],
      ENC,
      ['PÉREZ, Ana', '30.111.222', 6, 'I', '1655/25 (15/04/25 - Cont)', 'Didáctica General', '3°2', 'PEP', 24],
      ['GÓMEZ Luis', '28,333,444', 4, 'S', 'RES DRE IV-A', 'Inglés I', '1', 'ing', 16],
      ['Total', null, 10],
    ]);
    const r = await leerPlanillaMensual(buf);
    expect(r.encabezado).toMatchObject({ cue: '220000000', cuof: '9999', diasHabiles: 21 });
    expect(r.filas.map((f) => [f.seccion, f.dni, f.unidad, f.cantidad])).toEqual([
      ['CARGOS', '30.111.222', 'Bedel', 1],
      ['HORAS', '30.111.222', 'Didáctica General', 6],
      ['HORAS', '28,333,444', 'Inglés I', 4],
    ]);
  });

  it('interpreta nombre, año/división y la fecha dentro de la disposición', () => {
    expect(separarNombre('GARCÍA, Laura')).toEqual({ apellido: 'GARCÍA', nombre: 'Laura', dudoso: false });
    expect(separarNombre('GARCÍA PÉREZ Laura Inés')).toEqual({ apellido: 'GARCÍA PÉREZ', nombre: 'Laura Inés', dudoso: false });
    expect(separarNombre('Laura García').dudoso).toBe(true);
    expect(anioDivision('3°2')).toEqual({ anio: 3, division: '2' });
    expect(anioDivision('1')).toEqual({ anio: 1, division: null });
    expect(fechaEnTexto('1655/25 (15/04/25 - Cont)')).toBe('2025-04-15');
    expect(fechaEnTexto('2025-1455-29-1655')).toBeNull();
    expect(fechaEnTexto('01/02/25 o 02/02/25')).toBeNull();
  });

  const ctx = (extra: Partial<ContextoAnalisis> = {}): ContextoAnalisis => ({ docentesPorDni: new Map(), carreras: new Set(['PEP']), ...extra });
  const f = (fila: number, nombre: string, dni: string, extra: object = {}) => ({
    hoja: 'H', fila, seccion: 'HORAS' as const, nombreCompleto: nombre, dni, cantidad: 4, revista: 'T', disposicion: '', unidad: `Materia ${fila}`, anio: '1', carrera: 'PEP', ...extra,
  });

  it('agrupa por DNI: un docente con varias materias es un solo ítem', () => {
    const r = analizarPlanilla([f(1, 'PÉREZ, Ana', '30.111.222'), f(2, 'PEREZ, Ana', '30111222')], ctx());
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ estado: 'NUEVO', dni: '30111222' });
    expect(r.items[0].datos.designaciones).toHaveLength(2);
  });

  it('DNI mal escrito, un DNI con dos nombres o un nombre con dos DNI → conflicto (no se crea dos veces)', () => {
    const r = analizarPlanilla([
      f(1, 'PÉREZ, Ana', '227.324.272'),
      f(2, 'GÓMEZ, Luis', '28333444'), f(3, 'SOSA, Marta', '28333444'),
      f(4, 'DÍAZ, Juan', '31000001'), f(5, 'DÍAZ, Juan', '31000007'),
    ], ctx());
    expect(r.items.map((i) => i.estado)).toEqual(['CONFLICTO', 'CONFLICTO', 'CONFLICTO', 'CONFLICTO']);
    expect(r.items[0].problemas[0]).toMatch(/dígitos de más/);
    expect(r.items[1].problemas[0]).toMatch(/nombres distintos/);
    expect(r.items[2].problemas[0]).toMatch(/también con el DNI 31000007/);
    expect(r.resumen).toMatchObject({ nuevos: 0, conflictos: 4 });
  });

  it('revista no reconocida u horas fuera de rango → conflicto; carrera nueva → se informa', () => {
    const r = analizarPlanilla([f(1, 'A, B', '30000001', { revista: 'Prov' }), f(2, 'C, D', '30000002', { cantidad: 40, carrera: 'xyz' })], ctx());
    expect(r.items[0].problemas[0]).toMatch(/revista/);
    expect(r.items[1].problemas[0]).toMatch(/fuera de rango/);
    expect(r.resumen.carrerasNuevas).toEqual(['XYZ']);
  });

  it('docente existente: solo agrega las designaciones que faltan', () => {
    const docentesPorDni = new Map([['30000001', { id: 'd1', apellido: 'A', nombre: 'B', designaciones: [{ unidad: 'Materia 1', carrera: 'PEP', revista: 'TITULAR' }] }]]);
    const r = analizarPlanilla([f(1, 'A, B', '30000001'), f(2, 'A, B', '30000001')], ctx({ docentesPorDni }));
    expect(r.items[0].estado).toBe('EXISTENTE');
    expect(r.items[0].datos.designaciones.map((d) => d.existente)).toEqual([true, false]);
    expect(r.resumen.designacionesNuevas).toBe(1);
  });

  it('B13 mantiene una asignación repetida en conflicto',()=>{
    const fila=f(1,'A, B','30000001');
    const r=analizarPlanilla([fila,{...fila,fila:2}],ctx());
    expect(r.items[0].estado).toBe('CONFLICTO');
    expect(r.items[0].datos.originales).toHaveLength(2);
  });

  it('avisa si el docente supera 32 horas cátedra', () => {
    const r = analizarPlanilla(Array.from({ length: 9 }, (_, i) => f(i + 1, 'A, B', '30000001', { cantidad: 4 })), ctx());
    expect(r.items[0].datos.avisos.join(' ')).toMatch(/36 horas/);
  });
});

describe('constancias de servicios', () => {
  it('separa fechas y disposiciones concatenadas sin separador', () => {
    expect(separarFechas('01/04/2321/02/2401/07/24')).toEqual({ valores: ['2023-04-01', '2024-02-21', '2024-07-01'], ambiguo: false, resto: [] });
    expect(separarFechas('01/04/2023\n21/02/2024 Continua').valores).toEqual(['2023-04-01', '2024-02-21']);
    expect(separarFechas('01/04/2023\n21/02/2024 Continua').resto).toEqual(['Continua']);
    expect(separarDisposiciones('0054/230016/24')).toEqual({ valores: ['0054/23', '0016/24'], ambiguo: false, resto: [] });
  });

  it('años de 2 y 4 dígitos mezclados en la misma celda', () => {
    expect(separarFechas('01/04/202321/02/24').valores).toEqual(['2023-04-01', '2024-02-21']);
    expect(separarFechas('1/4/2321/2/2024').valores).toEqual(['2023-04-01', '2024-02-21']);
  });

  it('interpreta el texto del cargo', () => {
    expect(interpretarCargo('06hs. Producción Animal. 2do año. Tec. Sup. en Gestión de la Producción Agropecuaria')).toEqual({
      horas: 6, materia: 'Producción Animal', anio: 2, carrera: 'Tec. Sup. en Gestión de la Producción Agropecuaria',
    });
    expect(interpretarCargo('Bedel')).toEqual({ horas: null, materia: 'Bedel', anio: null, carrera: null });
    expect(claveCarrera('Tec. Sup. en Gestión de la Producción Agropecuaria')).toBe(claveCarrera('Tecnicatura Superior en Gestión de Producción Agropecuaria'));
  });

  it('suplente con 11 períodos en una celda: 11 períodos con sus disposiciones y fechas', () => {
    const altas: string[] = [], bajas: string[] = [], disps: string[] = [];
    for (let i = 0; i < 11; i++) {
      const anio = 2022 + Math.floor(i / 3), mes = 1 + (i % 3) * 4;
      altas.push(`01/${String(mes).padStart(2, '0')}/${String(anio).slice(2)}`);
      bajas.push(`28/${String(mes + 1).padStart(2, '0')}/${String(anio).slice(2)}`);
      disps.push(`${String(10 + i).padStart(4, '0')}/${String(anio).slice(2)}`);
    }
    const cuerpo = p('La Rectoría del Instituto de Educación Superior Prueba certifica que PÉREZ, Ana María, D.N.I. N° 30.111.222, se ha desempeñado en este establecimiento en los siguientes períodos:')
      + `<w:tbl>${fila(celda('Cargos'), celda('Sit. Rev.'), celda('Disp. N° Alta'), celda('Alta'), celda('Baja'))}`
      + fila(celda('04hs. Inglés I. 1er año. Prof. de Inglés'), celda('Suplente'), celda(disps.join('')), celda(altas.join('')), celda(bajas.join('')))
      + '</w:tbl>'
      + p('En el ítem CONTINUA para el InSSSeP debe decir hasta la Primera Obligación Concurrente del año 2027');
    const c = interpretarConstancia(leerDocx(docx(cuerpo)));
    expect(c).toMatchObject({ dni: '30111222', apellidoNombre: 'PÉREZ, Ana María', tipo: 'SUPLENTE', problemas: [] });
    expect(c.cargos).toHaveLength(1);
    expect(c.cargos[0]).toMatchObject({ horas: 4, materia: 'Inglés I', anio: 1, revista: 'SUPLENTE', problemas: [] });
    expect(c.cargos[0].periodos).toHaveLength(11);
    expect(c.cargos[0].periodos[0]).toEqual({ alta: '2022-01-01', baja: '2022-02-28', dispAlta: '0010/22', dispBaja: null, hastaPrimeraObligacion: false });
    expect(c.cargos[0].periodos[10]).toMatchObject({ alta: '2025-05-01', dispAlta: '0020/25' });
  });

  it('una sola columna Alta/Baja alternada, con la última abierta ("Continua")', () => {
    const cuerpo = p('certifica que GÓMEZ, Luis, D.N.I. N° 28.333.444, se ha desempeñado')
      + `<w:tbl>${fila(celda('Cargos'), celda('Sit. Rev.'), celda('Disp. N° Alta / Baja'), celda('Alta / Baja'))}`
      + fila(celda('Bedel'), celda('Titular'), celda('0054/23', '0016/24', '0100/24'), celda('01/04/23', '21/02/24', '01/07/24', 'Continua'))
      + '</w:tbl>';
    const c = interpretarConstancia(leerDocx(docx(cuerpo)));
    expect(c.cargos[0].periodos).toEqual([
      { alta: '2023-04-01', baja: '2024-02-21', dispAlta: '0054/23', dispBaja: '0016/24', hastaPrimeraObligacion: false },
      { alta: '2024-07-01', baja: null, dispAlta: '0100/24', dispBaja: null, hastaPrimeraObligacion: true },
    ]);
  });

  it('sin DNI ni tabla reconocible → problemas (va a revisión)', () => {
    const c = interpretarConstancia(leerDocx(docx(p('Documento sin formato'))));
    expect(c.problemas.join(' ')).toMatch(/DNI/);
    expect(c.problemas.join(' ')).toMatch(/tabla de cargos/);
  });

  it('un archivo que no es .docx se rechaza', () => {
    expect(() => leerDocx(crearZip({ 'otro.xml': '<x/>' }))).toThrow(/Word/);
  });
});
