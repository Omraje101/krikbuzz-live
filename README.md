# Krikbuzz Live

**Live: https://krikbuzz-live-b0zg.onrender.com** (free hosting: if it has been asleep, the first visit can take a minute)

A live cricket match centre for the phone. A simulated match is always on, with a new ball every 2.5 seconds. Fans see the score, the feed with AI
commentary and the full scorecard, guess the runs of the next over, chat, and ask questions about the match. The teams and players are invented.

The stadium behind the score plays every live ball. The result (dot, four, six or wicket) comes from the match data. The direction of the shot
is only decoration, because the data has none.

How it works inside: [ARCHITECTURE.md](ARCHITECTURE.md)

## Try it in 5 minutes

1. Open the link. **Live** shows the score, the big moments, both innings as a race, and every over. Tap a batter to see how the runs came.
2. Turn the network off for 20 seconds, then on. No ball is missing, and the page says what happened in the meantime.
3. Sign up (any email, it is not checked) and guess the runs of the next over in the orange bar. Points come when that over ends, under **Points**.
4. Write in **Chat** from two browsers. Send six messages quickly, or an insult.
5. In **Ask**, try "Who is the top scorer?", "What is the partnership?" and "Will it rain tomorrow?".

### Test logins

| Role | Email | Password |
|---|---|---|
| Admin (can start the match "Friendly") | admin@krikbuzz.test | admin@181 |
| Fan | fan@krikbuzz.test | cricketfan@1234 |

## What is built

| Part | Status | Where |
|---|---|---|
| M1 Auth and roles | Done | `server/auth.js` |
| M2 Live feed and scoreboard | Done. History goes back 3 matches, about 30 minutes | `server/engine.js`, `simulator.js`, `scorecard.js` |
| M3 Realtime and reconnect | Done. Live tests with 50 fans: every ball reached everyone in under 0.5 s in the latest runs | `server/hub.js` |
| M4 Predictions and leaderboard | Done | `server/predictions.js` |
| M5 Chat, rate limit, AI moderation | Done | `server/chat.js`, `moderation.js` |
| M6 (a) AI commentary | Done. The lines for all 1,442 balls are written once in the background. Until a ball's line exists, the ball is shown without one. A line that fails the checks twice is replaced by a template | `server/commentary.js` |
| M6 (b) Ask the match | Done | `server/ask.js`, `queries.js` |
| M7 Phone layout, states, keyboard, screen reader basics | Done. Checked by script, by eye and on an iPhone, not with a real screen reader | `client/src/` |
| G1 Two instances with Redis | **Not built.** The plan is in ARCHITECTURE.md | |
| G2 AI innings summary with 3 highlights | Done | `server/summary.js` |
| Bonus: PWA, scorecard offline | Done. Tested in Chrome on a computer | `client/public/sw.js` |
| Bonus: voice "Ask the match" | Partly: works in the browser, not in the installed app (see below) | `client/src/speech.js` |
| Bonus: push notifications for wickets | **Not built** | |

## Run it

Needs Node 22 or newer.

```
npm install
npm run build     # builds the page into client/dist
npm start         # http://localhost:4000
```

It also runs without any settings: then data is only in memory and there is no AI. To set it up, copy `.env.example` to `.env`:

| Variable | What it is for | Without it |
|---|---|---|
| `MONGODB_URI` | MongoDB connection string | Data in memory, lost on restart. Required in production |
| `MONGODB_DB` | Database name. Use another one on a laptop than on the live server | Required together with `MONGODB_URI` |
| `JWT_SECRET` | Signs the logins | A random one: a restart logs everyone out. Required in production |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The one admin, made at the first start. Changing the password here later does not change the account | No admin |
| `GEMINI_API_KEY` | Google AI Studio, free tier | Chat uses the word list, Ask uses keywords, no new commentary or summaries |
| `PORT` | | 4000 |

