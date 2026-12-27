import { useEffect, useState } from 'react';
import { weatherFrom } from '../data/weather';

/** En-tête commun aux pages de la maison : prénom, heure, date et météo.
    Vigie n'a qu'une personne, son propriétaire : le prénom est fixe. */
export function HouseHead({ className }: { className: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const weather = weatherFrom(document.cookie);
  return (
    <div className={`house-head ${className}`}>
      <span className="who">Gabin</span>
      <span className="clock">{now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
      <span className="day">{now.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
      {weather && (
        <span className="weather" role="img" aria-label={`${weather.words}, ${weather.degrees} degrés`}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={weather.path} />
          </svg>
          {weather.degrees} °C
        </span>
      )}
    </div>
  );
}
