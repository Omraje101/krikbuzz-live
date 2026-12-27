import { useEffect, useRef, useState } from 'react';
import { post } from './api.js';

/** mode is "login" or "signup". note: a sentence above the form, or nothing. A <dialog> lies over the page, keeps the keyboard inside and closes with Escape. */
export default function AuthForm({ mode, note, setMode, onDone, onClose }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef(null);
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  const signup = mode === 'signup';
  const title = signup ? 'Sign up' : 'Log in';

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const fields = Object.fromEntries(new FormData(event.target)); // { email, password, name }
      onDone(await post(`/api/auth/${mode}`, fields));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <dialog className="auth" ref={dialog} aria-labelledby="auth-title" onClose={onClose}>
      <h2 id="auth-title">{title}</h2>
      {note && <p>{note}</p>}
      <form onSubmit={submit}>
        {signup && (
          <label>Name<input name="name" autoComplete="name" required maxLength={50} autoFocus /></label>
        )}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} autoFocus={!signup} /></label>
        <label>
          Password{signup && ' (at least 8 characters)'}
          <input name="password" type="password" required minLength={signup ? 8 : 1} maxLength={100}
            autoComplete={signup ? 'new-password' : 'current-password'} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button disabled={busy}>{busy ? 'Please wait...' : title}</button>
          <button type="button" className="quiet" onClick={() => dialog.current.close()}>Cancel</button>
        </div>
      </form>
      <button type="button" className="link" onClick={() => setMode(signup ? 'login' : 'signup')}>
        {signup ? 'I already have an account' : 'Create a new account'}
      </button>
    </dialog>
  );
}
