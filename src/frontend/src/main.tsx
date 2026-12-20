import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
// Inter ships with the app, so Windows and macOS show the same type (no system-font fallback).
import '@fontsource-variable/inter';
import './styles/global.css';
import { applyEffect, applyTheme, storedEffect, storedTheme } from './features/theme/theme';

// Before the first render, so the page never flashes the default colours.
applyTheme(storedTheme());
applyEffect(storedEffect());

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
