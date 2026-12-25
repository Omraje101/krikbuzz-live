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
