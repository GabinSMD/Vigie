import { ACCESS_LOGOUT, signOut } from './signOut';

describe('se déconnecter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ferme Authelia avant Access', async () => {
    const steps: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (steps.push(url), new Response())));
    await signOut((path) => steps.push(path));
    expect(steps).toEqual([expect.stringMatching(/\/api\/logout$/), ACCESS_LOGOUT]);
  });

  it('hors de la maison, ferme quand même Access', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('réseau'))));
    const leave = vi.fn();
    await signOut(leave);
    expect(leave).toHaveBeenCalledWith(ACCESS_LOGOUT);
  });
});
