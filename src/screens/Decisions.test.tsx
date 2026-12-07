import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { App, Shell } from '../App';
import type { Decision, DecisionsResponse, OrdreRepondre, ProjetsResponse, SessionsResponse } from '../data/api';
import { buildLiveData } from '../data/live';
import { DataSetProvider } from '../data/source';
import { CLOCK_TICK, StoreProvider } from '../data/store';

const go = (hash: string) => {
  window.location.hash = hash;
};
const nav = () => screen.getByRole('navigation', { name: 'Navigation principale' });
const todoNumber = () => Number.parseInt(nav().querySelector('.cnt')?.textContent ?? '', 10);
/** Carte d'une décision, retrouvée par sa question (titre h3). */
const card = (question: string | RegExp) => screen.getByRole('article', { name: question });

describe('Décisions sur la page d’un projet', () => {
  it('la question oui/non apparaît sur treizero avec ses deux boutons', () => {
    go('#/projets/treizero');
    render(<App />);
    const c = card(/La limite de 8 joueurs/);
    expect(c).toHaveTextContent('Décision');
    expect(c).not.toHaveTextContent('treizero ·');
    expect(within(c).getByRole('button', { name: 'Oui' })).toBeInTheDocument();
    expect(within(c).getByRole('button', { name: 'Non' })).toBeInTheDocument();
    expect(within(c).queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('le livrable apparaît sur Waterline, sans le message « Aucune session »', () => {
    go('#/projets/waterline');
    render(<App />);
    const c = card(/Maquette « Amirauté »/);
    expect(c).toHaveTextContent('Livrable');
    expect(within(c).getByRole('button', { name: 'Valider' })).toBeInTheDocument();
    expect(screen.queryByText("Aucune session pour ce projet aujourd'hui.")).not.toBeInTheDocument();
  });

  it('valider depuis le projet passe le livrable en « Envoyée » et le retire du compte de « À faire »', async () => {
    const user = userEvent.setup();
    go('#/projets/waterline');
    render(<App />);
    const before = todoNumber();
    await user.click(within(card(/Maquette « Amirauté »/)).getByRole('button', { name: 'Valider' }));
    const c = card(/Maquette « Amirauté »/);
    expect(within(c).getByText('Envoyée')).toBeInTheDocument();
    expect(c).toHaveTextContent('Ton choix : Valider');
    expect(within(c).queryByRole('button', { name: 'Valider' })).not.toBeInTheDocument();
    expect(todoNumber()).toBe(before - 1);
    expect(screen.getByText('Livrable validé.')).toBeInTheDocument();
  });

  it('une réponse donnée dans le projet se retrouve dans « À faire », et inversement', async () => {
    const user = userEvent.setup();
    go('#/projets/treizero');
    render(<App />);
    await user.click(within(card(/La limite de 8 joueurs/)).getByRole('button', { name: 'Oui' }));
    await user.click(within(nav()).getByRole('link', { name: /À faire/ }));
    const c = card(/La limite de 8 joueurs/);
    expect(within(c).getByText('Envoyée')).toBeInTheDocument();
    expect(within(c).queryByRole('button', { name: 'Oui' })).not.toBeInTheDocument();
  });

  it('un projet sans décision (StreamBox hors sa décision) n’affiche aucune carte en trop', () => {
    go('#/projets/streambox');
    render(<App />);
    expect(screen.getAllByRole('article', { name: /historique/ })).toHaveLength(1);
    expect(screen.queryByText('Livrable')).not.toBeInTheDocument();
  });

  it('un seul bouton plein dans main, et c’est celui de la décision la plus urgente', () => {
    go('#/projets/treizero');
    render(<App />);
    const pri = screen.getByRole('main').querySelectorAll('.btn.pri');
    expect(pri).toHaveLength(1);
    expect(pri[0]).toHaveTextContent('Oui');
  });

  it('la page Projet montre toutes les options, sans « Voir les n options »', () => {
    go('#/projets/waterline');
    render(<App />);
    const c = card('Où héberger le site vitrine ?');
    expect(within(c).getAllByRole('radio')).toHaveLength(4);
    expect(within(c).queryByRole('button', { name: /Voir les/ })).not.toBeInTheDocument();
  });

  it('« Répondues récemment » : 7 jours dans le projet', () => {
    go('#/projets/treizero');
    render(<App />);
    const section = screen.getByRole('region', { name: 'Répondues récemment' });
    expect(within(section).getByRole('article', { name: /Trier les matchs/ })).toBeInTheDocument();
    expect(within(section).getByRole('article', { name: /couleur par équipe/ })).toBeInTheDocument();
  });
});

describe('« En attente de ta réponse » dans « À faire par toi »', () => {
  it('section entre « Bloque un agent » et « À valider », triée (§ 3.1)', () => {
    go('#/');
    render(<App />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Bloque un agent (1)', 'En attente de ta réponse (9)', 'À valider (2)']);
    const section = screen.getByRole('region', { name: /En attente de ta réponse/ });
    const titles = within(section)
      .getAllByRole('article')
      .filter((a) => !a.closest('details'))
      .map((a) => within(a).getByRole('heading', { level: 3 }).textContent);
    /* Bloquante, puis sensibles (argent, données) de la plus ancienne à la plus récente, puis les autres. */
    expect(titles.slice(0, 2)).toEqual(["Supprimer l'historique d'écoute de plus de 2 ans ?", 'Où héberger le site vitrine ?']);
    expect(titles.indexOf('Quelle police pour les titres ?')).toBeLessThan(titles.indexOf("La limite de 8 joueurs s'applique-t-elle à la Coupe de France ?"));
    /* Les envoyées viennent après celles qui t'attendent. */
    expect(titles.at(-1)).toBe('Quel jour envoyer la relance des inscriptions ?');
  });

  it('la décision bloquante est cerclée et dit « Bloque l’agent »', () => {
    go('#/');
    render(<App />);
    const c = card(/historique d'écoute/);
    expect(c).toHaveClass('urgent');
    expect(within(c).getByText("Bloque l'agent")).toBeInTheDocument();
  });

  it('les répondues depuis 24 h sont repliées en fin de section', () => {
    go('#/');
    render(<App />);
    const details = screen.getByText('Répondues depuis 24 h (1)').closest('details') as HTMLElement;
    expect(details).not.toHaveAttribute('open');
    expect(within(details).getByRole('article', { name: /Trier les matchs/ })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /couleur par équipe/ })).not.toBeInTheDocument();
  });

  it('au-delà de 3 options, seule la recommandée est montrée, puis « Voir les 4 options »', async () => {
    const user = userEvent.setup();
    go('#/');
    render(<App />);
    const c = card('Où héberger le site vitrine ?');
    expect(within(c).getAllByRole('radio')).toHaveLength(1);
    expect(within(c).getByRole('radio')).toHaveTextContent('Recommandé');
    await user.click(within(c).getByRole('button', { name: 'Voir les 4 options' }));
    expect(within(c).getAllByRole('radio')).toHaveLength(4);
  });

  it('un seul bouton plein dans main, celui du blocage', () => {
    go('#/');
    const { container } = render(<App />);
    const pri = container.querySelectorAll('main .btn.pri');
    expect(pri).toHaveLength(1);
    expect(pri[0]).toHaveTextContent('Voir où poser la clé');
  });

  it('hors ligne : les réponses sont désactivées', () => {
    go('#/?etat=horsligne');
    render(<App />);
    expect(within(card(/La limite de 8 joueurs/)).getByRole('button', { name: 'Oui' })).toBeDisabled();
    expect(within(card(/Quel critère/)).getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    expect(within(card(/Quelle police/)).getByRole('button', { name: 'Renvoyer' })).toBeDisabled();
  });
});

describe('La carte de décision', () => {
  beforeEach(() => go('#/projets/ecole-saas'));

  it('options en radiogroup, aucune présélection, recommandée en premier avec mot et étoile', () => {
    render(<App />);
    const c = card(/Quel critère/);
    const group = within(c).getByRole('radiogroup', { name: /Quel critère/ });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    radios.forEach((r) => expect(r).toHaveAttribute('aria-checked', 'false'));
    expect(radios[0]).toHaveTextContent("3 passages verts d'affiléeRecommandé");
    expect(radios[0]!.querySelector('.rec svg')).not.toBeNull();
    expect(radios.filter((r) => r.textContent?.includes('Recommandé'))).toHaveLength(1);
  });

  it('radiogroup au clavier : une seule tabulation, les flèches choisissent', async () => {
    const user = userEvent.setup();
    render(<App />);
    const radios = within(card(/Quel critère/)).getAllByRole('radio');
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    radios[0]!.focus();
    await user.keyboard('{ArrowDown}');
    expect(radios[1]).toHaveFocus();
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(radios[2]).toHaveFocus();
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, -1, 0]);
    await user.keyboard('{Home}');
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
  });

  it('« Envoyer » désactivé avec la raison écrite, puis envoi : état « Envoyée » et « Modifier »', async () => {
    const user = userEvent.setup();
    render(<App />);
    const c = card(/Quel critère/);
    const send = within(c).getByRole('button', { name: 'Envoyer' });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('Choisis une option.');
    await user.click(within(c).getAllByRole('radio')[0]!);
    expect(send).toBeEnabled();
    await user.type(within(c).getByLabelText('Précision (facultatif)'), 'Et préviens-moi au premier échec.');
    await user.click(send);
    const after = card(/Quel critère/);
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(after).toHaveTextContent("Ton choix : 3 passages verts d'affilée");
    expect(after).toHaveTextContent('Et préviens-moi au premier échec.');
    expect(after).toHaveTextContent(/Le pilote la transmettra à son prochain passage \((demain )?vers \d+ h\)/);
    await user.click(within(after).getByRole('button', { name: 'Modifier' }));
    expect(within(card(/Quel critère/)).getAllByRole('radio')[0]).toHaveAttribute('aria-checked', 'true');
    await user.click(within(card(/Quel critère/)).getByRole('button', { name: 'Garder la réponse envoyée' }));
    expect(within(card(/Quel critère/)).getByText('Envoyée')).toBeInTheDocument();
  });

  it('texte obligatoire : « Envoyer » attend le choix et le texte', async () => {
    const user = userEvent.setup();
    render(<App />);
    const c = card(/Quel nom pour le dépôt/);
    const send = within(c).getByRole('button', { name: 'Envoyer' });
    expect(send).toHaveAccessibleDescription('Choisis une option et écris ta réponse.');
    await user.click(within(c).getByRole('radio', { name: /Un autre nom/ }));
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('Écris ta réponse : elle est obligatoire.');
    await user.type(within(c).getByLabelText('Ta réponse (obligatoire)'), 'ecole-app');
    expect(send).toBeEnabled();
  });

  it('avertissement permanent sous le champ texte, et un secret n’est jamais envoyé', async () => {
    const user = userEvent.setup();
    render(<App />);
    const c = card(/Quel nom pour le dépôt/);
    const field = within(c).getByLabelText('Ta réponse (obligatoire)');
    expect(field).toHaveAccessibleDescription(/Ne colle jamais de clé, de jeton ni de mot de passe ici/);
    await user.click(within(c).getAllByRole('radio')[0]!);
    await user.type(field, 'token=abc');
    const send = within(c).getByRole('button', { name: 'Envoyer' });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription(/Ressemble à un secret/);
  });

  it('pas de champ texte quand freeText vaut non', () => {
    go('#/projets/treizero');
    render(<App />);
    expect(within(card(/La limite de 8 joueurs/)).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('étiquettes « Réversible » et liens PR / issue en nouvel onglet', () => {
    render(<App />);
    const c = card(/Quel critère/);
    expect(c).toHaveTextContent('↺ Réversible');
    const pr = within(c).getByRole('link', { name: 'PR #470 (nouvel onglet)' });
    expect(pr).toHaveAttribute('href', 'https://github.com/exemple/ecole-saas/pull/470');
    expect(pr).toHaveAttribute('target', '_blank');
    expect(pr).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(within(c).getByRole('link', { name: 'issue #468 (nouvel onglet)' })).toHaveAttribute('href', 'https://github.com/exemple/ecole-saas/issues/468');
  });

  it('kind action : pas de « Recommandé », l’option est seulement en premier', () => {
    go('#/projets/treizero');
    render(<App />);
    const c = card(/Teste la feuille de match/);
    expect(c).toHaveTextContent('Action');
    const radios = within(c).getAllByRole('radio');
    expect(radios[0]).toHaveTextContent('Fait, tout marche');
    expect(c).not.toHaveTextContent('Recommandé');
  });

  it('kind action déjà répondue (« Pas encore ») : revient « En attente » avec la dernière réponse, et se répond à nouveau (§ 5.4)', async () => {
    const user = userEvent.setup();
    go('#/projets/treizero');
    render(<App />);
    const c = card(/Teste la feuille de match/);
    expect(within(c).getByText('Attend toi')).toHaveAttribute('data-status', 'attention');
    expect(within(c).queryByText('Répondu')).not.toBeInTheDocument();
    expect(c).toHaveTextContent(/Dernière réponse : Pas encore, le \d{2}\/\d{2} à \d{2} h \d{2}/);
    await user.click(within(c).getByRole('radio', { name: /Fait, tout marche/ }));
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    const after = card(/Teste la feuille de match/);
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(after).toHaveTextContent('Ton choix : Fait, tout marche');
  });

  it('irréversible : « Envoyer » ouvre une confirmation qui rappelle le choix et le texte', async () => {
    const user = userEvent.setup();
    go('#/projets/streambox');
    render(<App />);
    const c = card(/historique d'écoute/);
    expect(c).toHaveTextContent('⚠ Irréversible');
    await user.click(within(c).getByRole('radio', { name: /Supprimer/ }));
    await user.type(within(c).getByLabelText('Précision (facultatif)'), 'Après la sauvegarde de lundi.');
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    const dialog = screen.getByRole('dialog', { name: 'Envoyer cette réponse ?' });
    expect(dialog).toHaveTextContent('Ton choix : Supprimer');
    expect(dialog).toHaveTextContent('Après la sauvegarde de lundi.');
    expect(within(dialog).getByRole('button', { name: 'Annuler' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    expect(within(card(/historique d'écoute/)).getByText("Bloque l'agent")).toBeInTheDocument();
    await user.click(within(card(/historique d'écoute/)).getByRole('button', { name: 'Envoyer' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Envoyer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(card(/historique d'écoute/)).getByText('Envoyée')).toBeInTheDocument();
  });
});

describe('Oui/non en un tap (D13)', () => {
  afterEach(() => vi.useRealTimers());

  it('un tap envoie, le toast « Annuler » rétablit la question', async () => {
    const user = userEvent.setup();
    go('#/projets/treizero');
    render(<App />);
    const before = todoNumber();
    await user.click(within(card(/La limite de 8 joueurs/)).getByRole('button', { name: 'Oui' }));
    expect(todoNumber()).toBe(before - 1);
    const status = screen.getByText('Réponse envoyée.').closest('[role="status"]') as HTMLElement;
    await user.click(within(status).getByRole('button', { name: 'Annuler' }));
    expect(within(card(/La limite de 8 joueurs/)).getByRole('button', { name: 'Oui' })).toBeInTheDocument();
    expect(todoNumber()).toBe(before);
    expect(screen.getByText('Réponse annulée.')).toBeInTheDocument();
  });

  it('le toast d’annulation reste 5 s, puis disparaît', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    go('#/projets/treizero');
    render(<App />);
    await user.click(within(card(/La limite de 8 joueurs/)).getByRole('button', { name: 'Non' }));
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument();
    expect(within(card(/La limite de 8 joueurs/)).getByText('Envoyée')).toBeInTheDocument();
  });
});

describe('États de la carte (§ 3.3)', () => {
  it('En attente : pastille attention « Attend toi »', () => {
    go('#/projets/ecole-saas');
    render(<App />);
    const pill = within(card(/Quel critère/)).getByText('Attend toi');
    expect(pill).toHaveAttribute('data-status', 'attention');
    expect(pill.querySelector('svg')).not.toBeNull();
  });

  it('Envoyée : pastille neutre avec icône, choix et texte en lecture seule, « Modifier »', () => {
    go('#/projets/ecole-saas');
    render(<App />);
    const c = card(/jour envoyer la relance/);
    const pill = within(c).getByText('Envoyée');
    expect(pill).toHaveAttribute('data-status', 'neutre');
    expect(pill.querySelector('svg')).not.toBeNull();
    expect(c).toHaveTextContent('Ton choix : Lundi matin');
    expect(c).toHaveTextContent('Avant 9 h si possible.');
    expect(within(c).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(c).getByRole('button', { name: 'Modifier' })).toBeInTheDocument();
  });

  it('Répondu : pastille ok, date, choix, texte et résultat', () => {
    go('#/projets/treizero');
    render(<App />);
    const c = card(/Trier les matchs/);
    expect(within(c).getByText('Répondu')).toHaveAttribute('data-status', 'ok');
    expect(c).toHaveTextContent(/Répondu le \d\d\/\d\d à \d\d h \d\d : Par date/);
    expect(c).toHaveTextContent('regroupe par jour');
    expect(c).toHaveTextContent('Transmis à la session');
    expect(within(c).queryByRole('button')).not.toBeInTheDocument();
  });

  it('Expirée : « Pas partie », heure limite et « Renvoyer »', async () => {
    const user = userEvent.setup();
    go('#/projets/waterline');
    render(<App />);
    const c = card(/Quelle police/);
    expect(within(c).getByText('Pas partie')).toHaveAttribute('data-status', 'bloque');
    expect(c).toHaveTextContent(/Le pilote ne l'a pas prise avant \d\d h \d\d\./);
    await user.click(within(c).getByRole('button', { name: 'Renvoyer' }));
    expect(within(card(/Quelle police/)).getByText('Envoyée')).toBeInTheDocument();
    expect(card(/Quelle police/)).toHaveTextContent('Ton choix : Sans empattements');
  });

  it('Refusée : la raison, puis « Répondre à nouveau » rouvre les options', async () => {
    const user = userEvent.setup();
    go('#/projets/ecole-saas');
    render(<App />);
    const c = card(/langue par défaut/);
    expect(within(c).getByText('Refusée')).toHaveAttribute('data-status', 'bloque');
    expect(c).toHaveTextContent('Option inconnue');
    await user.click(within(c).getByRole('button', { name: 'Répondre à nouveau' }));
    expect(within(card(/langue par défaut/)).getAllByRole('radio')).toHaveLength(2);
  });
});

/* --- Données réelles : GET /api/decisions simulé --- */

const NOW = new Date('2026-11-24T14:10:00Z');
const projets: ProjetsResponse = {
  generatedAt: NOW.toISOString(),
  projects: [
    { id: 'vigie', owner: 'GabinSMD', repo: 'Vigie', name: 'Vigie', url: 'https://github.com/GabinSMD/Vigie', defaultBranch: 'main', pullRequests: [], issues: [] },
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
        title: 'Session',
        status: 'attention',
        statusLabel: 'Attend ton avis',
        line: 'Question ouverte',
        summary: 'Résumé',
        events: [],
        questions: [{ id: '9-question-instantane', title: 'Question lue dans l’instantané', detail: 'en brouillon', prRef: '#9' }],
      },
    ],
  },
};
const decision: Decision = {
  id: '5-choix-nom',
  projectId: 'vigie',
  kind: 'choix',
  question: 'Quel nom pour la page ?',
  context: ['La PR #6 attend le nom.'],
  options: [
    { id: 'a', label: 'Tableau' },
    { id: 'b', label: 'Tour de contrôle' },
  ],
  recommended: 'b',
  reversible: true,
  topic: 'produit',
  freeText: 'facultatif',
  blocking: false,
  links: [{ kind: 'issue', number: 5 }],
  askedAt: '2026-11-24T12:00:00Z',
  askedBy: { kind: 'issue', number: 5 },
  source: 'issue',
};
/** Oui/non sans texte et réversible : un tap (D13). */
const yesNo: Decision = {
  ...decision,
  id: '7-garder-theme',
  question: 'On garde le thème sombre ?',
  context: ['La PR #7 attend.'],
  options: [
    { id: 'oui', label: 'Oui' },
    { id: 'non', label: 'Non' },
  ],
  recommended: undefined,
  freeText: 'non',
  links: [],
  askedAt: '2026-11-24T13:00:00Z',
};
const decisions: DecisionsResponse = { generatedAt: NOW.toISOString(), snapshotAt: sessions.snapshotAt, decisions: [decision], errors: [] };
const API = 'https://vigie.example.org/';

function renderLive(decisionsResponse: DecisionsResponse | null, apiUrl: string | undefined = API) {
  go('#/');
  return render(
    <DataSetProvider value={{ ...buildLiveData(projets, sessions, NOW, decisionsResponse), apiUrl }}>
      <StoreProvider>
        <HashRouter>
          <Shell />
        </HashRouter>
      </StoreProvider>
    </DataSetProvider>,
  );
}

const ordre = (body: { decisionId: string; optionId: string; text?: string }, over: Partial<OrdreRepondre> = {}): OrdreRepondre => ({
  id: 'ord_01JDZ3K6V8Q2ABCDEFGHJKMN',
  type: 'repondre',
  createdAt: '2026-11-24T14:11:00Z',
  expiresAt: '2026-11-24T17:11:00Z',
  by: 'gabin@example.org',
  projectId: 'vigie',
  decisionId: body.decisionId,
  question: 'Q',
  target: { kind: 'issue', number: 5 },
  optionId: body.optionId,
  optionLabel: body.optionId,
  ...(body.text ? { text: body.text } : {}),
  status: 'en_attente',
  ...over,
});

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** `POST /api/ordres` simulé : garde les corps envoyés, répond 201 sauf si `answer` dit autre chose. */
function stubApi(answer?: (body: Record<string, string>) => Response | Promise<Response>) {
  const sent: Record<string, string>[] = [];
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    expect(input).toBe('https://vigie.example.org/api/ordres');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', redirect: 'manual' });
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    sent.push(body);
    return answer ? answer(body) : reply(201, { ordre: ordre(body as never) });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, fetchMock };
}

describe('Décisions en données réelles', () => {
  /* Les données ont des dates fixes : l'heure de l'app est celle des données (sinon tout serait déjà expiré). */
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW }));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('une réponse « Envoyée » passe à « Pas partie » à son heure, sans recharger', async () => {
    vi.setSystemTime(new Date('2026-11-24T16:59:45Z'));
    renderLive({ ...decisions, decisions: [{ ...decision, answer: { id: 'ord_A', status: 'en_attente', optionId: 'b', createdAt: '2026-11-24T14:00:00Z', expiresAt: '2026-11-24T17:00:00Z' } }] });
    expect(within(card('Quel nom pour la page ?')).getByText('Envoyée')).toBeInTheDocument();
    expect(within(card('Quel nom pour la page ?')).getByRole('button', { name: 'Modifier' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(CLOCK_TICK));
    const after = card('Quel nom pour la page ?');
    expect(within(after).getByText('Pas partie')).toBeInTheDocument();
    expect(after).toHaveTextContent("Le pilote ne l'a pas prise avant 18 h 00.");
    expect(within(after).getByRole('button', { name: 'Renvoyer' })).toBeInTheDocument();
  });

  it('lit /api/decisions : carte complète, et « Envoyer » dépose l’ordre (plus de « Bientôt »)', async () => {
    const user = userEvent.setup();
    const { sent } = stubApi();
    renderLive(decisions);
    const c = card('Quel nom pour la page ?');
    expect(c).toHaveTextContent('Vigie · Décision');
    expect(within(c).getAllByRole('radio')[0]).toHaveTextContent('Tour de contrôleRecommandé');
    expect(within(c).getByRole('link', { name: 'issue #5 (nouvel onglet)' })).toHaveAttribute('href', 'https://github.com/GabinSMD/Vigie/issues/5');
    /* /api/decisions contient déjà les questions de l'instantané : pas de doublon lu à part. */
    expect(screen.queryByText('Question lue dans l’instantané')).not.toBeInTheDocument();
    expect(screen.queryByText(/Bientôt/, { selector: '.dec *' })).not.toBeInTheDocument();

    await user.click(within(c).getAllByRole('radio')[0]!);
    await user.type(within(c).getByLabelText('Précision (facultatif)'), 'Plus parlant.');
    const send = within(c).getByRole('button', { name: 'Envoyer' });
    expect(send).toBeEnabled();
    await user.click(send);

    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '5-choix-nom', optionId: 'b', text: 'Plus parlant.' }]);
    expect(await screen.findByText('Réponse envoyée.')).toBeInTheDocument();
    /* Envoyée : la carte quitte « En attente » et passe dans « Envoyées ». */
    const after = card('Quel nom pour la page ?');
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(after).toHaveTextContent('Ton choix : Tour de contrôle');
    expect(after).toHaveTextContent('Plus parlant.');
  });

  it('« Modifier » renvoie un nouvel ordre', async () => {
    const user = userEvent.setup();
    const { sent } = stubApi();
    renderLive({ ...decisions, decisions: [{ ...decision, answer: { id: 'ord_A', status: 'en_attente', optionId: 'b', createdAt: '2026-11-24T14:00:00Z', expiresAt: '2026-11-24T17:00:00Z' } }] });
    await user.click(within(card('Quel nom pour la page ?')).getByRole('button', { name: 'Modifier' }));
    const c = card('Quel nom pour la page ?');
    expect(within(c).getByRole('radio', { name: /Tour de contrôle/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(c).getByRole('radio', { name: /Tableau/ }));
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '5-choix-nom', optionId: 'a' }]);
    expect(await within(card('Quel nom pour la page ?')).findByText(/Ton choix/)).toHaveTextContent('Ton choix : Tableau');
  });

  const pending = { ...decisions, decisions: [{ ...decision, answer: { id: 'ord_A', status: 'en_attente' as const, optionId: 'b', createdAt: '2026-11-24T14:00:00Z', expiresAt: '2026-11-24T17:00:00Z' } }] };

  it('« Modifier » refusé en 409 « Déjà transmise » : l’ancienne réponse reste, prise par le pilote, pas « Refusée »', async () => {
    const user = userEvent.setup();
    stubApi(() => reply(409, { error: 'deja_transmise', message: 'Déjà transmise : le pilote a pris ta réponse.' }));
    renderLive(pending);
    await user.click(within(card('Quel nom pour la page ?')).getByRole('button', { name: 'Modifier' }));
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getByRole('radio', { name: /Tableau/ }));
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('Pas modifiée : Déjà transmise : le pilote a pris ta réponse.')).toBeInTheDocument();
    const after = card('Quel nom pour la page ?');
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(within(after).queryByText('Refusée')).not.toBeInTheDocument();
    expect(after).toHaveTextContent('Ton choix : Tour de contrôle');
    expect(after).toHaveTextContent('Le pilote est en train de la transmettre.');
    expect(within(after).queryByRole('button', { name: /Modifier|Répondre à nouveau/ })).not.toBeInTheDocument();
  });

  it('« Modifier » refusé en 409 « Déjà répondue » : la carte passe à « Répondu », pas « Envoyée »', async () => {
    const user = userEvent.setup();
    stubApi(() => reply(409, { error: 'deja_repondue', message: 'Déjà répondue : le pilote a transmis une réponse.' }));
    // Envoyée il y a une heure : une fois « Répondu », la carte reste dans « Répondues depuis 24 h ».
    const createdAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    // Une autre décision attend encore : l'accueil reste affiché, avec ses répondues repliées.
    renderLive({ ...decisions, decisions: [{ ...decision, answer: { id: 'ord_A', status: 'en_attente', optionId: 'b', createdAt, expiresAt } }, yesNo] });
    await user.click(within(card('Quel nom pour la page ?')).getByRole('button', { name: 'Modifier' }));
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getByRole('radio', { name: /Tableau/ }));
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('Pas modifiée : Déjà répondue : le pilote a transmis une réponse.')).toBeInTheDocument();
    // Plus rien à faire : la carte passe dans les répondues, repliées en fin de section.
    const details = screen.getByText('Répondues depuis 24 h (1)').closest('details') as HTMLElement;
    const after = within(details).getByRole('article', { name: 'Quel nom pour la page ?' });
    expect(within(after).getByText('Répondu')).toBeInTheDocument();
    expect(within(after).queryByText('Envoyée')).not.toBeInTheDocument();
    expect(within(after).queryByText('Refusée')).not.toBeInTheDocument();
    expect(within(after).queryByRole('alert')).not.toBeInTheDocument();
    expect(after).toHaveTextContent(/Répondu le .+ : Tour de contrôle/);
    expect(within(after).queryByRole('button', { name: /Modifier|Répondre à nouveau/ })).not.toBeInTheDocument();
  });

  it('« Modifier » refusé en 404 : message dans le formulaire, l’ancienne réponse reste active', async () => {
    const user = userEvent.setup();
    stubApi(() => reply(404, { error: 'decision_inconnue', message: 'Décision introuvable : elle a peut-être été retirée ou close entre-temps.' }));
    renderLive(pending);
    await user.click(within(card('Quel nom pour la page ?')).getByRole('button', { name: 'Modifier' }));
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getByRole('radio', { name: /Tableau/ }));
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    expect(await within(c).findByRole('alert')).toHaveTextContent('Décision introuvable');
    expect(within(c).queryByText('Refusée')).not.toBeInTheDocument();
    expect(within(c).queryByText('Répondu')).not.toBeInTheDocument();
  });

  it('« Modifier » refusé en 422 : message dans le formulaire, l’ancienne réponse reste active', async () => {
    const user = userEvent.setup();
    stubApi(() => reply(422, { error: 'option_inconnue', message: 'Option inconnue : la question a changé, réponds à nouveau.' }));
    renderLive(pending);
    await user.click(within(card('Quel nom pour la page ?')).getByRole('button', { name: 'Modifier' }));
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getByRole('radio', { name: /Tableau/ }));
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    expect(await within(c).findByRole('alert')).toHaveTextContent('Option inconnue');
    expect(within(c).queryByText('Refusée')).not.toBeInTheDocument();
    await user.click(within(c).getByRole('button', { name: 'Garder la réponse envoyée' }));
    const after = card('Quel nom pour la page ?');
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(after).toHaveTextContent('Ton choix : Tour de contrôle');
    expect(within(after).getByRole('button', { name: 'Modifier' })).toBeEnabled();
  });

  it('refus du Worker (404) : « Refusée » avec sa raison, puis « Répondre à nouveau »', async () => {
    const user = userEvent.setup();
    stubApi(() => reply(404, { error: 'decision_inconnue', message: 'Décision introuvable : elle a peut-être été retirée ou close entre-temps.' }));
    renderLive(decisions);
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getAllByRole('radio')[1]!);
    await user.type(within(c).getByLabelText('Précision (facultatif)'), 'Texte qui ne sera pas gardé');
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    const after = await screen.findByText('Refusée');
    const refused = after.closest('article') as HTMLElement;
    expect(refused).toHaveTextContent('Décision introuvable');
    expect(refused).not.toHaveTextContent('Texte qui ne sera pas gardé');
    expect(within(refused).getByRole('button', { name: 'Répondre à nouveau' })).toBeEnabled();
  });

  it('409 sans réponse jointe (Worker plus ancien) : « Refusée » avec sa raison, puis « Répondre à nouveau »', async () => {
    const user = userEvent.setup();
    stubApi(() => reply(409, { error: 'deja_repondue', message: 'Déjà répondue : le pilote a transmis une réponse.' }));
    renderLive(decisions);
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getAllByRole('radio')[0]!);
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    const refused = (await screen.findByText('Refusée')).closest('article') as HTMLElement;
    expect(refused).toHaveTextContent('Déjà répondue : le pilote a transmis une réponse.');
    expect(within(refused).getByRole('button', { name: 'Répondre à nouveau' })).toBeEnabled();
  });

  it('ordre pris puis abandonné : « Refusée » dit que le pilote peut encore la transmettre, et une nouvelle réponse part', async () => {
    const user = userEvent.setup();
    const { sent } = stubApi();
    const reason = "Le pilote l'a prise sans la terminer : il peut encore la transmettre. Vérifie la session avant de répondre à nouveau.";
    renderLive({
      ...decisions,
      decisions: [{ ...decision, answer: { id: 'ord_A', status: 'refuse', optionId: 'b', createdAt: '2026-11-24T10:00:00Z', expiresAt: '2026-11-24T13:00:00Z', reason } }],
    });
    const c = card('Quel nom pour la page ?');
    expect(within(c).getByText('Refusée')).toBeInTheDocument();
    expect(c).toHaveTextContent(reason);
    await user.click(within(c).getByRole('button', { name: 'Répondre à nouveau' }));
    const again = card('Quel nom pour la page ?');
    await user.click(within(again).getByRole('radio', { name: /Tableau/ }));
    await user.click(within(again).getByRole('button', { name: 'Envoyer' }));
    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '5-choix-nom', optionId: 'a' }]);
    expect(await within(card('Quel nom pour la page ?')).findByText(/Ton choix/)).toHaveTextContent('Ton choix : Tableau');
  });

  const pendingAnswer = { id: 'ord_A', status: 'en_attente' as const, optionId: 'b', text: 'Plus parlant.', createdAt: '2026-11-24T14:00:00Z', expiresAt: '2026-11-24T17:00:00Z' };

  it('« Modifier » après le passage du pilote, 409 avec la réponse jointe : la réponse prise s’affiche, pas « Refusée »', async () => {
    const user = userEvent.setup();
    stubApi(() =>
      reply(409, { error: 'deja_transmise', message: 'Déjà transmise : le pilote a pris ta réponse.', answer: { ...pendingAnswer, status: 'pris' } }),
    );
    renderLive({ ...decisions, decisions: [{ ...decision, answer: pendingAnswer }] });
    await user.click(within(card('Quel nom pour la page ?')).getByRole('button', { name: 'Modifier' }));
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getByRole('radio', { name: /Tableau/ }));
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));

    expect(await screen.findByText('Pas modifiée : Déjà transmise : le pilote a pris ta réponse.')).toBeInTheDocument();
    const after = card('Quel nom pour la page ?');
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(within(after).queryByText('Refusée')).not.toBeInTheDocument();
    expect(after).toHaveTextContent('Ton choix : Tour de contrôle');
    expect(after).toHaveTextContent('Le pilote est en train de la transmettre.');
    expect(within(after).queryByRole('button', { name: /Modifier|Répondre à nouveau/ })).not.toBeInTheDocument();
  });

  it('409 « Déjà répondue » : la carte passe à « Répondu » et quitte la liste, pas « Refusée »', async () => {
    const user = userEvent.setup();
    stubApi(() =>
      reply(409, {
        error: 'deja_repondue',
        message: 'Déjà répondue : le pilote a transmis une réponse.',
        answer: { ...pendingAnswer, status: 'fait', doneAt: '2026-11-24T14:05:00Z', result: 'Transmis à la session' },
      }),
    );
    renderLive(decisions);
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getAllByRole('radio')[0]!);
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('Déjà répondue : le pilote a transmis une réponse.')).toBeInTheDocument();
    /* Répondue, elle n'attend plus rien de toi (une carte « Refusée » resterait en attente avec « Répondre à nouveau »). */
    expect(screen.queryByText('Refusée')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Répondre à nouveau' })).not.toBeInTheDocument();
    expect(screen.getByText("Rien n'attend ta décision")).toBeInTheDocument();
  });

  it.each([
    ['réseau coupé', () => Promise.reject(new TypeError('Failed to fetch')), "Réseau indisponible : ta réponse n'est pas partie. Réessaie."],
    ['panne du Worker', () => reply(502, { error: 'decisions_unavailable' }), "Réseau indisponible : ta réponse n'est pas partie. Réessaie."],
    ['connexion Access expirée', () => reply(401, { error: 'unauthorized' }), 'Ta connexion a expiré : recharge la page pour te reconnecter.'],
  ])('%s : rien n’est parti, le formulaire reste rempli avec l’erreur', async (_name, answer, message) => {
    const user = userEvent.setup();
    stubApi(answer as never);
    renderLive(decisions);
    const c = card('Quel nom pour la page ?');
    await user.click(within(c).getAllByRole('radio')[0]!);
    await user.type(within(c).getByLabelText('Précision (facultatif)'), 'Mon texte');
    await user.click(within(c).getByRole('button', { name: 'Envoyer' }));
    expect(await within(c).findByRole('alert')).toHaveTextContent(message);
    expect(within(c).getByText('Attend toi')).toBeInTheDocument();
    expect(within(c).getByLabelText('Précision (facultatif)')).toHaveValue('Mon texte');
    expect(within(c).getByRole('button', { name: 'Envoyer' })).toBeEnabled();
  });

  it('oui/non en un tap : l’ordre ne part qu’après les 5 s, et jamais si tu annules', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { sent } = stubApi();
    renderLive({ ...decisions, decisions: [yesNo] });

    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Oui' }));
    expect(within(card('On garde le thème sombre ?')).getByText('Envoyée')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    act(() => vi.advanceTimersByTime(6000));
    expect(sent).toEqual([]);
    expect(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Oui' })).toBeInTheDocument();

    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Non' }));
    act(() => vi.advanceTimersByTime(4900));
    expect(sent).toEqual([]);
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '7-garder-theme', optionId: 'non' }]);
    expect(await within(card('On garde le thème sombre ?')).findByRole('button', { name: 'Modifier' })).toBeInTheDocument();
  });

  it('oui/non en un tap : si l’envoi échoue après 5 s, la question revient avec un message', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    stubApi(() => Promise.reject(new TypeError('Failed to fetch')));
    renderLive({ ...decisions, decisions: [yesNo] });
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Oui' }));
    await act(async () => {
      vi.advanceTimersByTime(5100);
    });
    expect(await screen.findByText("Réseau indisponible : ta réponse n'est pas partie. Réessaie.")).toBeInTheDocument();
    expect(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Oui' })).toBeInTheDocument();
  });

  const yesNoPending = { ...yesNo, answer: { id: 'ord_Y', status: 'en_attente' as const, optionId: 'oui', createdAt: '2026-11-24T14:00:00Z', expiresAt: '2026-11-24T17:00:00Z' } };

  /** Oui/non déjà envoyé (« Oui ») puis modifié en « Non » ; l'ordre part au bout des 5 s. */
  async function changeYesNo() {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderLive({ ...decisions, decisions: [yesNoPending] });
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Modifier' }));
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Non' }));
    await act(async () => {
      vi.advanceTimersByTime(5100);
    });
  }

  it('oui/non modifié, 409 « Déjà transmise » sans réponse jointe : l’ancienne réponse s’affiche prise par le pilote', async () => {
    const { sent } = stubApi(() => reply(409, { error: 'deja_transmise', message: 'Déjà transmise : le pilote a pris ta réponse.' }));
    await changeYesNo();
    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '7-garder-theme', optionId: 'non' }]);
    // L'état de la carte d'abord : sans le correctif, c'est lui qui casse (réponse rouverte, « Modifier »).
    await waitFor(() => expect(card('On garde le thème sombre ?')).toHaveTextContent('Le pilote est en train de la transmettre.'));
    const after = card('On garde le thème sombre ?');
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(after).toHaveTextContent('Ton choix : Oui');
    expect(within(after).queryByRole('button', { name: /Modifier|Répondre à nouveau/ })).not.toBeInTheDocument();
    expect(screen.getByText('Pas modifiée : Déjà transmise : le pilote a pris ta réponse.')).toBeInTheDocument();
  });

  it('oui/non modifié deux fois en 5 s, 409 sans réponse jointe : la réponse prise est celle du Worker, pas la locale', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { sent } = stubApi(() => reply(409, { error: 'deja_transmise', message: 'Déjà transmise : le pilote a pris ta réponse.' }));
    renderLive({ ...decisions, decisions: [yesNoPending] });
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Modifier' }));
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Non' }));
    // Pendant les 5 s : « Non » n'est pas parti, puis on revient à « Oui ».
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Modifier' }));
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Oui' }));
    await act(async () => {
      vi.advanceTimersByTime(5100);
    });
    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '7-garder-theme', optionId: 'oui' }]);
    await waitFor(() => expect(card('On garde le thème sombre ?')).toHaveTextContent('Le pilote est en train de la transmettre.'));
    expect(card('On garde le thème sombre ?')).toHaveTextContent('Ton choix : Oui');
    expect(card('On garde le thème sombre ?')).not.toHaveTextContent('Ton choix : Non');
  });

  it('oui/non répondu puis modifié pendant les 5 s, 409 sans réponse jointe : « Refusée », pas une réponse jamais partie', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { sent } = stubApi(() => reply(409, { error: 'deja_transmise', message: 'Déjà transmise : le pilote a pris ta réponse.' }));
    renderLive({ ...decisions, decisions: [yesNo] });
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Oui' }));
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Modifier' }));
    await user.click(within(card('On garde le thème sombre ?')).getByRole('button', { name: 'Non' }));
    await act(async () => {
      vi.advanceTimersByTime(5100);
    });
    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '7-garder-theme', optionId: 'non' }]);
    await waitFor(() => expect(within(card('On garde le thème sombre ?')).getByText('Refusée')).toBeInTheDocument());
    expect(screen.queryByText(/Pas modifiée/)).not.toBeInTheDocument();
  });

  it('oui/non modifié, 409 avec la réponse jointe : même message « Pas modifiée : » que « Modifier »', async () => {
    stubApi(() =>
      reply(409, { error: 'deja_transmise', message: 'Déjà transmise : le pilote a pris ta réponse.', answer: { ...yesNoPending.answer, status: 'pris' } }),
    );
    await changeYesNo();
    expect(await screen.findByText('Pas modifiée : Déjà transmise : le pilote a pris ta réponse.')).toBeInTheDocument();
    expect(card('On garde le thème sombre ?')).toHaveTextContent('Ton choix : Oui');
  });

  it('oui/non modifié, refusé en 422 : la carte retombe sur l’ancienne réponse, modifiable', async () => {
    stubApi(() => reply(422, { error: 'option_inconnue', message: 'Option inconnue : la question a changé, réponds à nouveau.' }));
    await changeYesNo();
    expect(
      await screen.findByText('Option inconnue : la question a changé, réponds à nouveau. Ta réponse envoyée avant reste valable.'),
    ).toBeInTheDocument();
    const after = card('On garde le thème sombre ?');
    expect(within(after).getByText('Envoyée')).toBeInTheDocument();
    expect(after).toHaveTextContent('Ton choix : Oui');
    expect(within(after).getByRole('button', { name: 'Modifier' })).toBeEnabled();
  });

  it('expirée : l’heure vient de expiresAt, et « Renvoyer » dépose un nouvel ordre', async () => {
    const user = userEvent.setup();
    const { sent } = stubApi();
    renderLive({
      ...decisions,
      decisions: [{ ...decision, answer: { id: 'ord_A', status: 'expire', optionId: 'a', text: 'Bref.', createdAt: '2026-11-23T21:30:00Z', expiresAt: '2026-11-24T08:00:00Z' } }],
    });
    const c = card('Quel nom pour la page ?');
    expect(c).toHaveTextContent("Le pilote ne l'a pas prise avant 09 h 00.");
    await user.click(within(c).getByRole('button', { name: 'Renvoyer' }));
    expect(sent).toEqual([{ type: 'repondre', projectId: 'vigie', decisionId: '5-choix-nom', optionId: 'a', text: 'Bref.' }]);
    expect(await screen.findByText('Réponse renvoyée.')).toBeInTheDocument();
  });

  it('sans /api/decisions, les questions de l’instantané restent visibles', () => {
    renderLive(null);
    expect(card('Question lue dans l’instantané')).toHaveTextContent('en brouillon');
    expect(screen.queryByText('Quel nom pour la page ?')).not.toBeInTheDocument();
  });
});
