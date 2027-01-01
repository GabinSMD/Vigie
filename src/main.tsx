import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ecouterNotifications } from './data/alertes';
import { announce } from './data/embedded';
import { applyTheme, savedTheme } from './data/theme';
import { followSun } from './data/sun';
import './styles/tokens.css';
import './styles/app.css';

const container = document.getElementById('root');
if (!container) throw new Error('Élément #root introuvable.');

announce();
applyTheme(savedTheme());
followSun();
ecouterNotifications();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
