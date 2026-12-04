import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { installGlobalButtonCooldown } from './lib/click-guard';
import { App } from './App';

installGlobalButtonCooldown(2000);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
