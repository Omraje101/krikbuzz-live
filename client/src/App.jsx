import { useState } from 'react';
import { useInstall, useNewVersion } from './pwa.js';
import { useSession } from './useSession.js';
import AuthForm from './AuthForm.jsx';
import MatchView from './MatchView.jsx';

const MATCHES = [['demo', 'Demo match'], ['friendly', 'Friendly']];

export default function App() {
  const { session, logIn, logOut } = useSession();
  const [authMode, setAuthMode] = useState(null); // null | login | signup
  const [matchId, setMatchId] = useState('demo');
  const install = useInstall();
  const isNewVersion = useNewVersion();

  return (
    <>
      <a className="skip" href="#match">Skip to the match</a>
      <header className="top">
        <h1>Krikbuzz Live</h1>
        {session
          ? <div className="account"><span className="name">{session.user.name}</span><button className="quiet" onClick={logOut}>Log out</button></div>
          : (
            <div className="account">
              <button className="quiet" onClick={() => setAuthMode('login')}>Log in</button>
              <button onClick={() => setAuthMode('signup')}>Sign up</button>
            </div>
          )}
      </header>

      <main>
        {isNewVersion && (
          <div className="notice" role="status">
            <p>A new version of this page is ready.</p>
            <button onClick={() => window.location.reload()}>Update</button>
          </div>
        )}
        {/* The form opens above the score, so the match stays visible. The key clears it between modes. */}
        {!session && authMode && (
          <AuthForm key={authMode} mode={authMode} setMode={setAuthMode} onClose={() => setAuthMode(null)}
            onDone={(next) => { logIn(next); setAuthMode(null); }} />
        )}
        <p className="simulated">This is a <strong>simulated match</strong> with invented players.</p>
        <div className="bar">
          <nav className="matches" aria-label="Matches">
            {MATCHES.map(([id, name]) => (
              <button key={id} aria-current={id === matchId ? 'true' : undefined} onClick={() => setMatchId(id)}>{name}</button>
            ))}
          </nav>
          {install && <button className="link" onClick={install}>Install app</button>}
        </div>
        {/* The key makes React start fresh for another match, so balls of two matches never mix. */}
        <MatchView key={matchId} matchId={matchId} session={session}
          onLogin={() => { setAuthMode('login'); window.scrollTo(0, 0); }}
          onLoggedOut={() => { logOut(); setAuthMode('login'); }} />
      </main>

      <footer>Krikbuzz Live is a project for India AI Open. When the demo match ends, the next one starts by itself.</footer>
    </>
  );
}
