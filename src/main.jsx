import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { BrowserPairing } from './GoogleSignIn.jsx';
import { instaladaAhora } from './pwa.js';
import { signInRoute } from './sign-in-flow.js';
import './styles.css';

// An installed service worker can deliver the app shell directly for a preview URL.
if (new URLSearchParams(location.search).has('i')) history.replaceState(history.state, '', location.pathname + location.hash);
const result = document.getElementById('google-result');
const returned = result && JSON.parse(result.textContent);
if (returned) {
  result.remove();
  history.replaceState(null, '', `/?conectar=1#${returned.challenge}`);
}
signInRoute(instaladaAhora()).then(({ challenge, resume }) => {
  createRoot(document.getElementById('root')).render(<React.StrictMode>
    {challenge ? <BrowserPairing challenge={challenge} returned={returned} /> : <App resume={resume} />}
  </React.StrictMode>);
});
