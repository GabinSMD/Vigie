import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from '../App';
import type { ConsigneState, ProjetsResponse, SessionsResponse } from '../data/api';
import { CONSIGNE_MAX } from '../data/consigne';
import { CONSIGNES_POLL_MS } from '../data/consigneApi';
import { buildLiveData } from '../data/live';
import { DataSetProvider } from '../data/source';
import { StoreProvider } from '../data/store';

const NOW = new Date('2026-11-24T14:10:00Z');
const API = 'https://vigie.example.org/';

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
      pullRequests: [],
      issues: [],
    },
  ],
};

const base = { projectId: 'vigie', role: 'Développeur', line: 'Travaille', summary: 'Résumé', events: [] };
const sessions: SessionsResponse = {
  snapshotAt: '2026-11-24T14:02:00Z',
  snapshot: {
    version: 1,
    generatedAt: '2026-11-24T14:02:00Z',
    sessions: [
      { ...base, id: 'session_01EN', title: 'En cours', status: 'neutre', statusLabel: 'En cours' },
      { ...base, id: 'session_01FIN', title: 'Finie', status: 'ok', statusLabel: 'Terminée' },
    ],
  },
};

const state = (over: Partial<ConsigneState> = {}): ConsigneState => ({
  id: 'ord_01JDZ3K6V8Q2ABCDEFGHJKMN',
  projectId: 'vigie',
  sessionId: 'session_01EN',
  text: 'Pousse la branche.',
  status: 'en_attente',
  createdAt: '2026-11-24T14:11:00Z',
  expiresAt: '2026-11-24T17:11:00Z',
  ...over,
});

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** API simulée : `GET /api/consignes` rend `listed`, `POST /api/ordres` rend `post(body)`. */
function stubApi(listed: ConsigneState[], post: (body: Record<string, string>) => Response = (b) => reply(201, { ordre: { ...state({ text: b.text }), type: 'consigne', by: 'gabin', target: { kind: 'session', id: b.sessionId } } })) {
  const posted: Record<string, string>[] = [];
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.startsWith(`${API}api/consignes?`)) {
      const id = new URL(input).searchParams.get('sessionId');
      return reply(200, { generatedAt: NOW.toISOString(), consignes: listed.filter((c) => c.sessionId === id) });
    }
    expect(input).toBe(`${API}api/ordres`);
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', redirect: 'manual' });
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    posted.push(body);
    return post(body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { posted, fetchMock };
}

