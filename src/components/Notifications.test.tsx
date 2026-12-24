import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter } from 'react-router-dom';
import { Shell } from '../App';
import { DataSetProvider } from '../data/source';
import type { Repo } from '../data/types';

const KEY = btoa('k'.repeat(65)).replace(/=+$/, '');
const repo: Repo = {
  id: 'jeu',
  name: 'Jeu',
  fullName: 'exemple/jeu',
  url: 'https://github.com/exemple/jeu',
  removable: false,
  unreadable: false,
  issues: [],
  issueCount: 0,
  pullRequests: [1, 2].map((number) => ({ number, title: `Titre ${number}`, url: `https://github.com/exemple/jeu/pull/${number}`, ready: true, status: 'ok', statusLabel: 'Prête', detail: '' }) as unknown as Repo['pullRequests'][number]),
};

function show(hash = '#/reglages', base: string | null = '') {
  window.location.hash = hash;
  render(
    <DataSetProvider value={{ ...(base === null ? {} : { base }), repos: [repo] }}>
      <HashRouter>
        <Shell />
      </HashRouter>
    </DataSetProvider>,
  );
}

/** Navigateur qui sait notifier : service worker, abonnement et accord simulés. */
function browser(permission: NotificationPermission, answer: NotificationPermission = 'granted') {
  const posts: unknown[] = [];
  let sub: unknown = null;
  const subscription = {
    endpoint: 'https://web.push.apple.com/a',
    options: { applicationServerKey: new TextEncoder().encode('k'.repeat(65)).buffer },
    toJSON: () => ({ endpoint: 'https://web.push.apple.com/a', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: async () => ((sub = null), true),
  };
  const registration = { pushManager: { getSubscription: async () => sub, subscribe: async () => (sub = subscription) } };
  const register = vi.fn(async () => registration);
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register, ready: Promise.resolve(registration), getRegistration: async () => registration } });
  vi.stubGlobal('PushManager', class {});
  const notification = { permission, requestPermission: async () => (notification.permission = answer) };
  vi.stubGlobal('Notification', notification);
  const api = { status: 200 };
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return Response.json({ publicKey: KEY, checkedAt: new Date().toISOString() });
    posts.push(JSON.parse(String(init.body)));
    return Response.json(api.status === 200 ? { ok: true } : { error: 'essai_refuse', message: "L'essai a été refusé." }, { status: api.status });
  });
  return { posts, api, subscribed: () => sub !== null };
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('Notifications', () => {
  it('active, renvoie un essai, puis désactive', async () => {
    const { posts, subscribed } = browser('default');
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Activer sur cet appareil' }));
    expect(await screen.findByText("Activées. Un essai vient d'être envoyé.")).toBeInTheDocument();
    const device = { endpoint: 'https://web.push.apple.com/a', p256dh: 'p', auth: 'a' };
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer un essai' }));
    await waitFor(() => expect(posts).toHaveLength(2));
    await userEvent.click(await screen.findByRole('button', { name: 'Désactiver' }));
    expect(await screen.findByRole('button', { name: 'Activer sur cet appareil' })).toBeInTheDocument();
    expect(posts).toEqual([{ action: 'activer', device }, { action: 'activer', device }, { action: 'desactiver', endpoint: device.endpoint }]);
    expect(subscribed()).toBe(false);
  });

  it("refusé par le Worker : le dit et ne laisse pas l'appareil abonné", async () => {
    const { api, subscribed } = browser('default');
    api.status = 502;
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Activer sur cet appareil' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("L'essai a été refusé.");
    expect(subscribed()).toBe(false);
  });

  it('accord refusé : aucun envoi, et la marche à suivre', async () => {
    const { posts } = browser('default', 'denied');
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Activer sur cet appareil' }));
    expect(await screen.findByText(/sont bloquées sur cet appareil/)).toBeInTheDocument();
    expect(posts).toEqual([]);
  });

  it("iPhone sans l'app installée : explique comment l'ajouter", () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)');
    show();
    expect(screen.getByText(/Sur l'écran d'accueil/)).toBeInTheDocument();
    agent.mockRestore();
  });

  it('absent de la démonstration', () => {
    show('#/reglages', null);
    expect(screen.queryByRole('heading', { name: 'Notifications' })).toBeNull();
  });
});

describe('PR ouverte depuis une notification', () => {
  it('la montre en premier', () => {
    show('#/depots/jeu/pr/2');
    expect(screen.getAllByRole('article').map((a) => a.querySelector('h2')!.textContent)).toEqual(['Titre 2', 'Titre 1']);
  });

  it("dit qu'elle n'est plus ouverte", () => {
    show('#/depots/jeu/pr/9');
    expect(screen.getByText("La PR #9 n'est plus ouverte.")).toBeInTheDocument();
  });
});
