import { createECDH } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Vapid, b64url, encrypt, fromB64url, send } from './webpush';

/** Exemple complet de la RFC 8291, annexe A (clés publiées, sans valeur). */
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const NOW = new Date('2026-12-24T14:00:00Z');

describe('chiffrement', () => {
  it("donne exactement le message de l'exemple de la RFC 8291", async () => {
    const point = fromB64url(RFC.asPublic);
    const key = { kty: 'EC', crv: 'P-256', x: b64url(point.slice(1, 33)), y: b64url(point.slice(33)), d: RFC.asPrivate };
    const body = await encrypt(RFC.text, { p256dh: RFC.uaPublic, auth: RFC.auth }, { key, salt: fromB64url(RFC.salt) });
    expect(b64url(body)).toBe(RFC.body);
  });

  it('change de clé et de sel à chaque message', async () => {
    const to = { p256dh: RFC.uaPublic, auth: RFC.auth };
    const [a, b] = [await encrypt('é', to), await encrypt('é', to)];
    expect(b64url(a.slice(0, 16))).not.toBe(b64url(b.slice(0, 16)));
    expect(b64url(a.slice(21, 86))).not.toBe(b64url(b.slice(21, 86)));
  });
});

describe('VAPID et envoi', () => {
  const ua = createECDH('prime256v1');
  const to = { endpoint: 'https://web.push.apple.com/abc?x=1', p256dh: b64url(new Uint8Array(ua.generateKeys())), auth: RFC.auth };

  it('signe un jeton que le service peut vérifier, pour son origine et moins de 24 h', async () => {
    const vapid = Vapid.parse((await Vapid.create()).serialize());
    const header = await vapid.authorization(to.endpoint, NOW);
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(vapid.publicKey);
    const [h, p, s] = jwt!.split('.');
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(p!)));
    expect(claims).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://github.com/GabinSMD/Vigie' });
    expect(claims.exp - NOW.getTime() / 1000).toBe(12 * 3600);
    const key = await crypto.subtle.importKey('raw', fromB64url(k!), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64url(s!), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
  });

  it.each([
    [201, 'parti'],
    [410, 'perdu'],
    [404, 'perdu'],
    [429, 'echec'],
    [302, 'echec'],
  ])('réponse %i : %s, sans écrire l\'adresse au journal', async (status, expected) => {
    const logs: string[] = [];
    const vapid = await Vapid.create();
    expect(await send(async () => new Response(null, { status }), vapid, to, 'x', NOW, (l) => logs.push(l))).toBe(expected);
    expect(logs.join()).not.toContain('abc');
  });

  it('réseau coupé : à réessayer', async () => {
    expect(await send(() => Promise.reject(new Error('coupé')), await Vapid.create(), to, 'x', NOW)).toBe('echec');
  });
});
