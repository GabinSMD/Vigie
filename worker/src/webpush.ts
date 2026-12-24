import type { FetchFn } from './github';

/** Envoi Web Push avec WebCrypto seul : message chiffré (RFC 8291, `aes128gcm`) et identité VAPID (RFC 8292). */

export interface Appareil {
  endpoint: string;
  /** Clé publique P-256 du navigateur, base64url. */
  p256dh: string;
  /** Secret d'authentification de 16 octets, base64url. */
  auth: string;
}

/** `parti` : accepté ; `perdu` : abonnement mort, à supprimer ; `echec` : à réessayer. */
export type Envoi = 'parti' | 'perdu' | 'echec';

const encoder = new TextEncoder();
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ES256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;

/** Contact demandé par les services de push : une adresse web, sans donnée personnelle. */
const CONTACT = 'https://github.com/GabinSMD/Vigie';
const TTL_SECONDS = 12 * 3600;

export const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64url = (text: string): Uint8Array =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** Point public non compressé (65 octets) d'une clé P-256. */
const publicPoint = (jwk: JsonWebKey) => concat(Uint8Array.of(4), fromB64url(jwk.x!), fromB64url(jwk.y!));

const newKey = async (): Promise<JsonWebKey> => {
  const pair = (await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair;
  return (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
};

/** Chiffre `text` pour un navigateur. `fixed` : clé et sel imposés, pour les tests seulement. */
export async function encrypt(text: string, to: Pick<Appareil, 'p256dh' | 'auth'>, fixed?: { key: JsonWebKey; salt: Uint8Array }): Promise<Uint8Array> {
  const key = fixed?.key ?? (await newKey());
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const theirs = fromB64url(to.p256dh);
  const ours = publicPoint(key);
  const privateKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: key.x, y: key.y, d: key.d }, EC, false, ['deriveBits']);
  const publicKey = await crypto.subtle.importKey('raw', theirs, EC, false, []);
  // Les types de Cloudflare nomment ce champ `$public` ; l'exécution attend `public`, comme les navigateurs.
  const algorithm = { name: 'ECDH', public: publicKey } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const shared = new Uint8Array(await crypto.subtle.deriveBits(algorithm, privateKey, 256));
  const secret = await hkdf(fromB64url(to.auth), shared, concat(encoder.encode('WebPush: info\0'), theirs, ours), 32);
  const contentKey = await hkdf(salt, secret, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, secret, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  // Un seul enregistrement : le texte, puis l'octet 2 qui marque le dernier.
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(encoder.encode(text), Uint8Array.of(2)));
  const recordSize = Uint8Array.of(0, 0, 16, 0);
  return concat(salt, recordSize, Uint8Array.of(ours.length), ours, new Uint8Array(body));
}

/** Clé VAPID du Worker. */
export class Vapid {
  private constructor(private readonly jwk: JsonWebKey) {}

  static parse = (json: string) => new Vapid(JSON.parse(json) as JsonWebKey);
  static create = async () => new Vapid(await newKey());

  serialize(): string {
    const { x, y, d } = this.jwk;
    return JSON.stringify({ kty: 'EC', crv: 'P-256', x, y, d });
  }

  /** Clé publique à donner à `PushManager.subscribe`. */
  get publicKey(): string {
    return b64url(publicPoint(this.jwk));
  }

  async authorization(endpoint: string, now: Date): Promise<string> {
    const { x, y, d } = this.jwk;
    const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d }, ES256, false, ['sign']);
    const part = (value: unknown) => b64url(encoder.encode(JSON.stringify(value)));
    // Au plus 24 h de validité, sinon Apple refuse.
    const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: CONTACT };
    const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned));
    return `vapid t=${unsigned}.${b64url(new Uint8Array(signature))}, k=${this.publicKey}`;
  }
}

export async function send(fetch: FetchFn, vapid: Vapid, to: Appareil, text: string, now: Date, log: (line: string) => void = () => {}): Promise<Envoi> {
  try {
    const response = await fetch(to.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapid.authorization(to.endpoint, now),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(TTL_SECONDS),
        Urgency: 'high',
      },
      body: await encrypt(text, to),
      redirect: 'manual',
    });
    if (response.ok) return 'parti';
    // L'adresse d'un abonnement suffit à désigner l'appareil : le journal ne garde que le service.
    log(`alertes: envoi refusé par ${new URL(to.endpoint).hostname} : ${response.status}`);
    return response.status === 404 || response.status === 410 ? 'perdu' : 'echec';
  } catch {
    log('alertes: envoi impossible');
    return 'echec';
  }
}