While working on the page, use two terminals: `npm run dev` (server) and `npm run dev:client` (page on http://localhost:5173).
Run `npm run build` before `npm start`: the server looks for `client/dist` once, when it starts.

## Check it

```
npm test                          # everything, in memory, no internet needed
npm run contract-test -- <link>   # every endpoint and field of the task, about a minute
npm run load-test -- <link>       # 50 fans for 30 seconds, every ball to everyone within 1 second
npm run check-db                  # can we reach MongoDB, and does it refuse duplicate balls?
```

The contract test signs up one fan and sends four chat messages. With `--clean <database>` and `MONGODB_URI` it deletes exactly those afterwards.

## Where voice works

The microphone in Ask puts your words in the text box. You check them and tap Ask.

- **Works:** on a phone, in a normal browser tab. I tested the mic on an iPhone.
- **Does not work:** in the installed app on a phone. Speech ends there without a result. We don't know why. The app now says so and points to the browser.
- **No button:** in browsers without speech recognition, and in the installed app once the browser says speech is not allowed there.
- **Not tested:** other browsers with a real voice.

The browser's maker turns the sound into text (Chrome sends it to Google). Our server only gets the text.

## Known limits

- The demo repeats five fixed matches, and their seeds are in this repository. So the next over can be worked out in advance. There are no prizes.
- One small free server. It was tested with 50 fans, not with thousands.
- Limits for login, chat and Ask are kept in memory, so a restart forgets them. Signing up has no limit, and emails are not verified.
- With `GEMINI_API_KEY`, chat messages and questions go to Google's free tier (never names or emails). Google may use them to improve its products.
- Moderation is not perfect. If the AI is slow, a bad message can be visible for some seconds before it is removed.
- Install: the "Install app" button shows only where the browser supports it. On an iPhone use Share, Add to Home Screen.

## How AI was used

| Part | What AI wrote | What I checked or changed | What broke |
|---|---|---|---|
| Server (`server/`), its tests, load test, CLAUDE.md | Claude, in a claude.ai chat | Did not change it. Relied on the automated tests | Not recorded. All 11 tests passed when Claude Code first ran them; problems found later are in the rows below |
| Scoreboard page (`client/`, `tests/client.test.js`), this README | Claude Code | Used it on my iPhone | Player names wrapped at 360px, so the feed columns were made narrower (the longest pairs still take two lines) |
| Deployment setup (`MONGODB_DB`, `scripts/check-db.js`) | Claude Code | Set up MongoDB Atlas, Render, the environment variables and UptimeRobot myself | Nothing |
| Login and roles (`server/auth.js`, the "friendly" match, `tests/auth.test.js`, login pages) | Claude Code | Logged in as fan and as admin, and started Friendly as admin | "Not started" first showed the red live dot |
| Predictions and leaderboard (`server/predictions.js`, `tests/predictions.test.js`, two panels) | Claude Code | Made a pick on my iPhone and saw the result | Nothing found in testing |
| Demo match rotation, two-server prediction check, load test fix | Claude Code | Did not change it. Relied on the automated tests | The first load test could count replayed balls as slow. On Render the login limit never worked with `trust proxy` 1 |
| Delay spikes (`server/hub.js` memory, database pool, scoring pause) | Claude Code | Did not change it. Relied on the automated tests | Straight after a deploy one ball took 1.6 s: 50 fans connecting used up the small CPU |
| Fan chat (`server/chat.js`, `server/moderation.js`, `server/llm.js`, `tests/chat.test.js`, `Chat.jsx`) | Claude Code | Sent a message in Hindi or Marathi from my iPhone | The first AI model was often too slow (3 to 4 s), so a faster one goes first. An early version of the backup call hung a test |
| Safe startup (`server/startup.js`, `tests/startup.test.js`) | Claude Code | Saw the failed deploy on Render and gave its log to Claude Code | One deploy failed. Render's log shows it took almost 12 minutes to start the app, which then listened within 10 seconds. Why the health check still failed for the next 3 minutes is unknown. So this change did not fix a proven cause. It removes a different risk found on the way: a silent database connection could make a start hang forever |
| AI limits and faster moderation (`server/llm.js`, `server/moderation.js`, `tests/llm.test.js`) | Claude Code | Did not change it. Relied on the automated tests | On the live link about 5 of 11 checks were too slow for the first version. Now two models race and a late "block" removes the message |
| Commentary (`server/commentary.js`, `tests/commentary.test.js`) | Claude Code. The lines themselves are written by Gemini and checked by code | Did not change it. Relied on the automated tests | The first prompt gave robotic lines and invented words like "massive", so the prompt was changed and the checker made stricter |
| Rare connection errors (`server/app.js`) | Claude Code | Did not change it. Relied on the automated tests | Two live load tests failed because 1 of 50 fans got HTTP 520 from Render's proxy. 3 of 650 connections failed before raising Node's keep-alive time, 0 of 650 after. That fits the cause Render's docs describe, but is not full proof |
| Ask the match (`server/ask.js`, `server/queries.js`, `tests/ask.test.js`, `Ask.jsx`) | Claude Code | Asked a question on my iPhone and got an answer | An early version read "What is the score" as a player called "the", and took "Virat" for our "Vikrant" |
| Full scorecard (`server/scorecard.js`, `Scorecard.jsx`, `tests/scorecard.test.js`) | Claude Code | Opened it on my iPhone and tapped a batter | Nothing found in testing |
| Offline app (`client/public/`, `client/src/pwa.js`, `client/src/device.js`, `tests/pwa.test.js`), also tested in Chrome with the network off and with an update from one version to the next | Claude Code, with the first icons | Did not change it. Relied on the automated tests | The server used to answer a missing script with the page itself, which a browser could have kept as a broken script. It gives 404 now |
| Tabs, desktop columns, checks of every state (`MatchView.jsx`, `Tabs.jsx`) | Claude Code | Went offline on my iPhone for 20 seconds and saw the missed balls come back | The status line kept saying "Reconnecting" after the phone went offline |
| New Ask queries and innings summary (`server/queries.js`, `server/summary.js`, `tests/summary.test.js`) | Claude Code. The summary lines are written by Gemini and checked by code | Did not change it. Relied on the automated tests | Nothing found in testing |
| Voice questions (`client/src/speech.js`, `tests/client.test.js`) | Claude Code | Found that it did not work in the installed app but did in the browser. Tested the mic on my iPhone | On a real phone it worked in the browser tab but ended silently in the installed app. Now every failure is explained there. Why the installed app gets no result is not known |
| Contract test (`scripts/contract-test.js`, `tests/contract.test.js`) | Claude Code | Did not change it. Relied on the automated tests | Nothing found in testing |
| `ARCHITECTURE.md` and the rest of this README | Claude Code | Did not change it. Relied on the automated tests | Nothing |
| Colours changed from blue to coral green (`client/src/styles.css`, `client/public/icons/`), later replaced by the new design | Claude Code, on my request | Asked for this change | The yellow match line was too hard to read on the green, so it is now pale cream |
| New design: the approved design, the stadium (`client/src/stadium.js`), `client/src/story.js`, the logo and icons, and the changes in `client/src/useMatch.js` | Claude, in a claude.ai chat | Rejected several versions. Chose the logo, the fonts and the colours | Found by Claude Code while testing: a six in a hidden tab would have set off its fireworks minutes later, a server restart was counted as "missed balls", and the bar at the top was hard to read on the afternoon sky |
| New design, stage 1: the rest of the page (`Stadium.jsx`, `Moment.jsx`, `Scoreboard.jsx`, `styles.css`), `tests/stadium.test.js`, `tests/story.test.js` | Claude Code | Tested on my iPhone | Long scores such as 131/8 pushed the overs off a 360px screen. On my iPhone "Log in" and "Sign up" lay on top of the logo, because we had tested only 360 and 768 px |
| New design, stage 2: phone navigation and prediction bar (`PredictBar.jsx`, `Points.jsx`, `picks.js`, `usePredictions.js`), overs feed, big moments and race (`Live.jsx`, `Feed.jsx`, `Moments.jsx`, `Race.jsx`), `BatterCard.jsx`, `Missed.jsx`, scorecard, Ask and chat | Claude Code, after the design above | Tested on my iPhone | The SIX sweep covered the score of the next ball. A new big moment stayed hidden to the left of the row. The first "missed balls" test failed sometimes because it noted the last ball too early |
