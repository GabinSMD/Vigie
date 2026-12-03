# Captures : « En attente de ta réponse »

Captures à 390 px de large (densité 2), en clair et en sombre, de la carte de décision et de ses états (spécification : [`../../specs/en-attente-de-reponse.md`](../../specs/en-attente-de-reponse.md), § 3.2 et § 3.3). Elles servent à relire l'écran sans lancer l'app.

Prises le 02/12/2026 sur `main` :

- **Données fictives** (`npm run dev`) : tous les états de la carte ;
- **Données réelles avec une API simulée** : « Envoi… » et erreur réseau, qui n'existent qu'en données réelles.

Les cartes seules sont prises sans la barre d'onglets, qui en masquerait le bas ; la vue d'ensemble la garde.

| État (§ 3.3) | Clair | Sombre |
| --- | --- | --- |
| Vue d'ensemble de « À faire par toi » | [accueil-clair.png](accueil-clair.png) | [accueil-sombre.png](accueil-sombre.png) |
| En attente : options, recommandée, texte facultatif, « Envoyer » désactivé avec sa raison | [attente-clair.png](attente-clair.png) | [attente-sombre.png](attente-sombre.png) |
| En attente, bloque l'agent et irréversible (étiquette « Irréversible », bordure d'urgence) | [bloque-irreversible-clair.png](bloque-irreversible-clair.png) | [bloque-irreversible-sombre.png](bloque-irreversible-sombre.png) |
| Oui/non en un tap (D13) | [oui-non-clair.png](oui-non-clair.png) | [oui-non-sombre.png](oui-non-sombre.png) |
| Envoi en cours (« Envoi… », données réelles) | [envoi-en-cours-clair.png](envoi-en-cours-clair.png) | [envoi-en-cours-sombre.png](envoi-en-cours-sombre.png) |
| Erreur réseau : rien n'est parti, le formulaire reste rempli (données réelles) | [erreur-reseau-clair.png](erreur-reseau-clair.png) | [erreur-reseau-sombre.png](erreur-reseau-sombre.png) |
| Envoyée, en attente du pilote (« Modifier ») | [envoyee-clair.png](envoyee-clair.png) | [envoyee-sombre.png](envoyee-sombre.png) |
| Répondu | [repondu-clair.png](repondu-clair.png) | [repondu-sombre.png](repondu-sombre.png) |
| Pas partie (expirée, « Renvoyer ») | [pas-partie-clair.png](pas-partie-clair.png) | [pas-partie-sombre.png](pas-partie-sombre.png) |
| Refusée | [refusee-clair.png](refusee-clair.png) | [refusee-sombre.png](refusee-sombre.png) |

« Hors ligne » n'a pas de capture à part : la carte reste la même, avec ses actions désactivées et le bandeau existant.

Si l'écran change, reprends les captures de la même façon (Playwright, viewport 390 × 844, `deviceScaleFactor: 2`, `colorScheme` `light` puis `dark`) et remplace les fichiers en gardant leurs noms.
