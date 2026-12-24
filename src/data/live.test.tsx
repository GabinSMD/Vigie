import { render, screen, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { Shell } from '../App';
import type { ProjetsResponse, SessionsResponse } from './api';
import { buildLiveData } from './live';
import { DataSetProvider } from './source';
import { StoreProvider } from './store';

const NOW = new Date('2026-11-24T14:10:00Z');

const projets: ProjetsResponse = {
  generatedAt: NOW.toISOString(),
  projects: [
    {
      id: 'vigie',
      owner: 'GabinSMD',
      repo: 'Vigie',
      name: 'Vigie',
      url: 'https://github.com/GabinSMD/Vigie',
      defaultBranch: 'main',
      pullRequests: [
        { number: 12, title: 'Ajouter le Worker', draft: false, url: 'https://github.com/GabinSMD/Vigie/pull/12', baseRef: 'main', ci: 'success', checks: [{ name: 'Tests', state: 'success' }] },
        { number: 13, title: 'Brouillon', draft: true, url: 'https://github.com/GabinSMD/Vigie/pull/13', baseRef: 'main', ci: 'pending', checks: [] },
      ],
      issues: [{ number: 5, title: 'Une issue', url: 'https://github.com/GabinSMD/Vigie/issues/5' }],
    },
    {
      id: 'treizero',
      owner: 'GabinSMD',
      repo: 'treizero',
      name: 'treizero',
      url: 'https://github.com/GabinSMD/treizero',
      defaultBranch: null,
      pullRequests: [],
      issues: [],
      error: 'github_403',
    },
  ],
};

const sessions: SessionsResponse = {
  snapshotAt: '2026-11-24T14:02:00Z',
  snapshot: {
    version: 1,
    generatedAt: '2026-11-24T14:02:00Z',
    sessions: [
      {
        id: 's1',
        projectId: 'vigie',
        role: 'Développeur',
        ref: '#10',
        title: 'Lecture seule',
        status: 'attention',
        statusLabel: 'Attend ton avis',
        line: 'Question ouverte',
        summary: 'Résumé',
        waitingFor: 'Choisir le domaine',
        events: [{ kind: 'attente', title: 'Question posée', at: '2026-11-24T13:50:00Z' }],
        costUsd: 1.5,
      },
    ],
  },
};

function renderLive(hash: string) {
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

describe('buildLiveData', () => {
  it('convertit les dates en « il y a … » et ne garde aucun coût', () => {
    const data = buildLiveData(projets, sessions, NOW);
    expect(data.mode).toBe('live');
    expect(data.sessions[0]!.events[0]!.when).toBe('il y a 20 min');
    expect(JSON.stringify(data)).not.toContain('1.5');
    expect(data.projects.every((p) => p.costToday === 0 && p.costs.length === 0)).toBe(true);
  });

  it('déduit l\'état de la PR et les garde-fous', () => {
    const { pullRequests } = buildLiveData(projets, sessions, NOW);
    expect(pullRequests[0]).toMatchObject({ number: '#12', status: 'ok', statusLabel: 'Prête', guards: ['CI verte', 'Pas en brouillon', 'Branche principale'] });
    expect(pullRequests[1]).toMatchObject({ number: '#13', status: 'neutre', draft: true });
  });
});

describe('données réelles dans l\'app', () => {
  it('À faire : date de l\'instantané, actions désactivées « Bientôt », fusion = lien GitHub', () => {
    renderLive('#/');
    expect(screen.getByText(/Données de 15 h 02/)).toBeInTheDocument();
    // La consigne est branchée (#94) : plus de « Bientôt ».
    const consigne = screen.getByRole('button', { name: /Envoyer une consigne/ });
    expect(consigne).toBeEnabled();
    expect(consigne).not.toHaveTextContent('Bientôt');
    const link = screen.getByRole('link', { name: /Ouvrir sur GitHub/ });
    expect(link).toHaveAttribute('href', 'https://github.com/GabinSMD/Vigie/pull/12');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('Projets : pas de jauge de coût ; un dépôt illisible est signalé', () => {
    renderLive('#/projets');
    expect(screen.queryByText(/Coût du jour/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ sur \d+ \$/)).not.toBeInTheDocument();
    // Message court en français ; le code (github_403…) reste dans l'API et le journal du Worker.
    expect(screen.getByText('Lecture GitHub impossible, réessaie dans un instant.')).toBeInTheDocument();
    expect(screen.queryByText(/github_403/)).not.toBeInTheDocument();
  });

  it('Projet : pas d\'onglet Coût', () => {
    renderLive('#/projets/vigie');
    const nav = screen.getByRole('navigation', { name: 'Sections de Vigie' });
    expect(within(nav).queryByText('Coût')).not.toBeInTheDocument();
    expect(within(nav).getByText('Issues')).toBeInTheDocument();
  });

  it('Réglages : lecture seule, aucun montant', () => {
    renderLive('#/reglages');
    expect(screen.getByText('Lecture seule')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Modifier les réglages/ })).toBeDisabled();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });
});

describe('PR prises en charge (instantané `pullRequests`, issue #93)', () => {
  const pr = (number: number, title: string) => ({
    number,
    title,
    draft: false,
    url: `https://github.com/GabinSMD/Vigie/pull/${number}`,
    baseRef: 'main',
    ci: 'success' as const,
    checks: [{ name: 'Tests', state: 'success' as const }],
  });
  const withPrs: ProjetsResponse = {
    generatedAt: NOW.toISOString(),
    projects: [
      {
        id: 'vigie',
        owner: 'GabinSMD',
        repo: 'Vigie',
        name: 'Vigie',
        url: 'https://github.com/GabinSMD/Vigie',
        defaultBranch: 'main',
        pullRequests: [pr(92, 'Vraie attente'), pr(22, 'Bump mineur'), pr(11, 'Bump majeur')],
        issues: [],
      },
    ],
  };
  const snap = (pullRequests?: unknown): SessionsResponse => ({
    snapshotAt: '2026-11-24T14:02:00Z',
    snapshot: {
      version: 1,
      generatedAt: '2026-11-24T14:02:00Z',
      sessions: [],
      ...(pullRequests ? { pullRequests: pullRequests as never } : {}),
    },
  });
  const entries = [
    { repo: 'gabinsmd/vigie', number: 22, handledBy: 'pilote', reason: 'Dependabot mineure : le pilote la fusionne.' },
    { repo: 'GabinSMD/Vigie', number: 11, handledBy: 'attente', reason: 'Tu as décidé d\'attendre <b>la stable</b>.' },
    { repo: 'GabinSMD/autre', number: 92, handledBy: 'pilote', reason: 'Autre dépôt : sans effet ici.' },
  ];

  const renderHome = (data: ReturnType<typeof buildLiveData>) => {
    window.location.hash = '#/';
    return render(
      <DataSetProvider value={data}>
        <StoreProvider>
          <HashRouter>
            <Shell />
          </HashRouter>
        </StoreProvider>
      </DataSetProvider>,
    );
  };

  it('sort les PR prises en charge de « À valider » et du compteur, et les liste à part', () => {
    const data = buildLiveData(withPrs, snap(entries), NOW);
    expect(data.actionItems.map((i) => i.id)).toEqual(['pr-vigie-#92']);
    expect(data.handledPrs).toEqual([
      { id: 'pr-vigie-#22', projectId: 'vigie', prNumber: '#22', title: 'Bump mineur', handledBy: 'pilote', reason: 'Dependabot mineure : le pilote la fusionne.' },
      { id: 'pr-vigie-#11', projectId: 'vigie', prNumber: '#11', title: 'Bump majeur', handledBy: 'attente', reason: 'Tu as décidé d\'attendre <b>la stable</b>.' },
    ]);

    renderHome(data);
    const toValidate = screen.getByRole('region', { name: /À valider/ });
    expect(within(toValidate).getByText('Vraie attente')).toBeInTheDocument();
    expect(within(toValidate).queryByText('Bump mineur')).not.toBeInTheDocument();
    expect(within(toValidate).queryByText('Bump majeur')).not.toBeInTheDocument();

    const pilot = screen.getByText('Le pilote s\'en occupe (1)').closest('details')!;
    const hold = screen.getByText('En attente par ta décision (1)').closest('details')!;
    expect(pilot).not.toHaveAttribute('open');
    expect(hold).not.toHaveAttribute('open');
    expect(within(pilot).getByText('Bump mineur')).toBeInTheDocument();
    expect(within(pilot).getByText('Dependabot mineure : le pilote la fusionne.')).toBeInTheDocument();
    expect(within(hold).getByText('Bump majeur')).toBeInTheDocument();
    // Raison affichée comme texte, jamais comme HTML.
    expect(within(hold).getByText('Tu as décidé d\'attendre <b>la stable</b>.')).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav).getByText(/1 élément en attente/)).toBeInTheDocument();
  });

  it('sans le champ, rien ne change : toutes les PR prêtes restent dans « À valider »', () => {
    const data = buildLiveData(withPrs, snap(), NOW);
    expect(data.handledPrs).toEqual([]);
    expect(data.actionItems.map((i) => i.id)).toEqual(['pr-vigie-#92', 'pr-vigie-#22', 'pr-vigie-#11']);
    renderHome(data);
    expect(screen.queryByText(/Le pilote s'en occupe/)).not.toBeInTheDocument();
    expect(screen.queryByText(/En attente par ta décision/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Navigation principale' })).getByText(/3 éléments en attente/)).toBeInTheDocument();
  });

  it('une PR sans entrée garde le comportement actuel', () => {
    const data = buildLiveData(withPrs, snap([entries[0]]), NOW);
    expect(data.actionItems.map((i) => i.id)).toEqual(['pr-vigie-#92', 'pr-vigie-#11']);
    expect(data.handledPrs.map((h) => h.id)).toEqual(['pr-vigie-#22']);
  });

  it('seules les PR prises en charge ⇒ « 0 élément » mais la section repliée reste visible', () => {
    const only: ProjetsResponse = { ...withPrs, projects: [{ ...withPrs.projects[0]!, pullRequests: [pr(22, 'Bump mineur')] }] };
    const data = buildLiveData(only, snap(entries), NOW);
    expect(data.actionItems).toEqual([]);
    expect(data.projects[0]!.status).toBe('neutre');
    renderHome(data);
    expect(screen.getByText(/0 élément/)).toBeInTheDocument();
    expect(screen.getByText('Le pilote s\'en occupe (1)')).toBeInTheDocument();
  });
});

describe('projet sans rien à signaler (ni session, ni PR, ni erreur)', () => {
  const calme: ProjetsResponse = {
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
  const aucuneSession: SessionsResponse = {
    snapshotAt: '2026-11-24T14:02:00Z',
    snapshot: { version: 1, generatedAt: '2026-11-24T14:02:00Z', sessions: [] },
  };

  function renderCalme(hash: string) {
    window.location.hash = hash;
    return render(
      <DataSetProvider value={buildLiveData(calme, aucuneSession, NOW)}>
        <StoreProvider>
          <HashRouter>
            <Shell />
          </HashRouter>
        </StoreProvider>
      </DataSetProvider>,
    );
  }

  it('reçoit un libellé d\'état : la pastille neutre en exige un', () => {
    const [project] = buildLiveData(calme, aucuneSession, NOW).projects;
    expect(project.status).toBe('neutre');
    expect(project.statusLabel).toBe('Rien à signaler');
  });

  it('Projets : la liste s\'affiche au lieu d\'un écran vide', () => {
    renderCalme('#/projets');
    expect(screen.getByRole('heading', { name: 'waterline' })).toBeInTheDocument();
    expect(screen.getByText('Rien à signaler')).toBeInTheDocument();
  });

  it('Projet : la page d\'un projet calme s\'affiche', () => {
    renderCalme('#/projets/waterline');
    expect(screen.getByRole('heading', { name: 'waterline' })).toBeInTheDocument();
    expect(screen.getByText('Rien à signaler')).toBeInTheDocument();
  });
});

describe('PR prête mais bloquée côté GitHub (issue #95)', () => {
  const project = (mergeState?: string): ProjetsResponse => ({
    generatedAt: NOW.toISOString(),
    projects: [
      {
        id: 'vigie',
        owner: 'GabinSMD',
        repo: 'Vigie',
        name: 'Vigie',
        url: 'https://github.com/GabinSMD/Vigie',
        defaultBranch: 'main',
        pullRequests: [
          {
            number: 92,
            title: 'Bloquée',
            draft: false,
            url: 'https://github.com/GabinSMD/Vigie/pull/92',
            baseRef: 'main',
            ci: 'success',
            checks: [{ name: 'Tests', state: 'success' }],
            ...(mergeState ? { mergeState: mergeState as never } : {}),
          },
        ],
        issues: [],
      },
    ],
  });
  const prItem = (mergeState?: string) =>
    buildLiveData(project(mergeState), { snapshotAt: null, snapshot: null }, NOW).actionItems.find((i) => i.id === 'pr-vigie-#92');

  it.each([
    ['blocked', 'Bloquée par une règle de la branche'],
    ['dirty', 'Conflit avec la branche cible'],
    ['behind', 'En retard sur la branche cible'],
    ['clean', 'Prête à fusionner · pas en brouillon'],
    ['unstable', 'Prête à fusionner · pas en brouillon'],
    ['unknown', 'Prête à fusionner · pas en brouillon'],
    [undefined, 'Prête à fusionner · pas en brouillon'],
  ])('mergeState %s ⇒ « %s »', (state, expected) => {
    const item = prItem(state);
    expect(item?.kind === 'pr' && item.detail).toBe(expected);
  });
});

describe('rangement par projet Claude', () => {
  const PROJET = 'https://claude.ai/code/project/chan_01AB';
  const FIL = `${PROJET}?thread=cmsg_01CD`;
  const [vigie, treizero] = projets.projects as [ProjetsResponse['projects'][number], ProjetsResponse['projects'][number]];
  const rangés: ProjetsResponse = {
    ...projets,
    spaces: [{ id: 'vide', name: 'Sans dépôt' }, { id: 'a', name: 'Alpha', url: PROJET }],
    projects: [
      { ...vigie, spaceId: 'a', pullRequests: [{ ...vigie.pullRequests[0]!, threadUrl: FIL }, vigie.pullRequests[1]!] },
      treizero,
    ],
  };
  const show = (hash: string) => {
    window.location.hash = hash;
    return render(
      <DataSetProvider value={buildLiveData(rangés, sessions, NOW)}>
        <StoreProvider>
          <HashRouter>
            <Shell />
          </HashRouter>
        </StoreProvider>
      </DataSetProvider>,
    );
  };

  it('Projets : un groupe par projet Claude, le reste dans « Autres dépôts »', () => {
    show('#/projets');
    const alpha = screen.getByRole('region', { name: 'Alpha (1)' });
    expect(within(alpha).getByRole('heading', { level: 3, name: 'Vigie' })).toBeInTheDocument();
    expect(within(alpha).getByRole('link', { name: 'Ouvrir le projet Alpha (nouvel onglet)' })).toHaveAttribute('href', PROJET);
    expect(within(screen.getByRole('region', { name: 'Autres dépôts (1)' })).getByText('treizero')).toBeInTheDocument();
    expect(screen.queryByText(/Sans dépôt/)).not.toBeInTheDocument();
  });

  it('PR : ouvre son fil, ou le projet quand la PR ne dit pas son fil', () => {
    show('#/projets/vigie/pr');
    expect(screen.getByRole('link', { name: 'Ouvrir le fil (nouvel onglet)' })).toHaveAttribute('href', FIL);
    expect(screen.getByRole('link', { name: 'Ouvrir le projet (nouvel onglet)' })).toHaveAttribute('href', PROJET);
  });
});

describe('état des issues', () => {
  const [vigie] = projets.projects as [ProjetsResponse['projects'][number]];
  const show = (issues: typeof vigie.issues, issueCount?: number) => {
    window.location.hash = '#/projets/vigie/issues';
    return render(
      <DataSetProvider value={buildLiveData({ ...projets, projects: [{ ...vigie, issues, issueCount }] }, sessions, NOW)}>
        <StoreProvider>
          <HashRouter>
            <Shell />
          </HashRouter>
        </StoreProvider>
      </DataSetProvider>,
    );
  };
  const issue = (number: number, state?: string, stateRank?: number) => ({ number, title: `Issue ${number}`, url: 'https://github.com/x', state, stateRank });

  it('groupe par colonne, dans l\'ordre du tableau, et compte par état', () => {
    show([issue(3), issue(1, 'En cours', 1), issue(2, 'À faire', 0)], 4);
    expect(screen.getByText(/4 issues ouvertes \(1 À faire, 1 En cours, 2 sans état\)/)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['À faire (1)', 'En cours (1)', 'Sans état (1)']);
  });

  it('sans tableau lisible : liste simple, « Ouverte »', () => {
    show([issue(1)]);
    expect(screen.getByText('Ouverte')).toBeInTheDocument();
    expect(screen.queryByText(/sans état/i)).not.toBeInTheDocument();
  });
});
