/**
 * Análisis de una planilla mensual antes de importarla. Agrupa por DNI (la clave confiable), detecta los errores
 * típicos de las planillas tipeadas a mano y arma la cola de revisión. Nunca corrige solo un conflicto.
 */
import { normalizarDni, revistaDeTexto } from '../normalizacion';
import { anioDivision, FilaPlanilla, fechaEnTexto, numeroDisposicion, Seccion, separarNombre, sinTildes } from './planilla-mensual';

export interface DesignacionImportada {
  fila: number;
  seccion: Seccion;
  unidad: string;
  horas: number | null;
  revista: 'TITULAR' | 'INTERINO' | 'SUPLENTE' | null;
  disposicion: string;
  numeroDisposicion: string | null;
  fechaDesde: string | null;
  anio: number | null;
  division: string | null;
  carrera: string | null;
  existente?: boolean;
}

export interface ItemAnalizado {
  fila: number;
  dni: string | null;
  estado: 'NUEVO' | 'EXISTENTE' | 'CONFLICTO';
  problemas: string[];
  datos: {
    nombreCompleto: string;
    apellido: string;
    nombre: string;
    filas: number[];
    originales: FilaPlanilla[];
    designaciones: DesignacionImportada[];
    avisos: string[];
    docenteId?: string;
  };
}

export interface DocenteExistente {
  id: string;
  apellido: string;
  nombre: string;
  designaciones: { unidad: string; carrera: string | null; revista: string }[];
}

export interface ContextoAnalisis {
  docentesPorDni: Map<string, DocenteExistente>;
  carreras: Set<string>;
}

export const claveNombre = (n: string) => sinTildes(n).replace(/[^a-z ]/g, '').split(/\s+/).filter(Boolean).sort().join(' ');
const claveDesignacion = (d: { unidad: string; carrera: string | null; revista: string | null }) =>
  `${sinTildes(d.unidad)}|${(d.carrera ?? '').toUpperCase()}|${d.revista ?? ''}`;

