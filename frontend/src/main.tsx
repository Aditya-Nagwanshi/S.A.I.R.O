import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('S.A.I.R.O. root element was not found.');
}

// The static boot screen in index.html is removed by BootSequence once React
// has painted; keeping it there prevents a blank first frame on slow devices.
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
