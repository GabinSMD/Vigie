import { useEffect, useState } from 'react';
import { abonnement, activer, desactiver, lireAlertes, support, type Resultat } from '../data/alertes';
import type { AlertesResponse } from '../data/api';
import { useData } from '../data/source';
import { StatusPill } from './StatusPill';

const heure = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Un passage a lieu toutes les dix minutes : au-delà de ce délai, quelque chose ne va pas. */
const RETARD_MS = 45 * 60_000;

/** Réglage des notifications de cet appareil. Absent de la démonstration, qui n'a pas de Worker. */
export function Notifications() {
  const { base } = useData();
  const [etat, setEtat] = useState<AlertesResponse | 'erreur' | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const possible = support();

  useEffect(() => {
    if (base === undefined || possible !== 'oui') return;
    let live = true;
    void Promise.all([lireAlertes(base).catch(() => 'erreur' as const), abonnement().catch(() => null)]).then(([read, sub]) => {
      if (!live) return;
      setEtat(read);
      setOn(sub !== null && Notification.permission === 'granted');
    });
    return () => {
      live = false;
    };
  }, [base, possible]);

  if (base === undefined) return null;

  const run = async (action: () => Promise<Resultat>, next: boolean, done: string) => {
    setBusy(true);
    setMessage(null);
    const result = await action();
    setBusy(false);
    if (result.ok) setOn(next);
    else setOn((await abonnement().catch(() => null)) !== null);
    setMessage(result.ok ? { error: false, text: done } : { error: true, text: result.message });
  };

  const content = () => {
    if (possible === 'installer') {
      return (
        <>
          <p className="det">Sur iPhone et iPad, ajoute d'abord Vigie à l'écran d'accueil :</p>
          <ol className="steps">
            <li>Dans Safari, appuie sur le bouton de partage.</li>
            <li>Choisis « Sur l'écran d'accueil », puis « Ajouter ».</li>
            <li>Ouvre Vigie depuis sa nouvelle icône, puis active les notifications.</li>
          </ol>
        </>
      );
    }
    if (possible === 'seule') {
      return (
        <p className="det">
          Elles se règlent dans Vigie ouverte seule. <a href={window.location.origin} target="_blank" rel="noreferrer noopener">Ouvrir Vigie</a>
        </p>
      );
    }
    if (possible === 'non') return <p className="det">Ce navigateur ne sait pas recevoir de notifications.</p>;
    if (etat === null) return <p className="det">Lecture…</p>;
    if (etat === 'erreur') return <p className="det">Réglage indisponible pour le moment. Recharge la page dans un instant.</p>;
    if (Notification.permission === 'denied') {
      return <p className="det">Les notifications de Vigie sont bloquées sur cet appareil. Autorise-les dans ses réglages, puis reviens ici.</p>;
    }
    const enable = (done: string) => void run(() => activer(base, etat.publicKey), true, done);
    if (!on) {
      return (
        <button type="button" className="btn pri wide" disabled={busy} onClick={() => enable("Activées. Un essai vient d'être envoyé.")}>
          {busy ? 'Activation…' : 'Activer sur cet appareil'}
        </button>
      );
    }
    const late = !etat.checkedAt || Date.now() - Date.parse(etat.checkedAt) > RETARD_MS;
    return (
      <>
        <div className="row sp">
          <span>Sur cet appareil</span>
          {late ? <StatusPill status="attention" label="En retard" /> : <StatusPill status="ok" label="Activées" />}
        </div>
        <p className="det">{etat.checkedAt ? `Dernière vérification à ${heure(etat.checkedAt)}.` : 'Aucune vérification pour le moment.'}</p>
        <button type="button" className="btn wide" disabled={busy} onClick={() => enable("Un essai vient d'être envoyé.")}>
          Envoyer un essai
        </button>
        <button type="button" className="btn ghost wide" disabled={busy} onClick={() => void run(() => desactiver(base), false, 'Désactivées sur cet appareil.')}>
          Désactiver
        </button>
      </>
    );
  };

  return (
    <section aria-labelledby="reg-notif" className="sec">
      <h2 id="reg-notif" className="h2">
        Notifications
      </h2>
      <p className="det">Une alerte quand une PR est à réparer ou prête à fusionner depuis environ 20 minutes, une seule fois, entre 8 h et 22 h.</p>
      {content()}
      <div role="status">{message && !message.error && <p className="det strong-ink">{message.text}</p>}</div>
      {message?.error && (
        <p className="form-error" role="alert">
          {message.text}
        </p>
      )}
    </section>
  );
}