export function analizarPlanilla(filas: FilaPlanilla[], ctx: ContextoAnalisis) {
  const porClave = new Map<string, { filas: FilaPlanilla[]; dni: string | null; problemas: string[] }>();
  for (const f of filas) {
    const n = normalizarDni(f.dni);
    // Sin DNI válido, la fila no se puede agrupar con seguridad: va sola a revisión.
    const clave = n.dni ?? `sin-dni:${f.hoja}:${f.fila}`;
    const g = porClave.get(clave) ?? { filas: [], dni: n.dni, problemas: n.problema ? [`Fila ${f.fila}: ${n.problema}`] : [] };
    g.filas.push(f);
    porClave.set(clave, g);
  }

  // Un mismo nombre con dos DNI distintos (varía un dígito entre planillas).
  const dnisPorNombre = new Map<string, Set<string>>();
  for (const g of porClave.values())
    for (const f of g.filas) {
      if (!g.dni) continue;
      const k = claveNombre(f.nombreCompleto);
      dnisPorNombre.set(k, (dnisPorNombre.get(k) ?? new Set()).add(g.dni));
    }

  const carrerasNuevas = new Set<string>();
  const items: ItemAnalizado[] = [];
  for (const g of porClave.values()) {
    const problemas = [...g.problemas];
    const avisos: string[] = [];
    const nombres = [...new Set(g.filas.map((f) => f.nombreCompleto).filter(Boolean))];
    if (new Set(nombres.map(claveNombre)).size > 1) problemas.push(`El mismo DNI aparece con nombres distintos: ${nombres.join(' / ')}`);
    const nombreCompleto = nombres[0] ?? '';
    const otros = [...(dnisPorNombre.get(claveNombre(nombreCompleto)) ?? [])].filter((d) => d !== g.dni);
    if (g.dni && otros.length) problemas.push(`${nombreCompleto} aparece también con el DNI ${otros.join(', ')}`);
    const partes = separarNombre(nombreCompleto);
    if (partes.dudoso) avisos.push(`Verificar apellido y nombre: "${nombreCompleto}"`);

    const existente = g.dni ? ctx.docentesPorDni.get(g.dni) : undefined;
    if (existente && claveNombre(`${existente.apellido} ${existente.nombre}`) !== claveNombre(nombreCompleto))
      problemas.push(`El DNI ${g.dni} ya está cargado como ${existente.apellido}, ${existente.nombre}`);
    const yaCargadas = new Set((existente?.designaciones ?? []).map(claveDesignacion));

    const designaciones: DesignacionImportada[] = g.filas.map((f) => {
      // SPEC-005: hallazgos de lectura de celdas (fórmulas, fechas, combinadas, encabezados duplicados).
      problemas.push(...(f.problemas ?? []));
      avisos.push(...(f.avisos ?? []));
      const revista = revistaDeTexto(f.revista);
      if (!revista) problemas.push(`Fila ${f.fila}: situación de revista "${f.revista}" no reconocida`);
      if (f.seccion === 'HORAS' && (f.cantidad === null || !Number.isInteger(f.cantidad) || f.cantidad < 1 || f.cantidad > 30))
        problemas.push(`Fila ${f.fila}: horas cátedra "${f.cantidad ?? ''}" fuera de rango (1 a 30)`);
      if (!f.unidad) problemas.push(`Fila ${f.fila}: falta la unidad curricular o el cargo`);
      const carrera = f.carrera ? f.carrera.toUpperCase().replace(/\s+/g, ' ') : null;
      if (carrera && !ctx.carreras.has(carrera)) carrerasNuevas.add(carrera);
      const { anio, division } = anioDivision(f.anio);
      if (f.anio && anio === null) avisos.push(`Fila ${f.fila}: año "${f.anio}" no interpretado`);
      const d: DesignacionImportada = {
        fila: f.fila, seccion: f.seccion, unidad: f.unidad, horas: f.seccion === 'HORAS' ? f.cantidad : null, revista,
        // Una disposición convertida en fecha/número por Excel no se interpreta (ni número ni fecha de alta).
        disposicion: f.disposicion, numeroDisposicion: f.disposicionDudosa ? null : numeroDisposicion(f.disposicion),
        fechaDesde: f.disposicionDudosa ? null : fechaEnTexto(f.disposicion), anio, division, carrera,
      };
      d.existente = yaCargadas.has(claveDesignacion(d));
      return d;
    });
    // La misma materia repetida en la planilla del mismo docente.
    const vistas = new Set<string>();
    for (const d of designaciones) {
      const k = `${claveDesignacion(d)}|${d.anio}|${d.division}`;
      if (vistas.has(k)) problemas.push(`Fila ${d.fila}: designación repetida (${d.unidad})`);
      vistas.add(k);
    }
    const horas = designaciones.filter((d) => !d.existente).reduce((t, d) => t + (d.horas ?? 0), 0);
    if (horas > 32) avisos.push(`Suma ${horas} horas cátedra: supera el máximo de 32`);

    items.push({
      fila: g.filas[0].fila, dni: g.dni,
      estado: problemas.length ? 'CONFLICTO' : existente ? 'EXISTENTE' : 'NUEVO',
      problemas,
      datos: { originales:g.filas, nombreCompleto, apellido: partes.apellido, nombre: partes.nombre, filas: g.filas.map((f) => f.fila), designaciones, avisos, docenteId: existente?.id },
    });
  }
  items.sort((a, b) => a.fila - b.fila);
  return {
    items,
    resumen: {
      filas: filas.length,
      docentes: items.length,
      nuevos: items.filter((i) => i.estado === 'NUEVO').length,
      existentes: items.filter((i) => i.estado === 'EXISTENTE').length,
      conflictos: items.filter((i) => i.estado === 'CONFLICTO').length,
      designacionesNuevas: items.filter((i) => i.estado !== 'CONFLICTO').reduce((t, i) => t + i.datos.designaciones.filter((d) => !d.existente).length, 0),
      carrerasNuevas: [...carrerasNuevas].sort(),
    },
  };
}
