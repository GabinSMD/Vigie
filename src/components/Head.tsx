import type { ReactNode } from 'react';
import { BackLink } from './BackLink';

interface Props {
  title: string;
  detail?: ReactNode;
  back?: { to: string; label: string };
  children?: ReactNode;
}

/** En-tête d'écran : retour éventuel, titre, une ligne de contexte et une action à droite. */
export function Head({ title, detail, back, children }: Props) {
  return (
    <>
      {back && <BackLink {...back} />}
      <header className={back ? 'head tight' : 'head'}>
        <div>
          <h1 className="h1">{title}</h1>
          {detail && <p className="det sub">{detail}</p>}
        </div>
        {children}
      </header>
    </>
  );
}
