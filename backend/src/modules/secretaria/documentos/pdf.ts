/** Utilidades de PDF para los documentos de Secretaría (pdfkit). */
import PDFDocument from 'pdfkit';
import { NOMBRE_APP, PIE_INFORMES } from '../../reportes/exportar';

export const MARCA_MUESTRA = 'MUESTRA — DATOS FICTICIOS — NO OFICIAL';
export type Doc = PDFKit.PDFDocument;

/** `fecha` fija la fecha de creación del PDF: con el mismo snapshot y la misma fecha, los bytes son reproducibles. */
export function generarPdf({ titulo, fecha, muestra, ...opciones }: PDFKit.PDFDocumentOptions & { titulo: string; fecha?: Date; muestra?: boolean }, dibujar: (doc: Doc) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, ...opciones,
      info: { Title: titulo, Creator: NOMBRE_APP, Producer: NOMBRE_APP, ...(fecha ? { CreationDate: fecha, ModDate: fecha } : {}) } });
    const partes: Buffer[] = [];
    doc.on('data', (b: Buffer) => partes.push(b));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    try {
      dibujar(doc);
      // Pie en todas las páginas (dentro del margen inferior, sin agregar páginas).
      const rango = doc.bufferedPageRange();
      for (let i = rango.start; i < rango.start + rango.count; i++) {
        doc.switchToPage(i);
        const inferior = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        if (muestra) doc.font('Helvetica-Bold').fontSize(9).fillColor('#9C2424')
          .text(MARCA_MUESTRA, 0, 9, { width: doc.page.width, align:'center', lineBreak:false });
        doc.font('Helvetica').fontSize(6.5).fillColor('#6B7280')
          .text(`${NOMBRE_APP} · ${PIE_INFORMES} · Página ${i + 1} de ${rango.count}`, 40, doc.page.height - 22, { width: doc.page.width - 80, align: 'center', lineBreak: false });
        doc.page.margins.bottom = inferior;
        doc.fillColor('black');
      }
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

export interface ColumnaTabla { titulo: string; ancho: number; alinear?: 'left' | 'center' | 'right' }

export function altoFila(doc: Doc, columnas: ColumnaTabla[], celdas: string[], tamano: number, negrita=false) {
  doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamano);
  return Math.max(...celdas.map((c, i) => doc.heightOfString(c ?? '', { width: columnas[i].ancho - 4 }))) + 5;
}

/**
 * Tabla con bordes. Corta página cuando no entra la fila siguiente y repite el encabezado.
 * `alCortar` dibuja lo que va al pie de la página antes del corte (firmas, folio).
 */
export function tabla(doc: Doc, columnas: ColumnaTabla[], filas: string[][], op: { tamano?: number; x?: number; alCortar?: () => void; alNuevaPagina?: () => void } = {}) {
  const t = op.tamano ?? 7.5;
  const x0 = op.x ?? doc.page.margins.left;
  const alto = (celdas:string[], negrita=false) => altoFila(doc,columnas,celdas,t,negrita);
  const fila = (celdas: string[], negrita = false, fondo?: string) => {
    const h = alto(celdas, negrita);
    let x = x0;
    const y = doc.y;
    celdas.forEach((c, i) => {
      if (fondo) doc.rect(x, y, columnas[i].ancho, h).fillAndStroke(fondo, '#000');
      else doc.rect(x, y, columnas[i].ancho, h).stroke();
      doc.fillColor('black').font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(t)
        .text(c ?? '', x + 2, y + 2.5, { width: columnas[i].ancho - 4, align: columnas[i].alinear ?? 'left' });
      x += columnas[i].ancho;
    });
    doc.x = x0;
    doc.y = y + h;
  };
  const encabezado = () => fila(columnas.map((c) => c.titulo), true, '#E5E7EB');
  doc.lineWidth(0.5);
  encabezado();
  for (const f of filas) {
    if (doc.y + alto(f) > doc.page.height - doc.page.margins.bottom - 10) {
      op.alCortar?.();
      doc.addPage();
      op.alNuevaPagina?.();
      encabezado();
    }
    fila(f);
  }
}

// ─────────── Números y fechas en letras (constancias) ───────────

const UNIDADES = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis',
  'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];

/** Número en letras (0 a 9999), como en las constancias: "dos mil veintiséis". */
export function enLetras(n: number): string {
  if (n === 0) return 'cero';
  const partes: string[] = [];
  const miles = Math.floor(n / 1000), resto = n % 1000;
  if (miles) partes.push(miles === 1 ? 'mil' : `${enLetras(miles)} mil`);
  const cientos = Math.floor(resto / 100), dos = resto % 100;
  if (cientos) partes.push(cientos === 1 ? (dos ? 'ciento' : 'cien') : ({ 5: 'quinientos', 7: 'setecientos', 9: 'novecientos' } as Record<number, string>)[cientos] ?? `${UNIDADES[cientos]}cientos`);
  if (dos) partes.push(dos < 30 ? UNIDADES[dos] : `${DECENAS[Math.floor(dos / 10)]}${dos % 10 ? ` y ${UNIDADES[dos % 10]}` : ''}`);
  return partes.join(' ');
}

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const dmy = (f: Date | null | undefined) => (f ? `${String(f.getUTCDate()).padStart(2, '0')}/${String(f.getUTCMonth() + 1).padStart(2, '0')}/${f.getUTCFullYear()}` : '');
export const dm = (f: Date) => `${f.getUTCDate()}/${f.getUTCMonth() + 1}`;
export const fechaLarga = (f: Date) => `${f.getUTCDate()} de ${MESES[f.getUTCMonth()]} de ${f.getUTCFullYear()}`;
