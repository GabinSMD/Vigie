import { render, screen } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { Shell } from '../App';
import type { ProjetsResponse, SessionsResponse } from './api';
import { buildLiveData } from './live';
import { DataSetProvider } from './source';
import { StoreProvider } from './store';
import type { SnapshotSession } from './snapshot';

/* Issue #99 : l'instantané du pilote n'est pas validé ; une session sans `statusLabel` ne doit rien faire planter. */
const NOW = new Date('2026-12-07T10:00:00Z');

const projets: ProjetsResponse = {
  generatedAt: NOW.toISOString(),
  projects: [
    {
      id: 'waterline',
      owner: 'GabinSMD',
      repo: 'waterline',
      name: 'waterline',
      url: 'https://github.com/GabinSMD/waterline',
      defaultBranch: 'main',
      pullRequests: [],
      issues: [],
    },
  ],
};

function session(id: string, statusLabel: string | undefined): SnapshotSession {
  return {
    id,
    projectId: 'waterline',
    role: 'Développeur',
    title: `Session ${id}`,
    status: 'neutre',
    statusLabel: statusLabel as string,
    line: `Ligne ${id}`,
    summary: 'Résumé',
    events: [],
  };
}

const sessions: SessionsResponse = {
  snapshotAt: '2026-12-07T09:58:00Z',
  snapshot: {
    version: 1,
    generatedAt: '2026-12-07T09:58:00Z',
    sessions: [session('absent', undefined), session('vide', ''), session('blanc', '  ')],
  },
};

function renderAt(hash: string) {
  window.location.hash = hash;
  return render(
    <DataSetProvider value={buildLiveData(projets, sessions, NOW)}>
      <StoreProvider>
        <HashRouter>
          <Shell />
        </HashRouter>
      </StoreProvider>
    </DataSetProvider>,
  );
}

describe('session neutre sans libellé d\'état', () => {
  it('reçoit le libellé par défaut « En cours »', () => {
    const data = buildLiveData(projets, sessions, NOW);
    expect(data.sessions.map((s) => s.statusLabel)).toEqual(['En cours', 'En cours', 'En cours']);
  });

  it('garde un libellé fourni', () => {
    const data = buildLiveData(projets, { ...sessions, snapshot: { ...sessions.snapshot!, sessions: [session('a', 'En veille')] } }, NOW);
    expect(data.sessions[0].statusLabel).toBe('En veille');
  });

  it('Projets : la liste s\'affiche', () => {
    renderAt('#/projets');
    expect(screen.getByRole('heading', { name: 'waterline' })).toBeInTheDocument();
    expect(screen.queryByText('Cet écran n\'a pas pu s\'afficher')).not.toBeInTheDocument();
  });

  it('Projet : la fiche et ses sessions s\'affichent', () => {
    renderAt('#/projets/waterline');
    expect(screen.getByRole('heading', { name: 'waterline' })).toBeInTheDocument();
    expect(screen.getByText('Ligne absent')).toBeInTheDocument();
    expect(screen.getAllByText('En cours').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText('Cet écran n\'a pas pu s\'afficher')).not.toBeInTheDocument();
  });
});
