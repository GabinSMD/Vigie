import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const HOME = 'https://home.gabin-simond.fr';
let followed = 0;
const count = (e: Event) => {
  if (e.defaultPrevented) return;
  followed++;
  e.preventDefault(); // jsdom ne sait pas changer de page
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  followed = 0;
  const { openAssistant } = await import('./assistant');
  render(<a href={`${HOME}/#assistant`} onClick={openAssistant}>Assistant</a>);
  window.addEventListener('click', count);
});
afterEach(() => {
  window.removeEventListener('click', count);
  document.querySelectorAll('iframe').forEach((f) => f.remove());
  vi.useRealTimers();
});

const link = () => screen.getByText('Assistant');
const frame = () => document.querySelector('iframe');
const say = (word: string, origin = HOME) =>
  act(() => void window.dispatchEvent(new MessageEvent('message', { data: `assistant:${word}`, origin, source: frame()!.contentWindow })));

it("s'ouvre par-dessus Vigie, puis rend la page en se fermant", () => {
  act(() => link().click());
  expect(frame()!.src).toBe(`${HOME}/maison/panneau`);
  expect(frame()!.style.visibility).toBe('hidden');
  say('la');
  say('pret');
  expect(frame()!.style.visibility).toBe('visible');
  expect(link().parentElement!.inert).toBe(true);
  say('ferme');
  expect(frame()!.style.visibility).toBe('hidden');
  expect(link().parentElement!.inert).toBe(false);
  act(() => link().click());
  expect(frame()!.style.visibility).toBe('visible');
  expect(followed).toBe(0);
});

it("suit le lien quand l'Assistant est absent ou se tait", () => {
  act(() => link().click());
  say('absent');
  expect(frame()).toBeNull();
  expect(followed).toBe(1);
  act(() => link().click());
  act(() => void vi.advanceTimersByTime(5000));
  expect(frame()).toBeNull();
  expect(followed).toBe(2);
});

it("n'écoute que home", () => {
  act(() => link().click());
  say('pret', 'https://exemple.fr');
  expect(frame()!.style.visibility).toBe('hidden');
});
