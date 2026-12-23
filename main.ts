// BotArena entry point (Node 22, standard library only).
// The deliverable is the static browser app in game/ plus screenshots/; this
// program copies both to /output (MAKEFUN_OUTPUT_DIR overrides the folder for
// local runs) and writes dossier.json with the vendored make.fun library so a
// judge can read the app's files and screenshots without running a server.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps from the competition kit: text budget for the dossier, at most four
// screenshots of 256 KiB, and generous bounds on the game/ tree.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(repoRoot, name);
  if (!existsSync(from)) throw new Error(`missing ${name}/ beside main.ts`);
  cpSync(from, join(outputDir, name), { recursive: true });
}

// When buildDossier refuses, list every obvious cap breach at once instead of
// stopping at the first, so one local run shows the whole fix list.
function describeRefusals(): string[] {
  const notes: string[] = [];
  const shotsDir = join(outputDir, 'screenshots');
  if (existsSync(shotsDir)) {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length > (caps.screenshots?.max ?? 4)) {
      notes.push(`screenshots/ holds ${shots.length} files (max ${caps.screenshots?.max}): ${shots.join(', ')}`);
    }
    for (const name of shots) {
      const bytes = statSync(join(shotsDir, name)).size;
      if (bytes > (caps.screenshots?.max_bytes ?? 262144)) {
        notes.push(`screenshots/${name} is ${bytes} bytes (max ${caps.screenshots?.max_bytes})`);
      }
      if (!/\.(png|jpe?g)$/i.test(name)) notes.push(`screenshots/${name} is not a PNG or JPEG name`);
    }
    if (shots.length === 0) notes.push('screenshots/ holds no image (first by name is the cover)');
  } else {
    notes.push('screenshots/ is missing');
  }
  const gameDir = join(outputDir, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) notes.push('game/index.html is missing');
  let files = 0;
  let bytes = 0;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else { files += 1; bytes += statSync(join(dir, entry.name)).size; }
    }
  };
  if (existsSync(gameDir)) walk(gameDir);
  if (files > caps.game_max_files) notes.push(`game/ holds ${files} files (max ${caps.game_max_files})`);
  if (bytes > caps.game_max_bytes) notes.push(`game/ files total ${bytes} bytes (max ${caps.game_max_bytes})`);
  return notes;
}

mkdirSync(outputDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, caps));
  console.log(`BotArena dossier written to ${join(outputDir, 'dossier.json')}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  const notes = describeRefusals();
  console.error('main.ts: no dossier.json written; the entry breaks these caps:');
  for (const note of notes) console.error(`  - ${note}`);
  console.error(`  (buildDossier stopped at: ${err.message})`);
  process.exitCode = 1;
}
