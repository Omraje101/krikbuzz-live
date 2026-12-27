# Architecture

One Node service does everything: it plays the match, stores it, and serves the web page, the API and the WebSocket.
So there is one live link, and one thing to deploy.

```mermaid
flowchart LR
  subgraph node["One Node service on Render"]
    SIM["Simulator<br/>one ball every 2.5 s"]
    HUB["WebSocket hub<br/>last 800 balls in memory"]
    API["API<br/>auth, matches, predictions, chat, ask"]
    JOBS["Background jobs<br/>commentary and summaries"]
    LLM["llm.js<br/>limits, two models, timeouts"]
  end
  DB[("MongoDB Atlas")]
  FANS["Fans<br/>React page, installable"]
  GEMINI["Gemini Flash-Lite<br/>free tier"]

  SIM -- "1. save the ball" --> DB
  SIM -- "2. then publish it" --> HUB
  HUB -- "/ws: balls, chat, leaderboard" --> FANS
  FANS -- "HTTP" --> API
  API <--> DB
  API -- "new chat message" --> HUB
  API -- "moderation, sorting questions" --> LLM
  JOBS --> LLM
  JOBS -- "checked lines" --> DB
  JOBS -- "late lines" --> HUB
  LLM --> GEMINI
```

## The path of one ball

1. `simulator.js` takes the next ball of the match. `engine.js` has worked it out from a seed, so the same seed always gives the same match.
2. If its commentary line is already known, it is added. This is only a look in memory, so nothing waits for the AI.
3. The ball becomes `current` in memory. From this moment its over is closed for predictions.
4. The ball is **saved** in MongoDB. The database refuses a second ball with the same `matchId` and `seq`.
5. Only then is it **published**. The hub makes the JSON text once and sends the same text to every fan.
6. If the over has ended, scoring starts 0.8 seconds later, so it does not compete with sending the ball.

Why save first: a fan can never see a ball that a reconnecting fan could not get. If saving fails, the same ball is tried again.

The score travels inside every ball (runs, wickets, overs, run rate), so all fans see the score the server counted.

## A fan who loses the network

1. The page remembers the `seq` of the last ball it has.
2. It connects again to `/ws?matchId=demo&since=<seq>`. The waiting time grows after each failure, up to 15 seconds, with some randomness, so
   that thousands of fans do not come back at the same moment.
3. The fan joins the room **first**.
4. The missed balls come from memory in one step, so no ball can be bowled in between.
5. If memory does not reach back that far, they come from MongoDB. Live balls that arrive during that read wait in a list.
6. The missed balls are sent in order, then the waiting ones. A ball the fan already has (`seq` not higher than the last) is skipped.

`GET /api/matches/:id/balls?since=<seq>` gives the same balls over HTTP. The page uses it once, to get the whole match for the overs, the big moments and
the race. After that it adds every live ball itself.

The page counts the balls it really got again. For three or more it says "You missed 8 balls" with the runs, wickets and boundaries in them.

## Data model

All data is in MongoDB. `server/store/mongo.js` is the only file that knows this. `memory.js` has the same functions for tests.

| Collection | One document is | Unique | Why |
|---|---|---|---|
| `balls` | one delivery with the score after it | `matchId + seq` | Two servers run for a moment during a deploy. They can never save two different balls with the same number |
| `users` | one account; the password only as salt and scrypt hash | `email`, and `id` | One account for each email, also when two sign-ups arrive together |
| `predictions` | one guess for one over | `matchId + loop + innings + over + userId` | One prediction per fan per over, even for two clicks at the same moment |
| `messages` | one chat message | none | Found by `matchId + createdAt`. MongoDB deletes them after 7 days (TTL index) |
| `commentary` | one line for one ball of a script | `_id` = `seed:index` | A ball can never have two lines |
| `summaries` | the summary of one innings | `_id` = `seed:innings` | The same |
| `ai_usage` | the AI calls of one model on one day | `_id` = day and model | A restart does not forget how much of the free limit is used |

`predictions` also has two normal indexes: `matchId + status` for scoring and totals, and `matchId + userId` for a fan's own list.

Words used in a ball: `seq` always rises. `loop` counts the matches played. `index` is the place inside the match. `seed` says which match it is.

## Predictions

**Locking.** An over is open until its first ball. The server compares the over with the newest ball in memory, which is set *before* the ball is saved,
and with the newest ball in the database, in case another server is one ball ahead. A closed over gives 409.
The page follows the same rule: after the sixth legal ball it says "Last chance", because the over is still open. A fan who picks while logged out logs in
first; then the page sends the pick only if that over has not begun, and the server checks again.

