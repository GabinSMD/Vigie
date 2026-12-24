-- Notifications (docs/alertes.md). Une seule ligne : la clé VAPID, créée par le Worker à la première
-- activation, et l'heure du dernier passage.
CREATE TABLE alertes_etat (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  -- JWK privé P-256 : il ne sort jamais du Worker. L'app ne reçoit que la clé publique.
  cle TEXT,
  passage TEXT
);

-- Un navigateur abonné.
CREATE TABLE alertes_appareils (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  cree_le TEXT NOT NULL
);

-- Ce que le Worker a déjà vu, pour attendre avant d'alerter et ne pas répéter une alerte.
CREATE TABLE alertes_vues (
  depot TEXT NOT NULL,
  pr INTEGER NOT NULL,
  genre TEXT NOT NULL CHECK (genre IN ('echec', 'prete')),
  vu_le TEXT NOT NULL,
  envoye_le TEXT,
  PRIMARY KEY (depot, pr, genre)
);
