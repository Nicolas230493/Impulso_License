import { Prisma } from '@prisma/client';
import { AgendaDiaria } from './agenda-diaria';

function preparar() {
  const findMany = jest.fn().mockResolvedValue([]);
  const tx = (snapshot: string) => ({
    $queryRaw: async () => [{ snapshot }], designacion: { findMany },
  }) as unknown as Prisma.TransactionClient;
  return { agenda: new AgendaDiaria(), tx, findMany };
}

const lunes = new Date('2026-03-02');

test('Las consultas simultáneas comparten agenda solo para la misma vista, institución, sede y año', async () => {
  const { agenda, tx, findMany } = preparar();
  await Promise.all([lunes, new Date('2026-03-03')].map(f => agenda.leer(tx('1:3:2'), 'A', f)));
  expect(findMany).toHaveBeenCalledTimes(1);
  await agenda.leer(tx('1:3:'), 'A', lunes);
  await agenda.leer(tx('1:3:'), 'B', lunes);
  await agenda.leer(tx('1:3:'), 'B', lunes, 'S');
  await agenda.leer(tx('1:3:'), 'B', new Date('2027-03-02'), 'S');
  expect(findMany).toHaveBeenCalledTimes(5);
});

test('Tras un error se vuelve a leer aunque siga vigente la misma instantánea', async () => {
  const { agenda, tx, findMany } = preparar();
  findMany.mockRejectedValueOnce(new Error('interrupción'));
  await expect(agenda.leer(tx('3:3:'), 'A', lunes)).rejects.toThrow('interrupción');
  await expect(agenda.leer(tx('3:3:'), 'A', lunes)).resolves.toEqual([]);
  expect(findMany).toHaveBeenCalledTimes(2);
});
