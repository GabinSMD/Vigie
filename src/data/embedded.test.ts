import { afterEach, expect, it, vi } from 'vitest';
import { announce, HOME, shown } from './embedded';

const parent = { postMessage: vi.fn() };
const frame = () => vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as unknown as Window);

afterEach(() => {
  vi.restoreAllMocks();
  parent.postMessage.mockClear();
  delete document.documentElement.dataset.embedded;
});

it("dans un cadre, se présente à home seule et cache son menu", () => {
  frame();
  announce();
  shown();
  expect(document.documentElement.dataset.embedded).toBe('');
  expect(parent.postMessage.mock.calls).toEqual([['outil:la', HOME], ['outil:pret', HOME]]);
});

it('en pleine page, ne change rien et ne retourne à home que si elle l\'a demandé', () => {
  const leave = vi.fn();
  announce();
  shown(leave);
  expect(document.documentElement.dataset.embedded).toBeUndefined();
  expect(leave).not.toHaveBeenCalled();
  const cookie = vi.spyOn(document, 'cookie', 'get').mockReturnValue('a=1; maison_cadre=vigie');
  const set = vi.spyOn(document, 'cookie', 'set');
  shown(leave);
  expect(leave.mock.calls).toEqual([[`${HOME}/#vigie`]]);
  expect(set.mock.calls[0]![0]).toContain('max-age=0');
  cookie.mockReturnValue('maison_cadre=gestion');
  shown(leave);
  expect(leave).toHaveBeenCalledTimes(1);
});
