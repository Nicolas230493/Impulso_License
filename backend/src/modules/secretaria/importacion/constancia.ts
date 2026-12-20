/**
 * Lector de las constancias de servicios prestados (.docx). Cada constancia es el historial de designaciones de un
 * docente: la fuente del legajo y de la antigüedad.
 *
 * Problemas conocidos (spec): fechas y disposiciones concatenadas en una celda sin separador
 * (`01/04/2321/02/2401/07/24`), nombres de archivo que no coinciden con el documento (la clave es el DNI) y carreras
 * abreviadas de muchas formas. Los .doc (Word 97) no se leen: hay que guardarlos como .docx.
 */
import { leerEntradaZip } from '../../../common/zip-seguro';
import { normalizarDni, revistaDeTexto } from '../normalizacion';
import { sinTildes } from './planilla-mensual';

export interface DocxLeido { parrafos: string[]; tablas: string[][][] }

/** SPEC-005 · Mapeo versionado de la constancia de servicios prestados (.docx). Cambiar una regla exige versión nueva. */
export const MAPEO_CONSTANCIA = {
  tipo: 'CONSTANCIA_SERVICIOS' as const,
  version: 1,
  nombre: 'Constancia de servicios prestados (.docx)',
  definicion: {
    identidad: '"Certifica que … D.N.I. N° …": DNI normalizado sin cambiar dígitos; nombre tal como figura',
    tabla: 'Primera tabla con columnas cargo y alta/baja/desde',
    cargo: '"N hs" horas cátedra · "N° año" · materia · carrera (alias revisables contra Estructura, nunca se crean por conjetura)',
    fechas: 'dd/mm/aa o dd/mm/aaaa; concatenadas sin separador → se separan solo si la partición es única; si no, conflicto',
    continuidad: '"continúa", "a la fecha", "actualidad", "primera obligación" → baja abierta',
    revista: 'T/I/S según catálogo; sin valor por defecto',
    formatos: { docx: 'texto y tablas, sin ejecutar contenido', doc: 'no soportado (Word 97-2003): guardar como .docx', pdf: 'no soportado (sin OCR)' },
    tipoConstancia: 'INSSSEP → suplente; "traslado transitorio" → traslado; resto normal',
  },
};

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodificar = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTIDADES[e] ?? m);

/** Párrafos y tablas de un .docx. Dentro de una celda, los párrafos se separan con salto de línea. */
export function leerDocx(archivo: Buffer): DocxLeido {
  const xml = leerEntradaZip(archivo, 'word/document.xml');
  if (!xml) throw new Error('El archivo no es un documento de Word (.docx)');
  const texto = xml.toString('utf8');
  const parrafos: string[] = [];
  const tablas: string[][][] = [];
  const pila: { filas: string[][]; fila: string[] | null; celda: string[] | null }[] = [];
  let parrafo: string | null = null;
  const re = /<(\/?)w:(tbl|tr|tc|p|t|tab|br|cr)\b([^>]*?)(\/?)>|([^<]+)/g;
  let enTexto = false;
  for (let m = re.exec(texto); m; m = re.exec(texto)) {
    const [, cierre, tag, , autocierre, contenido] = m;
    if (contenido !== undefined) { if (enTexto && parrafo !== null) parrafo += decodificar(contenido); continue; }
    const tabla = pila[pila.length - 1];
    if (tag === 't') { enTexto = !cierre && !autocierre; continue; }
    if ((tag === 'tab' || tag === 'br' || tag === 'cr') && parrafo !== null) { parrafo += tag === 'tab' ? '\t' : '\n'; continue; }
    if (tag === 'p') {
      if (!cierre && !autocierre) parrafo = '';
      else if (parrafo !== null || autocierre) {
        const t = (parrafo ?? '').trim();
        if (tabla?.celda) tabla.celda.push(t);
        else if (t) parrafos.push(t);
        parrafo = null;
      }
      continue;
    }
    if (tag === 'tbl') { if (!cierre) pila.push({ filas: [], fila: null, celda: null }); else { const t = pila.pop(); if (t) tablas.push(t.filas); } continue; }
    if (!tabla) continue;
    if (tag === 'tr') { if (!cierre) tabla.fila = []; else if (tabla.fila) { tabla.filas.push(tabla.fila); tabla.fila = null; } continue; }
    if (tag === 'tc') { if (!cierre) tabla.celda = []; else if (tabla.celda) { tabla.fila?.push(tabla.celda.filter(Boolean).join('\n')); tabla.celda = null; } }
  }
  return { parrafos, tablas };
}

