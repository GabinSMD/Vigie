import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, vi } from 'vitest';
import { ReadState } from '../components/ReadState';
import { SidePanel } from '../components/SidePanel';
import { DataProvider, STALE_MS, useData, type SaveResult } from './source';

let saved: SaveResult | undefined;
function Probe() {
  const { loading, repos, save } = useData();
  return (
    <>
      <p>{loading ? 'chargement' : `${repos.length} dépôts`}</p>
      <button type="button" onClick={() => void save({ action: 'retirer-depot', id: 'x' }).then((r) => (saved = r))}>
        retirer
      </button>
      <ReadState />
    </>
  );
}

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const project = { id: 'x', owner: 'e', repo: 'x', name: 'x', url: '', defaultBranch: null, pullRequests: [], issues: [] };
const ok: Record<string, () => Response> = {
  '/api/projets': () => respond({ generatedAt: '2026-12-24T14:00:00Z', projects: [project] }),
  '/api/decisions': () => respond({ generatedAt: '', snapshotAt: null, decisions: [], errors: [] }),
};
function start(overrides: Record<string, () => Response> = {}) {
  const routes = { ...ok, ...overrides };
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => routes[url]!());
  vi.stubGlobal('fetch', fetch);
  render(<DataProvider apiUrl="/"><Probe /></DataProvider>);
  return { fetch, routes };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  saved = undefined;
});

describe('DataProvider', () => {
  it('reste sur les données fictives sans URL d\'API, sans appel réseau', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<DataProvider apiUrl={undefined}><Probe /></DataProvider>);
    expect(screen.getByText('6 dépôts')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('accepte « / » : l\'API est lue sur la même origine', async () => {
    const { fetch } = start();
    expect(await screen.findByText('1 dépôts')).toBeInTheDocument();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/projets', '/api/decisions']);
  });

  it('sans les décisions, le reste s\'affiche et le manque est dit', async () => {
    start({ '/api/decisions': () => respond({}, 502) });
    expect(await screen.findByText('1 dépôts')).toBeInTheDocument();
    expect(screen.getByText(/questions en attente n'ont pas pu être lues/)).toBeInTheDocument();
  });

  it('lecture impossible, puis « Réessayer »', async () => {
    const { routes } = start({ '/api/projets': () => respond({}, 502) });
    expect(await screen.findByText('Lecture impossible.')).toBeInTheDocument();
    routes['/api/projets'] = ok['/api/projets']!;
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('1 dépôts')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adresse refusée (403) : le dit, et propose de changer de compte', async () => {
    start({ '/api/projets': () => respond({ error: 'forbidden' }, 403) });
    expect(await screen.findByText(/Cette adresse n'est pas autorisée/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Changer de compte' })).toBeInTheDocument();
    expect(screen.queryByText(/connexion à Internet/)).not.toBeInTheDocument();
  });

  it('se déconnecter : proposé avec l\'API, pas dans la démonstration', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (ok[url] ?? (() => respond({}, 503)))()));
    const live = render(<DataProvider apiUrl="/"><SidePanel /></DataProvider>);
    expect(await screen.findByRole('button', { name: 'Se déconnecter' })).toBeInTheDocument();
    live.unmount();
    render(<DataProvider apiUrl={undefined}><SidePanel /></DataProvider>);
    expect(screen.queryByRole('button', { name: 'Se déconnecter' })).not.toBeInTheDocument();
  });

  it.each([
    ['le Worker répond 401', () => respond({ error: 'unauthorized' }, 401)],
    ['Access renvoie vers sa page de connexion', () => ({ type: 'opaqueredirect', status: 0, ok: false }) as Response],
  ])('connexion expirée (%s) : le bouton recharge la page', async (_name, expired) => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const { fetch } = start({ '/api/projets': expired });
    await userEvent.click(await screen.findByRole('button', { name: 'Se reconnecter' }));
    expect(reload).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]![1]).toMatchObject({ redirect: 'manual' });
  });

  it('de retour sur l\'app, relit ce qui a vieilli et garde les données si ça échoue', async () => {
    const { fetch, routes } = start();
    await screen.findByText('1 dépôts');
    const back = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await back();
    expect(fetch).toHaveBeenCalledTimes(2);
    routes['/api/projets'] = () => respond({}, 502);
    const later = Date.now() + STALE_MS + 1;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await back();
    expect(await screen.findByText(/Mise à jour impossible/)).toBeInTheDocument();
    expect(screen.getByText('1 dépôts')).toBeInTheDocument();
  });

  it('une modification part en JSON, puis tout est relu', async () => {
    const { fetch } = start({ '/api/rangement': () => respond({ id: 'x' }) });
    await screen.findByText('1 dépôts');
    await userEvent.click(screen.getByRole('button', { name: 'retirer' }));
    await waitFor(() => expect(saved).toEqual({ ok: true, id: 'x' }));
    expect(fetch.mock.calls[2]).toEqual([
      '/api/rangement',
      { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{"action":"retirer-depot","id":"x"}' },
    ]);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('une modification refusée rend le message du Worker, sans relire', async () => {
    const { fetch } = start({ '/api/rangement': () => respond({ error: 'depot_de_base', message: 'Non.' }, 409) });
    await screen.findByText('1 dépôts');
    await userEvent.click(screen.getByRole('button', { name: 'retirer' }));
    await waitFor(() => expect(saved).toEqual({ ok: false, message: 'Non.' }));
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
