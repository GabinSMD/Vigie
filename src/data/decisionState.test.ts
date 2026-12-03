import type { Decision } from './api';
import { EXPIRED_REASON, compareDecisions, decisionView, isOneTap, latestAnswer, needsYou, orderedOptions } from './decisionState';
import { mockDecisions } from './mockDecisions';
import { initialState, reducer } from './store';

const base: Decision = {
  id: '1-base',
  projectId: 'p',
  kind: 'choix',
  question: 'Q ?',
  context: ['C'],
  options: [
    { id: 'oui', label: 'Oui' },
    { id: 'non', label: 'Non' },
  ],
  reversible: true,
  topic: 'technique',
  freeText: 'non',
  blocking: false,
  links: [],
  askedAt: '2026-11-24T10:00:00Z',
  askedBy: { kind: 'issue', number: 1 },
  source: 'issue',
};

describe('tri (§ 3.1)', () => {
  it('bloquante, puis domaine sensible, puis la plus ancienne', () => {
    const recent = { ...base, id: 'recent', askedAt: '2026-11-24T12:00:00Z' };
    const old = { ...base, id: 'old', askedAt: '2026-11-24T08:00:00Z' };
    const money = { ...base, id: 'money', topic: 'argent' as const, askedAt: '2026-11-24T13:00:00Z' };
    const blocking = { ...base, id: 'blocking', blocking: true, askedAt: '2026-11-24T14:00:00Z' };
    expect([recent, money, old, blocking].sort(compareDecisions).map((d) => d.id)).toEqual(['blocking', 'money', 'old', 'recent']);
  });
});