// ─────────── Fechas y disposiciones concatenadas ───────────

const ANIO = (a: string) => (a.length === 2 ? 2000 + Number(a) : Number(a));
function fechaValida(d: string, m: string, a: string): string | null {
  const f = new Date(Date.UTC(ANIO(a), Number(m) - 1, Number(d)));
  return f.getUTCDate() === Number(d) && f.getUTCMonth() === Number(m) - 1 && f.getUTCFullYear() >= 1950 && f.getUTCFullYear() <= 2100 ? f.toISOString().slice(0, 10) : null;
}

/**
 * Todas las formas de partir un texto sin separadores en una secuencia de tokens válidos. Se usa para las fechas
 * (`01/04/2321/02/24` → 01/04/23, 21/02/24) y para las disposiciones (`0054/230016/24`). Con más de una forma, es ambiguo.
 */
function particiones<T>(s: string, token: RegExp, valor: (m: RegExpExecArray) => T | null, limite = 8): T[][] {
  const memo = new Map<number, T[][]>();
  const desde = (i: number): T[][] => {
    if (i === s.length) return [[]];
    if (memo.has(i)) return memo.get(i)!;
    const r: T[][] = [];
    const resto = s.slice(i);
    for (let largo = resto.length; largo > 0 && r.length < limite; largo--) {
      const m = token.exec(resto.slice(0, largo));
      if (!m || m[0].length !== largo) continue;
      const v = valor(m);
      if (v === null) continue;
      for (const cola of desde(i + largo)) r.push([v, ...cola]);
    }
    memo.set(i, r);
    return r;
  };
  return desde(0);
}

const FECHA = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/;
const DISPOSICION = /^(\d{1,5}\/\d{2}(?:\d{2})?)$/;

export type Token<T> = { valores: T[]; ambiguo: boolean; resto: string[] };

/** Separa un texto de celda en tokens; lo que no es token (p. ej. "Continua") queda en `resto`. */
function separar<T>(texto: string, token: RegExp, valor: (m: RegExpExecArray) => T | null): Token<T> {
  const valores: T[] = [];
  const resto: string[] = [];
  let ambiguo = false;
  for (const trozo of texto.split(/[\n\t;]+|\s{2,}|\s+[-–]\s+|\s+(?=[A-Za-z])|(?<=[A-Za-z.])\s+/).map((t) => t.trim()).filter(Boolean)) {
    const compacto = trozo.replace(/\s+/g, '');
    if (!/^[\d/]+$/.test(compacto)) { resto.push(trozo); continue; }
    const p = particiones(compacto, token, valor);
    if (!p.length) { resto.push(trozo); continue; }
    if (p.length > 1 && new Set(p.map((x) => JSON.stringify(x))).size > 1) ambiguo = true;
    valores.push(...p[0]);
  }
  return { valores, ambiguo, resto };
}

export const separarFechas = (texto: string) => separar(texto, FECHA, (m) => fechaValida(m[1], m[2], m[3]));
export const separarDisposiciones = (texto: string) =>
  separar(texto, DISPOSICION, (m) => {
    const [num, anio] = m[1].split('/');
    if (/^0+$/.test(num) || (anio.length === 4 && !/^(19|20)/.test(anio))) return null;
    return m[1];
  });

// ─────────── Constancia ───────────

export interface PeriodoConstancia { alta: string; baja: string | null; dispAlta: string | null; dispBaja: string | null; hastaPrimeraObligacion: boolean }

export interface CargoConstancia {
  texto: string;
  horas: number | null;
  materia: string;
  anio: number | null;
  carreraTexto: string | null;
  revista: 'TITULAR' | 'INTERINO' | 'SUPLENTE' | null;
  periodos: PeriodoConstancia[];
  problemas: string[];
}

