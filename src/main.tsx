import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

/**
 * Settles once the stylesheets have loaded or failed. WebKit can run this module before they are
 * applied: the map was then created 0 px high, and Leaflet, which measures its container once,
 * kept that height (missing tiles, no borders in the export). The page's own `load` event comes
 * after every stylesheet, failed ones included, so nothing here can wait forever.
 */
function stylesReady(): Promise<unknown> {
  const pending = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).filter((link) => !link.sheet);
  if (pending.length === 0 || document.readyState === 'complete') return Promise.resolve();
  return Promise.race([
    new Promise((resolve) => window.addEventListener('load', resolve, { once: true })),
    Promise.all(pending.map((link) => new Promise((resolve) => {
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', resolve, { once: true });
    }))),
  ]);
}

void stylesReady().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
