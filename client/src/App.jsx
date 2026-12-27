import { useState } from 'react';
import { useInstall, useNewVersion } from './pwa.js';
import { useSession } from './useSession.js';
import AuthForm from './AuthForm.jsx';
import Logo from './Logo.jsx';
import MatchView from './MatchView.jsx';

const MATCHES = [['demo', 'Demo match'], ['friendly', 'Friendly']];

export default function App() {
  const { session, logIn, logOut } = useSession();
  const [authMode, setAuthMode] = useState(null); // null | login | signup
  const [authNote, setAuthNote] = useState(''); // why the login window opened, if there is something to say
  const [matchId, setMatchId] = useState('demo');
  const install = useInstall();
  const isNewVersion = useNewVersion();

  function openLogin(note = '', mode = 'login') {
    setAuthNote(note);
    setAuthMode(mode);
  }

  return (
    <>
      <a className="skip" href="#match">Skip to the match</a>
      <header className="top">
        <h1><Logo />Krikbuzz <span>Live</span></h1>
        <div className="matches" role="group" aria-label="Match">
          {MATCHES.map(([id, name]) => <button key={id} aria-pressed={id === matchId} onClick={() => setMatchId(id)}>{name}</button>)}
        </div>
        {session
          ? <div className="account"><span className="name">{session.user.name}</span><button className="quiet" onClick={logOut}>Log out</button></div>
          : (
            <div className="account">
              <button className="quiet" onClick={() => openLogin()}>Log in</button>
              <button onClick={() => openLogin('', 'signup')}>Sign up</button>
            </div>
          )}
      </header>

      <main>
        {/* The key makes React start fresh for another match, so balls of two matches never mix. */}
        <MatchView key={matchId} matchId={matchId} session={session} install={install}
          newVersion={isNewVersion} loggingIn={authMode !== null} onLogin={openLogin}
          onLoggedOut={() => { logOut(); openLogin('Your login has expired. Please log in again.'); }} />
      </main>
      {/* The key clears the form between login and signup. */}
      {!session && authMode && (
        <AuthForm key={authMode} mode={authMode} note={authNote} setMode={setAuthMode} onClose={() => setAuthMode(null)}
          onDone={(next) => { logIn(next); setAuthMode(null); }} />
      )}

      <footer>Krikbuzz Live is a project for India AI Open. When the demo match ends, the next one starts by itself.</footer>
    </>
  );
}
