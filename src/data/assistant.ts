import type { MouseEvent } from 'react';

const HOME = 'https://home.gabin-simond.fr';

/* L'Assistant de la maison s'ouvre par-dessus Vigie : home le sert dans un cadre transparent, chargé au premier
   appui puis gardé, pour que « Salut Ilsa » réponde encore une fois fermé. S'il se dit absent ou se tait (home
   injoignable, connexion finie), le lien fait ce qu'il dit : home s'ouvre en pleine page.
   Même code que `ouvrirParDessus` dans commun.js, pour Gestion et Maintenance. */
let frame: HTMLIFrameElement | null = null;
let link: HTMLAnchorElement | null = null;
let ready = false;
let wanted = false;
let heard = false;
let following = false;
let timer = 0;

function show(on: boolean) {
  if (!frame) return;
  frame.style.visibility = on ? 'visible' : 'hidden';
  for (const node of document.body.children) if (node !== frame) (node as HTMLElement).inert = on;
  if (on) frame.focus();
  else link?.focus();
}

function open() {
  link?.removeAttribute('aria-busy');
  show(true);
  frame?.contentWindow?.postMessage('assistant:ouvrir', HOME);
}

function giveUp() {
  window.clearTimeout(timer);
  link?.removeAttribute('aria-busy');
  // Déjà ouvert : la conversation est finie, rien ne justifie de changer de page.
  if (frame?.style.visibility === 'visible') {
    wanted = false;
    show(false);
  }
  frame?.remove();
  frame = null;
  ready = false;
  if (!wanted) return;
  wanted = false;
  following = true;
  link?.click();
  following = false;
}

function wait(ms: number) {
  window.clearTimeout(timer);
  timer = window.setTimeout(giveUp, ms);
}

function listen(event: MessageEvent) {
  if (!frame || event.source !== frame.contentWindow || event.origin !== HOME) return;
  switch (event.data) {
    case 'assistant:la':
      heard = true;
      if (!ready) wait(10_000); // Authelia, puis la connexion
      break;
    case 'assistant:part':
      heard = false;
      break;
    case 'assistant:pret':
      if (ready) break;
      ready = true;
      window.clearTimeout(timer);
      if (wanted) open();
      break;
    case 'assistant:ouvert':
      wanted = true;
      show(true);
      break;
    case 'assistant:ferme':
      wanted = false;
      show(false);
      break;
    case 'assistant:absent':
      giveUp();
  }
}

/** Au clic sur un lien vers l'Assistant. */
export function openAssistant(event: MouseEvent<HTMLAnchorElement>) {
  if (following || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  if (wanted) return;
  wanted = true;
  link = event.currentTarget;
  if (ready) return open();
  link.setAttribute('aria-busy', 'true');
  if (frame) return;
  window.addEventListener('message', listen); // le même à chaque fois : compté une seule fois
  frame = document.createElement('iframe');
  frame.title = 'Assistant';
  frame.allow = ['microphone', 'autoplay', 'screen-wake-lock', 'local-network-access'].map((x) => `${x} ${HOME}`).join('; ');
  Object.assign(frame.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%', border: '0', zIndex: '100',
    background: 'transparent', colorScheme: 'dark', visibility: 'hidden',
  });
  // Une page chargée qui ne dit rien : le navigateur a refusé celle d'Authelia, ou home ne répond pas.
  frame.addEventListener('load', () => {
    if (!heard && !ready) wait(500);
  });
  heard = false;
  frame.src = `${HOME}/maison/panneau`;
  document.body.append(frame);
  wait(5000);
}
