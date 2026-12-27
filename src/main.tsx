import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element to draw the app in. Add one.');
createRoot(root).render(<StrictMode><App /></StrictMode>);
