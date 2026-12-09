# arcade-highscores

Shared high-score system for jeffehobbs' arcade games — classic arcade style:
on game over the player enters three initials, and the game shows the top 10.

- **Backend:** one Cloudflare Worker + D1 (SQLite). Free tiers are vastly
  enough (100k requests/day, 5 GB).
- **Frontend:** one small copy-and-paste component, `public/highscores.js`,
  included by each game. No build step, no dependencies.

Games wired up (game ids): `tetris`, `2048`, `bejewel` (Scripts/bejewel),
`ark`, `gala`, `peg`, `zum`.

> Honesty note: scores are submitted from the browser, so a determined cheater
> can spoof them. The per-game sanity caps (10,000,000) and input validation
> are the right level of protection for a friends-and-family leaderboard;
> real anti-cheat (replay validation) would be overkill here.

## Layout

```
arcade-highscores/
├── wrangler.jsonc        # Worker config (D1 binding "DB")
├── schema.sql            # scores table + index
├── src/index.js          # the API (GET /top/:game, POST /score)
├── public/
│   ├── highscores.js     # canonical component — copy into each game
│   └── test.html         # browser test bench for the component
└── README.md
```

## API

| Route | Description |
|---|---|
| `GET /` | Service info + game list |
| `GET /health` | Liveness probe |
| `GET /top/:game?limit=N` | Top N scores (default 10, max 50): `{ game, scores: [{rank, initials, score, at}] }` |
| `POST /score` | `{ game, initials, score }` → `{ ok, rank, total }`. Validates: game allowlist, initials `^[A-Z0-9 ]{3}$`, integer score `0..max` |

CORS is open (`*`) — the games are served from `file://`, GitHub Pages, and
localhost, all of which need it.

## One-time setup

```bash
cd Scripts/arcade-highscores
npx wrangler login                                  # browser OAuth
npx wrangler d1 create arcade-highscores            # prints database_id
# paste the uuid into wrangler.jsonc (database_id)
npm run db:migrate                                  # apply schema.sql (remote)
npm run deploy                                      # prints the workers.dev URL
```

Then confirm the URL matches `API_DEFAULT` at the top of `public/highscores.js`
(and update the copies inside the games if it differs).

## Local development

```bash
npm run db:migrate:local   # apply schema to the local D1 simulation
npm run dev                # wrangler dev → http://127.0.0.1:8787
```

In another terminal, serve this folder statically to try the component:

```bash
python3 -m http.server 8080
# open http://localhost:8080/public/test.html
# set the API base field to http://127.0.0.1:8787
```

Quick API smoke test:

```bash
curl -s http://127.0.0.1:8787/health
curl -s -X POST http://127.0.0.1:8787/score -H 'Content-Type: application/json' \
  -d '{"game":"tetris","initials":"JHB","score":12345}'
curl -s http://127.0.0.1:8787/top/tetris
```

## Integrating a game

1. Copy `public/highscores.js` into the game's folder.
2. Add `<script src="highscores.js"></script>` **before** the game's script tag.
3. Call `HighScores.check('<game-id>', score)` wherever the game ends.

The component handles everything else: fetching the top 10 (cached in
`localStorage` under `hs.board.<game>`), the initials overlay (type letters,
arrows to move/change, Enter submits, Esc skips), submitting the score,
showing the board with the new entry highlighted, an offline fallback that
shows the last known board, and a pending queue (`hs.pending`) that flushes
queued scores automatically when the connection is back.

Theming hooks (optional, set in the game's CSS):

```css
:root { --hs-accent: #ffd028; --hs-font: 'Press Start 2P', monospace; }
```

### PWA games (2048, bejewel, ark, gala, peg, zum)

Their service workers precache a fixed asset list, so after copying the
component in you must:

- **2048** (`sw.js`): add `'./highscores.js'` to `ASSETS`, bump `CACHE`
  (e.g. `2048-v5` → `2048-v6`).
- **bejewel** (`sw.js`): add `'./highscores.js?v=' + TAG` to `SHELL` and bump
  `TAG`/`CACHE_NAME` **and** every `?v=` param in `index.html` (project
  convention — the two must stay in sync).
- **ark / gala / peg / zum** (`sw.js`): add the `highscores.js` entry to
  `SHELL` and bump `CACHE_NAME` **and** every `?v=` tag in `sw.js` +
  `index.html` (same keep-in-sync convention).

## Updating the component

Edit `public/highscores.js` here (canonical), then copy it into every game
folder (`Scripts/tetris`, `Scripts/2048`, `Scripts/bejewel`, `Scripts/ark`,
`Scripts/gala`, `Scripts/peg`, `Scripts/zum`), bumping the PWA cache versions
below, and `npm run deploy` is *not* needed —
the component is not served by the Worker.

## Adding a game

1. `src/index.js`: add an entry to `GAMES` (id, title, max score).
2. `public/highscores.js`: add the id to `TITLES`.
3. `npm run deploy`, then integrate per the section above.