export interface ConstanciaLeida {
  apellidoNombre: string | null;
  dni: string | null;
  tipo: 'NORMAL' | 'SUPLENTE' | 'TRASLADO_TRANSITORIO';
  cargos: CargoConstancia[];
  problemas: string[];
}

/** "06hs. Producción Animal. 2do año. Tec. Sup. en Gestión de la Producción Agropecuaria" → horas, materia, año y carrera. */
export function interpretarCargo(texto: string) {
  const t = texto.replace(/\s+/g, ' ').trim();
  const horas = /^(\d{1,2})\s*h(?:s|oras)?\.?\s*/i.exec(t);
  let resto = horas ? t.slice(horas[0].length) : t;
  const anio = /(\d)\s*(?:°|º|er|ero|do|ro|to|mo|vo|no)?\s*a[ñn]o\.?/i.exec(resto);
  let materia = resto, carrera: string | null = null;
  if (anio) {
    materia = resto.slice(0, anio.index);
    carrera = resto.slice(anio.index + anio[0].length).replace(/^[\s.,-]+/, '').trim() || null;
  }
  materia = materia.replace(/[\s.,-]+$/, '').trim();
  resto = '';
  return { horas: horas ? Number(horas[1]) : null, materia: materia || t, anio: anio ? Number(anio[1]) : null, carrera };
}

const esAbierta = (t: string) => /contin|primera obligaci|actualidad|a la fecha/i.test(t);

function columnas(encabezado: string[]) {
  const c = encabezado.map((x) => sinTildes(x));
  const idx = (re: RegExp) => c.findIndex((x) => re.test(x));
  const disp = c.map((x, i) => (/disp|res(ol)?\b|instrumento/.test(x) ? i : -1)).filter((i) => i >= 0);
  const fechas = c.map((x, i) => (/(^|\W)(alta|baja)(\W|$)|desde|hasta|fecha/.test(x) && !/disp/.test(x) ? i : -1)).filter((i) => i >= 0);
  return { cargo: idx(/cargo/), revista: idx(/sit|revista/), disp, fechas, nombres: c };
}

/** Arma los períodos de una fila. Con una sola columna de fechas, se alternan alta y baja. */
function periodosDeFila(celdas: string[], col: ReturnType<typeof columnas>): { periodos: PeriodoConstancia[]; problemas: string[] } {
  const problemas: string[] = [];
  let altas: string[] = [], bajas: (string | null)[] = [], abierta = false;
  const fechas = col.fechas.map((i) => ({ nombre: col.nombres[i], ...separarFechas(celdas[i] ?? '') }));
  if (fechas.some((f) => f.ambiguo)) problemas.push('Fechas concatenadas con más de una lectura posible');
  abierta = fechas.some((f) => f.resto.some(esAbierta));
  if (fechas.length >= 2) {
    const alta = fechas.find((f) => /alta|desde/.test(f.nombre)) ?? fechas[0];
    const baja = fechas.find((f) => f !== alta) ?? fechas[1];
    altas = alta.valores; bajas = baja.valores;
  } else if (fechas.length === 1) {
    const v = fechas[0].valores;
    altas = v.filter((_, i) => i % 2 === 0); bajas = v.filter((_, i) => i % 2 === 1);
  }
  if (!altas.length) return { periodos: [], problemas: [...problemas, 'Sin fechas de alta reconocibles'] };
  if (bajas.length > altas.length || altas.length - bajas.length > 1) problemas.push(`Hay ${altas.length} altas y ${bajas.length} bajas: revisar los períodos`);
  if (altas.length - bajas.length === 1) bajas = [...bajas, null];
  else if (abierta) problemas.push('Dice "continúa" pero todos los períodos tienen baja');

  const disps = col.disp.map((i) => ({ nombre: col.nombres[i], ...separarDisposiciones(celdas[i] ?? '') }));
  if (disps.some((d) => d.ambiguo)) problemas.push('Disposiciones concatenadas con más de una lectura posible');
  let dAlta: (string | null)[] = [], dBaja: (string | null)[] = [];
  if (disps.length >= 2) {
    const a = disps.find((d) => /alta/.test(d.nombre)) ?? disps[0];
    const b = disps.find((d) => d !== a) ?? disps[1];
    dAlta = a.valores; dBaja = b.valores;
  } else if (disps.length === 1) {
    const v = disps[0].valores;
    if (v.length === altas.length * 2 || v.length === altas.length * 2 - 1) { dAlta = v.filter((_, i) => i % 2 === 0); dBaja = v.filter((_, i) => i % 2 === 1); }
    else if (v.length === altas.length) dAlta = v;
    else if (v.length) problemas.push(`${v.length} disposiciones para ${altas.length} períodos: revisar`);
  }
  const periodos = altas.map((alta, i) => {
    if(i>0 && (!bajas[i-1] || bajas[i-1]!>=alta)) problemas.push('Solapamiento o fechas fuera de orden');
    const baja = bajas[i] ?? null;
    if (baja && baja < alta) problemas.push(`Período ${i + 1}: la baja (${baja}) es anterior al alta (${alta})`);
    const ultimo = i === altas.length - 1;
    return { alta, baja, dispAlta: dAlta[i] ?? null, dispBaja: dBaja[i] ?? null, hastaPrimeraObligacion: ultimo && !baja && abierta };
  });
  return { periodos, problemas };
}

