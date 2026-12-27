import { ACCESS_LOGOUT, signOut, WAIT_MS } from './signOut';

const HOST = 'vigie.gabin-simond.fr';

describe('se déconnecter', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('ferme Authelia avant Access, avec ses cookies et sans préflight', async () => {
    const steps: string[] = [];
    const fetch = vi.fn(async (url: string, _init?: RequestInit) => (steps.push(url), new Response()));
    vi.stubGlobal('fetch', fetch);
    await signOut((path) => steps.push(path), HOST);
    expect(steps).toEqual([expect.stringMatching(/\/api\/logout$/), ACCESS_LOGOUT]);
    expect(fetch.mock.calls[0]![1]).toMatchObject({ method: 'POST', mode: 'no-cors', credentials: 'include' });
    expect(fetch.mock.calls[0]![1]).not.toHaveProperty('headers');
  });

  it('Authelia injoignable : ferme quand même Access', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('réseau'))));
    const leave = vi.fn();
    await signOut(leave, HOST);
    expect(leave).toHaveBeenCalledWith(ACCESS_LOGOUT);
  });

  it('Authelia muette : ferme Access après le délai', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('délai'))))));
    const leave = vi.fn();
    const done = signOut(leave, HOST);
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(leave).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(leave).toHaveBeenCalledWith(ACCESS_LOGOUT);
  });

  it('adresse de secours : ferme Access sans toucher à Authelia', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const leave = vi.fn();
    await signOut(leave, 'vigie-secours.gabin-simond.fr');
    expect(fetch).not.toHaveBeenCalled();
    expect(leave).toHaveBeenCalledWith(ACCESS_LOGOUT);
  });
});
