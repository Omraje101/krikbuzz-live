import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { startServiceWorker } from './pwa.js';
import './styles.css';

startServiceWorker();

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
