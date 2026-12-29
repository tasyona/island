// Writes where each being lives at age 6000, for the legend of index.html. node where.js <folder> <R> ...   reads what island.js saved, writes where/R.json
// Each being is a list of run lengths over the 180 x 180 cells: so many without it, so many with it, and so on.
const fs = require('fs'), path = require('path'), v8 = require('v8'), { I } = require('../data/build.js'), [dir, ...rules] = process.argv.slice(2);
const LAYERS = ['plants', 'stonecrop', 'moss', 'heather', 'lichen', 'bush', 'trees', 'dune', 'agave', 'seagrass', 'thorn', 'thyme', 'film', 'ponds', 'mussels', 'crickets', 'mantises', 'lizards', 'frogs', 'salamanders', 'snakes', 'bees', 'crabs', 'butterflies', 'worms', 'snails', 'tortoises', 'rabbits', 'foxes', 'rats', 'owls', 'beetles', 'cats', 'goats', 'thrushes', 'dormice', 'squirrels', 'bats', 'programs', 'slime', 'flatworms', 'xenobots', 'wired', 'memory', 'paymasters', 'keepers', 'freed', 'refuge', 'nuts', 'planters', 'beacon', 'whales', 'kelp', 'fog'];
const runs = f => { const a = []; let on = false, n = 0; for (let i = 0; i < 32400; i++) { if (f(i) !== on) { a.push(n); n = 0; on = !on; } n++; } if (on) a.push(n); return a; };
fs.mkdirSync(path.join(__dirname, 'where'), { recursive: true });
for (const R of rules) {
  const { w } = v8.deserialize(Buffer.from(Uint8Array.from(fs.readFileSync(`${dir}/${R}.bin`)).buffer)), out = {};
  if (w.planters) w.planters = w.s.map((_, i) => w.planters.includes(i) ? 1 : 0);   // rule 79: a list of places
  if (w.lastseen) { let top = 0; w.h.forEach((v, i) => { if (!w.s[i] && v > w.h[top]) top = i; }); w.beacon = w.s.map((_, i) => +(i === top)); }   // rule 81: on the highest ground
  if (w.whales) { const at = new Uint8Array(w.s.length); for (const o of w.whales) if (!o.dead && o.at === 0) { const [i] = globalThis.Island.offshore(w, o.turn); if (i >= 0) at[i] = 1; } w.whales = at; }   // rule 82: the whales near this island
  if (w.freed) w.freed = w.freed.map((v, i) => !w.s[i] && v > w.age - 500 ? 1 : 0);   // rule 76: only where animals were released in the last 500 ages
  for (const k of LAYERS) if (w[k]) out[k] = runs(i => w[k][i] > (w[k] instanceof Float32Array && !['crickets', 'mantises', 'lizards', 'frogs', 'salamanders', 'slime'].includes(k) ? 0.25 : 0));
  const { flow } = I.drain(w.h.slice(), w.s.slice()); out.rivers = runs(i => !w.s[i] && flow[i] > 45); out.land = runs(i => !w.s[i]);
  if (w.stone >= 0 && +R >= 49) out.stone = runs(i => Math.hypot(i % 180 - w.stone % 180, Math.floor(i / 180) - Math.floor(w.stone / 180)) <= 8 && !w.s[i]);
  fs.writeFileSync(path.join(__dirname, 'where', R + '.json'), JSON.stringify(out)); console.log(R, fs.statSync(path.join(__dirname, 'where', R + '.json')).size);
}
