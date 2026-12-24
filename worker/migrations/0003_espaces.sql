-- Rangement des dépôts par projet Claude (« espace »). Le dépôt de Vigie est public : les noms des
-- espaces, leurs adresses et les dépôts privés suivis en plus vivent ici, jamais dans le code ni
-- dans une migration. Remplissage : docs/espaces.md.

CREATE TABLE espaces (
  id TEXT PRIMARY KEY,
  nom TEXT NOT NULL,
  -- Adresse du projet dans claude.ai, facultative.
  url TEXT,
  rang INTEGER NOT NULL DEFAULT 0
);

-- Un `id` déjà dans config/projets.json ne change que le nom et l'espace de ce projet ;
-- un nouvel `id` ajoute un dépôt suivi.
CREATE TABLE depots (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  repo TEXT NOT NULL,
  nom TEXT NOT NULL,
  espace_id TEXT REFERENCES espaces (id),
  rang INTEGER NOT NULL DEFAULT 0
);
