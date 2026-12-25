/** État affiché : toujours rendu avec une couleur ET une icône ET un mot. */
export type Status = 'ok' | 'attention' | 'bloque' | 'neutre';

/** Événement d'une session de l'instantané. */
export type EventKind = 'fait' | 'reussi' | 'attente' | 'perdu' | 'envoye';

/** Où continuer la conversation : le fil claude.ai qui a fait la PR, ou à défaut le projet Claude du dépôt. */
export interface Thread {
  url: string;
  kind: 'fil' | 'projet';
}

export interface PullRequest {
  number: number;
  title: string;
  status: Status;
  statusLabel: string;
  detail: string;
  /** Plus rien à attendre avant ta fusion : ni brouillon, ni contrôle en cours ou en échec, ni conflit. */
  ready: boolean;
  url: string;
  thread?: Thread;
}

export interface Issue {
  number: number;
  title: string;
  url: string;
  /** Colonne du tableau GitHub Projects, si elle est connue. */
  state?: string;
}

/** Projet Claude, qui regroupe des dépôts. */
export interface Space {
  id: string;
  name: string;
  url?: string;
}

/** Dépôt suivi. */
export interface Repo {
  id: string;
  /** Projet Claude où le dépôt est rangé. */
  spaceId?: string;
  name: string;
  /** « compte/depot ». */
  fullName: string;
  url: string;
  /** Ajouté depuis Vigie : peut être retiré de la liste. */
  removable: boolean;
  /** Vigie n'a pas pu lire ce dépôt sur GitHub : ses listes sont vides. */
  unreadable: boolean;
  /** Illisible à cause d'une panne passagère, et non d'un accès à autoriser. */
  outage?: boolean;
  pullRequests: PullRequest[];
  /** 100 au plus, dans l'ordre du tableau GitHub Projects. */
  issues: Issue[];
  /** Nombre total d'issues ouvertes. */
  issueCount: number;
  /** Dépôt d'un compte personnel, dont Vigie ne peut pas lire les tableaux. */
  personal?: boolean;
  /** L'organisation n'a pas accepté le droit « Projects » : l'état des issues manque. */
  statesRefused?: boolean;
}

/** `echec` : à réparer ; `prete` : PR à fusionner ; `decision` : question posée. */
export type TodoKind = 'echec' | 'prete' | 'decision';

/** Une ligne de la file « À faire par toi ». */
export interface TodoItem {
  id: string;
  kind: TodoKind;
  repoId: string;
  spaceId?: string;
  /** « PR #12 » ou « Issue #5 ». */
  ref: string;
  status: Status;
  statusLabel: string;
  title: string;
  detail?: string;
  /** Page GitHub à ouvrir. */
  url?: string;
  thread?: Thread;
}
