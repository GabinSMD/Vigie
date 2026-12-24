import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';

interface Props {
  title: ReactNode;
  detail?: ReactNode;
  lead?: ReactNode;
  side?: ReactNode;
  /** Écran de l'app, ou page GitHub avec `href`. Toute la ligne est le lien. */
  to?: string;
  href?: string;
}

/** Ligne de liste compacte. */
export function Row({ title, detail, lead, side, to, href }: Props) {
  const content = (
    <>
      {lead}
      <span className="grow">
        <span className="t">{title}</span>
        {detail && <span className="det">{detail}</span>}
      </span>
      {side}
      {(to || href) && <Icon name="next" />}
    </>
  );
  return (
    <li>
      {to ? (
        <Link className="li" to={to}>
          {content}
        </Link>
      ) : href ? (
        <a className="li" href={href} target="_blank" rel="noreferrer noopener">
          {content}
          <span className="sr-only">(nouvel onglet)</span>
        </a>
      ) : (
        <div className="li">{content}</div>
      )}
    </li>
  );
}
