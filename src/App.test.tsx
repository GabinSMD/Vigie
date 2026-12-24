import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';

const open = (hash: string) => {
  window.location.hash = hash;
  return render(<App />);
};

describe('À faire par toi', () => {
  it('liste ce qui attend, par urgence, avec un seul bouton plein', () => {
    const { container } = open('#/');
    expect(screen.getByText('4 éléments dans 2 projets · Lu à 14 h 32')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['En échec (1)', 'Prêtes à fusionner (2)', 'À trancher (1)']);
    expect(container.querySelectorAll('main .btn.pri')).toHaveLength(1);
    const failed = screen.getByRole('region', { name: 'En échec (1)' });
    expect(within(failed).getByText('Cuisine · Recettes · PR #8')).toBeInTheDocument();
    const thread = within(failed).getByRole('link', { name: 'Ouvrir le fil (nouvel onglet)' });
    expect(thread).toHaveClass('pri');
    expect(thread).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('filtre par projet Claude', async () => {
    open('#/');
    await userEvent.click(screen.getByRole('button', { name: 'Jardin 2' }));
    expect(screen.getByRole('button', { name: 'Jardin 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Menus de la semaine')).not.toBeInTheDocument();
    expect(screen.getByText('Afficher la pluie prévue')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tout 4' }));
    expect(screen.getByText('Menus de la semaine')).toBeInTheDocument();
  });

  it('dit quels dépôts manquent, avec le chemin pour les autoriser', () => {
    open('#/');
    expect(screen.getByText(/Vigie ne peut pas lire 1 dépôt/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Régler les accès' })).toHaveAttribute('href', '#/reglages');
  });
});

describe('navigation', () => {
  it('trois onglets, l\'actif porte aria-current, le compteur suit la file', () => {
    open('#/projets');
    const nav = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav).getAllByRole('link')).toHaveLength(3);
    expect(within(nav).getByRole('link', { name: 'Projets' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByText(/4 éléments en attente/)).toBeInTheDocument();
  });

  it('du projet au dépôt, puis à ses issues par état', async () => {
    const user = userEvent.setup();
    open('#/projets');
    expect(screen.getByText('3 projets Claude, 6 dépôts')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /Jardin/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Jardin' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: "T'attend (2)" })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /Potager/ }));
    expect(screen.getByText('1 PR ouverte · 5 issues, dont 1 en cours')).toBeInTheDocument();
    expect(screen.getByText('Prévenir quand il faut arroser')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Issues (5)' }));
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['En cours (1)', 'À faire (2)']);
    expect(screen.getByText('Plus tard (1)').closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText('Terminé, à fermer (1)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Jardin' })).toHaveAttribute('href', '#/projets/jardin');
  });

  it('un ancien lien vers un dépôt mène au dépôt', () => {
    open('#/projets/recettes');
    expect(screen.getByRole('heading', { level: 1, name: 'Recettes' })).toBeInTheDocument();
  });

  it('dépôt illisible : dit quoi faire, sans code d\'erreur', () => {
    open('#/depots/notes');
    expect(screen.getByRole('heading', { name: 'Vigie ne peut pas lire ce dépôt' })).toBeInTheDocument();
    expect(screen.queryByText(/github_404/)).not.toBeInTheDocument();
  });

  it.each(['#/projets/inconnu', '#/depots/inconnu', '#/lancer', '#/reglages/projets/inconnu'])('%s : page introuvable', (hash) => {
    open(hash);
    expect(screen.getByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument();
  });
});
