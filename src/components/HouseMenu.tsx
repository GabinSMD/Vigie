import { Link } from 'react-router-dom';
import { plural } from '../lib/format';
import { Icon } from './Icon';

/** Menu commun aux pages de la maison, à gauche ou en bas sur téléphone. Chaque adresse vérifie elle-même qui entre. */
export function HouseMenu({ todoCount }: { todoCount: number }) {
  return (
    <nav className="menu" aria-label="Menu de la maison">
      <a href="https://home.gabin-simond.fr/">
        <Icon name="home" />
        Maison
      </a>
      <a href="https://home.gabin-simond.fr/#energies">
        <Icon name="energy" />
        Énergies
      </a>
      <a href="https://home.gabin-simond.fr/#services">
        <Icon name="projects" />
        Services
      </a>
      <span className="gap" />
      <a href="https://manage.home.gabin-simond.fr/">
        <Icon name="people" />
        Gestion
      </a>
      <a href="https://maintenance.home.gabin-simond.fr/">
        <Icon name="servers" />
        Maintenance
      </a>
      <Link to="/" aria-current="page">
        <Icon name="eye" />
        Vigie
        {todoCount > 0 && (
          <em>
            {todoCount}
            <span className="sr-only"> : {plural(todoCount, 'élément')} en attente</span>
          </em>
        )}
      </Link>
    </nav>
  );
}
