import { clockFr, plural } from './format';

describe('format', () => {
  it('accorde le pluriel', () => {
    expect(plural(1, 'élément')).toBe('1 élément');
    expect(plural(4, 'élément')).toBe('4 éléments');
  });

  it('donne l\'heure de Paris', () => {
    expect(clockFr('2026-11-24T14:05:00Z')).toBe('15 h 05');
    expect(clockFr('2026-07-10T14:05:00Z')).toBe('16 h 05');
  });
});
