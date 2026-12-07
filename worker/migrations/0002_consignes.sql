-- Ordre `consigne` (issue #94) : un texte libre pour une session de l'instantané.
-- SQLite ne sait pas modifier une contrainte CHECK : les deux tables sont recréées, puis recopiées.
-- Une consigne n'a ni décision, ni question, ni option : ces colonnes deviennent facultatives,
-- et `session_id` dit quelle session la reçoit. Les ordres `repondre` existants sont gardés tels quels.

CREATE TABLE ordres_v2 (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('repondre', 'consigne')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  by TEXT NOT NULL,
  project_id TEXT NOT NULL,
  decision_id TEXT,
  question TEXT,
  -- JSON : { "kind": "session", "id": "…", "fallbackIssue": 1020 } | { "kind": "issue" | "pr" | "dependabot", "number": 12 }
  target TEXT NOT NULL,
  option_id TEXT,
  option_label TEXT,
  text TEXT,
  status TEXT NOT NULL CHECK (status IN ('en_attente', 'pris', 'fait', 'refuse', 'expire')),
  taken_at TEXT,
  done_at TEXT,
  result TEXT,
  reason TEXT,
  session_id TEXT,
  CHECK (
    (type = 'repondre' AND decision_id IS NOT NULL AND question IS NOT NULL AND option_id IS NOT NULL AND option_label IS NOT NULL AND session_id IS NULL)
    OR (type = 'consigne' AND session_id IS NOT NULL AND text IS NOT NULL
        AND decision_id IS NULL AND question IS NULL AND option_id IS NULL AND option_label IS NULL)
  )
);

INSERT INTO ordres_v2 (id, type, created_at, expires_at, by, project_id, decision_id, question, target, option_id, option_label, text, status, taken_at, done_at, result, reason)
  SELECT id, type, created_at, expires_at, by, project_id, decision_id, question, target, option_id, option_label, text, status, taken_at, done_at, result, reason FROM ordres;

DROP TABLE ordres;
ALTER TABLE ordres_v2 RENAME TO ordres;

CREATE INDEX ordres_decision ON ordres (project_id, decision_id, created_at);
CREATE INDEX ordres_status ON ordres (status, expires_at);
CREATE INDEX ordres_session ON ordres (session_id, created_at) WHERE type = 'consigne';

-- Une seule réponse active (en attente ou prise) par décision (§ 4.2, contrôle 4). Les consignes n'y sont pas soumises.
CREATE UNIQUE INDEX ordres_un_actif ON ordres (project_id, decision_id) WHERE type = 'repondre' AND status IN ('en_attente', 'pris');

-- Journal : jamais le texte d'une réponse ou d'une consigne, jamais un texte refusé.
CREATE TABLE journal_v2 (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  who TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('creer', 'remplacer', 'prendre', 'fait', 'refuse')),
  ordre_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  decision_id TEXT,
  option_id TEXT,
  result TEXT,
  session_id TEXT
);

INSERT INTO journal_v2 (seq, at, who, action, ordre_id, project_id, decision_id, option_id, result)
  SELECT seq, at, who, action, ordre_id, project_id, decision_id, option_id, result FROM journal;

DROP TABLE journal;
ALTER TABLE journal_v2 RENAME TO journal;

CREATE INDEX journal_ordre ON journal (ordre_id);
