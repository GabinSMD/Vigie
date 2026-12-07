import { SECRET_WARNING } from './ordre';
import { redactPersonalData } from './personalData';
import { looksLikeSecret } from './secrets';
import type { SnapshotSession } from './snapshot';

/**
 * Règles de l'ordre `consigne` partagées par le Worker et l'app (issue #94, D16 dans
 * docs/conception-donnees-reelles.md). Fonctions pures, sans navigateur.
 */

/** Longueur maximale d'une consigne. */
export const CONSIGNE_MAX = 1000;

/**
 * Phrase FIXE qui précède la consigne quand le relais ou le pilote la transmet à la session.
 * Rien d'autre n'est ajouté, rien n'est reformulé.
 */
export const CONSIGNE_PREFIX = 'Consigne de Gabin envoyée depuis Vigie : ';

/** Deux consignes identiques pour la même session dans cette fenêtre : la seconde est refusée. */
export const CONSIGNE_DUPLICATE_MS = 60_000;

/**
 * Caractères refusés, parce qu'un texte doit se lire comme il s'envoie : tout C0 et C1 sauf la tabulation
 * et le saut de ligne ; les séparateurs U+2028 et U+2029 ; toute la catégorie « format » (`Cf` : espaces de
 * largeur nulle, trait d'union conditionnel, U+FEFF, marques de sens d'écriture…) ; tout le bloc des
 * « tags » U+E0000 à U+E007F, qui peut cacher une phrase entière lue par le modèle mais invisible à l'écran.
 * Seule exception : le liant U+200D entre deux emoji (emoji composés).
 * Même expression dans `scripts/relais-ordres/lib.mjs` (équivalence vérifiée par ses tests).
 */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029\u{E0000}-\u{E007F}]|(?!\u200D)\p{Cf}|(?<!\p{Extended_Pictographic}\uFE0F?)\u200D|\u200D(?!\p{Extended_Pictographic})/u;

export type ConsigneProblem = 'texte_manquant' | 'texte_trop_long' | 'controle' | 'secret' | 'donnees_personnelles';

export const CONSIGNE_MESSAGES: Record<ConsigneProblem, string> = {
  texte_manquant: 'Écris la consigne avant de l’envoyer.',
  texte_trop_long: `Ta consigne dépasse ${CONSIGNE_MAX} caractères.`,
  controle: 'Ta consigne contient des caractères invisibles ou de contrôle : retape-la sans copier-coller.',
  secret: SECRET_WARNING,
  donnees_personnelles: "Pas d'adresse e-mail ni de numéro de téléphone dans une consigne.",
};

/** Texte tel qu'il sera stocké et transmis : fins de ligne unifiées, espaces autour retirés. */
export const normaliseConsigne = (text: string) => text.replace(/\r\n?/g, '\n').trim();

/** Premier problème du texte (déjà normalisé), ou `null` s'il peut partir. */
export function consigneProblem(text: string): ConsigneProblem | null {
  if (!text) return 'texte_manquant';
  if ([...text].length > CONSIGNE_MAX) return 'texte_trop_long';
  if (CONTROL.test(text)) return 'controle';
  // Les filtres lisent aussi la forme NFKC : une variante pleine largeur ou compatible ne les contourne pas.
  const folded = text.normalize('NFKC');
  if (looksLikeSecret(text) || looksLikeSecret(folded)) return 'secret';
  if (redactPersonalData(text) !== text || redactPersonalData(folded) !== folded) return 'donnees_personnelles';
  return null;
}

/** Session terminée : le bouton de consigne ne s'affiche pas actif et le Worker refuse la consigne. */
export const sessionIsOver = (session: Pick<SnapshotSession, 'statusLabel' | 'disconnected'>) =>
  Boolean(session.disconnected) || /^termin/i.test(session.statusLabel.trim());

/** Session absente des données ou terminée : le bouton de consigne est désactivé. */
export const consigneClosed = (session: Pick<SnapshotSession, 'statusLabel' | 'disconnected'> | undefined) => !session || sessionIsOver(session);
