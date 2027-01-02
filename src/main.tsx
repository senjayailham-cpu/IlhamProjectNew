import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
// @ts-ignore
import './index.css';

const isBenignSandboxNoise = (value: unknown): boolean => {
  if (!value) return false;
  const msg =
    typeof value === 'object'
      ? String((value as any).message || (value as any).reason || '')
      : String(value);
  const s = msg.toLowerCase();
  return (
    s === 'script error.' ||
    s.includes('[vite]') ||
    (s.includes('websocket') && (s.includes('vite') || s.includes('hmr')))
  );
};

// Narrow runtime error interceptors (never suppress real network or application errors)
if (typeof window !== 'undefined') {
  const originalOnError = window.onerror;
  window.onerror = function (message, _source, _lineno, _colno, error) {
    if (isBenignSandboxNoise(message) || isBenignSandboxNoise(error)) {
      return true;
    }
    if (originalOnError) {
      return originalOnError.apply(this, arguments as any);
    }
    return false;
  };

  window.addEventListener('error', (event) => {
    if (isBenignSandboxNoise(event.message) || isBenignSandboxNoise(event.error)) {
      event.preventDefault();
    }
  }, true);

  window.addEventListener('unhandledrejection', (event) => {
    if (isBenignSandboxNoise(event.reason)) {
      event.preventDefault();
    }
  });

  // Polyfill alert immediately on start before any other logic initiates
  window.alert = (message: string) => {
    console.warn("Polyfilled native alert executed:", message);
    window.dispatchEvent(
      new CustomEvent('app-toast', {
        detail: {
          message: String(message),
          type: 'warning',
        },
      })
    );
  };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

