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

/**
 * Adresse e-mail : partie locale ancrée en début de mot, domaine d'au moins deux parties dont la
 * dernière en lettres. `git@github.com:` (adresse SSH d'un dépôt) n'est pas une adresse personnelle ;
 * `react@18.3.1` et `user@localhost` ne sont pas des adresses.
 */
const EMAIL = String.raw`(?<![A-Za-z0-9._%+-])(?!git@)[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-])`;

/**
 * Avant un numéro : pas de lettre, de chiffre, de `+`, de `#` (numéro d'issue), ni de `.`, `,`, `/`
 * ou `-` (versions, décimales, dates, adresses). Après : ni lettre ni chiffre (SHA, identifiants),
 * ni séparateur suivi d'un chiffre (`06.12.34.56.78.90`).
 */
const BEFORE = String.raw`(?<![\w+#.,/-])`;
const AFTER = String.raw`(?![\w]|[.,/-]\d)`;

/**
 * Numéro français : `0` puis un chiffre de 1 à 9, puis quatre paires, avec le même séparateur
 * partout (espace, point, tiret ou rien). Le séparateur unique écarte les dates `02-12-2026`.
 */
const PHONE_FR = String.raw`${BEFORE}0[1-9]([ .-]?)\d{2}(?:\1\d{2}){3}${AFTER}`;

/** `0033`, `(0)` facultatif, puis le numéro sans son `0` : `0033 6 12 34 56 78`. */
const PHONE_0033 = String.raw`${BEFORE}0033[ .-]?(?:\(0\)[ .-]?)?[1-9](?:[ .-]?\d{2}){4}${AFTER}`;

/**
 * International en `+` (dont `+33`) : 8 à 15 chiffres en tout (E.164), séparés par des espaces,
 * points, tirets ou parenthèses. Un montant (`+12 345 678 €`) ou un pourcentage n'en est pas un.
 */
const PHONE_INTL = String.raw`${BEFORE}\+[1-9](?:[ .()-]{0,2}\d){7,14}${AFTER}(?! ?(?:€|\$|£|%|EUR\b|USD\b|CHF\b))`;

const PERSONAL_DATA = new RegExp(`${EMAIL}|${PHONE_FR}|${PHONE_0033}|${PHONE_INTL}`, 'g');

/**
 * Remplace chaque adresse e-mail et chaque numéro de téléphone par « [retiré] ». La recherche se fait
 * après normalisation NFKC (arobase et chiffres pleine chasse, espaces insécables) ; un texte sans
 * donnée personnelle est rendu tel quel, sans normalisation.
 */
export function redactPersonalData(input: string): string {
  const text = input.normalize('NFKC');
  PERSONAL_DATA.lastIndex = 0;
  if (!PERSONAL_DATA.test(text)) return input;
  return text.replace(PERSONAL_DATA, REDACTED);
}

export const hasPersonalData = (input: string): boolean => redactPersonalData(input) !== input;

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
