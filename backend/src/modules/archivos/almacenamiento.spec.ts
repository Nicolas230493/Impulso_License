import { mkdtemp, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { AlmacenamientoLocal, ObjetoDistinto, ObjetoNoEncontrado } from './almacenamiento';

describe('AlmacenamientoLocal (SPEC-007 INF-004)', () => {
  let dir: string;
  let a: AlmacenamientoLocal;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'alm-')); a = new AlmacenamientoLocal(dir); });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('escribe y lee los mismos bytes; una segunda instancia lee igual', async () => {
    await a.escribir('inst/2026/12/x.pdf', Buffer.from('hola'));
    expect((await a.leer('inst/2026/12/x.pdf')).toString()).toBe('hola');
    expect((await new AlmacenamientoLocal(dir).leer('inst/2026/12/x.pdf')).toString()).toBe('hola');
  });
  it('reintento idéntico es idempotente; contenido distinto con la misma clave falla', async () => {
    await a.escribir('k.bin', Buffer.from('a'));
    await a.escribir('k.bin', Buffer.from('a'));
    await expect(a.escribir('k.bin', Buffer.from('b'))).rejects.toBeInstanceOf(ObjetoDistinto);
    expect((await a.leer('k.bin')).toString()).toBe('a');
  });
  it('escrituras concurrentes de la misma clave: una sola gana y no quedan temporales', async () => {
    const r = await Promise.allSettled(['1', '2', '3', '4'].map((x) => a.escribir('c.bin', Buffer.from(x))));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(await readdir(dir)).toEqual(['c.bin']);
  });
  it('rechaza traversal y claves absolutas', async () => {
    for (const k of ['../fuera', '/etc/passwd', 'a/../../b', '', '.']) await expect(a.escribir(k, Buffer.from('x'))).rejects.toThrow('inválida');
    await expect(a.leer('../../etc/passwd')).rejects.toThrow('inválida');
  });
  it('lectura inexistente y borrado idempotente', async () => {
    await expect(a.leer('no.bin')).rejects.toBeInstanceOf(ObjetoNoEncontrado);
    await a.eliminar('no.bin');
    await a.verificar();
  });
});
