/** Barre commune aux outils de la maison : chaque adresse vérifie elle-même qui entre. */
export function HouseBar() {
  return (
    <header className="house">
      <a href="https://home.gabin-simond.fr/">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10,20V14H14V20H19V12H22L12,3L2,12H5V20H10Z" />
        </svg>
        <span>Maison</span>
      </a>
      <nav aria-label="Outils de la maison">
        <a href="https://manage.home.gabin-simond.fr/">Gestion</a>
        <a href="https://maintenance.home.gabin-simond.fr/">Maintenance</a>
        <a href="./" aria-current="page">
          Vigie
        </a>
      </nav>
    </header>
  );
}
