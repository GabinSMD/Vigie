import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ApiError, DecisionsResponse, ProjetsResponse, RangementRequest, RangementResponse } from './api';
import { buildLiveData, emptyData, type DataSet } from './live';
import { mockData } from './mock';

/** Résultat d'une modification du rangement : l'identifiant touché, ou le message à afficher. */
export type SaveResult = { ok: true; id: string } | { ok: false; message: string };

export interface Source extends DataSet {
  /** Adresse de l'API, sans barre finale ; absente dans la démonstration. */
  base?: string;
  loading: boolean;
  /** La dernière lecture a échoué ; les données précédentes, s'il y en a, restent affichées. */
  failed: boolean;
  /** L'échec vient de la connexion à Vigie, expirée : il faut recharger la page pour se reconnecter. */
  expired: boolean;
  /** L'échec vient de l'adresse connectée, que le Worker refuse : réessayer n'y changera rien. */
  refused: boolean;
  reload: () => Promise<void>;
  /** Modifie le rangement par projet Claude, puis relit tout. */
  save: (request: RangementRequest) => Promise<SaveResult>;
}

/** Données fictives : comportement par défaut, sans `VITE_API_URL`. */
const demo: Source = {
  ...mockData,
  loading: false,
  failed: false,
  expired: false,
  refused: false,
  reload: async () => {},
  save: async () => ({ ok: false, message: "Démonstration : rien n'est enregistré." }),
};

const DataContext = createContext<Source>(demo);

/** De retour sur l'app après ce délai, les données sont relues. */
export const STALE_MS = 60_000;

class ExpiredError extends Error {}
class RefusedError extends Error {}

/**
 * Connexion expirée : Cloudflare Access renvoie vers sa page de connexion, et le Worker répond 401.
 * L'API ne redirige jamais d'elle-même : `redirect: 'manual'` suffit à reconnaître le premier cas.
 */
async function getJson<T>(base: string, path: string): Promise<T> {
  const response = await fetch(`${base}${path}`, { credentials: 'include', redirect: 'manual' });
  if (response.type === 'opaqueredirect' || response.status === 401) throw new ExpiredError(path);
  if (response.status === 403) throw new RefusedError(path);
  if (!response.ok) throw new Error(`${path} : erreur ${response.status}`);
  return (await response.json()) as T;
}

/**
 * Lit l'API si `apiUrl` est défini ; sinon ne fait rien et les données fictives restent.
 * `apiUrl` peut être une adresse complète ou `/` (même origine : le Worker sert l'app et l'API).
 */
export function DataProvider({ children, apiUrl = import.meta.env.VITE_API_URL as string | undefined }: { children: ReactNode; apiUrl?: string }) {
  const base = apiUrl?.replace(/\/$/, '');
  const [state, setState] = useState<DataSet & { loading: boolean; failed: boolean; expired: boolean; refused: boolean }>({ ...emptyData, loading: true, failed: false, expired: false, refused: false });
  /* Seule la lecture la plus récente compte : une réponse lente n'écrase pas la suivante. */
  const run = useRef(0);
  const lastRead = useRef(0);

  const reload = useCallback(async () => {
    if (base === undefined) return;
    const id = ++run.current;
    lastRead.current = Date.now();
    try {
      const [projets, decisions] = await Promise.all([
        getJson<ProjetsResponse>(base, '/api/projets'),
        /* Sans les décisions, les PR et les issues s'affichent quand même. */
        getJson<DecisionsResponse>(base, '/api/decisions').catch(() => null),
      ]);
      if (id === run.current) setState({ ...buildLiveData(projets, decisions), loading: false, failed: false, expired: false, refused: false });
    } catch (error) {
      if (id === run.current) setState((s) => ({ ...s, loading: false, failed: true, expired: error instanceof ExpiredError, refused: error instanceof RefusedError }));
    }
  }, [base]);

  const save = useCallback(
    async (request: RangementRequest): Promise<SaveResult> => {
      try {
        const response = await fetch(`${base}/api/rangement`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as Partial<ApiError>;
          return { ok: false, message: body.message ?? "Rien n'a été enregistré : réessaie dans un instant." };
        }
        const { id } = (await response.json()) as RangementResponse;
        await reload();
        return { ok: true, id };
      } catch {
        return { ok: false, message: "Rien n'a été enregistré : vérifie ta connexion, puis réessaie." };
      }
    },
    [base, reload],
  );

  useEffect(() => {
    if (base === undefined) return;
    void reload();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRead.current > STALE_MS) void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      run.current++;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [base, reload]);

  const value = useMemo(() => ({ ...state, base, reload, save }), [state, base, reload, save]);
  if (base === undefined) return <>{children}</>;
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

/** Fournit un jeu de données précis (tests). */
export function DataSetProvider({ value, children }: { value: Partial<Source>; children: ReactNode }) {
  const full = useMemo(() => ({ ...demo, ...emptyData, ...value }), [value]);
  return <DataContext.Provider value={full}>{children}</DataContext.Provider>;
}

export const useData = () => useContext(DataContext);
