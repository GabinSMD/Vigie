import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';

/* Un écran qui plante à l'affichage : le reste de l'application doit tenir. */
vi.mock('./screens/Reglages', () => ({
  Reglages: () => {
    throw new Error('panne simulée');
  },
}));

describe('Barrière d\'erreur des écrans', () => {
  it('garde le menu, affiche un message et un bouton, puis se rétablit en changeant d\'écran', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    window.location.hash = '#/reglages';
    render(<App />);

    expect(screen.getByRole('navigation', { name: 'Navigation principale' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cet écran n\'a pas pu s\'afficher' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recharger' })).toBeInTheDocument();
    expect(consoleError).toHaveBeenCalled();

    await user.click(screen.getByRole('link', { name: 'Projets' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Projets' })).toBeInTheDocument();
    expect(screen.queryByText('Cet écran n\'a pas pu s\'afficher')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });
});
