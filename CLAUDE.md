# Krikbuzz Live

India AI Open Round 2, Full Stack Developer (Build level). Full brief: `docs/BRIEF.md`.
**The deadline is 27 Dec 2026, 11:59 PM IST.**

## How to work with me
- I must explain every line in a camera-on walkthrough worth 50%. Prefer simple code over clever code.
- One feature at a time: explain the plan, build it with tests, then ask me 3 walkthrough-style questions.
- Stop after each feature so I can read it, run it and commit it. Never backdate commits.
- Never put secrets in the repo. Keep endpoint paths and field names exactly as in the brief.
- Log real AI usage in README.md as we go: what AI wrote, what I checked or changed, what broke.

- End every task with a REPORT block I can paste elsewhere: files changed, test results (real output),
  what is not working or not verified, and questions for me.

## Everything must be free (hard rule)
- Never add a service, plan or library that needs payment or a card. Ask before adding any new service.
- Hosting: ONE Render free web service, kept awake by a free uptime monitor calling `/api/health`.
  All free services in the Render workspace share 750 hours a month, so run nothing else there.
- Database: MongoDB Atlas free cluster. Not Render Postgres (free ones expire after 30 days).
- LLM: Gemini Flash-Lite free tier first, Groq free tier as fallback, billing never enabled. Look up the
  current model names and limits before coding. Any LLM failure or quota error must leave the app working.
- The link must stay up until 31 Jan 2027.

## Decisions
- **One Node service serves the React build, the API and /ws.** Their tests use one live link for all three.
- Ball order is: save, then publish. `{matchId, seq}` is unique in MongoDB.
- Reconnect: the fan joins the room first, live balls wait, missed balls are sent, then the waiting ones.
- `since` returns the last 3 loops only (about 30 minutes), so free storage does not fill up.
- `over` in ball data is 1-based; `label` is cricket style ("4.2" is over 5, ball 2).
- The demo rotates through FIVE fixed matches, one per loop: seeds 2, 10, 16, 24, 29. The seed is saved on every ball, so a
  restart finishes the match it was in. Demo balls without a seed are from seed 2. "friendly" always uses seed 7.
  `seq` keeps rising; `loop` counts matches played; `index` is the place in that match's script.
- Predictions: the over locks in memory before its first ball is saved, and the latest ball in the database is checked too. Scoring sweeps every "waiting"
  prediction after each over and at startup, sets points once, and totals are always summed fresh.
- So AI commentary is cached by `seed` + `index`, 1,442 balls in all with "friendly": generate in batches (two overs per call), store, reuse
  every loop. This gives real AI commentary on every ball within free LLM limits.

- Fans who connect get missed balls from memory (last 800 balls per match), not from MongoDB: 50 fans at once froze the 0.1 CPU.
  Scoring starts 0.8 s after a ball, so its work never falls together with sending one. Slow balls (300 ms+) are logged.
- Before listening, only: connect to MongoDB, indexes, admin account, last ball (`server/startup.js`: 30 s for each step, 60 s in all,
  then it exits so Render starts it again). Loading old balls and catching up on scoring happen after listening.
  Every MongoDB command has a 10 s limit. The driver's default is to wait forever, which can hang a start.
  This was not the cause of the failed deploy of 6c79a1e: Render took almost 12 minutes to run `npm start`, the app listened
  10 seconds later, and why the health check still failed for the next 3 minutes is unknown.
- All AI calls go through `server/llm.js`. Google's free limits: 15 a minute and 500 a day for each model. We stop at 13 and 450,
  counted per model in MongoDB (`ai_usage`), reset at midnight Pacific. Commentary stops first, then chat; Ask keeps a reserve.
  Chat and Ask: `gemini-3.5-flash-lite`, and after 1.5 s also `gemini-3.1-flash-lite`; the first valid answer wins. Commentary: 3.1 only.
  Google's queue is the slow part (0.4 to 18 s for the same request), not our prompt or connection.
- Tests on a laptop use the same Google quota as the live server, but count it in their own database.
- `keepAliveTimeout` is 120 s because Render's proxy reuses connections. With Node's 5 s about 1 in 200 connections got HTTP 520.
- Chat order: login, length, rate limit, word list, AI (5 s at most), save, send. If the AI fails, the word list decides.
  If the AI is too slow the message is shown, and a late "block" removes it everywhere (type "chat-removed").
- Commentary: 2 overs per call, about 130 calls once for all 6 matches. Every line is checked against its ball in code; a bad line
  gets one more try, then a template. `commentaryBy` says "ai" or "template". Lines are checked again when they are loaded.
- Scorecard: `server/scorecard.js` counts one ball at a time. The server builds the card from stored balls and the page adds each live ball
  with the same function, so 50 fans cause no request per ball. A gap leaves the card as it is; it is loaded again after every reconnect.
