import { useEffect, useRef } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HouseMenu } from './components/HouseMenu';
import { SidePanel } from './components/SidePanel';
import { shown } from './data/embedded';
import { DataProvider, useData } from './data/source';
import { Accueil } from './screens/Accueil';
import { Depot } from './screens/Depot';
import { Espace } from './screens/Espace';
import { NotFound } from './screens/NotFound';
import { ReglageProjet } from './screens/ReglageProjet';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Accueil />} />
      <Route path="/projets" element={<Navigate replace to="/" />} />
      <Route path="/projets/:spaceId" element={<Espace />} />
      <Route path="/depots/:repoId" element={<Depot />} />
      <Route path="/depots/:repoId/pr/:number" element={<Depot />} />
      <Route path="/depots/:repoId/:tab" element={<Depot />} />
      <Route path="/reglages" element={<Navigate replace to="/" />} />
      <Route path="/reglages/projets/:spaceId" element={<ReglageProjet />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** Coquille : lien d'évitement, menu, contenu, panneau de droite. Le focus va au contenu à chaque navigation. */
export function Shell() {
  const { todo } = useData();
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);

  useEffect(() => shown(), []);

  useEffect(() => {
    window.scrollTo?.(0, 0);
    mainRef.current?.scrollTo?.(0, 0);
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
      <HouseMenu todoCount={todo.length} />
      <div className={pathname === '/' ? 'page' : 'page deep'}>
        <main id="contenu" ref={mainRef} className="main" tabIndex={-1}>
          <ErrorBoundary resetKey={pathname}>
            <AppRoutes />
          </ErrorBoundary>
        </main>
        <SidePanel />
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
