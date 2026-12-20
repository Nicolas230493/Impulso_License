import { fechaCivil, cruza, vigenteEn } from './vigencia';

describe('Vigencia civil SPEC-001', () => {
  const alta = fechaCivil('2024-02-29');
  const baja = fechaCivil('2024-03-01');
  it('incluye ambos límites aunque cambie el mes', () => {
    expect(cruza({alta,baja}, alta, alta)).toBe(true);
    expect(cruza({alta,baja}, baja, baja)).toBe(true);
    expect(cruza({alta,baja}, fechaCivil('2024-03-02'), fechaCivil('2025-01-01'))).toBe(false);
  });
  it('no desplaza la fecha administrativa e incluye los períodos abiertos', () => {
    expect(alta.toISOString()).toBe('2024-02-29T00:00:00.000Z');
    expect(cruza({alta,baja:null}, baja, baja)).toBe(true);
    expect(vigenteEn(baja).OR).toContainEqual({baja:null});
  });
  it.each(['2023-02-29','2024-04-31','2024-01-01T00:00:00Z',''])('rechaza %s', valor=>{
    expect(()=>fechaCivil(valor)).toThrow();
  });
});

