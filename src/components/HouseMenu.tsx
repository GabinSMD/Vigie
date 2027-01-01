import { Link } from 'react-router-dom';
import { openAssistant } from '../data/assistant';
import { plural } from '../lib/format';
import { HouseHead } from './HouseHead';
import { Icon, type IconName } from './Icon';

const TOOLS: { href: string; icon: IconName; label: string }[] = [
  { href: 'https://manage.home.gabin-simond.fr/', icon: 'people', label: 'Gestion' },
  { href: 'https://maintenance.home.gabin-simond.fr/', icon: 'servers', label: 'Maintenance' },
];

/** Menu commun aux pages de la maison, à gauche.
    Sur téléphone : quatre entrées en bas, et les outils côte à côte en haut. Chaque adresse vérifie elle-même qui entre. */
export function HouseMenu({ todoCount }: { todoCount: number }) {
  const count = todoCount > 0 && (
    <em>
      {todoCount}
      <span className="sr-only"> : {plural(todoCount, 'élément')} en attente</span>
    </em>
  );
  return (
    <>
      <nav className="menu" aria-label="Menu de la maison">
        <HouseHead className="wide-only" />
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
        {TOOLS.map((t) => (
          <a key={t.href} href={t.href} className="wide-only">
            <Icon name={t.icon} />
            {t.label}
          </a>
        ))}
        <Link to="/" aria-current="page" className="wide-only">
          <Icon name="eye" />
          Vigie {count}
        </Link>
        <a href="https://home.gabin-simond.fr/#assistant" className="wide-only" onClick={openAssistant}>
          <Icon name="mic" />
          Assistant
        </a>
        <a href="https://home.gabin-simond.fr/#reglages" className="wide-only">
          <Icon name="settings" />
          Réglages
        </a>
        <Link to="/" aria-current="page" className="phone-only">
          <Icon name="tools" />
          Outils {count}
        </Link>
      </nav>
      <div className="house-top phone-only">
        <HouseHead className="" />
        <span className="house-links">
          <a href="https://home.gabin-simond.fr/#assistant" aria-label="Assistant" onClick={openAssistant}>
            <Icon name="mic" />
          </a>
          <a href="https://home.gabin-simond.fr/#reglages" aria-label="Réglages">
            <Icon name="settings" />
          </a>
        </span>
      </div>
      <nav className="tools" aria-label="Outils">
        {TOOLS.map((t) => (
          <a key={t.href} href={t.href}>
            {t.label}
          </a>
        ))}
        <Link to="/" aria-current="page">
          Vigie {count}
        </Link>
      </nav>
    </>
  );
}
