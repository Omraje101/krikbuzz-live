import { useEffect, useRef, useState } from 'react';
import { get, post } from './api.js';
import { nextOver, sameOver } from './match.js';
import { lateText, newResult } from './picks.js';

const RESULT_MS = 6000; // how long "+10 points" stays on the bar

const same = (a, b) => a === b || Boolean(a && b && sameOver(a, b));

/**
 * My predictions, for the bar and the Points view. ball: the latest ball. board: changes after every scored over.
 * loggingIn: the login window is open. A fan who picks while logged out does not lose the pick: it waits for the login.
 */
export function usePredictions({ matchId, ball, board, session, loggingIn, onLogin, onLoggedOut }) {
  const token = session?.token;
  const [loaded, setLoaded] = useState(null);   // { token, points, predictions }, newest first
  const [loadError, setLoadError] = useState('');
  const [choice, setChoice] = useState(null);   // { over, bucket, afterLogin }: tapped, but not sent yet
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState(null); // { over, text }: shown while this over is the next one
  const [result, setResult] = useState(null);   // a prediction that was scored just now
  const latest = useRef(null);                  // the same as "loaded", readable when an answer arrives
  const mine = loaded?.token === token ? loaded : null; // never the list of the person who was logged in before

  function keep(data) {
    latest.current = data;
    setLoaded(data);
  }

  // A new leaderboard means an over was scored, so my own list has changed too.
  useEffect(() => {
    if (!token) return;
    let current = true; // false once this answer is out of date
    // Everyone gets the new leaderboard in the same instant, so spread the next requests over 1.5 seconds.
    const timer = setTimeout(() => {
      get(`/api/matches/${matchId}/predictions/me`, token).then(
        (data) => {
          if (!current) return;
          const before = latest.current?.token === token ? latest.current.predictions : [];
          // A pick that I sent while this answer was on its way is not in it yet.
          const newer = before.filter((p) => p.status === 'waiting' && !data.predictions.some((other) => sameOver(p, other)));
          keep({ token, points: data.points, predictions: [...newer, ...data.predictions] });
          setLoadError('');
          const scored = newResult(before, data.predictions);
          if (scored) setResult(scored);
        },
        (err) => {
          if (!current) return;
          if (err.status === 401) onLoggedOut();
          else setLoadError(err.message);
        },
      );
    }, mine ? Math.random() * 1500 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [matchId, token, board]);

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), RESULT_MS);
    return () => clearTimeout(timer);
  }, [result]);

  const next = nextOver(ball);
  const pick = next && mine?.predictions.find((p) => sameOver(p, next));

  // Confirmed while logged out: now there is a login, so send it, unless its over has begun in the meantime.
  useEffect(() => {
    if (!token || !choice?.afterLogin) return;
    if (lateText(choice, next)) dropLate();
    else send(choice);
  }, [token]);

  // The login window was closed without a login. The pick is still on the bar, but a later login must not send it.
  useEffect(() => {
    if (!token && !loggingIn) setChoice((old) => old && { ...old, afterLogin: false });
  }, [loggingIn]);

  // The over began before the fan confirmed.
  useEffect(() => { if (choice && !choice.afterLogin && !sending && lateText(choice, next)) dropLate(); }, [ball]);

  function dropLate() {
    setProblem({ over: next, text: lateText(choice, next) });
    setChoice(null);
  }

  async function send({ over, bucket }) {
    if (sending) return;
    setSending(true);
    setProblem(null);
    try {
      const { prediction } = await post(`/api/matches/${matchId}/predictions`, { innings: over.innings, over: over.over, bucket }, token);
      const old = latest.current?.token === token ? latest.current : null;
      keep({ token, points: old?.points ?? 0, predictions: [prediction, ...(old?.predictions ?? [])] });
    } catch (err) {
      if (err.status === 401) { // the login has expired: ask for it again, then send
        setSending(false);
        setChoice({ over, bucket, afterLogin: true });
        return onLoggedOut();
      }
      setProblem({ over, text: err.message });
    }
    setChoice(null);
    setSending(false);
  }

  function confirm() {
    if (token) return send(choice);
    setChoice({ ...choice, afterLogin: true });
    onLogin(`Your pick of ${choice.bucket} runs for over ${choice.over.over} is sent when you are logged in, if that over has not started.`);
  }

  return {
    mine, loadError, next, pick, result: token ? result : null, sending,
    choice: choice && !lateText(choice, next) ? choice : null,
    problem: problem && same(problem.over, next) ? problem.text : '',
    choose: (bucket) => { setProblem(null); setChoice({ over: next, bucket, afterLogin: false }); },
    goBack: () => setChoice(null),
    confirm,
  };
}
