/**
 * SPEC-005 · Lectura segura y determinista de la planilla mensual con fixtures sintéticos (sin datos personales reales).
 * I01 mapeo reproducible · I03 instrumento convertido en fecha · I04 fechas 1900/1904, decimales y vacíos ·
 * I17 archivos maliciosos · I20 formato no soportado. Políticas de fórmulas, celdas combinadas y encabezados duplicados.
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { BadRequestException } from '@nestjs/common';
import { analizarPlanilla } from './analisis';
import { leerPlanillaMensual, MAPEO_PLANILLA, PlanillaInvalidaError } from './planilla-mensual';
import { claveFuente, contenidoFila, ImportacionService } from './importacion.service';
import { inspeccionarOoxml, ZipInseguroError } from '../../../common/zip-seguro';

const ENC = ['Nombre y apellido', 'DNI', 'Cant. Cargo', 'Sit. Rev.', 'Disposición', 'Unidad Curricular', 'Año', 'Carrera', 'Días'];
const ctx = { docentesPorDni: new Map(), carreras: new Set(['PEP']) };

async function libro(hojas: { nombre: string; filas: unknown[][]; estado?: 'hidden'; preparar?: (ws: ExcelJS.Worksheet) => void }[], prep?: (wb: ExcelJS.Workbook) => void) {
  const wb = new ExcelJS.Workbook();
  prep?.(wb);
  for (const h of hojas) {
    const ws = wb.addWorksheet(h.nombre, h.estado ? { state: h.estado } : undefined);
    h.filas.forEach((f) => ws.addRow(f));
    h.preparar?.(ws);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function alterar(buf: Buffer, cambios: (z: JSZip) => void | Promise<void>) {
  const z = await JSZip.loadAsync(buf);
  await cambios(z);
  return Buffer.from(await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

describe('SPEC-005 · lector de planilla mensual', () => {
  it('I01 · hojas múltiples con columnas en otro orden: mapeo reproducible y misma clave de fuente', async () => {
    const marzo = await libro([
      { nombre: 'MARZO 2026', filas: [['Mes: marzo 2026'], ['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA'], ENC,
        ['PRUEBA, Ana', '40.111.222', 6, 'I', '0100/26 (02/03/26 - Cont)', 'Didáctica General', '1°1', 'PEP', 24]] },
      { nombre: 'Oculta', estado: 'hidden', filas: [ENC, ['OCULTO, Uno', '20111222', 3, 'T', '1/26', 'X', '1', 'PEP', 1]] },
    ]);
    const abril = await libro([
      { nombre: 'ABRIL 2026', filas: [['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA'],
        ['DNI', 'Sit. Rev.', 'Nombre y apellido', 'Unidad Curricular', 'Disposición', 'Cant. Cargo', 'Carrera', 'Año'],
        ['40111222', 'I', 'PRUEBA,  Ana', 'Didactica  General', '0100/26 (02/03/26 - Cont)', 6, 'pep', '1°1']] },
    ]);
    const a1 = await leerPlanillaMensual(marzo), a2 = await leerPlanillaMensual(marzo), b = await leerPlanillaMensual(abril);
    expect(a1).toEqual(a2);
    expect(a1.encabezado).toMatchObject({ anio: 2026, mesNumero: 3 });
    expect(a1.filas).toHaveLength(1);
    expect(a1.avisos.some((x) => /Hoja oculta "Oculta" omitida/.test(x))).toBe(true);
    const k = (f: typeof a1.filas) => claveFuente('PLANILLA_MENSUAL', f.map(contenidoFila));
    expect(k(a1.filas)).toBe(k(b.filas));
    expect(MAPEO_PLANILLA.version).toBe(2);
  });

  it('I03 · disposición convertida en fecha o número por Excel: incidencia, sin deducir número ni fecha de alta', async () => {
    const buf = await libro([{ nombre: 'MARZO', filas: [ENC,
      ['PRUEBA, Ana', '40111222', 6, 'I', new Date(Date.UTC(2026, 2, 2)), 'Didáctica General', '1', 'PEP', 24],
      ['ENSAYO, Juan', '40111223', 4, 'S', 45000, 'Inglés I', '1', 'PEP', 16],
      ['TEXTO, Eva', '40111224', 4, 'S', '0102/26 (02/03/26 - Cont)', 'Inglés II', '1', 'PEP', 16]] }]);
    const r = await leerPlanillaMensual(buf);
    expect(r.filas[0].disposicionDudosa).toBe(true);
    expect(r.filas[0].problemas?.join()).toMatch(/convertida en fecha por Excel \(02\/03\/2026\)/);
    expect(r.filas[1].problemas?.join()).toMatch(/es un número \(45000\).*fecha serial/);
    expect(r.filas[2].problemas).toBeUndefined();
    const { items } = analizarPlanilla(r.filas, ctx);
    const [ana, juan, eva] = items;
    expect(ana.estado).toBe('CONFLICTO');
    expect(ana.datos.designaciones[0]).toMatchObject({ numeroDisposicion: null, fechaDesde: null });
    expect(juan.datos.designaciones[0]).toMatchObject({ numeroDisposicion: null, fechaDesde: null });
    expect(eva.datos.designaciones[0]).toMatchObject({ numeroDisposicion: '0102/26', fechaDesde: '2026-03-02' });
  });

  it('I04 · sistema de fechas 1904, decimales y celdas vacías', async () => {
    const fecha = new Date(Date.UTC(2026, 2, 2));
    const buf = await libro([{ nombre: 'MARZO', filas: [ENC,
      ['PRUEBA, Ana', '40111222', 3.5, 'I', fecha, 'Didáctica General', '1', 'PEP', 24],
      ['VACIO, Sin', '40111225', null, 'T', '0103/26 (02/03/26 - Cont)', 'Matemática', null, null, null]] }],
    (wb) => { wb.properties.date1904 = true; });
    const r = await leerPlanillaMensual(buf);
    expect(r.encabezado.fechas1904).toBe(true);
    expect(r.avisos.join()).toMatch(/sistema de fechas 1904/);
    // La fecha mostrada por Excel se conserva (no se desplaza 4 años) y aun así es incidencia.
    expect(r.filas[0].problemas?.join()).toMatch(/02\/03\/2026/);
    expect(r.filas[0].cantidad).toBe(3.5);
    expect(r.filas[1]).toMatchObject({ cantidad: null, anio: '', carrera: '' });
    const { items } = analizarPlanilla(r.filas, ctx);
    expect(items[0].problemas.join()).toMatch(/horas cátedra "3.5" fuera de rango/);
    expect(items[1].problemas.join()).toMatch(/horas cátedra "" fuera de rango/);
  });

  it('fórmulas: nunca se calculan; sin valor guardado o en DNI son conflicto; en otras columnas, aviso', async () => {
    const buf = await libro([{ nombre: 'MARZO', filas: [ENC], preparar: (ws) => {
      ws.addRow(['PRUEBA, Ana', { formula: 'TEXT(40111222,"0")', result: '40111222' }, { formula: '2*3', result: 6 }, 'I', '0100/26 (02/03/26 - Cont)', 'Didáctica', '1', 'PEP', 24]);
      ws.addRow(['ENSAYO, Juan', '40111223', { formula: 'A1*2' }, 'S', '0101/26 (02/03/26 - Cont)', 'Inglés I', '1', 'PEP', 16]);
    } }]);
    const r = await leerPlanillaMensual(buf);
    expect(r.filas[0].problemas?.join()).toMatch(/columna dni es una fórmula/);
    expect(r.filas[0].avisos?.join()).toMatch(/columna cantidad es una fórmula; se tomó su valor guardado "6"/);
    expect(r.filas[1].problemas?.join()).toMatch(/columna cantidad es una fórmula sin valor guardado/);
    expect(r.filas[1].cantidad).toBeNull();
  });

  it('celdas combinadas en DNI y encabezados duplicados: conflicto', async () => {
    const buf = await libro([{ nombre: 'MARZO', filas: [[...ENC, 'DNI'],
      ['PRUEBA, Ana', '40111222', 6, 'I', '0100/26 (02/03/26 - Cont)', 'Didáctica', '1', 'PEP', 24],
      ['PRUEBA, Ana', null, 4, 'I', '0101/26 (02/03/26 - Cont)', 'Taller', '1', 'PEP', 16]], preparar: (ws) => ws.mergeCells('B2:B3') }]);
    const r = await leerPlanillaMensual(buf);
    expect(r.filas[0].problemas?.join()).toMatch(/columna dni duplicada/);
    expect(r.filas[1].problemas?.join()).toMatch(/columna dni está en una celda combinada/);
  });

  it('I17 · las 50 filas de margen no permiten cargar una fila de datos adicional', async () => {
    const filas = Array.from({ length: 5001 }, (_, i) => ['ENSAYO, Ana', String(94000000 + i)]);
    const excesiva = await libro([{ nombre: 'MARZO', filas: [ENC, ...filas] }]);
    await expect(leerPlanillaMensual(excesiva)).rejects.toThrow(/excede las 5000 filas de datos/);
  }, 30_000);

  it('I17 · contenido activo, vínculos externos, rutas inseguras y libros fuera de límites: rechazo', async () => {
    const base = await libro([{ nombre: 'MARZO', filas: [ENC] }]);
    expect(() => inspeccionarOoxml(base, 'xlsx')).not.toThrow();
    const macro = await alterar(base, (z) => { z.file('xl/vbaProject.bin', Buffer.from([1, 2, 3])); });
    await expect(leerPlanillaMensual(macro)).rejects.toThrow(/Contenido activo no admitido/);
    const vinculo = await alterar(base, (z) => { z.file('xl/externalLinks/externalLink1.xml', '<externalLink/>'); });
    await expect(leerPlanillaMensual(vinculo)).rejects.toThrow(ZipInseguroError);
    const ruta = await alterar(base, (z) => { z.file('../../etc/x.xml', '<x/>'); });
    await expect(leerPlanillaMensual(ruta)).rejects.toThrow(/Ruta interna no admitida/);
    const tipos = await alterar(base, async (z) => {
      const t = await z.file('[Content_Types].xml')!.async('string');
      z.file('[Content_Types].xml', t.replace('</Types>', '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>'));
    });
    await expect(leerPlanillaMensual(tipos)).rejects.toThrow(/macros u objetos activos/);
    const docx = await alterar(base, (z) => { z.remove('xl/workbook.xml'); });
    await expect(leerPlanillaMensual(docx)).rejects.toThrow(/No es un libro de Excel/);
    const hojas = await libro(Array.from({ length: 21 }, (_, i) => ({ nombre: `H${i}`, filas: [['x']] })));
    await expect(leerPlanillaMensual(hojas)).rejects.toThrow(PlanillaInvalidaError);
    const grande = await libro([{ nombre: 'MARZO', filas: [ENC], preparar: (ws) => { ws.getCell('A5051').value = 'x'; } }]);
    await expect(leerPlanillaMensual(grande)).rejects.toThrow(/excede el tamaño admitido/);
  });

  it('I20 · PDF, CSV y libros con macros: diagnóstico explícito antes de leer (sin extracción inventada)', async () => {
    const s = new ImportacionService(null as never, null as never);
    const a = { usuarioId: 'u', institucionId: 'i' } as never;
    const caso = (originalname: string, buffer: Buffer) => s.analizarPlanilla(a, { originalname, buffer, size: buffer.length });
    await expect(caso('planilla.pdf', Buffer.from('%PDF-1.7\n'))).rejects.toThrow(/PDF no soportado: no se hace OCR/);
    await expect(caso('escaneo.xlsx', Buffer.from('%PDF-1.7\n'))).rejects.toThrow(/PDF no soportado/);
    await expect(caso('planilla.csv', Buffer.from('a;b\n'))).rejects.toThrow(/CSV no soportado/);
    await expect(caso('planilla.xlsm', await libro([{ nombre: 'M', filas: [ENC] }]))).rejects.toThrow(/macros/);
    await expect(caso('planilla.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))).rejects.toThrow(BadRequestException);
  });
});
