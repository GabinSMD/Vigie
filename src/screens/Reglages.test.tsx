import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter } from 'react-router-dom';
import { Shell } from '../App';
import { DataSetProvider, type SaveResult } from '../data/source';
import type { Repo } from '../data/types';

const PROJET = 'https://claude.ai/code/project/chan_01AB';
const repo = (id: string, rest: Partial<Repo> = {}): Repo => ({
  id,
  name: id,
  fullName: `exemple/${id}`,
  url: `https://github.com/exemple/${id}`,
  removable: false,
  unreadable: false,
  pullRequests: [],
  issues: [],
  issueCount: 0,
  ...rest,
});

function show(hash: string, result: SaveResult = { ok: true, id: 'neuf' }) {
  window.location.hash = hash;
  const save = vi.fn(async () => result);
  render(
    <DataSetProvider
      value={{
        spaces: [{ id: 'a', name: 'Alpha', url: PROJET }, { id: 'b', name: 'Beta' }],
        repos: [repo('jeu', { spaceId: 'a' }), repo('outil', { spaceId: 'a', removable: true, unreadable: true })],
        save,
      }}
    >
      <HashRouter>
        <Shell />
      </HashRouter>
    </DataSetProvider>,
  );
  return save;
}

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('Réglages', () => {
  it('montre les projets, l\'adresse manquante et les dépôts à autoriser', () => {
    show('#/reglages');
    const project = (name: string) => screen.getByRole('link', { name }).closest('li')!;
    expect(within(project('Alpha')).getAllByRole('listitem')).toHaveLength(2);
    expect(project('Beta')).toHaveTextContent(/Adresse à renseigner.*Aucun dépôt/);
    expect(screen.getByRole('link', { name: 'Régler Beta' })).toHaveAttribute('href', '#/reglages/projets/b');
    expect(screen.getByText('1 sur 2')).toBeInTheDocument();
    expect(screen.getByText('À autoriser : exemple/outil')).toBeInTheDocument();
    expect(screen.getByText("Aucune issue ouverte n'a d'état sur GitHub")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Régler les accès sur GitHub/ })).toHaveAttribute('href', 'https://github.com/settings/installations');
  });

  it('nomme les organisations qui refusent l\'état des issues', () => {
    window.location.hash = '#/reglages';
    const refused = (id: string) => repo(id, { fullName: `equipe/${id}`, statesRefused: true });
    render(
      <DataSetProvider value={{ repos: [refused('a'), refused('b'), repo('c', { issues: [{ number: 1, title: 'x', url: 'https://github.com/x', state: 'En cours' }] })] }}>
        <HashRouter>
          <Shell />
        </HashRouter>
      </DataSetProvider>,
    );
    expect(screen.getByText('Droit « Projects » à accepter sur GitHub : equipe')).toBeInTheDocument();
  });

  it('dit pourquoi les issues d\'un compte personnel sont sans état', () => {
    window.location.hash = '#/reglages';
    render(
      <DataSetProvider value={{ repos: [repo('c', { personal: true, issues: [{ number: 1, title: 'x', url: 'https://github.com/x' }] })] }}>
        <HashRouter>
          <Shell />
        </HashRouter>
      </DataSetProvider>,
    );
    expect(screen.getByText(/tableaux d'un compte personnel/)).toBeInTheDocument();
  });

  it('garde le thème clair choisi sur l\'appareil, et revient à celui de la maison', async () => {
    show('#/reglages');
    await userEvent.click(screen.getByRole('button', { name: 'Clair' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('vigie-theme')).toBe('light');
    await userEvent.click(screen.getByRole('button', { name: 'Sombre' }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem('vigie-theme')).toBeNull();
  });

  it('modifie un projet', async () => {
    const save = show('#/reglages/projets/b');
    await userEvent.type(screen.getByLabelText('Adresse du projet dans Claude'), PROJET);
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(save).toHaveBeenCalledWith({ action: 'enregistrer-projet', id: 'b', name: 'Beta', url: PROJET });
    expect(await screen.findByText('Enregistré.')).toBeInTheDocument();
  });

  it('crée un projet puis ouvre sa page', async () => {
    const save = show('#/reglages/projets/nouveau');
    await userEvent.type(screen.getByLabelText('Nom'), 'Gamma');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(save).toHaveBeenCalledWith({ action: 'enregistrer-projet', name: 'Gamma', url: '' });
    await waitFor(() => expect(window.location.hash).toBe('#/reglages/projets/neuf'));
  });

  it('ne propose de supprimer qu\'un projet sans dépôt', async () => {
    const save = show('#/reglages/projets/b');
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer ce projet de Vigie' }));
    expect(save).toHaveBeenCalledWith({ action: 'supprimer-projet', id: 'b' });
    await waitFor(() => expect(window.location.hash).toBe('#/'));
  });

  it('déplace un dépôt ; seul un dépôt ajouté peut être retiré', async () => {
    const save = show('#/reglages/projets/a');
    expect(screen.queryByRole('button', { name: /Supprimer/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Déplacer jeu' }));
    const sheet = screen.getByRole('dialog', { name: 'Déplacer jeu' });
    expect(within(sheet).queryByRole('button', { name: 'Alpha' })).not.toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Ne plus suivre ce dépôt' })).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Beta' }));
    expect(save).toHaveBeenCalledWith({ action: 'deplacer-depot', id: 'jeu', spaceId: 'b' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Déplacer outil' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ne plus suivre ce dépôt' }));
    expect(save).toHaveBeenLastCalledWith({ action: 'retirer-depot', id: 'outil' });
  });

  it('ajout refusé : la raison s\'affiche, la feuille et le texte restent', async () => {
    const save = show('#/reglages/projets/a', { ok: false, message: 'Ce dépôt est déjà suivi.' });
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un dépôt' }));
    await userEvent.type(screen.getByLabelText('Dépôt GitHub'), 'exemple/jeu');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(save).toHaveBeenCalledWith({ action: 'ajouter-depot', repo: 'exemple/jeu', spaceId: 'a' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce dépôt est déjà suivi.');
    expect(screen.getByLabelText('Dépôt GitHub')).toHaveValue('exemple/jeu');
  });
});
