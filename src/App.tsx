import { useEffect, useRef } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TabBar } from './components/TabBar';
import { Toast } from './components/Toast';
import { DataProvider, useData } from './data/source';
import { StoreProvider, pendingItems, useStore, type DemoState } from './data/store';
import { Accueil } from './screens/Accueil';
import { Equipe } from './screens/Equipe';
import { Lancer } from './screens/Lancer';
import { NotFound } from './screens/NotFound';
import { Projet } from './screens/Projet';
import { Projets } from './screens/Projets';
import { PullRequest } from './screens/PullRequest';
import { Reglages } from './screens/Reglages';
import { Session } from './screens/Session';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Accueil />} />
      <Route path="/projets" element={<Projets />} />
      <Route path="/projets/:projectId" element={<Projet />} />
      <Route path="/projets/:projectId/equipe" element={<Equipe />} />
      <Route path="/projets/:projectId/:tab" element={<Projet />} />
      <Route path="/projets/:projectId/sessions/:sessionId" element={<Session />} />
      <Route path="/projets/:projectId/pr/:prNumber" element={<PullRequest />} />
      <Route path="/lancer" element={<Lancer />} />
      <Route path="/reglages" element={<Reglages />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** Coquille : lien d'évitement, contenu, barre d'onglets. Le focus va au contenu à chaque navigation. */
export function Shell() {
  const { state } = useStore();
  const { actionItems } = useData();
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);

  useEffect(() => {
    window.scrollTo?.(0, 0);
    if (first.current) {
      first.current = false;
      return;
    }
    mainRef.current?.focus();
  }, [pathname]);

  return (
    <div className="app">
      <a className="skip" href="#contenu" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>
        Aller au contenu
      </a>
      <main id="contenu" ref={mainRef} className="main" tabIndex={-1}>
        <ErrorBoundary resetKey={pathname}>
          <AppRoutes />
        </ErrorBoundary>
      </main>
      <TabBar todoCount={pendingItems(state, actionItems).length} />
      <Toast />
    </div>
  );
}

export function App({ initialState }: { initialState?: DemoState }) {
  return (
    <DataProvider>
      <StoreProvider initial={initialState}>
        <HashRouter>
          <Shell />
        </HashRouter>
      </StoreProvider>
    </DataProvider>
  );
}
