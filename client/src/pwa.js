// Installing the app, and noticing new versions. The offline part itself is in client/public/sw.js.
import { useEffect, useState } from 'react';

const CHECK_MS = 5 * 60_000;

export function startServiceWorker() {
  // Not in development, where files change all the time. Without it the app still works, just not offline.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Only some browsers send this event, and only when the app can be installed and is not installed yet.
let installEvent = null;
const listeners = new Set();
function setInstallEvent(event) {
  installEvent = event;
  listeners.forEach((listener) => listener(event));
}
window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); setInstallEvent(event); });
window.addEventListener('appinstalled', () => setInstallEvent(null));

/** A function that asks to install the app, or null where that is not possible. */
export function useInstall() {
  const [event, setEvent] = useState(installEvent);
  useEffect(() => {
    setEvent(installEvent);
    listeners.add(setEvent);
    return () => listeners.delete(setEvent);
  }, []);
  return event && (() => { event.prompt(); setInstallEvent(null); }); // the browser allows one use of each event
}

/** What the browser knows about the network. true does not promise that our server can be reached. */
export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Becomes true when the server has another version than the page that is open. A page can stay open for days. */
export function useNewVersion() {
  const [isNew, setIsNew] = useState(false);
  useEffect(() => {
    const mine = document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src'); // has a hash in its name
    if (!mine) return; // development
    async function check() {
      if (document.hidden) return;
      try {
        const res = await fetch('/', { cache: 'no-store' }); // not a page visit, so the service worker leaves it alone
        const html = await res.text();
        if (res.ok && html.includes('/assets/')) setIsNew(!html.includes(mine));
      } catch { /* offline: nothing to compare */ }
    }
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, []);
  return isNew;
}
