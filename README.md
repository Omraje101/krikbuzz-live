# Krikbuzz Live

**Live:** https://krikbuzz-live-b0zg.onrender.com

A live cricket match centre. One Node service serves the web page, the API and the WebSocket at `/ws`.

## Run it

```
npm install
npm run build     # builds the page into client/dist
npm start         # http://localhost:4000
```

Copy `.env.example` to `.env` to use MongoDB. Use a different `MONGODB_DB` on a laptop and on the live server.
Without `MONGODB_URI` the server keeps balls in memory and loses them on restart.
Run `npm run build` before `npm start`: the server checks for `client/dist` once, when it starts.

While working on the page, use two terminals: `npm run dev` (server) and `npm run dev:client`
(page on http://localhost:5173, with `/api` and `/ws` passed to port 4000).

Without `GEMINI_API_KEY` chat still works, but only the word list checks messages, Ask uses keywords, and no new commentary or innings summary is written.
With a key, chat messages and questions (never names or emails) go to Google's free tier, which may use them to improve its products.

## Offline, install and voice

After one visit the page opens without internet and shows the last scorecard, with the time of its last update. When the internet is back it
catches up by itself. `client/public/sw.js` keeps the page's own files, `client/src/device.js` keeps the scorecard. Logins, chat, predictions
and Ask are never kept by either. "Install app" shows only in browsers that support it (Chrome and Edge do). On an iPhone, use Share, Add to Home Screen.

The microphone in "Ask the match" shows only where the browser has speech recognition. The browser's maker turns the sound into text
(Chrome sends it to Google). Our server only gets the text, after the fan has checked it and tapped Ask.

## Check it

```
npm test
npm run check-db              # can we reach MongoDB, and does it refuse duplicate balls?
npm run load-test -- <link>   # 50 fans for 30 seconds, every ball to everyone within 1 second
```

## How AI was used

| Part | What AI wrote | What I checked or changed | What broke |
|---|---|---|---|
| Server (`server/`), its tests, load test, CLAUDE.md | Claude, in a claude.ai chat | To be filled in | To be filled in |
| Scoreboard page (`client/`, `tests/client.test.js`), this README | Claude Code | To be filled in | Player names wrapped at 360px, so the feed columns were made narrower (the longest pairs still take two lines) |
| Deployment setup (`MONGODB_DB`, `scripts/check-db.js`) | Claude Code | To be filled in | Nothing |
| Login and roles (`server/auth.js`, the "friendly" match, `tests/auth.test.js`, login pages) | Claude Code | To be filled in | "Not started" first showed the red live dot |
| Predictions and leaderboard (`server/predictions.js`, `tests/predictions.test.js`, two panels) | Claude Code | To be filled in | Nothing found in testing |
| Demo match rotation, two-server prediction check, load test fix | Claude Code | To be filled in | The first load test could count replayed balls as slow. On Render the login limit never worked with `trust proxy` 1 |
| Delay spikes (`server/hub.js` memory, database pool, scoring pause) | Claude Code | To be filled in | Straight after a deploy one ball took 1.6 s: 50 fans connecting used up the small CPU |
| Fan chat (`server/chat.js`, `server/moderation.js`, `server/llm.js`, `tests/chat.test.js`, `Chat.jsx`) | Claude Code | To be filled in | The first AI model was often too slow (3 to 4 s), so a faster one goes first. An early version of the backup call hung a test |
| Safe startup (`server/startup.js`, `tests/startup.test.js`) | Claude Code | To be filled in | One deploy failed. Render's log shows it took almost 12 minutes to start the app, which then listened within 10 seconds. Why the health check still failed for the next 3 minutes is unknown. So this change did not fix a proven cause. It removes a different risk found on the way: a silent database connection could make a start hang forever |
| AI limits and faster moderation (`server/llm.js`, `server/moderation.js`, `tests/llm.test.js`) | Claude Code | To be filled in | On the live link about 5 of 11 checks were too slow for the first version. Now two models race and a late "block" removes the message |
| Commentary (`server/commentary.js`, `tests/commentary.test.js`) | Claude Code. The lines themselves are written by Gemini and checked by code | To be filled in | The first prompt gave robotic lines and invented words like "massive", so the prompt was changed and the checker made stricter |
| Rare connection errors (`server/app.js`) | Claude Code | To be filled in | Two live load tests failed because 1 of 50 fans got HTTP 520 from Render's proxy. 3 of 650 connections failed before raising Node's keep-alive time, 0 of 650 after. That fits the cause Render's docs describe, but is not full proof |
| Ask the match (`server/ask.js`, `server/queries.js`, `tests/ask.test.js`, `Ask.jsx`) | Claude Code | To be filled in | An early version read "What is the score" as a player called "the", and took "Virat" for our "Vikrant" |
| Full scorecard (`server/scorecard.js`, `Scorecard.jsx`, `tests/scorecard.test.js`) | Claude Code | To be filled in | Nothing found in testing |
| Offline app (`client/public/`, `client/src/pwa.js`, `client/src/device.js`, `tests/pwa.test.js`), also tested in Chrome with the network off and with an update from one version to the next | Claude Code, icons included | To be filled in | The server used to answer a missing script with the page itself, which a browser could have kept as a broken script. It gives 404 now |
| Tabs, desktop columns, checks of every state (`MatchView.jsx`, `Tabs.jsx`) | Claude Code | To be filled in | The status line kept saying "Reconnecting" after the phone went offline |
| New Ask queries and innings summary (`server/queries.js`, `server/summary.js`, `tests/summary.test.js`) | Claude Code. The summary lines are written by Gemini and checked by code | To be filled in | Nothing found in testing |
| Voice questions (`client/src/speech.js`) | Claude Code | To be filled in | Tested with a pretend microphone only |
