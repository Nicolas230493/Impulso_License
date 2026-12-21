import { literalLike } from './like';

describe('literalLike (SPEC-006 S09)', () => {
  it('escapa comodines y la barra', () => {
    expect(literalLike('%_%')).toBe('\\%\\_\\%');
    expect(literalLike('a\\b')).toBe('a\\\\b');
    expect(literalLike("O'Brien 50%")).toBe("O'Brien 50\\%");
  });
  it('no toca texto común', () => expect(literalLike('García López')).toBe('García López'));
});
