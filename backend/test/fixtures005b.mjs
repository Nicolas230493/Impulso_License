// SPEC-005B · Fixtures 100 % sintéticos (nombres y DNI inventados, rango 93.xxx.xxx). Ningún documento real.
import ExcelJS from 'exceljs';
import { randomInt } from 'node:crypto';

const ENC = ['Nombre y apellido', 'DNI', 'Cant. Cargo', 'Sit. Rev.', 'Disposición', 'Unidad Curricular', 'Año', 'Carrera', 'Días'];
const base = 93000000 + randomInt(0, 900) * 1000;
let siguiente = 0;
/** DNI sintético único dentro de la corrida. */
export const dniNuevo = () => String(base + ++siguiente);
const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const apellidoNuevo = () => 'SINTETICO' + Array.from({ length: 5 }, () => LETRAS[randomInt(0, 26)]).join('');

/** Fila de la planilla: alta 02/11/26 por defecto (mes abierto del año en curso del laboratorio). */
export function fila({ apellido = apellidoNuevo(), nombre = 'Prueba', dni = dniNuevo(), horas = 4, revista = 'I', disp, uc, anio = '1', carrera = 'PEP', alta = '02/11/26' } = {}) {
  return [`${apellido}, ${nombre}`, dni, horas, revista, disp ?? `${randomInt(1000, 9999)}/26 (${alta} - Cont)`, uc ?? `Unidad sintética ${randomInt(1, 1e9)}`, anio, carrera, horas * 4];
}

export async function planilla(filas, { mes = 'noviembre 2026', hoja = 'NOVIEMBRE 2026' } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(hoja);
  ws.addRow(['Instituto Sintético']); ws.addRow([`Mes: ${mes}`]);
  ws.addRow(['LISTADO DE ASISTENCIA POR HORAS CÁTEDRA']);
  ws.addRow(ENC);
  for (const f of filas) ws.addRow(f);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
