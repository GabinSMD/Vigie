import type { DecisionAnswer } from './api';
import { needsYou } from './decisionState';

const NOW = new Date('2026-12-24T14:00:00Z');
const answer = (status: DecisionAnswer['status'], optionId = 'oui', expiresAt = '2026-12-24T15:00:00Z'): DecisionAnswer => ({
  status,
  optionId,
  createdAt: '2026-12-24T13:00:00Z',
  expiresAt,
});

describe('needsYou', () => {
  it.each([
    ['sans réponse', undefined, true],
    ['envoyée', answer('en_attente'), false],
    ['envoyée mais expirée', answer('en_attente', 'oui', '2026-12-24T13:30:00Z'), true],
    ['prise', answer('pris'), false],
    ['transmise', answer('fait'), false],
    ['expirée', answer('expire'), true],
    ['refusée', answer('refuse'), true],
  ])('%s', (_name, a, expected) => {
    expect(needsYou({ kind: 'choix', answer: a }, NOW)).toBe(expected);
  });

  it('« Pas encore » ne clôt qu\'une action', () => {
    expect(needsYou({ kind: 'action', answer: answer('fait', 'pas-encore') }, NOW)).toBe(true);
    expect(needsYou({ kind: 'choix', answer: answer('fait', 'pas-encore') }, NOW)).toBe(false);
  });
});
