import { embedded } from './embedded';
import type { AlertesRequest, AlertesResponse, ApiError } from './api';

/** Notifications côté navigateur (docs/alertes.md). */

/** `installer` : iPhone ou iPad, où seule l'app ajoutée à l'écran d'accueil peut notifier.
    `seule` : dans un cadre de home, aucun navigateur ne laisse demander l'accord. */
export type Support = 'oui' | 'installer' | 'seule' | 'non';

export type Resultat = { ok: true } | { ok: false; message: string };

export function support(): Support {
  if (embedded()) return 'seule';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'oui';
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return apple ? 'installer' : 'non';
}

const REESSAIE = 'Vérifie ta connexion, puis réessaie.';
const fail = (message: string): Resultat => ({ ok: false, message });

const bytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null, b: Uint8Array) => a !== null && a.byteLength === b.length && new Uint8Array(a).every((v, i) => v === b[i]);

export async function lireAlertes(base: string): Promise<AlertesResponse> {
  const response = await fetch(`${base}/api/alertes`, { credentials: 'include' });
  if (!response.ok) throw new Error(`/api/alertes : erreur ${response.status}`);
  return (await response.json()) as AlertesResponse;
}

async function post(base: string, request: AlertesRequest): Promise<Resultat> {
  const response = await fetch(`${base}/api/alertes`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (response.ok) return { ok: true };
  const body = (await response.json().catch(() => ({}))) as Partial<ApiError>;
  return fail(body.message ?? 'Vigie a répondu par une erreur : réessaie dans un instant.');
}

/** Abonnement de ce navigateur, s'il existe. */
export async function abonnement(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Demande l'accord, abonne ce navigateur et lui fait envoyer un essai. À appeler depuis un appui : iOS l'exige. */
export async function activer(base: string, publicKey: string): Promise<Resultat> {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return fail("Les notifications n'ont pas été autorisées sur cet appareil.");
    await navigator.serviceWorker.register('sw.js');
    const { pushManager } = await navigator.serviceWorker.ready;
    const key = bytes(publicKey);
    let subscription = await pushManager.getSubscription();
    // Un abonnement fait avec une ancienne clé ne recevrait plus rien.
    if (subscription && !same(subscription.options.applicationServerKey, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint, keys } = subscription.toJSON();
    const result = await post(base, { action: 'activer', device: { endpoint: endpoint!, p256dh: keys!.p256dh!, auth: keys!.auth! } });
    // Refusé par le Worker : cet appareil ne doit pas se croire abonné.
    if (!result.ok) await subscription.unsubscribe();
    return result;
  } catch {
    return fail(`Les notifications n'ont pas pu être activées. ${REESSAIE}`);
  }
}

export async function desactiver(base: string): Promise<Resultat> {
  try {
    const subscription = await abonnement();
    if (!subscription) return { ok: true };
    const result = await post(base, { action: 'desactiver', endpoint: subscription.endpoint });
    if (result.ok) await subscription.unsubscribe();
    return result;
  } catch {
    return fail(`Les notifications n'ont pas pu être désactivées. ${REESSAIE}`);
  }
}

/** Appui sur une notification quand l'app est déjà ouverte : le service worker donne l'écran à montrer. */
export function ecouterNotifications(): void {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', ({ data }: MessageEvent<{ type?: string; path?: string } | null>) => {
    if (data?.type === 'ouvrir' && data.path?.startsWith('/')) window.location.hash = data.path;
  });
}