describe('forme de la carte', () => {
  it('un tap seulement pour un oui/non sans texte et réversible (D13)', () => {
    expect(isOneTap(base)).toBe(true);
    expect(isOneTap({ ...base, reversible: false })).toBe(false);
    expect(isOneTap({ ...base, freeText: 'facultatif' })).toBe(false);
    expect(isOneTap({ ...base, options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] })).toBe(false);
  });

  it('la recommandée passe en premier', () => {
    const d = { ...base, options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }], recommended: 'c' };
    expect(orderedOptions(d).map((o) => o.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('état (§ 3.3)', () => {
  it.each([
    [undefined, 'attente', false],
    ['en_attente', 'envoyee', true],
    ['pris', 'envoyee', false],
    ['fait', 'repondu', false],
    ['expire', 'expiree', false],
    ['refuse', 'refusee', false],
  ] as const)('ordre %s → %s', (status, phase, editable) => {
    const d = status ? { ...base, answer: { status, optionId: 'oui', createdAt: base.askedAt, expiresAt: base.askedAt } } : base;
    expect(decisionView(d, undefined, undefined, new Date(Date.parse(base.askedAt) - 60_000))).toMatchObject({ phase, editable });
  });

  it('kind action : « Pas encore » ne la clôt pas, elle revient « En attente » avec la dernière réponse (§ 5.4)', () => {
    const answer = { status: 'fait' as const, optionId: 'pas-encore', createdAt: base.askedAt, expiresAt: base.askedAt, doneAt: base.askedAt };
    expect(decisionView({ ...base, kind: 'action', answer })).toEqual({ phase: 'attente', editable: false, last: answer });
    expect(needsYou(decisionView({ ...base, kind: 'action', answer }).phase)).toBe(true);
    // Un choix, lui, est clos par sa réponse, même avec une option `pas-encore`.
    expect(decisionView({ ...base, kind: 'choix', answer }).phase).toBe('repondu');
  });

  it('kind action : toute autre réponse transmise la clôt (« Répondu »)', () => {
    const answer = { status: 'fait' as const, optionId: 'fait', createdAt: base.askedAt, expiresAt: base.askedAt, doneAt: base.askedAt };
    const view = decisionView({ ...base, kind: 'action', answer });
    expect(view).toMatchObject({ phase: 'repondu', editable: false, answer: { optionId: 'fait' } });
    expect(view.last).toBeUndefined();
    expect(needsYou(view.phase)).toBe(false);
  });

  it('une réponse locale passe avant l’ordre connu', () => {
    const d = { ...base, answer: { status: 'expire' as const, optionId: 'oui', createdAt: base.askedAt, expiresAt: base.askedAt } };
    expect(decisionView(d, { optionId: 'non', at: '2026-11-24T15:00:00Z' })).toMatchObject({
      phase: 'envoyee',
      answer: { optionId: 'non', expiresAt: '2026-11-24T18:00:00.000Z' },
    });
  });

  it('l’ordre renvoyé par le Worker pendant la visite passe avant celui du chargement', () => {
    const d = { ...base, answer: { status: 'expire' as const, optionId: 'oui', createdAt: base.askedAt, expiresAt: base.askedAt } };
    const sent = { id: 'ord_X', status: 'en_attente' as const, optionId: 'non', createdAt: '2026-11-24T15:00:00Z', expiresAt: '2026-11-24T18:00:00Z' };
    expect(decisionView(d, undefined, sent, new Date('2026-11-24T15:00:00Z'))).toMatchObject({ phase: 'envoyee', editable: true, answer: { optionId: 'non' } });
  });

  it('une réponse envoyée dont l’heure est passée devient « Pas partie », sans recharger', () => {
    const answer = { id: 'ord_X', status: 'en_attente' as const, optionId: 'oui', createdAt: '2026-11-24T14:00:00Z', expiresAt: '2026-11-24T17:00:00Z' };
    const d = { ...base, answer };
    expect(decisionView(d, undefined, undefined, new Date('2026-11-24T16:59:59Z'))).toMatchObject({ phase: 'envoyee', editable: true });
    expect(decisionView(d, undefined, undefined, new Date('2026-11-24T17:00:00Z'))).toMatchObject({
      phase: 'expiree',
      editable: false,
      answer: { expiresAt: '2026-11-24T17:00:00Z', reason: EXPIRED_REASON },
    });
    // Un ordre pris n'expire plus : le pilote le transmet.
    expect(decisionView({ ...base, answer: { ...answer, status: 'pris' } }, undefined, undefined, new Date('2026-11-25T00:00:00Z')).phase).toBe('envoyee');
  });

  it('le plus à jour des deux ordres : même ordre → le plus avancé ; ordres différents → le plus récent', () => {
    const at = (h: number) => `2026-11-24T${String(h).padStart(2, '0')}:00:00Z`;
    const order = (id: string, status: 'en_attente' | 'pris' | 'fait', h: number) => ({ id, status, optionId: 'oui', createdAt: at(h), expiresAt: at(h + 3) });
    // Données rechargées après le passage du pilote : le Worker sait que l'ordre de la visite est pris.
    expect(latestAnswer(order('A', 'en_attente', 14), order('A', 'pris', 14))?.status).toBe('pris');
    // #48 : « Modifier » refusé en 409 → l'app affiche l'ordre chargé comme pris, il ne retombe pas en attente.
    expect(latestAnswer(order('A', 'pris', 14), order('A', 'en_attente', 14))?.status).toBe('pris');
    // Nouvel ordre de la visite (Renvoyer) contre ordre expiré du chargement, et l'inverse après rechargement.
    expect(latestAnswer(order('B', 'en_attente', 15), order('A', 'fait', 14))?.id).toBe('B');
    expect(latestAnswer(order('A', 'en_attente', 14), order('B', 'fait', 15))?.id).toBe('B');
    // Refus fabriqué par l'app (sans id) : plus récent que l'ordre chargé, il l'emporte.
    expect(latestAnswer({ status: 'refuse', optionId: 'oui', createdAt: at(15), expiresAt: at(15) }, order('A', 'en_attente', 14))?.status).toBe('refuse');
    expect(latestAnswer(undefined, order('A', 'pris', 14))?.id).toBe('A');
  });

  it('attendent encore toi : en attente, expirée, refusée', () => {
    expect(['attente', 'envoyee', 'repondu', 'expiree', 'refusee'].filter((p) => needsYou(p as never))).toEqual(['attente', 'expiree', 'refusee']);
  });
});

describe('données fictives', () => {
  it('couvrent chaque cas et chaque état', () => {
    const all = mockDecisions(Date.parse('2026-11-24T14:00:00Z'));
    const phases = new Set(all.map((d) => decisionView(d, undefined, undefined, new Date('2026-11-24T14:00:00Z')).phase));
    expect([...phases].sort()).toEqual(['attente', 'envoyee', 'expiree', 'refusee', 'repondu']);
    expect(all.some(isOneTap)).toBe(true);
    expect(all.some((d) => d.recommended && !isOneTap(d))).toBe(true);
    expect(all.some((d) => d.freeText === 'obligatoire')).toBe(true);
    expect(all.some((d) => !d.reversible)).toBe(true);
    expect(all.some((d) => d.blocking)).toBe(true);
    expect(all.some((d) => d.kind === 'action')).toBe(true);
    expect(all.some((d) => d.kind === 'validation')).toBe(true);
    expect(all.some((d) => d.options.length > 3)).toBe(true);
  });
});

describe('store : réponses locales', () => {
  it('envoie, annule depuis le toast, et ne garde jamais un secret', () => {
    let s = reducer(initialState, { type: 'answer', itemId: 'x', optionId: 'oui', undoable: true, at: '2026-11-24T14:00:00Z' });
    expect(s.answers.x).toEqual({ optionId: 'oui', at: '2026-11-24T14:00:00Z' });
    expect(s.undo).toBe('x');
    s = reducer(s, { type: 'undoAnswer', itemId: 'x' });
    expect(s.answers.x).toBeUndefined();
    expect(s.toast).toBe('Réponse annulée.');
    s = reducer(s, { type: 'answer', itemId: 'y', optionId: 'a', text: 'password=hunter2' });
    expect(s.answers.y).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain('hunter2');
  });

  it('un autre toast retire le bouton « Annuler »', () => {
    let s = reducer(initialState, { type: 'answer', itemId: 'x', optionId: 'oui', undoable: true });
    s = reducer(s, { type: 'merge', prNumber: '#1' });
    expect(s.undo).toBeNull();
  });
});
