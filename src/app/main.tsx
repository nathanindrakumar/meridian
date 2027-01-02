import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { acceptInvitation, watchConnection } from './online';
import { useGameStore } from './store';
import './styles.css';
import { startServiceWorker } from './update';

// index.html contains one empty <div id="root">. React draws the whole app inside it.
const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

useGameStore.getState().restore();
acceptInvitation();
watchConnection();
startServiceWorker();
// Asks the browser not to clear the saved game when the phone runs low on space.
navigator.storage?.persist?.().catch(() => {});

// StrictMode adds extra checks during development. It does nothing in the live build.
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
