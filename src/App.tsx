import { useEffect, useRef } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HouseBar } from './components/HouseBar';
import { TabBar } from './components/TabBar';
import { pending } from './data/live';
import { DataProvider, useData } from './data/source';
import { Accueil } from './screens/Accueil';
import { Depot } from './screens/Depot';
import { Espace } from './screens/Espace';
import { NotFound } from './screens/NotFound';
import { Projets } from './screens/Projets';
import { ReglageProjet } from './screens/ReglageProjet';
import { Reglages } from './screens/Reglages';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Accueil />} />
      <Route path="/projets" element={<Projets />} />
      <Route path="/projets/:spaceId" element={<Espace />} />
      <Route path="/depots/:repoId" element={<Depot />} />
      <Route path="/depots/:repoId/pr/:number" element={<Depot />} />
      <Route path="/depots/:repoId/:tab" element={<Depot />} />
      <Route path="/reglages" element={<Reglages />} />
      <Route path="/reglages/projets/:spaceId" element={<ReglageProjet />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** Coquille : lien d'évitement, contenu, barre d'onglets. Le focus va au contenu à chaque navigation. */
export function Shell() {
  const { todo } = useData();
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
    <>
      <a className="skip" href="#contenu" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>
        Aller au contenu
      </a>
      <HouseBar />
      <div className="app">
        <main id="contenu" ref={mainRef} className="main" tabIndex={-1}>
          <ErrorBoundary resetKey={pathname}>
            <AppRoutes />
          </ErrorBoundary>
        </main>
        <TabBar todoCount={pending(todo).length} />
      </div>
    </>
  );
}

export function App() {
  return (
    <DataProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </DataProvider>
  );
}
