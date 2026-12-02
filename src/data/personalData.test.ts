import { describe, expect, it } from 'vitest';
import { REDACTED, hasPersonalData, redactPersonalData, redactPersonalDataDeep } from './personalData';

describe('redactPersonalData : adresses e-mail', () => {
  it.each([
    ['Écris à gabin@example.org demain', 'Écris à [retiré] demain'],
    ['prenom.nom+vigie@sous.domaine.fr.', '[retiré].'],
    ['<a.b_c-d@ex-ample.co.uk>', '<[retiré]>'],
    ['59763102+GabinSMD@users.noreply.github.com', '[retiré]'],
    ['deux : a@b.fr et c@d.com', 'deux : [retiré] et [retiré]'],
    // Arobase pleine chasse : relue après normalisation NFKC.
    ['gabin＠example.org', '[retiré]'],
  ])('retire %j', (input, expected) => {
    expect(redactPersonalData(input)).toBe(expected);
    expect(hasPersonalData(input)).toBe(true);
  });

  it.each([
    'git@github.com:GabinSMD/Vigie.git',
    'pas une adresse : @GabinSMD, user@localhost, a@b',
    'npm i @types/node@20.1.0',
    'paquet react@18.3.1',
  ])('laisse %j', (input) => {
    expect(redactPersonalData(input)).toBe(input);
    expect(hasPersonalData(input)).toBe(false);
  });
});

describe('redactPersonalData : numéros de téléphone', () => {
  it.each([
    ['Appelle le 06 12 34 56 78.', 'Appelle le [retiré].'],
    ['06.12.34.56.78', '[retiré]'],
    ['06-12-34-56-78', '[retiré]'],
    ['tél : 0612345678', 'tél : [retiré]'],
    ['01 23 45 67 89 (fixe)', '[retiré] (fixe)'],
    ['+33 6 12 34 56 78', '[retiré]'],
    ['+33612345678', '[retiré]'],
    ['+33 (0)6 12 34 56 78', '[retiré]'],
    ['0033 6 12 34 56 78', '[retiré]'],
    ['0033612345678', '[retiré]'],
    ['+1 (555) 123-4567', '[retiré]'],
    ['+44 20 7946 0958', '[retiré]'],
    ['+41791234567', '[retiré]'],
    // Espaces insécables (typographie française) : ramenées à des espaces par NFKC.
    ['06 12 34 56 78', '[retiré]'],
  ])('retire %j', (input, expected) => {
    expect(redactPersonalData(input)).toBe(expected);
    expect(hasPersonalData(input)).toBe(true);
  });

  describe('sans faux positif', () => {
    it.each([
      // Dates et heures.
      '2026-11-24T14:02:00Z',
      'le 02-12-2026 à 14 h',
      'le 02.12.2026',
      '02/12/2026',
      '27/11/2026 et 01/12/2026',
      // Numéros d'issue, de PR, de session et de lancement.
      'Refs #51, #66, GabinSMD/homelab-config#119',
      '#0612345678',
      'session_01SySVUFwum9ScuNBcNdRn5Q',
      'https://github.com/GabinSMD/Vigie/actions/runs/12345678901',
      'ts 1700000000.000200',
      // SHA de commit.
      'commit a63048d',
      'commit 0612345678abcdef0612345678abcdef06123456',
      'SHA 0612345678f3',
      'x0612345678',
      // Montants et pourcentages.
      '1 234 567 890 €',
      '+12 345 678 €',
      '+1 234 567 EUR',
      '+12345678 $',
      '+1500 € par mois',
      '+15 %',
      '0,12 €',
      // Versions et identifiants.
      'v0.12.34.56.78-beta',
      'ord_01JD7Q3W0000000000000000',
      '+1',
      'Chaîne : 3',
    ])('laisse %j', (input) => {
      expect(redactPersonalData(input)).toBe(input);
      expect(hasPersonalData(input)).toBe(false);
    });
  });
});

describe('redactPersonalData : forme du texte', () => {
  it('rend le texte tel quel, sans normalisation, quand il ne contient rien à retirer', () => {
    const text = 'ｇｈ pleine chasse et é décomposé';
    expect(redactPersonalData(text)).toBe(text);
  });

  it('reste en temps linéaire sur une longue suite de caractères', () => {
    const long = `${'a.'.repeat(50_000)}${'0'.repeat(50_000)}${'+1 '.repeat(30_000)}`;
    const start = Date.now();
    redactPersonalData(long);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('exporte le texte de remplacement du pilote', () => {
    expect(REDACTED).toBe('[retiré]');
  });
});

describe('redactPersonalDataDeep', () => {
  it('retire dans toutes les chaînes, sans toucher aux clés, nombres ni booléens', () => {
    const input = {
      id: 'session_01ABC',
      'a@b.fr': 1,
      summary: 'Envoie à gabin@example.org',
      events: [{ title: 'Appel au 06 12 34 56 78', at: '2026-11-24T14:02:00Z' }],
      costUsd: 0.6,
      blocking: true,
      empty: null,
    };
    const { value, count } = redactPersonalDataDeep(input);
    expect(value).toEqual({
      id: 'session_01ABC',
      'a@b.fr': 1,
      summary: 'Envoie à [retiré]',
      events: [{ title: 'Appel au [retiré]', at: '2026-11-24T14:02:00Z' }],
      costUsd: 0.6,
      blocking: true,
      empty: null,
    });
    expect(count).toBe(2);
    // L'original n'est pas modifié.
    expect(input.summary).toBe('Envoie à gabin@example.org');
  });

  it('compte zéro et rend une valeur égale quand il n\'y a rien', () => {
    const { value, count } = redactPersonalDataDeep({ a: ['x', 'y'] });
    expect(value).toEqual({ a: ['x', 'y'] });
    expect(count).toBe(0);
  });
});