- Offline: the service worker (`client/public/sw.js`, written by hand) keeps only the HTML and the files it names. HTML comes from the network
  first (4 s, then the saved one), `/assets/` from the cache. New files are saved before the new HTML, so what is saved always fits together.
  The scorecard is in localStorage. A page that stays open asks for a new version every 5 minutes and offers "Update".
- A missing file in `/assets/` must stay 404. HTML and `sw.js` are sent with no-cache.
- Innings summary: on the last ball of an innings as `summary` { text, highlights, by }. 12 in all, written ahead by a background job, kept in
  `summaries`. All four lines must pass the check, or the template is used ("by" says which). A template is not stored, so it can still improve.
- "The last N overs" are the last N x 6 legal balls with the wides and no-balls between them. Partnership runs include extras.
- Phone: the prediction bar and five tabs (Live, Scorecard, Points, Chat, Ask) stay at the bottom, one view at a time; hidden views stay on the page, so typed
  text is kept. No prediction bar on Chat and Ask, to leave room for typing. From 64rem: two columns, with the prediction beside the score.
- A pick can't be changed (the server allows one per over), so the bar asks to confirm. Open until the over's first ball: "Last chance" after the sixth legal
  ball. A logged-out fan's pick waits for the login, and is dropped if its over has begun or the login window is closed (`picks.js`, `usePredictions.js`).
- `story.js` makes the overs, big moments, race and batter card from the balls of the match. The race is saved with the scorecard, so it works offline.
- SIX and OUT must be over 2.4 s after their ball (`SWEEP_WAIT_MS` in `match.js`), because the next one comes after 2.5 s. A new ball removes them at once.
- Voice: the browser's own speech recognition, only into the text box, never sent by itself. On Om's phone it works in the browser tab, not in the
  installed app (cause unknown), so there every failure says to use the browser. It never ends without a message (15 s at most).
- Ask: the AI never sees the score and never writes a number or a word of the answer. The over number is read from the question by code.
- Stadium: `client/src/stadium.js` paints the ground once per over and draws only the ball and effects on top. The result of a ball is real; the direction
  of the shot is decoration. It starts after the score is on screen, and if it fails the page stays dark and works. Only live balls are played.
- Colours are set once, at the top of `styles.css`. The batting team is always saffron and the other is mist, so team names are always shown.

## Status
- [x] Scoring engine, simulator, WebSocket hub, replay, MongoDB store, GET health/matches/balls
- [x] React scoreboard and feed (mobile-first, in `client/`, built to `client/dist`)
- [x] M1 signup/login, fan and admin roles, admin-only POST /simulate (starts the extra match "friendly")
- [x] Deployed to Render: https://krikbuzz-live-b0zg.onrender.com (`trust proxy` is 3 there, found by testing)
- [x] M4 predictions: unique on match + loop + innings + over + user; open until that over's first ball;
      10 for the right bucket, 3 for the one beside it; live leaderboard (`server/predictions.js`)
- [x] M5 chat: 5 messages per 10 s (429), AI moderation (422), fallback word list if the LLM is down
      (`server/chat.js`, `server/moderation.js`, `server/llm.js`); messages older than 7 days are deleted by a TTL index
- [x] M6 commentary for every ball (`server/commentary.js`): in the ball if its line is ready, else later as type "commentary" with
      the ball's seq. "Ask the match" (`server/ask.js`, `server/queries.js`): the AI only picks allowed queries, code counts and
      writes the answer, and refuses what the data can't answer
- [x] Full scorecard: GET /api/matches/:id/scorecard, live on the page
- [x] M7 loading, empty, error, reconnecting and offline states on every tab; keyboard, contrast, reduced motion, 360px
- [x] G2 innings summary with 3 highlights (`server/summary.js`)
- [x] Bonus: PWA with offline scorecard. Also voice "Ask the match" (`client/src/speech.js`)
- [x] ARCHITECTURE.md, contract test (`scripts/contract-test.js`, also part of `npm test`)
- [x] New design (docs/ui-kit, not in git), stages 1 and 2, merged on 27 Dec. The tag `before-ui` is the page before it
- [ ] In README.md, for Om: the "What I checked or changed" column and the test logins
- **No new features from 25 Dec 2026 on.** Only documents, checks and small fixes. Not built: G1 (Redis), push notifications.
- `docs/WALKTHROUGH.md` is only on this computer (ignored by git).

## Commands
`npm run dev` · `npm run dev:client` · `npm run build` · `npm run check-db` · `npm test` · `npm run load-test -- <live link>` · `npm run contract-test -- <live link> --clean krikbuzz`
Without `MONGODB_URI` the server runs in memory.