**One for each fan.** The code does not ask "did this fan already predict?". Two requests could both get "no". It just inserts, and the unique index refuses the second one.

**Scoring.** After an over, all predictions still marked `waiting` for a finished over are scored: 10 points for the right bucket, 3 for the one beside it.
An update only touches predictions that are still `waiting`, so running it twice changes nothing. It also runs at startup, so a crash loses no points.
If the innings ended before the over began, the prediction becomes `void`. Totals are added up fresh from the predictions, never stored.

## AI, and how it can't invent numbers

| Job | What the AI does | What code does |
|---|---|---|
| Ask the match | Picks one to three names from a fixed list of queries. It never sees the score | Counts from the stored balls and writes the whole answer. Refuses if no query fits |
| Commentary | Writes a sentence from the facts of one ball | Checks every number, name, four, six, wicket and extra against the ball, and rejects words for things the data does not say |
| Innings summary | Writes four sentences from facts found by code | Checks that every number stands with the right unit and every name is right |
| Chat moderation | Answers `allow` or `block`, nothing else | A word list runs first and also decides when the AI is down |

The checks for commentary and summaries are rules, not proof. They catch wrong numbers and names. An odd word can still get through.

**Commentary is written ahead.** The demo plays five fixed matches again and again, and "friendly" is a sixth: 1,442 balls. Each line is written once, two overs
in one call, and kept. A rejected line gets one more try, then a plain template. `commentaryBy` on the ball says `ai` or `template`.
A ball whose line does not exist yet goes out without it, and the line follows later.

**Limits.** Google's free limits are 15 calls a minute and 500 a day for each model. We stop at 13 and 450. Commentary has to stop first, then chat, and
some calls are always left for Ask.

**When the AI fails:**
- Chat and Ask ask a second Gemini model after 1.5 seconds, and use the first valid answer.
- Chat then uses the word list. If the AI is only slow, the message is shown after 5 seconds, and a late "block" removes it from every screen.
- Ask then finds the common questions by keywords.
- Commentary and summaries are tried again later. The live feed never waits for any of this.

Both models are from Google. If Google is down completely, only the code fallbacks are left.

## Trade-offs

| Choice | Good | Price |
|---|---|---|
| One server for everything | Simple, free, one link | If it stops, everything stops. Fans then reconnect and get the missed balls |
| A demo that repeats five matches | Real AI commentary for every ball within free limits | The seeds are in a public repository, so somebody could work out the next over and win every prediction. Fine for a demo, not for prizes |
| History of 3 matches, about 30 minutes | The free database does not fill up | `since` can't give older balls |
| Free hosting | Costs nothing | Very little CPU. Without visits it sleeps, so a free monitor calls `/api/health` |
| Login, chat and Ask limits in memory | Simple and fast | A restart forgets them, and two servers would each count for themselves |
| The scorecard is counted on the page after each ball, with the same function as on the server | 50 fans cause no extra requests | That file must work in both places |

## What breaks first at 100,000 fans

**The CPU of the one server, while it sends.** One ball is one message for each fan: 100,000 sends every 2.5 seconds, from one Node thread.
Long before that, memory for the open connections becomes a problem too. We tested 50 fans, not more.
Next would be everybody connecting again after a restart, and then the database.

The plan. **None of this is built:**

1. **A separate simulator.** One small service only makes and saves balls, so busy fans can't delay the match. It needs a lock, so that only one is active.
2. **Several WebSocket servers behind a load balancer.** Each holds a part of the fans, for example 10,000. The real number has to be measured.
3. **Redis pub/sub between them.** The simulator publishes a ball once, every WebSocket server gets it and sends it to its own fans. Chat and the leaderboard go the same way.
4. **Missed balls from memory on every server**, as now. Redis pub/sub does not keep messages, so a server that missed some reads them from the database by `seq`.
5. **Limits for login, chat and Ask in Redis**, so that all servers share them.
6. **The page and its files from a CDN**, so the servers only do live work.
7. **Chat needs its own answer.** Nobody can read a room with 100,000 people, so it would be split into rooms.
8. **Leaderboard totals kept in Redis or in a collection**, instead of adding up all predictions each time.

The part that would stay the same is `seq`: save first, publish second, and ask for everything after the last number you have.
