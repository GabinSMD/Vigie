import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { DataSetProvider, type Source } from '../data/source';
import type { Repo } from '../data/types';
import { Accueil } from './Accueil';

const repo = (id: string, rest: Partial<Repo> = {}): Repo => ({
  id, name: id, fullName: `exemple/${id}`, url: '', removable: false, unreadable: false, pullRequests: [], issues: [], issueCount: 0, ...rest,
});
const show = (value: Partial<Source>) =>
  render(
    <DataSetProvider value={value}>
      <MemoryRouter>
        <Accueil />
      </MemoryRouter>
    </DataSetProvider>,
  );
const RIEN = "Rien ne t'attend";

describe('« Rien ne t\'attend »', () => {
  it('seulement quand tout a été lu', () => {
    show({ repos: [repo('jeu')] });
    expect(screen.getByRole('heading', { name: RIEN })).toBeInTheDocument();
  });

  it.each<[string, Partial<Source>]>([
    ['un dépôt à autoriser', { repos: [repo('jeu'), repo('prive', { unreadable: true })] }],
    ['un dépôt en panne', { repos: [repo('jeu', { unreadable: true, outage: true })] }],
    ['des questions non lues', { repos: [repo('jeu')], decisionsMissing: true }],
    ['une lecture en échec', { failed: true }],
  ])('jamais avec %s', (_name, value) => {
    show(value);
    expect(screen.queryByText(RIEN)).not.toBeInTheDocument();
  });

  it('première lecture en échec : ni liste vide, ni ajout possible', () => {
    show({ failed: true });
    expect(screen.getByRole('alert')).toHaveTextContent('Lecture impossible.');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ajouter un projet' })).not.toBeInTheDocument();
  });

  it('une panne de GitHub propose de réessayer, pas de régler les accès', async () => {
    const reload = vi.fn(async () => {});
    show({ repos: [repo('jeu', { unreadable: true, outage: true })], reload });
    expect(screen.getByText("GitHub n'a pas répondu pour 1 dépôt.")).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Régler l'accès/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(reload).toHaveBeenCalledOnce();
  });
});
