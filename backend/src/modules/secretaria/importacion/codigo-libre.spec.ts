import { ImportacionService } from './importacion.service';

/** SPEC-006 · CAL-002: codigoLibre resuelve con una consulta por prefijo y conserva el orden base, base-1, base-2, … */
describe('codigoLibre (SPEC-006 H-013)', () => {
  const svc = Object.create(ImportacionService.prototype) as { codigoLibre: (tx: unknown, a: unknown, e: 'cargo' | 'espacio', t: string) => Promise<string> };
  const a = { institucionId: 'inst-1' };
  const tx = (codigos: string[]) => {
    const findMany = jest.fn(async ({ where }: { where: { codigo: { startsWith: string } } }) =>
      codigos.filter((c) => c.startsWith(where.codigo.startsWith)).map((codigo) => ({ codigo })));
    return { findMany, tx: { espacioCurricular: { findMany }, cargo: { findMany } } };
  };

  it('primer código libre y una sola consulta aunque haya cientos de colisiones', async () => {
    const usados = ['PEP-1-PRACTICA-D', ...Array.from({ length: 300 }, (_, i) => `PEP-1-PRACTICA-D-${i + 1}`)];
    const { findMany, tx: t } = tx(usados);
    expect(await svc.codigoLibre(t, a, 'espacio', 'PEP-1-Práctica Docente IV')).toBe('PEP-1-PRACTICA-D-301');
    expect(findMany).toHaveBeenCalledTimes(1);
  });
  it('mantiene el límite de 20 caracteres cuando se agotan los sufijos numéricos', async () => {
    const base = 'PEP-1-PRACTICA-D';
    const usados = [base, ...Array.from({ length: 999 }, (_, i) => base + '-' + (i + 1)), base + '-A00'];
    const codigo = await svc.codigoLibre(tx(usados).tx, a, 'espacio', 'PEP-1-Práctica Docente IV');
    expect(codigo).toBe(base + '-A01');
    expect(codigo).toHaveLength(20);
  });
  it('base libre, huecos y entidad cargo', async () => {
    expect(await svc.codigoLibre(tx([]).tx, a, 'cargo', 'Preceptor')).toBe('PRECEPTOR');
    expect(await svc.codigoLibre(tx(['PRECEPTOR', 'PRECEPTOR-2']).tx, a, 'cargo', 'Preceptor')).toBe('PRECEPTOR-1');
    expect(await svc.codigoLibre(tx(['X']).tx, a, 'espacio', '***')).toBe('X-1');
  });
});
