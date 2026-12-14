import { createRoot } from 'react-dom/client';
import App from '../App.tsx';
import './index.css';

// Google Maps Platform quota & auth failure listener
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

// Gracefully handle masked cross-origin "Script error." from third-party map scripts
window.addEventListener(
  'error',
  (event) => {
    if (event.message === 'Script error.' && !event.filename) {
      if (document.querySelector('script[src*="maps.googleapis.com"]')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      event.preventDefault();
    }
  },
  true
);

// Bridge window.print() to Android native PrintManager (Save as PDF / Printers)
const origPrint = window.print?.bind(window);
window.print = () => {
  const androidBridge = (
    window as unknown as {
      AlKahlaniAndroid?: { printPage?: (jobName: string) => void };
    }
  ).AlKahlaniAndroid;
  if (androidBridge && typeof androidBridge.printPage === 'function') {
    const safeTitle = (document.title || 'AlKahlani-ERP').slice(0, 60);
    androidBridge.printPage(`${safeTitle}-${new Date().toISOString().slice(0, 10)}`);
    return;
  }
  origPrint?.();
};

createRoot(document.getElementById('root')!).render(<App />);
