// BotArena app shell: five screens (Arena, Replay, Leaderboard, Version
// comparison, Developer) over the deterministic duel engine in engine.js.

import { runDuel, REASON_TEXT, STATUS_TEXT, START_CAPACITY } from './engine.js';
import { BUILTIN_BOTS, VERSION_VARIANTS, botById } from './bots.js';
import { exportDuelLog, downloadDuelLog, parseImportedDuelLog } from './duel-log.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  screen: 'arena',
  arena: { log: null, step: 0, playing: false, timer: null },
  replay: { log: null, step: 0 },
  compare: null,
};

// ---------- shared rendering helpers ----------

function botOptions(selectedId, bots = BUILTIN_BOTS) {
  return bots.map((b) => `<option value="${b.id}"${b.id === selectedId ? ' selected' : ''}>${esc(b.name)} — ${esc(b.tagline)}</option>`).join('');
}

function capacityBar(left) {
  const pct = Math.round((left / START_CAPACITY) * 100);
  return `<div class="meter"><div class="meter-fill" style="width:${pct}%"></div></div>`;
}

function bidBar(row, side) {
  // Bar scaled to the price ceiling, with the cost line marked.
  const bid = side.bid;
  const width = bid === null ? 0 : Math.min(100, Math.round((bid / row.ceiling) * 100));
  const costPct = Math.round((row.cost / row.ceiling) * 100);
  return `<div class="bidbar"><div class="bidbar-fill" style="width:${width}%"></div><div class="bidbar-cost" style="left:${costPct}%"></div></div>`;
}

function seatPanel(row, sideKey, seatLabel) {
  const side = row[sideKey];
  const bot = botById(side.botId);
  const won = row.winnerSeat === seatLabel;
  return `<section class="seat ${won ? 'seat-won' : ''}" style="--bot:${bot.color}">
    <div class="seat-head"><span class="seat-tag">Seat ${seatLabel}${seatLabel === 'A' ? ' · tie priority' : ''}</span>
    <h3>${esc(bot.name)}</h3><span class="seat-tagline">${esc(bot.tagline)}</span></div>
    <div class="bid-big">${side.bid === null ? 'PASS' : side.bid}<small>${side.bid === null ? '' : ' pts bid'}</small></div>
    ${bidBar(row, side)}
    <div class="seat-status">${esc(STATUS_TEXT[side.status] ?? side.status)}${won ? ` · +${row.profit} profit` : ''}</div>
    <div class="seat-nums"><span>Capacity <b>${side.capacityAfter}</b> / ${START_CAPACITY}</span><span>Score <b>${side.scoreAfter}</b></span></div>
    ${capacityBar(side.capacityAfter)}
  </section>`;
}

function orderCard(row, playingNo) {
  return `<section class="order-card">
    <div class="order-kicker">Playing ${playingNo} of 2 · Order ${row.index} / 30</div>
    <div class="order-nums">
      <div><b>${row.size}</b><span>capacity units</span></div>
      <div><b>${row.ceiling}</b><span>price ceiling</span></div>
      <div><b>${row.cost}</b><span>cost (3 / unit)</span></div>
    </div>
    <div class="reason-badge">${esc(REASON_TEXT[row.reason])}${row.winnerSeat ? ` — Seat ${row.winnerSeat} takes it` : ''}</div>
  </section>`;
}

function duelStage(log, step) {
  const playingNo = step < 30 ? 1 : 2;
  const row = log.playings[playingNo - 1].rows[step % 30];
  const one = botById(log.botOneId);
  const two = botById(log.botTwoId);
  const dots = log.playings.map((p, pi) => `<div class="dot-row"><span>P${pi + 1}</span>${p.rows.map((r, ri) => {
    const global = pi * 30 + ri;
    const cls = r.winnerSeat === 'A' ? 'dot-a' : r.winnerSeat === 'B' ? 'dot-b' : 'dot-none';
    return `<i class="dot ${cls}${global === step ? ' dot-now' : ''}${global > step ? ' dot-future' : ''}"></i>`;
  }).join('')}</div>`).join('');
  return `
    <div class="seedline"><span>SEED <b class="seed-big">${esc(log.seed)}</b></span>
    <span>LOG HASH <b class="seed-big">${esc(log.hash)}</b></span>
    <span class="seedline-sub">${esc(one.name)} vs ${esc(two.name)} · same 30 orders twice, seats swapped · equal bids → Seat A</span></div>
    <div class="stage">
      ${seatPanel(row, 'seatA', 'A')}
      ${orderCard(row, playingNo)}
      ${seatPanel(row, 'seatB', 'B')}
    </div>
    <div class="dots">${dots}</div>
    <div class="totals-line">Combined score — <b style="color:${one.color}">${esc(one.name)} ${log.totals[log.botOneId]}</b>
      vs <b style="color:${two.color}">${esc(two.name)} ${log.totals[log.botTwoId]}</b>
      · ${log.winnerId ? `winner: <b>${esc(botById(log.winnerId).name)}</b>` : '<b>draw</b>'}
      <span class="muted">(final totals; step ${step + 1} / 60)</span></div>`;
}

