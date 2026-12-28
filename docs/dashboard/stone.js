// Grows pattern 0 under all 49 rules and saves it before, at and after the stone of age 3000, for draw.js. node stone.js <folder>
const { world, step } = require('../data/build.js'), fs = require('fs'), v8 = require('v8'), dir = process.argv[2], w = world(49, 0);
while (w.age < 6000) { step(w, 49); if ([2999, 3000, 3200, 6000].includes(w.age)) fs.writeFileSync(`${dir}/${w.age === 6000 ? 49 : 'stone-' + w.age}.bin`, v8.serialize({ w })); }
console.log(49, w.age, w.s.reduce((n, v) => n + !v, 0), w.stone);
