import type { ApiIssue, ApiProject, ApiPullRequest, DecisionsResponse, ProjetsResponse, SessionsResponse } from './api';
import { buildLiveData } from './live';

/* Données fictives, dans la forme exacte de l'API : la démonstration passe par le même code que les vraies données. */

const NOW = '2026-12-24T13:32:00Z';
const PROJECT = 'https://claude.ai/code/project/chan_exemple';

const repo = (id: string, name: string, spaceId: string | undefined, rest: Partial<ApiProject> = {}): ApiProject => ({
  id,
  name,
  ...(spaceId ? { spaceId } : {}),
  owner: 'exemple',
  repo: id,
  url: `https://github.com/exemple/${id}`,
  defaultBranch: 'main',
  pullRequests: [],
  issues: [],
  ...rest,
});

const pr = (repoId: string, number: number, title: string, rest: Partial<ApiPullRequest> = {}): ApiPullRequest => ({
  number,
  title,
  draft: false,
  url: `https://github.com/exemple/${repoId}/pull/${number}`,
  baseRef: 'main',
  ci: 'success',
  checks: [{ name: 'Tests', state: 'success' }],
  mergeState: 'clean',
  threadUrl: `${PROJECT}?thread=cmsg_exemple${number}`,
  ...rest,
});

const COLUMNS = ['À faire', 'En cours', 'Plus tard', 'Terminé'];
const issue = (repoId: string, number: number, title: string, column?: number): ApiIssue => ({
  number,
  title,
  url: `https://github.com/exemple/${repoId}/issues/${number}`,
  ...(column === undefined ? {} : { state: COLUMNS[column], stateRank: column }),
});

const projets: ProjetsResponse = {
  generatedAt: NOW,
  spaces: [
    { id: 'jardin', name: 'Jardin', url: PROJECT },
    { id: 'cuisine', name: 'Cuisine', url: PROJECT },
    { id: 'atelier', name: 'Atelier' },
  ],
  projects: [
    repo('potager', 'Potager', 'jardin', {
      pullRequests: [pr('potager', 61, 'Prévenir quand il faut arroser')],
      issues: [
        issue('potager', 58, 'Calendrier des semis', 1),
        issue('potager', 57, "Capteur d'humidité", 0),
        issue('potager', 52, 'Photos des plants', 0),
        issue('potager', 40, 'Rotation des cultures', 2),
        issue('potager', 31, 'Liste des graines', 3),
      ],
    }),
    repo('meteo', 'Météo', 'jardin', { pullRequests: [pr('meteo', 12, 'Afficher la pluie prévue', { mergeState: 'blocked' })] }),
    repo('recettes', 'Recettes', 'cuisine', {
      pullRequests: [
        pr('recettes', 8, 'Menus de la semaine', { ci: 'failure', checks: [{ name: 'Tests', state: 'failure' }] }),
        pr('recettes', 9, 'Liste de courses', { draft: true, ci: 'pending' }),
      ],
      issues: [issue('recettes', 5, 'Convertir les grammes en tasses')],
    }),
    repo('placard', 'Placard', 'cuisine', { pullRequests: [pr('placard', 3, 'Mettre à jour le lecteur de codes-barres')] }),
    repo('plans', 'Plans', 'atelier'),
    repo('notes', 'Notes', undefined, { error: 'github_404', removable: true }),
  ],
};

const sessions: SessionsResponse = { snapshotAt: null, snapshot: null };

const decisions: DecisionsResponse = {
  generatedAt: NOW,
  snapshotAt: null,
  errors: [],
  decisions: [
    {
      id: 'dependabot-3',
      projectId: 'placard',
      kind: 'choix',
      question: 'Passer à la version 8 du lecteur ?',
      context: ['Mise à jour majeure.'],
      options: [],
      reversible: true,
      topic: 'technique',
      freeText: 'non',
      blocking: false,
      links: [{ kind: 'pr', number: 3 }],
      askedAt: NOW,
      askedBy: { kind: 'pr', number: 3 },
      source: 'dependabot',
    },
  ],
};

export const mockData = buildLiveData(projets, sessions, decisions, new Date(NOW));
