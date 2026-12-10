import { quoteForChat, selectionCard } from './selection-menu.logic';

describe('selection-menu.logic (0128)', () => {
  it('reconhece o card só quando o trecho é o número', () => {
    expect(selectionCard('80285')).toBe('80285');
    expect(selectionCard(' #80285 ')).toBe('80285');
    expect(selectionCard('card #80284')).toBe('80284');
    expect(selectionCard('AB#79807')).toBe('79807');
    expect(selectionCard('o card 80285 travou')).toBeNull();
    expect(selectionCard('12')).toBeNull();
  });

  it('cita cada linha e corta o que é grande demais', () => {
    expect(quoteForChat('a\nb')).toBe('> a\n> b');
    expect(quoteForChat('x'.repeat(10), 4)).toBe('> xxxx…');
  });
});