function explainRow(row) {
  const a = botById(row.seatA.botId).name;
  const b = botById(row.seatB.botId).name;
  const fmt = (name, side) => `${name} ${side.bid === null ? 'passed' : `bid ${side.bid}`} (${STATUS_TEXT[side.status] ?? side.status})`;
  let verdict;
  if (row.reason === 'lower-bid') verdict = `Seat ${row.winnerSeat} wins with the lowest valid bid and earns ${row.profit} (bid − cost ${row.cost}).`;
  else if (row.reason === 'tie-seat-a-priority') verdict = `Both valid bids are equal, so fixed Seat A priority decides; Seat A earns ${row.profit}.`;
  else if (row.reason === 'only-valid-bid') verdict = `Only Seat ${row.winnerSeat} made a valid bid, so it takes the order and earns ${row.profit}.`;
  else verdict = 'Neither bid was valid, so the order goes to nobody and no capacity is spent.';
  return `${fmt(a, row.seatA)}; ${fmt(b, row.seatB)}. ${verdict}`;
}

// ---------- Arena screen ----------

function runArena() {
  const botA = botById($('arena-bot-a').value);
  const botB = botById($('arena-bot-b').value);
  const seed = $('arena-seed').value.trim() || '42';
  state.arena.log = runDuel(botA, botB, seed);
  state.arena.step = 0;
  stopArenaPlayback();
  renderArena();
}

function renderArena() {
  const { log, step } = state.arena;
  if (!log) return;
  $('arena-stage').innerHTML = duelStage(log, step);
  $('arena-play').textContent = state.arena.playing ? 'Pause' : 'Play';
}

function stopArenaPlayback() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}

function toggleArenaPlayback() {
  if (state.arena.playing) { stopArenaPlayback(); renderArena(); return; }
  if (state.arena.step >= 59) state.arena.step = 0;
  state.arena.playing = true;
  state.arena.timer = setInterval(() => {
    if (state.arena.step >= 59) { stopArenaPlayback(); renderArena(); return; }
    state.arena.step += 1;
    renderArena();
  }, 650);
  renderArena();
}

// ---------- Replay screen ----------

function openReplay(log, step = 0) {
  state.replay.log = log;
  state.replay.step = Math.min(59, Math.max(0, step));
  renderReplay();
}

function renderReplay() {
  const { log, step } = state.replay;
  if (!log) { $('replay-stage').innerHTML = '<p class="muted">Open a duel by seed, or import a duel log on the Developer screen.</p>'; return; }
  const playingNo = step < 30 ? 1 : 2;
  const row = log.playings[playingNo - 1].rows[step % 30];
  $('replay-stage').innerHTML = `${duelStage(log, step)}
    <p class="explain"><b>Why:</b> ${esc(explainRow(row))}</p>`;
}

// ---------- Leaderboard screen ----------

const LEAGUE_SEEDS = ['11', '42', '97', '1234', '2026'];

function computeLeaderboard() {
  const table = new Map(BUILTIN_BOTS.map((b) => [b.id, {
    bot: b, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, duels: 0,
  }]));
  for (let i = 0; i < BUILTIN_BOTS.length; i++) {
    for (let j = i + 1; j < BUILTIN_BOTS.length; j++) {
      for (const seed of LEAGUE_SEEDS) {
        // Each duel already plays the same orders in both seat orders.
        const log = runDuel(BUILTIN_BOTS[i], BUILTIN_BOTS[j], seed);
        const x = table.get(BUILTIN_BOTS[i].id);
        const y = table.get(BUILTIN_BOTS[j].id);
        x.duels++; y.duels++;
        x.scoreSum += log.totals[x.bot.id];
        y.scoreSum += log.totals[y.bot.id];
        if (log.winnerId === null) { x.draws++; y.draws++; x.points++; y.points++; }
        else if (log.winnerId === x.bot.id) { x.wins++; y.losses++; x.points += 3; }
        else { y.wins++; x.losses++; y.points += 3; }
      }
    }
  }
  return [...table.values()].sort((p, q) => q.points - p.points || (q.scoreSum / q.duels) - (p.scoreSum / p.duels));
}

