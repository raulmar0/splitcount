import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { BrowserPairing } from './GoogleSignIn.jsx';
import './styles.css';

// An installed service worker can deliver the app shell directly for a preview URL.
if (new URLSearchParams(location.search).has('i')) history.replaceState(history.state, '', location.pathname + location.hash);
const challenge = location.hash.slice(1);
const pairing = new URLSearchParams(location.search).get('conectar') === '1' && /^[a-f0-9]{64}$/.test(challenge);
createRoot(document.getElementById('root')).render(<React.StrictMode>
  {pairing ? <BrowserPairing challenge={challenge} /> : <App />}
</React.StrictMode>);
