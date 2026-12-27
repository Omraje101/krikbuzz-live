import { useLayoutEffect, useRef, useState } from 'react';
import { post } from './api.js';
import { timeText } from './match.js';

const MAX_LENGTH = 300; // the server has the same limit and is the one that decides


/** visible: false while another tab is open. messages: oldest first, or null while loading. addMessage puts my own message in the list. */
export default function Chat({ visible, matchId, messages, error, retry, addMessage, session, onLogin, onLoggedOut }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [unread, setUnread] = useState(false);
  const list = useRef(null);
  const atBottom = useRef(true); // is the reader at the newest message?

  // Follow new messages only for someone who is already at the bottom.
  // This scrolls the list itself, never the page.
  useLayoutEffect(() => {
    if (!list.current || !visible) return; // a hidden list has no height, so it can't be scrolled
    if (atBottom.current) toBottom();
    else setUnread(true);
  }, [messages, visible]);

  function toBottom() {
    list.current.scrollTop = list.current.scrollHeight;
    atBottom.current = true;
    setUnread(false);
  }

  function onScroll() {
    const { scrollTop, scrollHeight, clientHeight } = list.current;
    atBottom.current = scrollHeight - scrollTop - clientHeight < 30;
    if (atBottom.current) setUnread(false);
  }

  const length = text.trim().length;
  const tooLong = length > MAX_LENGTH;

  async function send(event) {
    event.preventDefault();
    if (sending || length === 0 || tooLong) return;
    setSending(true);
    setProblem('');
    try {
      const { message } = await post(`/api/matches/${matchId}/chat`, { text }, session.token);
      atBottom.current = true; // show me what I just sent
      addMessage(message);     // it also comes over the WebSocket; the same id is only shown once
      setText('');
    } catch (err) {
      if (err.status === 401) onLoggedOut();
      else setProblem(err.message); // the text stays, so it can be changed or sent again
    }
    setSending(false);
  }

  return (
    <section className="panel chat" aria-labelledby="chat-title">
      <h2 id="chat-title">Fan chat</h2>
      {error && <p className="error" role="alert">{error} <button className="link" onClick={retry}>Try again</button></p>}
      {!messages && !error && <p>Loading the chat...</p>}
      {messages?.length === 0 && <p>No messages yet. Say something about the match.</p>}
      {messages?.length > 0 && (
        // Not a live region: reading out every message would drown the score. tabIndex lets the keyboard scroll it.
        <ol className="messages" ref={list} onScroll={onScroll} tabIndex={0} aria-label="Messages, oldest first">
          {messages.map((m) => (
            <li key={m.id} className={m.userId === session?.user.id ? 'mine' : ''}>
              <strong>{m.name}</strong> <time dateTime={m.createdAt}>{timeText(m.createdAt)}</time>
              <p>{m.text}</p>
            </li>
          ))}
        </ol>
      )}
      {unread && <button className="quiet" onClick={toBottom}>Show new messages</button>}

      {session ? (
        <form onSubmit={send}>
          <label htmlFor="chat-text">Your message</label>
          <div className="compose">
            <input id="chat-text" value={text} autoComplete="off" enterKeyHint="send" aria-invalid={tooLong} aria-describedby="chat-count"
              onChange={(e) => { setText(e.target.value); setProblem(''); }} />
            {/* aria-disabled, not disabled, so the button keeps keyboard focus while sending. */}
            <button aria-disabled={sending || length === 0 || tooLong}>{sending ? 'Checking...' : 'Send'}</button>
          </div>
          <p id="chat-count" className={tooLong ? 'error' : 'count'}>{length} of {MAX_LENGTH} characters{tooLong && '. Please make it shorter'}</p>
          {problem && <p className="error" role="alert">{problem}</p>}
        </form>
      ) : <button onClick={() => onLogin()}>Log in to chat</button>}
    </section>
  );
}