export function interpretarConstancia(doc: DocxLeido): ConstanciaLeida {
  const problemas: string[] = [];
  const todo = [...doc.parrafos, ...doc.tablas.flat(2)].join(' ');
  const cert = /certifica\s+que\s+(?:el\s+|la\s+)?(?:prof(?:esor|esora)?\.?\s+|sr\.?a?\s+)?(.+?)[,\s]+d\.?\s*n\.?\s*i\.?\s*(?:n\s*[°º.]?\s*)?([\d.\s,]{7,14})/i.exec(todo);
  const dni = cert ? normalizarDni(cert[2].trim().replace(/,$/,'')) : { dni: null, problema: 'No se encontró el DNI en el texto de la constancia' };
  if (dni.problema) problemas.push(dni.problema);
  const tipo = /inssep|insssep/i.test(todo) ? 'SUPLENTE' : /tras(?:lado)?\.?\s*transit/i.test(todo) ? 'TRASLADO_TRANSITORIO' : 'NORMAL';

  const cargos: CargoConstancia[] = [];
  for (const tabla of doc.tablas) {
    const iEnc = tabla.findIndex((f) => f.some((c) => /cargo/i.test(c)) && f.some((c) => /alta|baja|desde/i.test(sinTildes(c))));
    if (iEnc < 0) continue;
    const col = columnas(tabla[iEnc]);
    if (col.cargo < 0 || !col.fechas.length) { problemas.push('Tabla de cargos sin columnas reconocibles'); continue; }
    for (const fila of tabla.slice(iEnc + 1)) {
      const texto = (fila[col.cargo] ?? '').replace(/\s+/g, ' ').trim();
      if (!texto) continue;
      const c = interpretarCargo(texto);
      const revistaTexto = col.revista >= 0 ? fila[col.revista] ?? '' : '';
      const revista = revistaDeTexto(revistaTexto);
      const p = periodosDeFila(fila, col);
      if (!revista) p.problemas.push(`Situación de revista "${revistaTexto}" no reconocida`);
      cargos.push({ texto, horas: c.horas, materia: c.materia, anio: c.anio, carreraTexto: c.carrera, revista, periodos: p.periodos, problemas: p.problemas });
    }
  }
  if (!cargos.length) problemas.push('No se encontró la tabla de cargos (Cargos / Sit. Rev. / Disp. / Alta / Baja)');
  return { apellidoNombre: cert ? cert[1].replace(/\s+/g, ' ').trim() : null, dni: dni.dni, tipo, cargos, problemas };
}

/** Normaliza un nombre de carrera para compararlo con las cargadas ("Tec. Sup. en Gestión…" ≈ "Tecnicatura Superior en Gestión…"). */
export function claveCarrera(texto: string) {
  return sinTildes(texto)
    .replace(/\btec\.?\b|\btecnicatura\b/g, 'tecnicatura')
    .replace(/\bsup\.?\b|\bsuperior\b/g, 'superior')
    .replace(/\bprof\.?\b|\bprofesorado\b/g, 'profesorado')
    .replace(/\bed\.?\b|\beducacion\b/g, 'educacion')
    .replace(/\b(en|de|del|la|el|para|y)\b/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
