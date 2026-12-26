import { sky, sunElevation } from './sun';

describe('fond qui suit le soleil', () => {
  it('place le soleil au bon endroit', () => {
    /* Midi solaire (environ 11 h 50 UTC à 2,5° est) : 90 - 46,5 ± 23,4. */
    expect(sunElevation(new Date('2026-06-21T11:52:00Z'))).toBeCloseTo(66.9, 0);
    expect(sunElevation(new Date('2026-12-21T11:48:00Z'))).toBeCloseTo(20.1, 0);
    expect(sunElevation(new Date('2026-12-26T20:00:00Z'))).toBeLessThan(-12);
    /* Lever d'un équinoxe, vers 5 h 58 UTC. */
    expect(Math.abs(sunElevation(new Date('2026-03-20T05:58:00Z')))).toBeLessThan(1);
  });

  it('va du gris de la nuit au gris clair du jour, sans dépasser', () => {
    expect(sky(-60)).toEqual({ top: 'rgb(20, 21, 22)', bottom: 'rgb(31, 32, 33)' });
    expect(sky(66)).toEqual(sky(40));
    expect(sky(4).bottom).toBe('rgb(106, 90, 77)');
  });
});