function renderLeaderboard() {
  const rows = computeLeaderboard();
  $('leaderboard-body').innerHTML = rows.map((r, i) => `<tr>
    <td class="rank">${i + 1}</td>
    <td><b style="color:${r.bot.color}">${esc(r.bot.name)}</b><span class="muted"> ${esc(r.bot.tagline)}</span></td>
    <td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
    <td class="points">${r.points}</td>
    <td>${(r.scoreSum / r.duels).toFixed(1)}</td></tr>`).join('');
}

// ---------- Version comparison screen ----------

const COMPARE_OPPONENTS = ['sprint', 'marge', 'guardian'];
const COMPARE_SEEDS = ['42', '97', '1234', '2026'];

function changedOrders(logX, logY, versionXId, versionYId) {
  // Orders whose outcome for the version bot changed between the two runs.
  const changed = [];
  for (let p = 0; p < 2; p++) {
    for (let i = 0; i < 30; i++) {
      const rx = logX.playings[p].rows[i];
      const ry = logY.playings[p].rows[i];
      const outcome = (row, versionId) => {
        if (!row.winnerSeat) return 'nobody';
        const winnerId = row.winnerSeat === 'A' ? row.seatA.botId : row.seatB.botId;
        return winnerId === versionId ? 'version' : 'opponent';
      };
      const ox = outcome(rx, versionXId);
      const oy = outcome(ry, versionYId);
      const bidX = rx.seatA.botId === versionXId ? rx.seatA.bid : rx.seatB.bid;
      const bidY = ry.seatA.botId === versionYId ? ry.seatA.bid : ry.seatB.bid;
      if (ox !== oy || bidX !== bidY) {
        changed.push({ playing: p + 1, index: rx.index, size: rx.size, ceiling: rx.ceiling, bidX, bidY, ox, oy });
      }
    }
  }
  return changed;
}

function runCompare() {
  const versionX = botById($('compare-x').value);
  const versionY = botById($('compare-y').value);
  const perOpponent = [];
  let totalX = 0; let totalY = 0; let winsX = 0; let winsY = 0;
  const allChanged = [];
  for (const opponentId of COMPARE_OPPONENTS) {
    const opponent = botById(opponentId);
    let scoreX = 0; let scoreY = 0;
    for (const seed of COMPARE_SEEDS) {
      const logX = runDuel(versionX, opponent, seed);
      const logY = runDuel(versionY, opponent, seed);
      scoreX += logX.totals[versionX.id];
      scoreY += logY.totals[versionY.id];
      if (logX.winnerId === versionX.id) winsX++;
      if (logY.winnerId === versionY.id) winsY++;
      for (const c of changedOrders(logX, logY, versionX.id, versionY.id)) {
        allChanged.push({ opponent: opponent.name, seed, ...c });
      }
    }
    totalX += scoreX; totalY += scoreY;
    perOpponent.push({ opponent, scoreX, scoreY });
  }
  state.compare = { versionX, versionY, perOpponent, totalX, totalY, winsX, winsY, allChanged };
  renderCompare();
}

function renderCompare() {
  const c = state.compare;
  if (!c) return;
  const delta = c.totalY - c.totalX;
  const verdict = delta === 0 ? 'Dead even on total score.'
    : `${delta > 0 ? c.versionY.name : c.versionX.name} scores ${Math.abs(delta)} more points across the same opponents and seeds.`;
  $('compare-summary').innerHTML = `
    <div class="compare-cards">
      <section class="compare-card" style="--bot:${c.versionX.color}"><span>Version X</span><h3>${esc(c.versionX.name)}</h3>
        <div class="compare-total">${c.totalX}</div><span>total score · ${c.winsX} duel wins</span></section>
      <section class="compare-card" style="--bot:${c.versionY.color}"><span>Version Y</span><h3>${esc(c.versionY.name)}</h3>
        <div class="compare-total">${c.totalY}</div><span>total score · ${c.winsY} duel wins</span></section>
    </div>
    <p class="explain"><b>${esc(verdict)}</b> Same three opponents (${COMPARE_OPPONENTS.map((id) => botById(id).name).join(', ')}),
    same seeds (${COMPARE_SEEDS.join(', ')}), each duel in both seat orders.
    ${c.allChanged.length} orders changed bid or outcome between the versions.</p>
    <table class="league"><thead><tr><th>Opponent</th><th>${esc(c.versionX.name)}</th><th>${esc(c.versionY.name)}</th><th>Difference (Y − X)</th></tr></thead>
    <tbody>${c.perOpponent.map((r) => `<tr><td><b style="color:${r.opponent.color}">${esc(r.opponent.name)}</b></td>
      <td>${r.scoreX}</td><td>${r.scoreY}</td><td class="${r.scoreY - r.scoreX >= 0 ? 'pos' : 'neg'}">${r.scoreY - r.scoreX >= 0 ? '+' : ''}${r.scoreY - r.scoreX}</td></tr>`).join('')}</tbody></table>
    <h4>Orders whose result changed (first ${Math.min(14, c.allChanged.length)} of ${c.allChanged.length})</h4>
    <div class="changed-list">${c.allChanged.slice(0, 14).map((o) => `<div class="changed-row">
      <span>vs ${esc(o.opponent)} · seed ${esc(o.seed)} · P${o.playing} #${o.index} (size ${o.size}, ceiling ${o.ceiling})</span>
      <span>X bid ${o.bidX ?? 'pass'} → ${o.ox}</span><span>Y bid ${o.bidY ?? 'pass'} → ${o.oy}</span></div>`).join('')}</div>`;
}

