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
 * Caractères de contrôle refusés : tout C0 et C1 sauf la tabulation et le saut de ligne, et les
 * caractères qui inversent le sens d'affichage (un texte qui ne se lit pas comme il s'envoie).
 */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

export type ConsigneProblem = 'texte_manquant' | 'texte_trop_long' | 'controle' | 'secret' | 'donnees_personnelles';

export const CONSIGNE_MESSAGES: Record<ConsigneProblem, string> = {
  texte_manquant: 'Écris la consigne avant de l’envoyer.',
  texte_trop_long: `Ta consigne dépasse ${CONSIGNE_MAX} caractères.`,
  controle: 'Ta consigne contient des caractères invisibles : retape-la.',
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
  if (looksLikeSecret(text)) return 'secret';
  if (redactPersonalData(text) !== text) return 'donnees_personnelles';
  return null;
}

/** Session terminée : le bouton de consigne ne s'affiche pas actif et le Worker refuse la consigne. */
export const sessionIsOver = (session: Pick<SnapshotSession, 'statusLabel' | 'disconnected'>) =>
  Boolean(session.disconnected) || /^termin/i.test(session.statusLabel.trim());
