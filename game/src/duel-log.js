// Duel-log export and import: a finished duel as portable JSON that the
// Replay screen can open again, order by order, with its hash verified.

import { duelLogHash, ORDERS_PER_PLAYING } from './engine.js';

export function exportDuelLog(log) {
  return JSON.stringify(log, null, 2);
}

export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLog(log)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `botarena-duel-seed-${log.seed}-${log.hash}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

// Parse and validate an imported log. Returns { log } or { error } with a
// human-readable reason; the stored hash must match the recomputed one.
export function parseImportedDuelLog(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: 'That is not valid JSON.' };
  }
  if (!data || data.format !== 'botarena-duel-log/1') {
    return { error: 'Missing format "botarena-duel-log/1" — not a BotArena duel log.' };
  }
  if (!Array.isArray(data.orders) || data.orders.length !== ORDERS_PER_PLAYING) {
    return { error: `A duel log holds exactly ${ORDERS_PER_PLAYING} orders.` };
  }
  if (!Array.isArray(data.playings) || data.playings.length !== 2
      || data.playings.some((p) => !Array.isArray(p.rows) || p.rows.length !== ORDERS_PER_PLAYING)) {
    return { error: 'A duel log holds two playings of 30 orders each (seats swapped).' };
  }
  if (typeof data.seed !== 'string' || typeof data.hash !== 'string') {
    return { error: 'The log is missing its seed or hash.' };
  }
  const recomputed = duelLogHash(data);
  if (recomputed !== data.hash) {
    return { error: `Hash mismatch: log says ${data.hash}, contents hash to ${recomputed}. The log was altered.` };
  }
  return { log: data };
}
