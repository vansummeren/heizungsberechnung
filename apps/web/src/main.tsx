import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import './i18n';
import './index.css';
import { App } from './App';
import { Snow } from './components/Snow';
import { syncAppShell } from './lib/appShell';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
      <Snow />
    </BrowserRouter>
  </StrictMode>,
);

// D-35: keeps the app shell on the device for offline use (production builds only).
if (import.meta.env.PROD) {
  window.addEventListener('load', () => void syncAppShell());
}
