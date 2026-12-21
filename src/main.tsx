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

// After the page's own files, so that a first visit's map does not share the network with it. The
// app works the same without it: a refusal (private browsing, old browser) is not worth a message.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const register = () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}); };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
