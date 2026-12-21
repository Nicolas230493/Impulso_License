import { randomUUID } from 'crypto';
import { constants } from 'fs';
import { access, link, mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'path';

/**
 * SPEC-007 · INF-004: interfaz de almacenamiento de bytes. La metadata (institución, hash, tamaño, MIME, confidencialidad)
 * vive en PostgreSQL; el almacenamiento solo guarda bytes (cifrados si hay CLAVE_CIFRADO) bajo una clave interna aleatoria.
 * Hoy existe el adaptador local; uno remoto privado (S3 compatible o Supabase Storage) se implementa en la fase cloud
 * aprobada respetando este contrato: escritura exclusiva e idempotente, lectura de bytes exactos, sin URLs públicas.
 */
export interface Almacenamiento {
  readonly tipo: string;
  /** Crea el objeto. Si ya existe con bytes idénticos no hace nada (reintento idempotente); si difiere, falla. */
  escribir(clave: string, bytes: Buffer): Promise<void>;
  /** Bytes exactos; lanza ObjetoNoEncontrado si no existe. */
  leer(clave: string): Promise<Buffer>;
  /** Borra si existe (sin error si no existe). Solo para compensar escrituras propias fallidas. */
  eliminar(clave: string): Promise<void>;
  /** Readiness: el almacenamiento responde y admite escritura. Sin detalles internos. */
  verificar(): Promise<void>;
}

export class ObjetoNoEncontrado extends Error {}
export class ObjetoDistinto extends Error {}

export class AlmacenamientoLocal implements Almacenamiento {
  readonly tipo = 'local';
  readonly raiz: string;
  constructor(dir: string) { this.raiz = resolve(dir); }

  /** Ruta absoluta dentro de la raíz; rechaza claves absolutas o con «..» (traversal). */
  ruta(clave: string) {
    const abs = resolve(this.raiz, clave);
    const rel = relative(this.raiz, abs);
    if (!clave || isAbsolute(clave) || !rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Clave de almacenamiento inválida');
    return abs;
  }

  async escribir(clave: string, bytes: Buffer) {
    const destino = this.ruta(clave);
    await mkdir(dirname(destino), { recursive: true });
    // Escritura atómica: archivo temporal completo y luego link (falla si el destino existe). Nunca queda un archivo a medias.
    const tmp = `${destino}.tmp-${randomUUID()}`;
    await writeFile(tmp, bytes, { mode: 0o600, flag: 'wx' });
    try {
      await link(tmp, destino);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const previo = await readFile(destino);
      if (!previo.equals(bytes)) throw new ObjetoDistinto('Ya existe un objeto distinto con esa clave');
    } finally {
      await unlink(tmp).catch(() => undefined);
    }
  }

  async leer(clave: string) {
    try {
      return await readFile(this.ruta(clave));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new ObjetoNoEncontrado();
      throw e;
    }
  }

  async eliminar(clave: string) {
    await unlink(this.ruta(clave)).catch((e) => { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; });
  }

  async verificar() {
    await mkdir(this.raiz, { recursive: true });
    await access(this.raiz, constants.R_OK | constants.W_OK);
  }
}
