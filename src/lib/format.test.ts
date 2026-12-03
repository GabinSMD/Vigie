import { nextPilotPass } from '../data/ordre';
import { clockFr, dateTimeFr, formatCap, formatCost, gauge, nextPilotPassFr, plural } from './format';

describe('format', () => {
  it('écrit les coûts à la française', () => {
    expect(formatCost(6.35)).toBe('6,35 $');
    expect(formatCap(12)).toBe('12 $');
  });

  it('classe la jauge selon le seuil et le plafond', () => {
    expect(gauge(2.4, 6, 80)).toEqual({ pct: 40, level: 'normal' });
    expect(gauge(5, 6, 80)).toEqual({ pct: 83, level: 'alerte' });
    expect(gauge(7, 6, 80)).toEqual({ pct: 100, level: 'plafond' });
  });

  it('accorde le pluriel', () => {
    expect(plural(1, 'élément')).toBe('1 élément');
    expect(plural(4, 'élément')).toBe('4 éléments');
  });
});

describe('dates des décisions (heure de Paris)', () => {
  it('« 24/11 à 15 h 05 »', () => {
    expect(dateTimeFr('2026-11-24T14:05:00Z')).toBe('24/11 à 15 h 05');
  });

  it('prochain passage du pilote, de 8 h à 21 h (D6)', () => {
    expect(nextPilotPassFr('2026-11-24T13:20:00Z')).toBe('vers 15 h');
    expect(nextPilotPassFr('2026-11-24T05:00:00Z')).toBe('vers 8 h');
    expect(nextPilotPassFr('2026-11-24T21:30:00Z')).toBe('demain vers 8 h');
  });

  it('même heure que celle qui fixe l’expiration (nextPilotPass), aux bornes et en heure d’été', () => {
    // 20 h 59 à Paris → 21 h ; 21 h pile → demain 8 h ; minuit et demi → 8 h le jour même.
    expect(nextPilotPassFr('2026-11-24T19:59:00Z')).toBe('vers 21 h');
    expect(nextPilotPassFr('2026-11-24T20:00:00Z')).toBe('demain vers 8 h');
    expect(nextPilotPassFr('2026-11-24T23:30:00Z')).toBe('vers 8 h');
    // Heure d'été (UTC+2) : 13 h 20 UTC = 15 h 20 à Paris → 16 h.
    expect(nextPilotPassFr('2026-07-10T13:20:00Z')).toBe('vers 16 h');
    for (const iso of ['2026-11-24T13:20:00Z', '2026-11-24T20:00:00Z', '2026-11-24T23:30:00Z', '2026-07-10T13:20:00Z']) {
      const pass = nextPilotPass(new Date(iso)).toISOString();
      expect(nextPilotPassFr(iso)).toContain(`vers ${clockFr(pass).split(' h')[0].replace(/^0/, '')} h`);
    }
  });
});