// ---------- Developer screen ----------

function refreshExportBox() {
  const log = state.replay.log ?? state.arena.log;
  if (log) $('dev-export').value = exportDuelLog(log);
}

function importFromBox() {
  const result = parseImportedDuelLog($('dev-import').value);
  if (result.error) { $('dev-message').textContent = result.error; return; }
  $('dev-message').textContent = `Imported seed ${result.log.seed}, hash ${result.log.hash} verified. Opening in Replay.`;
  openReplay(result.log, 0);
  showScreen('replay');
}

// ---------- screen switching and boot ----------

function showScreen(name) {
  state.screen = name;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('tab-on', t.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('screen-on', s.id === `screen-${name}`));
  if (name === 'leaderboard') renderLeaderboard();
  if (name === 'developer') refreshExportBox();
}

function boot() {
  const params = new URLSearchParams(location.search);
  $('arena-bot-a').innerHTML = botOptions(params.get('a') ?? 'marge');
  $('arena-bot-b').innerHTML = botOptions(params.get('b') ?? 'taktik');
  $('replay-bot-a').innerHTML = botOptions(params.get('a') ?? 'marge');
  $('replay-bot-b').innerHTML = botOptions(params.get('b') ?? 'taktik');
  $('compare-x').innerHTML = botOptions('taktik', VERSION_VARIANTS);
  $('compare-y').innerHTML = botOptions('taktik-v2', VERSION_VARIANTS);
  const seed = params.get('seed') ?? '42';
  $('arena-seed').value = seed;
  $('replay-seed').value = seed;

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showScreen(t.dataset.screen)));
  $('arena-run').addEventListener('click', runArena);
  $('arena-play').addEventListener('click', toggleArenaPlayback);
  $('arena-next').addEventListener('click', () => { stopArenaPlayback(); state.arena.step = Math.min(59, state.arena.step + 1); renderArena(); });
  $('arena-prev').addEventListener('click', () => { stopArenaPlayback(); state.arena.step = Math.max(0, state.arena.step - 1); renderArena(); });
  $('arena-restart').addEventListener('click', () => { stopArenaPlayback(); state.arena.step = 0; renderArena(); });
  $('replay-open').addEventListener('click', () => {
    openReplay(runDuel(botById($('replay-bot-a').value), botById($('replay-bot-b').value), $('replay-seed').value.trim() || '42'), 0);
  });
  $('replay-next').addEventListener('click', () => { state.replay.step = Math.min(59, state.replay.step + 1); renderReplay(); });
  $('replay-prev').addEventListener('click', () => { state.replay.step = Math.max(0, state.replay.step - 1); renderReplay(); });
  $('compare-run').addEventListener('click', runCompare);
  $('dev-download').addEventListener('click', () => { const log = state.replay.log ?? state.arena.log; if (log) downloadDuelLog(log); });
  $('dev-import-btn').addEventListener('click', importFromBox);
  $('dev-file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (file) { $('dev-import').value = await file.text(); importFromBox(); }
  });

  runArena();
  const shotStep = Number(params.get('step') ?? 9);
  state.arena.step = Math.min(59, Math.max(0, Number.isFinite(shotStep) ? shotStep : 9));
  renderArena();
  openReplay(state.arena.log, Math.min(59, Math.max(0, Number(params.get('step') ?? 9))));
  runCompare();
  renderLeaderboard();

  const shot = params.get('shot');
  const target = { arena: 'arena', replay: 'replay', leaderboard: 'leaderboard', compare: 'compare', developer: 'developer' }[shot];
  showScreen(target ?? 'arena');
}

boot();
