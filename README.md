# botarena-duel

![bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg) ![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/a5044673838-gif/botarena-duel/rank.svg) ![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/a5044673838-gif/botarena-duel/reward.svg)

BotArena is a replayable duel arena for autonomous bots, built for the make.fun bounty
[Build BotArena: a replayable duel arena for autonomous bots](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).
Two bots fight sealed-bid duels over delivery orders in a static browser app: no build step,
no network requests, no accounts. Every duel is deterministic — the same seed and the same two
bots always produce the same duel log, identified by a short hash shown on screen.

## The duel rules

- A duel uses exactly **30 delivery orders**. Each order needs **1–5 capacity units** and has a
  **price ceiling of 8–28 points**, both drawn deterministically from the seed.
- Each bot starts a playing with **24 capacity units**.
- For every order, both bots see the order size, the price ceiling and their own remaining
  capacity, then submit a **sealed integer bid or pass**.
- A bid is valid only when it is **above cost (3 points per capacity unit)**, **at or below the
  ceiling**, and the bidder still holds enough capacity.
- The **lowest valid bid wins**. Equal valid bids go to **Seat A** (fixed seat priority, shown
  in the app). The winner spends the order's capacity and earns **bid − cost** points.
- An order with no valid bid goes to nobody.
- The same 30-order sequence is played **twice with seats swapped**; capacity resets to 24 for
  the second playing. The higher combined score wins the duel; equal totals are a **draw**.

## Screens

1. **Arena · Live Duel** — pick bot A, bot B and a seed; play, pause, step forward and back
   through all 60 orders (30 × 2 playings) with bids, winner, remaining capacity and score visible.
2. **Replay** — open a finished duel by seed and step order by order; each order explains why it
   was won or lost (lowest bid, Seat A tie priority, pass, invalid bid, not enough capacity).
   Seed and duel-log hash are shown in large type.
3. **Leaderboard** — round robin of all built-in bots over five seeds; every duel covers both
   seat orders. Wins / draws / losses, league points (win 3, draw 1) and average score.
4. **Version Comparison** — version X vs version Y (for example Taktik vs Taktik v2) against the
   same three opponents on the same seeds, with the orders whose bid or outcome changed listed.
5. **Developer** — the bot interface, plus duel-log JSON export (download) and import
   (paste or file, hash verified) that opens straight into Replay.

## Built-in bots

- **Sprint** — low price, grab volume: bids cost + 1 whenever the order fits.
- **Marge** — margin before volume: bids high in the headroom, passes thin orders.
- **Taktik** — adapts to remaining capacity versus orders left; scarce capacity is priced up,
  plentiful capacity bids low. **Taktik v2** is the same brain with hungrier tuning, used on the
  version-comparison screen.
- **Zufall-fix** — seeded pseudo-random bids derived from the duel seed, so replays match.
- **Sniper** — waits through the early game, then strikes at cost + 1 in the closing orders.
- **Guardian** — conservative: small orders only, mid-headroom bids, guarded capacity reserve.

## Run it

Serve the app locally (Node 22, standard library only) and open it in desktop Chrome:

```sh
node serve.ts
# BotArena is on http://localhost:8080
```

Then open <http://localhost:8080>. Deep links work too, for example
`http://localhost:8080/?shot=replay&seed=42&step=9` opens the replay screen at order 10.

To produce the hand-in bundle (copies `game/` and `screenshots/` to the output folder and
writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Without `MAKEFUN_OUTPUT_DIR`, `node main.ts` writes to `/output`.

## Writing a bot

A bot is a plain JavaScript object with a `bid(view)` function. It receives the visible state
and returns an integer bid, or `null` to pass. Add it to `game/src/bots.js` and to the
`BUILTIN_BOTS` list and it joins the pickers and the league.

```js
export const myBot = {
  id: 'my-bot', name: 'MyBot', tagline: 'What it does', color: '#ffffff',
  bid(view) {
    // view.order      { index, size, ceiling }
    // view.cost       size * 3; a valid bid must beat this
    // view.myCapacity your remaining capacity (starts at 24)
    // view.myScore, view.ordersRemaining, view.playing (1|2), view.seat ('A'|'B')
    // view.seed       duel seed, for seeded pseudo-random play
    // view.history    revealed past orders [{ index, winnerSeat }]
    if (view.myCapacity < view.order.size) return null;
    if (view.order.ceiling <= view.cost) return null;
    return view.cost + 1;
  },
};
```

The opponent's sealed bid and remaining capacity are never in the view. Bots must be
deterministic for replays to match: derive any randomness from `view.seed` like Zufall-fix does.

## Layout

- `game/index.html` — the five screens and styling.
- `game/src/engine.js` — order generation, bid validation, settlement, duel-log hash.
- `game/src/bots.js` — bot interface examples and the built-in bots.
- `game/src/duel-log.js` — duel-log JSON export / import with hash verification.
- `game/src/app.js` — screen logic for Arena, Replay, Leaderboard, Compare, Developer.
- `main.ts` / `serve.ts` — hand-in bundle writer and local static server.
- `screenshots/` — real captures of the running app (see `shots.json` for the queries used).
- `vendor/makefun-game.ts` — the make.fun kit library used to build the dossier.

## License

MIT — see [LICENSE](LICENSE).
