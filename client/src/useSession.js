import { useState } from 'react';

const KEY = 'krikbuzz-session';

/** Who is logged in: { token, user } or null. Kept in localStorage, so a page refresh stays logged in. */
export function useSession() {
  const [session, setSession] = useState(() => {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  });
  function logIn(next) {
    localStorage.setItem(KEY, JSON.stringify(next));
    setSession(next);
  }
  function logOut() {
    localStorage.removeItem(KEY);
    setSession(null);
  }
  return { session, logIn, logOut };
}
