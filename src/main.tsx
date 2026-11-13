import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AuthProvider} from './contexts/AuthContext.tsx';
import './index.css';

// Safeguard against benign Vite HMR WebSocket connection errors in sandbox
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (e) => {
    const msg = String(e?.reason?.message || e?.reason || '');
    const stack = String(e?.reason?.stack || '');
    if (
      msg.includes('WebSocket') ||
      msg.includes('closed without opened') ||
      stack.includes('@vite/client')
    ) {
      e.preventDefault();
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);
