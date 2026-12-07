import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations');
const apply = (db: DatabaseSync, file: string) => db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));

describe('migration 0002 (consignes)', () => {
  it('garde les ordres repondre et le journal existants, et leurs contraintes', () => {
    const db = new DatabaseSync(':memory:');
    apply(db, '0001_ordres.sql');
    db.exec(`INSERT INTO ordres VALUES ('ord_A', 'repondre', '2026-11-26T13:05:00Z', '2026-11-26T16:05:00Z', 'gabin', 'vigie', 'd1', 'Q ?', '{"kind":"issue","number":1}', 'oui', 'Oui', 'texte', 'fait', NULL, NULL, 'Posé', NULL)`);
    db.exec(`INSERT INTO journal (at, who, action, ordre_id, project_id, decision_id, option_id, result) VALUES ('2026-11-26T13:05:00Z', 'g', 'creer', 'ord_A', 'vigie', 'd1', 'oui', 'en_attente')`);
    apply(db, '0002_consignes.sql');

    expect(db.prepare('SELECT id, type, decision_id, text, status, session_id FROM ordres').all()).toEqual([
      { id: 'ord_A', type: 'repondre', decision_id: 'd1', text: 'texte', status: 'fait', session_id: null },
    ]);
    expect(db.prepare('SELECT seq, ordre_id, session_id FROM journal').all()).toEqual([{ seq: 1, ordre_id: 'ord_A', session_id: null }]);
    // Le compteur du journal reprend après la dernière ligne recopiée.
    db.exec(`INSERT INTO journal (at, who, action, ordre_id, project_id) VALUES ('t', 'g', 'creer', 'ord_B', 'vigie')`);
    expect(db.prepare('SELECT MAX(seq) AS n FROM journal').get()).toEqual({ n: 2 });

    const insert = (id: string, type: string, decision: string | null, session: string | null, text: string | null, status = 'en_attente') =>
      db
        .prepare(`INSERT INTO ordres (id, type, created_at, expires_at, by, project_id, decision_id, question, target, option_id, option_label, text, status, session_id)
                  VALUES (?, ?, 't', 't', 'gabin', 'vigie', ?, ?, '{}', ?, ?, ?, ?, ?)`)
        .run(id, type, decision, decision && 'Q', decision && 'oui', decision && 'Oui', text, status, session);
    // Une seule réponse active par décision, toujours.
    insert('ord_R1', 'repondre', 'd2', null, null);
    expect(() => insert('ord_R2', 'repondre', 'd2', null, null)).toThrow();
    // Plusieurs consignes actives pour la même session.
    insert('ord_C1', 'consigne', null, 'session_1', 'a');
    insert('ord_C2', 'consigne', null, 'session_1', 'b');
    // Formes interdites : consigne sans session ni texte, avec une décision ; type inconnu.
    expect(() => insert('ord_X1', 'consigne', null, null, 'a')).toThrow();
    expect(() => insert('ord_X2', 'consigne', null, 'session_1', null)).toThrow();
    expect(() => insert('ord_X3', 'consigne', 'd3', 'session_1', 'a')).toThrow();
    expect(() => insert('ord_X4', 'relancer', null, 'session_1', 'a')).toThrow();
    expect(() => insert('ord_X5', 'repondre', 'd4', 'session_1', null)).toThrow();
    // Une consigne ne porte ni question ni libellé d'option.
    expect(() =>
      db
        .prepare(`INSERT INTO ordres (id, type, created_at, expires_at, by, project_id, question, target, option_label, text, status, session_id)
                  VALUES ('ord_X6', 'consigne', 't', 't', 'gabin', 'vigie', 'Q', '{}', 'Oui', 'a', 'en_attente', 'session_1')`)
        .run(),
    ).toThrow();
  });
});