function renderSession(id: string) {
  window.location.hash = `#/projets/vigie/sessions/${id}`;
  return render(
    <DataSetProvider value={{ ...buildLiveData(projets, sessions, NOW), apiUrl: API }}>
      <StoreProvider>
        <HashRouter>
          <Shell />
        </HashRouter>
      </StoreProvider>
    </DataSetProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('Envoyer une consigne en données réelles (#94)', () => {
  it('session en cours : bouton actif, feuille vide avec compteur et rappel, envoi, puis « Envoyée » sur la fiche', async () => {
    const user = userEvent.setup();
    const { posted } = stubApi([]);
    renderSession('session_01EN');
    const button = screen.getByRole('button', { name: 'Envoyer une consigne' });
    expect(button).toBeEnabled();
    await user.click(button);

    const field = screen.getByLabelText('Consigne pour la session');
    expect(field).toHaveValue('');
    expect(screen.getByText(`0 / ${CONSIGNE_MAX} caractères`)).toBeInTheDocument();
    expect(screen.getByText(/Jamais de secret ici/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Envoyer la consigne' })).toBeDisabled();

    await user.type(field, 'Pousse la branche.');
    expect(screen.getByText(`18 / ${CONSIGNE_MAX} caractères`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Envoyer la consigne' }));

    expect(posted).toEqual([{ type: 'consigne', projectId: 'vigie', sessionId: 'session_01EN', text: 'Pousse la branche.' }]);
    const list = await screen.findByRole('region', { name: 'Consignes envoyées' });
    expect(within(list).getByText('Pousse la branche.')).toBeInTheDocument();
    expect(within(list).getByText('Envoyée')).toBeInTheDocument();
  });

  it('affiche l’état de chaque consigne : transmise, refusée avec la raison, expirée', async () => {
    stubApi([
      state({ id: 'ord_3', text: 'Troisième', status: 'fait', result: 'Transmis à la session', doneAt: '2026-11-24T14:12:00Z' }),
      state({ id: 'ord_2', text: 'Deuxième', status: 'refuse', reason: 'Session archivée ou introuvable' }),
      state({ id: 'ord_1', text: 'Première', status: 'expire', reason: "Le pilote ne l'a pas prise à temps." }),
    ]);
    renderSession('session_01EN');
    const list = await screen.findByRole('region', { name: 'Consignes envoyées' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Transmise');
    expect(items[0]).toHaveTextContent('Transmis à la session, le 24/11 à 15 h 12.');
    expect(items[1]).toHaveTextContent('Refusée');
    expect(items[1]).toHaveTextContent('Session archivée ou introuvable');
    expect(items[2]).toHaveTextContent('Expirée');
    expect(items[2]).toHaveTextContent("Le pilote ne l'a pas prise à temps.");
  });

  it('secret, e-mail ou texte trop long : signalé avant l’envoi, rien ne part', async () => {
    const user = userEvent.setup();
    const { posted } = stubApi([]);
    renderSession('session_01EN');
    await user.click(screen.getByRole('button', { name: 'Envoyer une consigne' }));
    const field = screen.getByLabelText('Consigne pour la session');
    await user.type(field, 'password=hunter2');
    expect(screen.getByRole('alert')).toHaveTextContent(/Ne colle jamais de clé/);
    expect(screen.getByRole('button', { name: 'Envoyer la consigne' })).toBeDisabled();
    await user.clear(field);
    await user.type(field, 'Écris à jean@example.org');
    expect(screen.getByRole('alert')).toHaveTextContent(/Pas d'adresse e-mail/);
    expect(screen.getByRole('button', { name: 'Envoyer la consigne' })).toBeDisabled();
    expect(field).toHaveAttribute('maxLength', String(CONSIGNE_MAX));
    expect(posted).toEqual([]);
  });

  it('refus du Worker (doublon) : la raison s’affiche dans la feuille, le texte reste', async () => {
    const user = userEvent.setup();
    stubApi([], () => reply(409, { error: 'consigne_en_double', message: 'Tu viens d’envoyer cette même consigne.' }));
    renderSession('session_01EN');
    await user.click(screen.getByRole('button', { name: 'Envoyer une consigne' }));
    await user.type(screen.getByLabelText('Consigne pour la session'), 'Pousse la branche.');
    await user.click(screen.getByRole('button', { name: 'Envoyer la consigne' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Consigne refusée : Tu viens d’envoyer cette même consigne.');
    expect(screen.getByLabelText('Consigne pour la session')).toHaveValue('Pousse la branche.');
    expect(screen.queryByRole('region', { name: 'Consignes envoyées' })).not.toBeInTheDocument();
  });

  it('session terminée : bouton désactivé, avec la raison', () => {
    stubApi([]);
    renderSession('session_01FIN');
    const button = screen.getByRole('button', { name: /Envoyer une consigne/ });
    expect(button).toBeDisabled();
    expect(button).not.toHaveTextContent('Bientôt');
    expect(button).toHaveAccessibleDescription('Session terminée : elle ne reçoit plus de consigne.');
  });

  it('relit l’état toutes les 30 s tant qu’une consigne attend, puis s’arrête', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let current: ConsigneState[] = [state()];
      const { fetchMock } = stubApi([]);
      fetchMock.mockImplementation(async () => reply(200, { generatedAt: NOW.toISOString(), consignes: current }));
      renderSession('session_01EN');
      const list = await screen.findByRole('region', { name: 'Consignes envoyées' });
      expect(within(list).getByText('Envoyée')).toBeInTheDocument();
      current = [state({ status: 'fait', result: 'Transmis à la session', doneAt: '2026-11-24T14:12:00Z' })];
      await act(() => vi.advanceTimersByTimeAsync(CONSIGNES_POLL_MS));
      expect(within(screen.getByRole('region', { name: 'Consignes envoyées' })).getByText('Transmise')).toBeInTheDocument();
      const calls = fetchMock.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(CONSIGNES_POLL_MS * 3));
      expect(fetchMock.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('relit l’état au retour sur l’onglet', async () => {
    let current: ConsigneState[] = [state({ status: 'fait', result: 'Transmis à la session' })];
    const { fetchMock } = stubApi([]);
    fetchMock.mockImplementation(async () => reply(200, { generatedAt: NOW.toISOString(), consignes: current }));
    renderSession('session_01EN');
    await screen.findByText('Transmise');
    current = [state({ id: 'ord_2', text: 'Nouvelle', status: 'refuse', reason: 'Session archivée ou introuvable' }), ...current];
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await screen.findByText(/Session archivée ou introuvable/)).toBeInTheDocument();
  });

  it('une réponse tardive pour une autre session ne s’affiche pas sur la fiche', async () => {
    let releaseA: (r: Response) => void = () => {};
    const fetchMock = vi.fn(async (input: string) => {
      const id = new URL(input).searchParams.get('sessionId');
      if (id === 'session_01EN') return new Promise<Response>((resolve) => (releaseA = resolve));
      return reply(200, { generatedAt: NOW.toISOString(), consignes: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSession('session_01EN');
    await act(async () => {
      window.location.hash = '#/projets/vigie/sessions/session_01FIN';
    });
    expect(await screen.findByRole('heading', { name: 'Finie' })).toBeInTheDocument();
    await act(async () => releaseA(reply(200, { generatedAt: NOW.toISOString(), consignes: [state({ text: 'Secret de A' })] })));
    expect(screen.queryByText('Secret de A')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Consignes envoyées' })).not.toBeInTheDocument();
  });
});
