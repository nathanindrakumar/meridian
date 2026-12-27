import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// index.html contains one empty <div id="root">. React draws the whole app inside it.
const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

// StrictMode adds extra checks during development. It does nothing in the live build.
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
