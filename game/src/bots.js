// Built-in deterministic bots. A bot is a plain object with a bid(view) function:
// it receives the visible state and returns an integer bid, or null to pass.
// See the Developer screen for the full interface contract.

import { hashSeedText } from './engine.js';

function headroom(view) {
  return view.order.ceiling - view.cost;
}
function canTake(view) {
  return view.myCapacity >= view.order.size && headroom(view) >= 1;
}
function clampBid(view, wanted) {
  return Math.min(view.order.ceiling, Math.max(view.cost + 1, Math.round(wanted)));
}

// Sprint: grab volume at the lowest profitable price, cost + 1. It favours
// small orders (one point of profit per capacity unit is the same either way,
// but small orders keep it in more auctions) and only takes bulky orders late.
export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  tagline: 'Low price, grab volume',
  color: '#ffb02e',
  bid(view) {
    if (!canTake(view)) return null;
    if (view.order.size >= 4 && view.ordersRemaining > 8) return null;
    return view.cost + 1;
  },
};

// Marge: profit first. Bids high in the headroom and passes thin orders entirely.
export const margeBot = {
  id: 'marge',
  name: 'Marge',
  tagline: 'Margin before volume',
  color: '#4ade80',
  bid(view) {
    if (!canTake(view) || headroom(view) < 4) return null;
    return clampBid(view, view.cost + Math.ceil(headroom(view) * 0.62));
  },
};

// Taktik factory so version comparison can run two parameter sets of one idea.
// It reads its own remaining capacity against the orders still to come: when
// capacity is plentiful it bids low to win, when scarce it prices capacity up.
export function makeTaktikBot({ id, name, tagline, color, aggression, reservePerOrder }) {
  return {
    id, name, tagline, color,
    bid(view) {
      if (!canTake(view)) return null;
      const ordersAfter = view.ordersRemaining - 1;
      const capacityPerOrder = view.myCapacity / Math.max(1, view.ordersRemaining);
      const lateGame = view.ordersRemaining <= 6;
      // Profit density gate: capacity is the scarce resource (24 units against
      // roughly 90 units of orders), so thin headroom per unit is not worth it
      // while better orders may still come.
      const density = headroom(view) / view.order.size;
      if (!lateGame && density < 1.1) return null;
      if (view.ordersRemaining > 12 && density < 1.7 && view.order.size >= 4) return null;
      // Keep a reserve while many orders remain, spend it down near the end.
      if (!lateGame && view.myCapacity - view.order.size < reservePerOrder * Math.min(ordersAfter, 10)
          && headroom(view) < 7) return null;
      const scarcity = Math.max(0, 1.6 - capacityPerOrder); // 0 plentiful .. ~1.6 scarce
      const share = Math.min(0.85, Math.max(0.08, aggression + scarcity * 0.32 - (lateGame ? 0.18 : 0)));
      return clampBid(view, view.cost + Math.max(1, Math.round(headroom(view) * share)));
    },
  };
}

export const taktikBot = makeTaktikBot({
  id: 'taktik', name: 'Taktik', tagline: 'Adapts to capacity left',
  color: '#38bdf8', aggression: 0.22, reservePerOrder: 0.55,
});

// Taktik v2: same brain, hungrier early and looser with its reserve.
export const taktikV2Bot = makeTaktikBot({
  id: 'taktik-v2', name: 'Taktik v2', tagline: 'Taktik, hungrier tuning',
  color: '#818cf8', aggression: 0.1, reservePerOrder: 0.3,
});

// Zufall-fix: seeded pseudo-random bids. The stream is derived from the duel
// seed, playing and order index, so replays reproduce every "random" bid.
export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  tagline: 'Seeded pseudo-random',
  color: '#f472b6',
  bid(view) {
    if (!canTake(view)) return null;
    const roll = (hashSeedText(`zufall:${view.seed}:${view.playing}:${view.order.index}`) % 10000) / 10000;
    if (roll < 0.14) return null;
    const span = Math.max(1, headroom(view));
    return clampBid(view, view.cost + 1 + Math.floor(roll * span));
  },
};

// Sniper: waits. Passes the early game unless the margin is fat, then strikes
// through the closing orders at a low-but-profitable price while capacity lasts.
export const sniperBot = {
  id: 'sniper',
  name: 'Sniper',
  tagline: 'Waits, then strikes late',
  color: '#e879f9',
  bid(view) {
    if (!canTake(view)) return null;
    if (view.ordersRemaining > 13) {
      return headroom(view) >= 10 ? clampBid(view, view.cost + 3) : null;
    }
    return clampBid(view, view.cost + Math.max(1, Math.round(headroom(view) * 0.28)));
  },
};

// Guardian: conservative keeper. Small orders only, mid-headroom bids, and it
// guards a capacity reserve until the final five orders.
export const guardianBot = {
  id: 'guardian',
  name: 'Guardian',
  tagline: 'Small orders, guarded reserve',
  color: '#2dd4bf',
  bid(view) {
    if (!canTake(view) || view.order.size > 3) return null;
    if (view.ordersRemaining > 5 && view.myCapacity - view.order.size < 6) return null;
    if (headroom(view) < 3) return null;
    return clampBid(view, view.cost + Math.ceil(headroom(view) * 0.42));
  },
};

// The six league bots shown in pickers and on the leaderboard.
export const BUILTIN_BOTS = [sprintBot, margeBot, taktikBot, zufallFixBot, sniperBot, guardianBot];

// Extra parameter variants available on the version-comparison screen.
export const VERSION_VARIANTS = [taktikBot, taktikV2Bot, sprintBot, margeBot, guardianBot, sniperBot];

export function botById(id) {
  return [...BUILTIN_BOTS, taktikV2Bot].find((b) => b.id === id) ?? taktikBot;
}
