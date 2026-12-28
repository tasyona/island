// Grows the island on its own rock (pattern 0) under rules 1..R to age 6000 and saves it for ../maps/render.js.
// node island.js <folder> <R> ...      The land left is printed, to check it against ../long-run/rule-R.csv
const { world, step, N } = require('../data/build.js'), fs = require('fs'), v8 = require('v8');
const [dir, ...rules] = process.argv.slice(2);
for (const R of rules.map(Number)) {
  const w = world(R, 0); let land = N * N;
  while (w.age < 6000 && land) { step(w, R); if (w.age % 200 === 0) land = w.s.reduce((n, v) => n + !v, 0); }
  fs.writeFileSync(`${dir}/${R}.bin`, v8.serialize({ w })); console.log([R, w.age, land].join());
}
