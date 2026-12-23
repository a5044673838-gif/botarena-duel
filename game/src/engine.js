// BotArena duel engine: order generation, sealed-bid validation, settlement, log hashing.
// Pure and deterministic: the same seed and the same two bots always produce the same duel log.

export const ORDERS_PER_PLAYING = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_ORDER_SIZE = 1;
export const MAX_ORDER_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;

// Small string hash (cyrb53) so any seed text maps to a stable 32-bit stream seed.
export function hashSeedText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}

// Deterministic PRNG stream (mulberry32) seeded from arbitrary seed text.
export function makeRandomStream(seedText) {
  let state = hashSeedText(seedText) % 4294967296;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One duel uses exactly 30 orders: size 1-5 capacity units, price ceiling 8-28 points.
export function generateOrders(seed) {
  const next = makeRandomStream(`botarena-orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_PLAYING; i++) {
    const size = MIN_ORDER_SIZE + Math.floor(next() * (MAX_ORDER_SIZE - MIN_ORDER_SIZE + 1));
    const ceiling = MIN_CEILING + Math.floor(next() * (MAX_CEILING - MIN_CEILING + 1));
    orders.push({ index: i + 1, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

// A bid is valid only when it is an integer above cost, at or below the ceiling,
// and the bidder still holds enough capacity for the order.
export function judgeBid(rawBid, order, capacityLeft) {
  if (rawBid === null || rawBid === undefined || rawBid === 'pass') {
    return { bid: null, valid: false, status: capacityLeft < order.size ? 'no-capacity' : 'pass' };
  }
  if (!Number.isInteger(rawBid)) return { bid: rawBid, valid: false, status: 'invalid-not-integer' };
  if (capacityLeft < order.size) return { bid: rawBid, valid: false, status: 'no-capacity' };
  if (rawBid <= order.cost) return { bid: rawBid, valid: false, status: 'invalid-at-or-below-cost' };
  if (rawBid > order.ceiling) return { bid: rawBid, valid: false, status: 'invalid-above-ceiling' };
  return { bid: rawBid, valid: true, status: 'valid' };
}

function visibleStateFor({ seed, playing, seat, order, capacityLeft, score, history }) {
  // What a bot may see: the order, its own remaining capacity and score, and revealed history.
  // The opponent's sealed bid and remaining capacity stay hidden.
  return {
    seed,
    playing,
    seat,
    order: { index: order.index, size: order.size, ceiling: order.ceiling },
    cost: order.cost,
    ordersRemaining: ORDERS_PER_PLAYING - order.index + 1,
    myCapacity: capacityLeft,
    myScore: score,
    history: history.map((h) => ({ ...h })),
  };
}

// One playing: both bots bid sealed on each order; lowest valid bid wins,
// equal valid bids go to Seat A (fixed seat priority, shown in the app).
export function runPlaying(orders, seatABot, seatBBot, seed, playing) {
  const seats = [
    { seat: 'A', bot: seatABot, capacity: START_CAPACITY, score: 0, wins: 0 },
    { seat: 'B', bot: seatBBot, capacity: START_CAPACITY, score: 0, wins: 0 },
  ];
  const rows = [];
  for (const order of orders) {
    const judged = seats.map((s) => {
      const view = visibleStateFor({
        seed, playing, seat: s.seat, order,
        capacityLeft: s.capacity, score: s.score,
        history: rows.map((r) => ({ index: r.index, winnerSeat: r.winnerSeat })),
      });
      let raw = null;
      try { raw = s.bot.bid(view); } catch { raw = null; }
      return { ...judgeBid(raw, order, s.capacity), capacityBefore: s.capacity, scoreBefore: s.score };
    });

    let winnerSeat = null;
    let reason = 'no-valid-bid';
    const [a, b] = judged;
    if (a.valid && b.valid) {
      if (a.bid < b.bid) { winnerSeat = 'A'; reason = 'lower-bid'; }
      else if (b.bid < a.bid) { winnerSeat = 'B'; reason = 'lower-bid'; }
      else { winnerSeat = 'A'; reason = 'tie-seat-a-priority'; }
    } else if (a.valid || b.valid) {
      winnerSeat = a.valid ? 'A' : 'B';
      reason = 'only-valid-bid';
    }

    let profit = 0;
    if (winnerSeat) {
      const winner = seats[winnerSeat === 'A' ? 0 : 1];
      profit = judged[winnerSeat === 'A' ? 0 : 1].bid - order.cost;
      winner.capacity -= order.size;
      winner.score += profit;
      winner.wins += 1;
    }
    for (let i = 0; i < 2; i++) {
      if (judged[i].valid) judged[i].status = seats[i].seat === winnerSeat ? 'won' : 'lost-higher-bid';
      judged[i].capacityAfter = seats[i].capacity;
      judged[i].scoreAfter = seats[i].score;
    }
    rows.push({
      index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
      seatA: { botId: seatABot.id, ...judged[0] },
      seatB: { botId: seatBBot.id, ...judged[1] },
      winnerSeat, reason, profit,
    });
  }
  return {
    playing,
    seatABotId: seatABot.id,
    seatBBotId: seatBBot.id,
    rows,
    seatAScore: seats[0].score,
    seatBScore: seats[1].score,
    seatACapacityLeft: seats[0].capacity,
    seatBCapacityLeft: seats[1].capacity,
    seatAWins: seats[0].wins,
    seatBWins: seats[1].wins,
  };
}

// A duel plays the same 30-order sequence twice with seats swapped; capacity
// resets to 24 for each playing. Higher combined score wins, equal is a draw.
export function runDuel(botOne, botTwo, seed) {
  const orders = generateOrders(seed);
  const first = runPlaying(orders, botOne, botTwo, seed, 1);
  const second = runPlaying(orders, botTwo, botOne, seed, 2);
  const totals = {
    [botOne.id]: first.seatAScore + second.seatBScore,
    [botTwo.id]: first.seatBScore + second.seatAScore,
  };
  const winnerId = totals[botOne.id] === totals[botTwo.id]
    ? null
    : (totals[botOne.id] > totals[botTwo.id] ? botOne.id : botTwo.id);
  const log = {
    format: 'botarena-duel-log/1',
    seed: String(seed),
    botOneId: botOne.id,
    botTwoId: botTwo.id,
    orders,
    playings: [first, second],
    totals,
    winnerId,
    result: winnerId === null ? 'draw' : 'win',
  };
  log.hash = duelLogHash(log);
  return log;
}

// Short stable hash of the canonical log (without the hash field itself).
export function duelLogHash(log) {
  const { hash, ...rest } = log;
  const text = JSON.stringify(rest);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let h2 = 0x01000193;
  for (let i = text.length - 1; i >= 0; i--) {
    h2 ^= text.charCodeAt(i) + i % 251;
    h2 = Math.imul(h2, 0x811c9dc5);
  }
  return ((h >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 10);
}

export const REASON_TEXT = {
  'lower-bid': 'Lowest valid bid wins',
  'tie-seat-a-priority': 'Equal bids — Seat A priority',
  'only-valid-bid': 'Only valid bid wins',
  'no-valid-bid': 'No valid bid — order unassigned',
};

export const STATUS_TEXT = {
  won: 'won',
  'lost-higher-bid': 'valid, but higher',
  pass: 'pass',
  'no-capacity': 'not enough capacity',
  'invalid-at-or-below-cost': 'invalid: at or below cost',
  'invalid-above-ceiling': 'invalid: above ceiling',
  'invalid-not-integer': 'invalid: not an integer',
  valid: 'valid',
};
