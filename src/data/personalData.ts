/**
 * Filtre de données personnelles : adresses e-mail et numéros de téléphone (décision de Gabin du
 * 27/11/2026, revue de sécurité de homelab-config#119, point 5). Le pilote les retire déjà de
 * l'instantané ; le Worker applique ce filtre en seconde ligne (docs/instantane-sessions.md).
 * Fonction pure, sans navigateur. Toutes les expressions sont sans quantificateurs imbriqués et
 * ancrées par un regard arrière (temps linéaire).
 *
 * Comme `looksLikeSecret`, c'est un garde-fou, pas une garantie : une adresse écrite en toutes
 * lettres (« gabin arobase … ») passe.
 */

/** Texte de remplacement, le même que celui du pilote. */
export const REDACTED = '[retiré]';

/** Lettres (accents compris, y compris combinants) et chiffres de toutes les écritures. */
const WORD = String.raw`\p{L}\p{M}\p{N}`;

/**
 * Adresse e-mail : partie locale ancrée en début de mot, domaine d'au moins deux parties dont la
 * dernière en lettres. Accents et noms de domaine internationalisés compris (`hélène@café.fr`).
 * L'adresse SSH d'un dépôt (`git@github.com:owner/repo`) n'est pas une adresse personnelle ;
 * `react@18.3.1` et `user@localhost` ne sont pas des adresses.
 */
const EMAIL = String.raw`(?<![${WORD}._%+\-])(?!git@[${WORD}.\-]+:[\w.~\-]+\/)[${WORD}._%+\-]+@[${WORD}\-]+(?:\.[${WORD}\-]+)*\.\p{L}[\p{L}\p{M}]+(?![${WORD}\-])`;

/**
 * Avant un numéro : pas de chiffre, de `_`, de `+`, de `#` (numéro d'issue) ni de `@`, et pas de
 * `-`, `/`, `.`, `,` ou `:` qui suit un chiffre (dates, versions, décimales, heures). Une lettre est
 * permise (`Tel0612345678`, `Marie-06…`). Après : ni lettre ni chiffre (SHA, identifiants), ni
 * séparateur suivi d'un chiffre (`06.12.34.56.78.90`).
 */
const BEFORE = String.raw`(?<!\p{N}[\-\/.,:]|[\p{N}_+#@])`;
const AFTER = String.raw`(?![${WORD}_]|[\-.,\/]\p{N})`;

/**
 * Numéro français : `0` puis un chiffre de 1 à 9, puis quatre paires. Séparées par une ou deux
 * espaces, ou par le même signe partout (`.`, `,`, `/`, `-` ou rien) : le signe unique écarte les
 * dates `02-12-2026` et `02/12/2026`.
 */
const PHONE_FR = String.raw`${BEFORE}0[1-9](?:(?: {1,2}\d{2}){4}|([.,\/\-]?)\d{2}(?:\1\d{2}){3})${AFTER}`;

/** `0033` ou `00 33`, `(0)` facultatif, puis le numéro sans son `0` : `0033 6 12 34 56 78`. */
const SEP = String.raw`(?: {1,2}|[.\-])?`;
const PHONE_0033 = String.raw`${BEFORE}00 ?33${SEP}(?:\(0\) ?)?[1-9](?:${SEP}\d{2}){4}${AFTER}`;

/**
 * Ce qui ressemble à un numéro en `+` sans en être un, testé dès le `+` (avant tout recul de la
 * recherche, pour ne pas retirer un morceau du nombre) :
 * - un montant ou un pourcentage (`+12 345 678 €`, `+33 6 12 34 56 78€`, `+15 %`) ;
 * - un nombre en groupes de milliers (`+15 000 000 tokens`, `+1,234,567`). Écart assumé : un numéro
 *   écrit en groupes de trois (`+33 612 345 678`) passe.
 */
const NOT_PHONE = String.raw`\+[\d ().,\/\-]*\d ?k?(?:€|\$|£|%|EUR|USD|CHF)|\+\d{1,3}(?:[ ,.]\d{3})+(?!\d)`;

/**
 * International en `+` (dont `+33`, `+(33)`, `+ 33`) : 9 à 15 chiffres en tout (E.164), séparés par
 * des espaces, points, tirets, barres ou parenthèses.
 */
const PHONE_INTL = String.raw`${BEFORE}(?!${NOT_PHONE})\+ ?\(?[1-9](?:[ .()\/\-]{0,3}\d){8,14}${AFTER}`;

const PERSONAL_DATA = new RegExp(`${EMAIL}|${PHONE_FR}|${PHONE_0033}|${PHONE_INTL}`, 'gu');

/** Caractères invisibles (espaces de largeur nulle, trait d'union conditionnel) : retirés avant la recherche. */
const INVISIBLE = /^[­​-‍⁠﻿]$/u;
/** Tirets Unicode que NFKC ne ramène pas à `-` (U+2010 à U+2015, signe moins…). */
const DASH = /^[‐-―−﹘﹣－]$/u;

/**
 * Prépare le texte de recherche : chaque caractère est normalisé seul (NFKC, tirets, espaces) et
 * chaque unité du texte préparé garde la plage du caractère d'origine dont elle vient.
 */
function prepare(input: string): { text: string; from: number[]; to: number[] } {
  let text = '';
  const from: number[] = [];
  const to: number[] = [];
  let i = 0;
  for (const char of input) {
    const end = i + char.length;
    if (!INVISIBLE.test(char)) {
      const n = DASH.test(char) ? '-' : char.normalize('NFKC').replace(/\s/gu, ' ');
      for (let k = 0; k < n.length; k++) {
        from.push(i);
        to.push(end);
      }
      text += n;
    }
    i = end;
  }
  return { text, from, to };
}

/**
 * Remplace chaque adresse e-mail et chaque numéro de téléphone par « [retiré] ». La recherche se fait
 * sur le texte normalisé (NFKC, tirets et espaces Unicode, caractères invisibles retirés) ; seules les
 * plages trouvées sont remplacées, le reste du texte est rendu tel quel.
 */
export function redactPersonalData(input: string): string {
  const { text, from, to } = prepare(input);
  let out = '';
  let last = 0;
  for (const m of text.matchAll(PERSONAL_DATA)) {
    const start = from[m.index];
    const end = to[m.index + m[0].length - 1];
    out += input.slice(last, start) + REDACTED;
    last = end;
  }
  return last === 0 ? input : out + input.slice(last);
}

/**
 * Applique `redactPersonalData` à toutes les chaînes d'une valeur JSON (objets et tableaux, pas les
 * clés), sans modifier l'original. `count` : nombre de chaînes modifiées, pour le journal (jamais la valeur).
 */
export function redactPersonalDataDeep<T>(value: T): { value: T; count: number } {
  let count = 0;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const out = redactPersonalData(v);
      if (out !== v) count++;
      return out;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  const out = walk(value) as T;
  return { value: out, count };
}
