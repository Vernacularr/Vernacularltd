import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';

try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) { /* ignore */ }

// If a new deployment replaced a lazy JS/CSS chunk while a tab was open, reload once cleanly instead of crashing.
window.addEventListener('vite:preloadError', (e) => {
  try {
    const key = 'v-chunk-reload';
    if (!sessionStorage.getItem(key)) {
      e.preventDefault();
      sessionStorage.setItem(key, '1');
      window.location.reload();
    }
  } catch { /* ignore */ }
});
try { sessionStorage.removeItem('v-chunk-reload'); } catch { /* ignore */ }

// StrictMode is left off on purpose: it runs effects twice in development,
// which would start the page animations twice.
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
