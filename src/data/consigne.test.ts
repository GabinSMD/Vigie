import { describe, expect, it } from 'vitest';
import { CONSIGNE_MAX, consigneProblem, normaliseConsigne, sessionIsOver } from './consigne';

describe('consigne : règles partagées', () => {
  it('normalise les fins de ligne et les espaces autour', () => {
    expect(normaliseConsigne('  a\r\nb\rc  ')).toBe('a\nb\nc');
  });

  it('refuse vide, trop long, caractères de contrôle, secret, e-mail, téléphone', () => {
    expect(consigneProblem('')).toBe('texte_manquant');
    expect(consigneProblem('x'.repeat(CONSIGNE_MAX))).toBeNull();
    expect(consigneProblem('x'.repeat(CONSIGNE_MAX + 1))).toBe('texte_trop_long');
    expect(consigneProblem('a\u0000b')).toBe('controle');
    expect(consigneProblem('a\u001bb')).toBe('controle');
    expect(consigneProblem('a⁦b')).toBe('controle');
    expect(consigneProblem('sk-abcdef')).toBe('secret');
    expect(consigneProblem('mail : a.b@example.org')).toBe('donnees_personnelles');
    expect(consigneProblem('+33 6 12 34 56 78')).toBe('donnees_personnelles');
  });

  it('laisse passer une consigne ordinaire, sur plusieurs lignes, avec tabulation, issue et lien GitHub', () => {
    expect(consigneProblem('Pousse la branche.\n\tPuis ouvre la PR pour #94 : https://github.com/GabinSMD/Vigie/pull/95')).toBeNull();
  });

  it('session terminée ou déconnectée', () => {
    expect(sessionIsOver({ statusLabel: 'Terminée' })).toBe(true);
    expect(sessionIsOver({ statusLabel: ' terminée ' })).toBe(true);
    expect(sessionIsOver({ statusLabel: 'En cours', disconnected: { lastSeen: 'hier' } })).toBe(true);
    expect(sessionIsOver({ statusLabel: 'Attend ton avis' })).toBe(false);
  });
});
