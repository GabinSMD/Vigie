import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';

const open = (hash: string) => {
  window.location.hash = hash;
  return render(<App />);
};

/** Contenu de la page, sans le menu ni le panneau de droite. */
const main = () => within(screen.getByRole('main'));

describe("Ce qui t'attend", () => {
  it('liste ce qui attend, par urgence, et compte par état', () => {
    open('#/');
    const queue = within(screen.getByRole('region', { name: "Ce qui t'attend 4" })).getAllByRole('listitem');
    expect(queue.map((li) => li.querySelector('strong')!.textContent)).toEqual([
      'Menus de la semaine',
      'Prévenir quand il faut arroser',
      'Afficher la pluie prévue',
      'Passer à la version 8 du lecteur ?',
      'Notes : dépôt illisible',
    ]);
    expect(queue[0]).toHaveTextContent('En échec, Recettes, PR #8. Le contrôle « Tests » échoue');
    const states = main().getByRole('heading', { level: 1 }).nextElementSibling;
    expect([...states!.children].map((s) => s.textContent)).toEqual(['1 en échec', '2 prêtes', '1 à trancher', '1 illisible']);
    expect(screen.getByText('14:32')).toBeInTheDocument();
  });

  it('« Voir » ouvre le détail, avec le fil en bouton plein', async () => {
    open('#/');
    await userEvent.click(screen.getByRole('button', { name: 'Voir Menus de la semaine' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Menus de la semaine' }));
    for (const text of ['CI en échec', 'Cuisine', 'Recettes', 'PR #8']) expect(sheet.getByText(text)).toBeInTheDocument();
    expect(sheet.getByRole('link', { name: 'GitHub (nouvel onglet)' })).toHaveAttribute('href', 'https://github.com/exemple/recettes/pull/8');
    const thread = sheet.getByRole('link', { name: 'Ouvrir le fil (nouvel onglet)' });
    expect(thread).toHaveClass('pri');
    expect(thread).toHaveAttribute('rel', expect.stringContaining('noopener'));
    await userEvent.click(sheet.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('garde à part les PR ouvertes qui ne demandent rien', () => {
    open('#/');
    expect(within(screen.getByRole('region', { name: 'Déjà suivies' })).getByRole('listitem')).toHaveTextContent('Brouillon, Recettes, PR #9. Travail en cours');
  });

  it('filtre par projet Claude', async () => {
    open('#/');
    await userEvent.click(screen.getByRole('button', { name: 'Jardin 2' }));
    expect(screen.getByRole('button', { name: 'Jardin 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Menus de la semaine', { selector: 'strong' })).not.toBeInTheDocument();
    expect(screen.getByText('Afficher la pluie prévue', { selector: 'strong' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tout 4' }));
    expect(screen.getByText('Menus de la semaine', { selector: 'strong' })).toBeInTheDocument();
  });

  it('dit quels dépôts manquent, avec le chemin pour les autoriser', () => {
    open('#/');
    expect(screen.getByText('Notes : dépôt illisible')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Régler l'accès à Notes" })).toHaveAttribute('href', '#/depots/notes');
  });
});

describe('navigation', () => {
  it('le menu de la maison porte Vigie en page courante, son compteur suit la file', () => {
    open('#/');
    const nav = screen.getByRole('navigation', { name: 'Menu de la maison' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent!.replace(/ ?\d.*/, ''))).toEqual(['Maison', 'Énergies', 'Services', 'Gestion', 'Maintenance', 'Vigie', 'Assistant', 'Réglages', 'Outils']);
    expect(within(nav).getByRole('link', { name: /^Vigie/ })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: /^Vigie/ })).toHaveTextContent('4 éléments en attente');
    const tools = screen.getByRole('navigation', { name: 'Outils' });
    expect(within(tools).getByRole('link', { name: /^Vigie/ })).toHaveAttribute('aria-current', 'page');
  });

  it('du projet au dépôt, puis à ses issues par état', async () => {
    const user = userEvent.setup();
    open('#/');
    await user.click(screen.getByRole('link', { name: 'Jardin' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Jardin' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: "T'attend (2)" })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /Potager/ }));
    expect(screen.getByText('1 PR ouverte, 5 issues, dont 1 en cours')).toBeInTheDocument();
    expect(screen.getByText('Prévenir quand il faut arroser')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Issues (5)' }));
    expect(main().getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['En cours (1)', 'À faire (2)']);
    expect(screen.getByText('Plus tard (1)').closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText('Terminé, à fermer (1)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Jardin' })).toHaveAttribute('href', '#/projets/jardin');
  });

  it.each(['#/projets', '#/reglages'])("%s, ancienne page, mène à l'accueil", (hash) => {
    open(hash);
    expect(screen.getByRole('heading', { level: 1, name: 'Vigie' })).toBeInTheDocument();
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
