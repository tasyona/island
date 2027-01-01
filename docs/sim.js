// Marram Island: the world itself. Deterministic, no dependencies, runs in the page and in node.
(function (root) {
  const N = 180, STEPS = 140, SEED = 23122026;
  const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
  const DIST = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

  function hash(x, y, s) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, s) {
    const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
    const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
    const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, s) {
    let t = 0, a = 0.5;
    for (let o = 0; o < 5; o++) { t += a * noise(x, y, s + o); x *= 2; y *= 2; a *= 0.5; }
    return t;
  }

  // Day 0: a low, slightly rough dome in the sea.
  function birth() {
    const h = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / (N - 1)) * 2 - 1, v = (y / (N - 1)) * 2 - 1;
      const coast = (fbm(x / 38, y / 38, SEED) - 0.48) * 1.5;
      const d = 0.72 - Math.hypot(u * 0.95, v * 1.05) + coast * 0.75;
      const edge = Math.min(x, y, N - 1 - x, N - 1 - y) / 12;
      h[y * N + x] = Math.min(d, edge - 1 > 0 ? 9 : edge - 1) * 12 + (d > 0 ? fbm(x / 9, y / 9, SEED + 50) * 1.2 : 0);
    }
    return h;
  }

  // Where each drop goes next. Floods upward from the sea, so hollows fill and overflow.
  // Within one age many rules ask for the same drainage, so the last answer is kept until rain or waves change the ground.
  let made = false;   // made: the twin island, where every kind of life is a modified, hybrid or artificial one. Set by live() from w.made.
  let last = null, clouds = false, mist = null;   // clouds: rule 34 is at work, set by live()
  function drain(h, sea) {
    if (!last || last.h !== h || last.sea !== sea || last.clouds !== clouds || last.mist !== mist) last = { h, sea, clouds, mist, way: follow(h, sea) };
    return last.way;
  }
  // The eight neighbours of every cell, -1 off the map, and work space that is used again every age.
  const M = N * N, NEXT = new Int32Array(M * 8), heap = new Int32Array(M + 1), key = new Float32Array(M + 1), fill = new Float32Array(M), seen = new Uint8Array(M);
  for (let i = 0; i < M; i++) for (let k = 0; k < 8; k++) {
    const a = i % N + DX[k], b = (i / N | 0) + DY[k];
    NEXT[i * 8 + k] = a < 0 || b < 0 || a >= N || b >= N ? -1 : b * N + a;
  }
  function follow(h, sea) {
    const to = new Int32Array(M).fill(-1), len = new Float32Array(M), order = new Int32Array(M);
    let size = 0, count = 0; fill.set(h); seen.fill(0);
    const push = i => {   // heap: cells by height, lowest first; key: their heights
      const f = fill[i]; let k = ++size;
      while (k > 1 && key[k >> 1] > f) { heap[k] = heap[k >> 1]; key[k] = key[k >> 1]; k >>= 1; }
      heap[k] = i; key[k] = f;
    };
    for (let i = 0; i < M; i++) if (sea[i]) {
      seen[i] = 1;
      for (let k = i * 8; k < i * 8 + 8; k++) { const j = NEXT[k]; if (j >= 0 && !sea[j]) { fill[i] = 0; push(i); break; } }
    }
    while (size) {
      const i = heap[1], end = heap[size], f = key[size--]; let k = 1;
      while (k * 2 <= size) {
        let c = k * 2;
        if (c < size && key[c + 1] < key[c]) c++;
        if (key[c] >= f) break;
        heap[k] = heap[c]; key[k] = key[c]; k = c;
      }
      heap[k] = end; key[k] = f;
      const top = fill[i];
      if (!sea[i]) {
        order[count++] = i;
        // steepest neighbour already reached
        let best = -1;
        for (let k = 0; k < 8; k++) {
          const j = NEXT[i * 8 + k]; if (j < 0 || seen[j] !== 2 && !sea[j]) continue;
          const s = (top - (sea[j] ? 0 : fill[j])) / DIST[k];
          if (s > best) { best = s; to[i] = j; len[i] = DIST[k]; }
        }
        seen[i] = 2;
      }
      for (let k = i * 8; k < i * 8 + 8; k++) {
        const j = NEXT[k]; if (j < 0 || seen[j]) continue;
        seen[j] = 3; if (fill[j] <= top) fill[j] = top + 1e-4; push(j);
      }
    }
    const flow = new Float32Array(M), rain = clouds ? shower(h, sea) : null;
    for (let n = count - 1; n >= 0; n--) { const i = order[n]; flow[i] += (rain ? rain[i] : 1) + (mist ? mist[i] : 0); flow[to[i]] += flow[i]; }
    return { to, len, flow, order, count };
  }

  // Rule 34, the rain side: most rain comes from the west, more where the land climbs, less behind higher land.
  // Rain for each land cell; negative where the cell lies in the rain shadow if signed is set.
  function shower(h, sea, signed) {
    const r = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) if (!sea[i]) {
      const x = i % N; let top = 0; for (let k = 1; k <= 30 && k <= x; k++) if (!sea[i - k] && h[i - k] > top) top = h[i - k];
      r[i] = top > h[i] ? Math.max(0.4, 1 - 0.03 * (top - h[i])) * (signed ? -1 : 1) : Math.max(1, Math.min(1.6, 1 + 0.03 * (h[i] - (x >= 10 && !sea[i - 10] ? h[i - 10] : 0))));
    }
    return r;
  }

  // Rule 1, rain: a river cuts harder where it is steep and where more water passes.
  // Pass the result of rock() to add rule 2; without it only rule 1 acts.
  function rain(h, sea, soft, plants, crop, moss, heath, bush, trees) {
    const w = drain(h, sea), UP = 0.16, K = 0.055;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i], f = K * (soft ? soft[i] : 1) * (plants ? 1 - 0.6 * plants[i] : 1) * (crop ? 1 - 0.3 * crop[i] : 1) * (moss ? 1 - 0.2 * moss[i] : 1) * (heath ? 1 - 0.4 * heath[i] : 1) * (bush ? 1 - 0.5 * bush[i] : 1) * (trees ? 1 - 0.6 * trees[i] : 1) * Math.sqrt(w.flow[i]) / w.len[i];
      h[i] = Math.max(0.02, (h[i] + UP + f * (sea[j] ? 0 : h[j])) / (1 + f));
    }
    const c = Float32Array.from(h);
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n];
      let s = 0; for (const o of [1, -1, N, -N]) s += (sea[i + o] ? 0 : c[i + o]) - c[i];
      h[i] = Math.max(0.02, h[i] + 0.03 * s);
    }
    last = null;
  }

  // Rule 2, rock: cutting speed for each cell, from a quarter (hardest) to double (softest).
  function rock(sea, seed = SEED + 90) {
    const r = new Float32Array(N * N); let lo = 1, hi = 0;
    for (let i = 0; i < r.length; i++) {
      r[i] = noise((i % N) / 25, ((i / N) | 0) / 25, seed);
      if (!sea[i]) { lo = Math.min(lo, r[i]); hi = Math.max(hi, r[i]); }
    }
    return r.map(v => 0.25 * Math.pow(8, Math.max(0, Math.min(1, (v - lo) / (hi - lo)))));
  }

  // Rule 3, plants: they land on 20 shore cells, spread, and hold the soil. See rain() for their effect.
  const ARRIVE = 20;
  function land(sea, seed = SEED + 130) {
    const p = new Float32Array(N * N), shore = [];
    for (let i = N; i < N * N - N; i++) if (!sea[i] && (sea[i - 1] || sea[i + 1] || sea[i - N] || sea[i + N])) shore.push(i);
    for (let k = 0; k < 20; k++) p[shore.splice(Math.floor(hash(k, 7, seed) * shore.length), 1)[0]] = 0.05;
    return p;
  }
  // Rule 4, birds: 20 more seeds, dropped anywhere on land. Adds them to the plants from land().
  function birds(p, sea, seed = SEED + 170) {
    const ground = [];
    for (let i = 0; i < N * N; i++) if (!sea[i] && !p[i]) ground.push(i);
    for (let k = 0; k < 20; k++) p[ground.splice(Math.floor(hash(k, 11, seed) * ground.length), 1)[0]] = 0.05;
    return p;
  }
  function spread(p, h, sea, soil) {
    const w = drain(h, sea), old = Float32Array.from(p);
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i];
      let v = old[i];
      if (v < 0.05) for (let k = 0; k < 8; k++) if (old[i + DY[k] * N + DX[k]] > 0.5) { v = 0.05; break; }
      const harsh = h[i] > 20 || h[i] - (sea[j] ? 0 : h[j]) > 1 + (soil ? 1.5 * soil[i] : 0);
      p[i] = harsh ? v * 0.7 : v + (made ? 0.35 : 0.25) * v * (1 - v);
    }
  }
  // Rule 6, microbes: a film of bacteria, algae and fungi creeps over any land and makes soil under it.
  // Plants on deep soil bear steeper ground: pass soil to spread().
  const film = (sea, seed = SEED + 210) => Uint8Array.from(land(sea, seed), v => v > 0 ? 1 : 0);
  function creep(film, soil, h, sea, soft) {   // soft: rule 36, hard rock keeps its soil twice as well
    const w = drain(h, sea), old = Uint8Array.from(film);
    for (let i = 0; i < N * N; i++) if (sea[i]) film[i] = soil[i] = 0;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i];
      if (!film[i]) for (let k = 0; k < 8; k++) if (old[i + DY[k] * N + DX[k]]) { film[i] = 1; break; }
      const drop = Math.max(0, h[i] - (sea[j] ? 0 : h[j]));
      soil[i] = Math.max(0, soil[i] + (film[i] ? (made ? 0.045 : 0.03) * (1 - soil[i]) : 0) - (soft && soft[i] < 0.7 ? 0.005 : 0.01) * drop * soil[i]);
    }
  }

  // Rule 7, stonecrop: grows on the steep ledges other plants cannot bear, and spreads only by pieces rolling downhill.
  const CROP = 40;
  const stonecrop = (sea, seed = SEED + 250) => birds(new Float32Array(N * N), sea, seed);
  function roll(q, h, sea, plants) {
    const w = drain(h, sea), old = Float32Array.from(q);
    for (let i = 0; i < N * N; i++) if (sea[i]) q[i] = old[i] = 0;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i], v = old[i], drop = h[i] - (sea[j] ? 0 : h[j]);
      const home = drop >= (made ? 0.5 : 1) && drop <= (made ? 5 : 4) && !(plants && plants[i] >= 0.5);
      q[i] = home ? v + 0.15 * v * (1 - v) : v * 0.9;
    }
    for (let n = 0; n < w.count; n++) if (old[w.order[n]] > 0.5) {
      for (let i = w.to[w.order[n]], k = 0; k < 5 && !sea[i]; k++, i = w.to[i]) if (q[i] < 0.05) q[i] = 0.05;
    }
  }

  // Rule 8, moss: spores fall everywhere, but it grows only where some water passes over a little soil. It adds soil.
  const SPORES = 30;
  function moisten(moss, soil, h, sea) {
    const w = drain(h, sea);
    for (let i = 0; i < N * N; i++) if (sea[i]) moss[i] = 0;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i], drop = h[i] - (sea[j] ? 0 : h[j]);
      if (w.flow[i] >= 8 && w.flow[i] <= 200 && soil[i] > 0.3 && drop <= 3) {
        moss[i] = moss[i] < 0.019 ? 0.02 : moss[i] + 0.1 * moss[i] * (1 - moss[i]);
      } else moss[i] *= made ? 0.92 : 0.8;
      soil[i] += 0.02 * moss[i] * (1 - soil[i]);
    }
  }

  // Rule 96, beard lichen: long grey lichen hangs in trees where fog comes. It lives on fog and air, grows slowly, and combs more water out of the clouds.
  // Pieces break off and drift to trees close by. Squirrels eat it in winter and line their nests with it, as real ones do.
  const BEARD = 1450;
  function drape(w, age) {
    const { s: sea, trees, soil, fog } = w, k = w.beard ??= new Float32Array(N * N), wet = i => !sea[i] && trees[i] >= 0.5 && fog && fog[i] > 0;
    let any = false; for (let i = 0; i < N * N; i++) if (k[i] > 0) { if (sea[i] || trees[i] < 0.5) k[i] = 0; else any = true; }
    if (!any && (age - BEARD) % 100 === 0) {   // birds bring the first pieces
      const all = []; for (let i = 0; i < N * N; i++) if (wet(i)) all.push(i);
      for (let n = 0; n < 5 && all.length; n++) k[all[Math.floor(hash(n, age, SEED + 20960) * all.length)]] = 0.1;
    }
    const old = Float32Array.from(k);
    for (let i = 0; i < N * N; i++) {
      const v = old[i]; if (!v) continue;
      if (!wet(i)) { k[i] = v < 0.02 ? 0 : v * 0.9; continue; }
      k[i] = Math.min(1, k[i] + 0.06 * v * (1 - v)); soil[i] += 0.01 * v * (1 - soil[i]);
      if (v >= 0.3 && hash(i, age, SEED + 20965) < 1 / 10) { const j = away(i, 4, age, SEED + 20966); if (j >= 0 && wet(j) && k[j] < 0.1) k[j] = 0.1; }
    }
    for (const nests of [w.squirrels, w.thrushes]) if (nests) for (let i = 0; i < N * N; i++) if (nests[i] && wet(i) && k[i] < 0.1 && hash(i, age, SEED + 20970) < 1 / 3) {   // they carry it to their nests
      let near8 = false; near(i, 8, j => { if (old[j] >= 0.3) near8 = true; }); if (near8) k[i] = 0.1;
    }
  }
  const bearded = (w, i) => { let food = false; if (w.beard) near(i, 3, j => { if (w.beard[j] >= 0.3) food = true; }); return food; };

  // Rule 85, fog: clouds from the sea lie on the hills that face the wind. Trees comb water out of them, bare ground does not.
  // As in the laurel forests of the Canary Islands and the coast redwoods: the water drips down, feeds the streams, and comes in dry years too.
  const FOG = 1000, LOW = 8, HIGH = 22, DRIP = 0.6;
  function comb(w) {
    const f = new Float32Array(N * N), side = shower(w.h, w.s, true);
    for (let i = 0; i < N * N; i++) if (!w.s[i] && side[i] > 0 && w.h[i] >= LOW && w.h[i] <= HIGH && w.trees[i] > 0.1) f[i] = DRIP * w.trees[i] * (w.beard ? 1 + 0.5 * w.beard[i] : 1);
    return f;
  }

  // Rule 86, antenna fungus: a tiny guest that lives inside green plants, trees and moss, with one gene that radio waves switch on. Awake, it lets its host
  // stand a drought almost unhurt, but it costs the host some growth and the guest does not spread. Asleep it costs nothing and spreads to hosts close by.
  // It hears the real Sun: the 10.7 cm radio glow measured in Canada, one month for one age, from February 1947 on (Penticton, Natural Resources Canada; by way
  // of GFZ Potsdam, CC BY 4.0). Every guest carries its own trigger, 0 to 1: the share of all months too quiet to wake it. Young ones get nearly the same trigger.
  // Fungi that help their host stand drought are real, and so are radio-switched genes (Stanley and others 2012, with iron particles), though how those work is disputed. This one is invented.
  const ANTENNA = 1040, GLOW = '5n6k7c796b5z6f5k5t504w4c3q3s5s6a5g534t4k4f4l5d54645o534b4e4g4v4s4y504l473z3u4k4d3l3q3d2r2s2u2t302u2u3j4p4i38323a2y2w2u2n2e272c292d2h2l292b2b2e2b211y2920211y2322201z1z1x1x201x1w1v1w1y1y2121232c2a23252b2h2f2j2n343m3r3x4n4h4m4j4a4j5e5l5m6y726f575i5k5t70625m7f7v777y705w706u6364686l6s6c5t6m7m5s6d5v5x615n6i5e4l55525n4r434o4j4i4k4u4k3y453u3e2y2x2x2r32382y352p2i2n2n2u2s2o2q2j29252h2g2d2a272826272g2c24292d2d2a26232524211x1x1v1x1y2122272723222026252223252826262g2c2i2p2r2o2z2z3331353h44434h3m3z3c3w4a3o3s414j594t3z3l4b3y3t3y3x483v44494b4s4b414i3t3z3t4a4d404e4v4e4i4o4b483u3z444i494j3u3439322u39362w2z363h373y3k353m3r3e3i363d2u2v2u2r2s2x2p2j2c2b2y2g2a2c2b29272e2j2e2k2b2g2q2i292522201z1y1y252i28242923231z25241z1z1w2321242125252a2526282k292c2s2p2m2u32413y45423y3n364e4e484v5n5o564u4l504m4t5k626g5o5q5k4o5s685d554m545o626b4v5p5p675f4d5c6563685s5s4z5y5u4i414s4g4o4l4i4n5j3y3f3b3b3t3v3h3g31342k2l383x3e3l3k2s2h2c26222424222221232824271z1x232223212c2523211w1y1w1x2b25212120222d2g262c2i2e2q2t2m302x373f373v494a494q4c5k6j665p5a5a6o52616a5t6j5x5u4y59555a4r51674x52545p6d6r6e5j5a5r5w5u515l4s68626g4r4f3h393o3e393o413v3d3z3s3834312r2m2f2s2o2x372s2i2728252924272g292c2b2e2d26232422222026222123201z1x1y1y1z201x1x27262222212223201z272o2d2s2r2l2l30302z30363s3u393w463z3y3i39444q4m4r3s4l5c4q4f4u5s5455505p4j524o514u4n434y5h454u3n4j6i5s606x6b5p505a4y4550544w4n4p4d403h3p3j393l3k3e344b4a38362z342t2s2p3c322v2y362n2u2p2i2e2s2l2p2k3b252e2j2b25232h2925242726222e2u2c2620202221201x1v1w1y27221z211y1w1u1u1u1v1w1x1x1y1y1x1y1z1x1w1v1y202225292d2b2422202827292a2a2c2b2n3x352o2o2m2u3r3t493x3p2z37353e3d3s383f3f3d303j2w333h3n3238372v3o44444g4q46403m3e3t3h444b4b4f3y3l3i3l3c3j2z2z2u2w32352v2w2k2l2l2a2e2d2g2e272325252329222326262l2420201y201w1y1z201y1x1w1y1x1y201z20201z1w1v1v1w1v1y1z201z1y1y1x1x1x201z232i2f24222323232829262f2i2f2v2w313c3n3q383h3a3r3p3f44524y4e424c4i4x4a4a3z4c474k4t4b4h58565n6w5g665l5h5a564k4j3r3n3u4e4b3w3x4g473s3n3c3i3v3s382y3132'.match(/../g).map(t => parseInt(t, 36));
  const month = age => ((age - ANTENNA) % GLOW.length + GLOW.length) % GLOW.length, LOUD = (() => { const s = [...GLOW].sort((a, b) => a - b); return GLOW.map(v => s.indexOf(v) / s.length); })();
  const loud = age => LOUD[month(age)], hosts = w => [w.plants, w.moss, w.heather, w.bush, w.trees, w.thorn].filter(Boolean);
  function wake(w, age) {   // before the drought. Gives [cell, [what grows there]] for all that are awake
    const { s: sea } = w, green = hosts(w), t = w.tuned ??= new Float32Array(N * N), r = Math.max(loud(age), w.call || 0), old = [], held = [];
    const home = i => { if (sea[i]) return false; let sum = 0; for (const c of green) sum += c[i]; return sum > 0.3; };
    if (age % 100 === ANTENNA % 100 && !t.some(v => v > 0)) { const free = []; for (let i = 0; i < N * N; i++) if (home(i)) free.push(i); for (let n = 0; n < 100 && free.length; n++) t[free[Math.floor(hash(n, age, SEED + 20600) * free.length)]] = 0.05 + 0.9 * hash(n, age, SEED + 20601); }
    for (let i = 0; i < N * N; i++) if (t[i]) { if (home(i)) old.push([i, t[i]]); else t[i] = 0; }
    for (const [i, gene] of old) {
      if (hash(i, age, SEED + 20603) < 0.05) { t[i] = 0; continue; }
      if (r > gene) { for (const c of green) c[i] *= 0.98; held.push([i, green.map(c => c[i])]); }
      else if (hash(i, age, SEED + 20604) < 0.4) { const j = away(i, 3, age, SEED + 20606); if (j >= 0 && home(j) && !t[j]) t[j] = Math.min(0.999, Math.max(0.01, gene + 0.1 * (hash(i, age, SEED + 20608) - 0.5))); }
    }
    w.awake = held.length; return held;
  }
  function stand(w, held) {   // after the drought: hosts with a guest awake lost next to nothing, guests that slept mostly dried out
    const green = hosts(w), up = new Uint8Array(N * N); for (const [i, was] of held) { up[i] = 1; green.forEach((c, k) => { c[i] = Math.max(c[i], 0.95 * was[k]); }); }
    for (let i = 0; i < N * N; i++) if (w.tuned[i] && !up[i] && hash(i, w.age, SEED + 20609) < 0.6) w.tuned[i] = 0;
  }

  // Rule 87, the steward speaks: the small AI comes back with a radio mast and a barometer. The barometer falls before 8 of 10 droughts, and once in ten ages
  // for nothing. Every age the steward calls or keeps silent, and a call wakes every guest on the island. Nobody tells it what a call does or what the
  // barometer means. It learns from the plants: it tries both ways 20 times in either weather, then does what went better. w.stewardry 'chance', 'always' and 'never' are for the test.
  const MAST = 1060, falls = (age, place) => hash(age, 11 + place, SEED + 20620) < (drought(age) ? 0.8 : 0.1);
  // The plants themselves answer it: how much more or less the green changed where a guest lives than where none does, in the same weather, in percent.
  const lush = (w, who) => { const n = [0, 0], c = hosts(w); for (let i = 0; i < N * N; i++) if (who[i]) for (const k of c) n[who[i] - 1] += k[i]; return n; };
  const living = w => { const who = new Uint8Array(N * N), c = hosts(w); for (let i = 0; i < N * N; i++) if (!w.s[i]) { let n = 0; for (const k of c) n += k[i]; if (n > 0.3) who[i] = w.tuned && w.tuned[i] ? 2 : 1; } return who; };
  function speak(w, age) {
    const o = w.speaker ??= { q: { falling: [0, 0], steady: [0, 0] }, n: { falling: [0, 0], steady: [0, 0] }, was: null, calls: 0, right: 0, turns: 0 }, q = { ...o.q }, place = w.place ?? 0;
    if (o.state && o.was[1] > 0) { const now = lush(w, o.who), better = 100 * (now[1] / o.was[1] - now[0] / o.was[0]); const row = q[o.state].slice(), n = o.n[o.state].slice(); n[o.act]++; o.n = { ...o.n, [o.state]: n }; row[o.act] += Math.max(0.02, 1 / n[o.act]) * (better - row[o.act]); q[o.state] = row; }
    const state = falls(age, place) ? 'falling' : 'steady', row = q[state], roll = n => hash(age, n + 20 * place, SEED + 20630);
    const act = w.stewardry === 'always' ? 1 : w.stewardry === 'never' ? 0 : w.stewardry === 'chance' ? +(roll(0) < 0.15) : Math.min(...o.n[state]) < 20 ? +(roll(0) < 0.33) : roll(1) < 0.05 ? +(roll(2) < 0.5) : +(row[1] > row[0]);
    const who = living(w); w.call = act; w.speaker = { who, was: lush(w, who), q, n: o.n, state, act, calls: o.calls + act, turns: o.turns + 1 };
  }
  // A steward that learns alone failed on 3 of 13 islands, so every 20 ages the stewards of all islands put together what they counted. Whoever runs the islands does it. all: their speakers, in order.
  function pool(all) {
    const q = {}, n = {}; for (const k of ['falling', 'steady']) { n[k] = [0, 1].map(a => all.reduce((s, o) => s + o.n[k][a], 0) / all.length); q[k] = [0, 1].map(a => all.reduce((s, o) => s + o.n[k][a] * o.q[k][a], 0) / (n[k][a] * all.length || 1)); }
    return { q, n };
  }

  // Rule 9, heather: a low shrub that needs the film and likes poor soil. Its light seeds blow up to 3 cells.
  const HEATH = 50;
  const heather = (sea, seed = SEED + 290) => birds(new Float32Array(N * N), sea, seed);
  function blow(e, h, sea, plants, film, soil) {
    const w = drain(h, sea), old = Float32Array.from(e);
    for (let i = 0; i < N * N; i++) if (sea[i]) e[i] = old[i] = 0;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i], v = old[i], drop = h[i] - (sea[j] ? 0 : h[j]);
      const home = film[i] && soil[i] >= 0.3 && soil[i] <= (made ? 0.85 : 0.7) && h[i] > 5 && drop <= 3 && !(plants && plants[i] >= 0.5);
      e[i] = home ? v + 0.12 * v * (1 - v) : v * 0.9;
    }
    for (let i = 0; i < N * N; i++) if (old[i] > 0.5) {
      const x = i % N, y = (i - x) / N;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
        if (a * a + b * b > 9 || x + a < 0 || y + b < 0 || x + a >= N || y + b >= N) continue;
        const j = i + b * N + a; if (!sea[j] && e[j] < 0.05) e[j] = 0.05;
      }
    }
  }

  // Rule 10, lichen: spores fall everywhere, but it grows, very slowly, only on hard rock with thin soil. It adds a little soil.
  // others is a list of the covers that can shade it; missing ones are skipped.
  const CRUST = 10;
  function crust(c, soil, sea, soft, others) {
    for (let i = 0; i < N * N; i++) {
      if (sea[i]) { c[i] = 0; continue; }
      if ((made || soft[i] < 0.7) && soil[i] < 0.6 && !others.some(o => o && o[i] >= 0.5)) {
        c[i] = c[i] < 0.019 ? 0.02 : c[i] + (made ? 0.12 : 0.06) * c[i] * (1 - c[i]);
      } else c[i] *= 0.95;
      soil[i] += 0.01 * c[i] * (1 - soil[i]);
    }
  }

  // Rule 11, tall bush: needs deep soil and gentle ground, grows over other plants, and adds soil.
  // Birds drop 20 seeds every 10 ages; its own heavy seeds reach only the 8 neighbours.
  const BUSH = 60;
  function thicket(t, h, sea, soil, age) {
    if (age >= BUSH && age % 10 === 0) {
      const seeds = birds(new Float32Array(N * N), sea, SEED + 330 + age);
      for (let i = 0; i < N * N; i++) if (seeds[i] > t[i]) t[i] = seeds[i];
    }
    const w = drain(h, sea), old = Float32Array.from(t);
    for (let i = 0; i < N * N; i++) if (sea[i]) t[i] = old[i] = 0;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i], v = old[i], drop = h[i] - (sea[j] ? 0 : h[j]);
      t[i] = soil[i] >= 0.6 && h[i] > 3 && drop <= 2 ? v + (made ? 0.18 : 0.12) * v * (1 - v) : v * 0.9;
    }
    for (let n = 0; n < w.count; n++) if (old[w.order[n]] > 0.5) for (let k = 0; k < 8; k++) {
      const j = w.order[n] + DY[k] * N + DX[k]; if (!sea[j] && t[j] < 0.05 && (!made || hash(w.order[n] * 8 + k, age, SEED + 20320) < 1 / 4)) t[j] = 0.05;
    }
    for (let i = 0; i < N * N; i++) soil[i] += 0.01 * t[i] * (1 - soil[i]);
  }

  // Rule 12, crickets: they live only in bushes, arrive when a thicket is big enough, hop across small gaps and nibble.
  // Changes c (crickets in each cell) and t (bush cover) in place.
  const HOME = 25;
  function thickets(t, sea) {
    const seen = new Uint8Array(N * N), found = [];
    for (let i = 0; i < N * N; i++) if (!sea[i] && t[i] > 0.5 && !seen[i]) {
      const group = [i]; seen[i] = 1;
      for (let n = 0; n < group.length; n++) for (let k = 0; k < 8; k++) {
        const j = group[n] + DY[k] * N + DX[k]; if (!sea[j] && t[j] > 0.5 && !seen[j]) { seen[j] = 1; group.push(j); }
      }
      found.push(group);
    }
    return found.sort((a, b) => b.length - a.length);
  }
  function hop(c, t, sea) {
    const bush = i => !sea[i] && t[i] > 0.5; let any = false;
    for (let i = 0; i < N * N; i++) if (c[i]) { c[i] = bush(i) ? Math.min(4 * t[i], 1.5 * c[i]) : 0; any = any || c[i] > 0; }
    if (!any) {
      const big = thickets(t, sea)[0];
      if (big && big.length >= HOME) c[big.reduce((a, b) => t[b] > t[a] ? b : a)] = 2;
    } else {
      const full = []; for (let i = 0; i < N * N; i++) if (c[i] >= 2) full.push(i);
      for (const i of full) {
        const x = i % N, y = (i - x) / N;
        for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
          if (a * a + b * b > 9 || x + a < 0 || y + b < 0 || x + a >= N || y + b >= N) continue;
          const j = i + b * N + a; if (!c[j] && bush(j)) c[j] = 1;
        }
      }
    }
    for (let i = 0; i < N * N; i++) if (c[i]) t[i] *= 1 - (made ? 0.005 : 0.01) * c[i];
  }

  // Rule 13, landslides: ground can only stand so steep, and hard rock stands steeper. Works from the sea upward.
  function slide(h, sea, soft) {
    const w = drain(h, sea);
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i];
      h[i] = Math.min(h[i], (sea[j] ? 0 : h[j]) + 1.5 / Math.sqrt(soft[i]) * w.len[i]);
    }
    last = null;
  }

  // Rule 14, dung and decay: dead plants and cricket dung turn into soil wherever the film lives.
  function decay(soil, film, sea, covers, crickets) {
    for (let i = 0; i < N * N; i++) if (!sea[i] && film[i]) {
      let sum = 0; for (const c of covers) if (c) sum += c[i];
      const gain = 0.01 * Math.min(1, sum) + (crickets ? 0.005 * crickets[i] : 0);
      soil[i] += gain * (1 - soil[i]);
    }
  }

  // Rule 15, wind: it blows from the west and carries winged crickets from crowded bushes to far ones.
  // Rule 16: with turns, the wind has a new direction in every age.
  function fly(c, t, sea, age, turns) {
    const way = turns ? 2 * Math.PI * hash(age, 5, SEED + 20003) : 0, cos = Math.cos(way), sin = Math.sin(way);
    const from = []; for (let i = 0; i < N * N; i++) if (c[i] >= 2.5 && hash(i, age, SEED + 20000) < 0.01) from.push(i);
    for (const i of from) {
      const far = 4 + 26 * hash(i, age, SEED + 20001), side = (2 * hash(i, age, SEED + 20002) - 1) * far / 3;
      const x = i % N + Math.round(far * cos - side * sin), y = (i / N | 0) + Math.round(far * sin + side * cos), j = y * N + x;
      if (x >= 0 && x < N && y >= 0 && y < N && !sea[j] && t[j] > 0.5 && !c[j]) c[j] = 1;
    }
  }

  // For the animals: every cell within r of cell i, and what each living one does there.
  function near(i, r, f) {
    const x = i % N, y = (i - x) / N;
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++)
      if (a * a + b * b <= r * r && x + a >= 0 && y + b >= 0 && x + a < N && y + b < N) f(i + b * N + a);
  }
  // A cell up to r away in any direction, or -1 when that is off the map.
  function away(i, r, age, seed) {
    const far = r * hash(i, age, seed), way = 2 * Math.PI * hash(i, age, seed + 1);
    const x = i % N + Math.round(far * Math.cos(way)), y = (i / N | 0) + Math.round(far * Math.sin(way));
    return x < 0 || y < 0 || x >= N || y >= N ? -1 : y * N + x;
  }
  // Flying insects that need a place for the young (fits) and flowers for the grown. a: 1 where they live.
  function settle(a, fits, flowers, reach, least, step, age, seed) {
    const food = i => { let n = 0; near(i, reach, j => { n += flowers[j]; }); return n; };
    const known = new Int8Array(N * N), old = [];
    const ok = i => (known[i] ||= fits(i) && food(i) >= least ? 1 : -1) > 0;
    for (let i = 0; i < N * N; i++) if (a[i]) { a[i] = ok(i) ? 1 : 0; if (a[i]) old.push(i); }
    if (!old.length && age % 10 === 0) {
      let best = -1, most = least - 1;
      for (let i = 0; i < N * N; i++) if (fits(i)) { const n = food(i); if (n > most) { most = n; best = i; } }
      if (best >= 0) a[best] = 1;
    }
    for (const i of old) {
      near(i, step, j => { if (!a[j] && ok(j)) a[j] = 1; });
      if (hash(i, age, seed) < 0.05) { const j = away(i, 30, age, seed + 1); if (j >= 0 && !a[j] && ok(j)) a[j] = 1; }
    }
  }
  function blossom(sea, heath, bush, thyme) {
    const f = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) if (!sea[i] && (heath && heath[i] > 0.5 || bush && bush[i] > 0.5 || thyme && thyme[i] > (made ? 0.2 : 0.5))) f[i] = 1;
    return f;
  }

  // Rule 17, bumblebee: nests in open soil near flowers; bushes near a nest grow and seed better.
  const BEE = 70;
  function buzz(b, h, sea, soil, plants, moss, heath, t, age, thyme) {
    settle(b, i => !sea[i] && soil[i] >= 0.3 && plants[i] + moss[i] + heath[i] + t[i] < 0.5, blossom(sea, heath, t, thyme), 3, made ? 1 : 5, 4, age, SEED + 20010);
    const visited = new Uint8Array(N * N); let any = false;
    for (let i = 0; i < N * N; i++) if (b[i]) { any = true; near(i, 3, j => { visited[j] = 1; }); }
    if (!any) return;
    const w = drain(h, sea), old = Float32Array.from(t);
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i];
      if (!visited[i] || soil[i] < 0.6 || h[i] <= 3 || h[i] - (sea[j] ? 0 : h[j]) > 2) continue;
      let v = old[i] + 0.06 * old[i] * (1 - old[i]);
      if (v < 0.05) near(i, 3, k => { if (old[k] > 0.5 && !sea[k]) v = Math.max(v, 0.05); });
      t[i] = v;
    }
  }

  // Rule 18, shore crab: grown on low, soft shore, young adrift in the sea.
  const CRAB = 20;
  function beach(h, sea, soft) {
    const f = new Uint8Array(N * N);
    for (let i = N; i < N * N - N; i++) if (!sea[i] && h[i] <= 2 && soft[i] >= 1)
      for (let k = 0; k < 8; k++) if (sea[i + DY[k] * N + DX[k]]) { f[i] = 1; break; }
    return f;
  }
  function scuttle(c, h, sea, soft, soil, plants, age) {
    const fit = beach(h, sea, soft), old = [];
    for (let i = 0; i < N * N; i++) if (c[i] && !fit[i]) {
      c[i] = 0;
      for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; if (fit[j] && !c[j]) { c[j] = 1; break; } }
    }
    for (let i = 0; i < N * N; i++) if (c[i]) old.push(i);
    if (!old.length) {
      let best = -1, low = 2;
      for (let i = 0; i < N * N; i++) if (fit[i] && hash(i, age, SEED + 20020) < low) { low = hash(i, age, SEED + 20020); best = i; }
      if (best >= 0) c[best] = 1;
    }
    for (const i of old) if (hash(i, age, SEED + 20021) < 0.5) { const j = away(i, 40, age, SEED + 20022); if (j >= 0 && fit[j]) c[j] = 1; }
    for (let i = 0; i < N * N; i++) if (c[i] && !made) { plants[i] *= 0.97; soil[i] += 0.01 * (1 - soil[i]); }
  }

  // Rule 19, peacock butterfly: caterpillars on shore plants, grown ones at flowers close by.
  function flutter(b, sea, plants, heath, t, age, thyme) {
    settle(b, i => !sea[i] && plants[i] > 0.3, blossom(sea, heath, t, thyme), 2, 1, 2, age, SEED + 20030);
    for (let i = 0; i < N * N; i++) if (b[i]) plants[i] *= made ? 0.975 : 0.95;
  }

  // Rule 20, mantis: hunts crickets.
  const HUNT = 100;
  function hunt(m, c, age) {
    let any = false; const strong = [];
    for (let i = 0; i < N * N; i++) if (m[i]) {
      m[i] = c[i] >= 1.5 ? Math.min(c[i] / 2, (made ? 1.2 : 1.4) * m[i]) : (made ? 0.8 : 0.5) * m[i];
      if (m[i] < 0.1 || !c[i]) m[i] = 0;
      if (m[i]) any = true; if (m[i] >= 1) strong.push(i);
    }
    if (!any && age % 100 === 0) {
      let best = -1, cells = 0; for (let i = 0; i < N * N; i++) if (c[i]) { cells++; if (best < 0 || c[i] > c[best]) best = i; }
      if (cells >= 25) m[best] = 1;
    }
    for (const i of strong) near(i, 2, j => { if (c[j] && !m[j]) m[j] = 0.5; });
    for (let i = 0; i < N * N; i++) if (m[i]) { c[i] -= m[i]; if (c[i] < 0.5) c[i] = 0; }
  }

  // Rule 91, egg cases: a mantis glues a case of hardened foam to a twig, as real ones do. The case lasts up to 40 ages. When crickets are there, one case in ten opens a year,
  // so that not all young come out in the same, perhaps bad, year.
  const CASE = 1200;
  function wait(w, age) {
    const { s: sea, mantises: m, crickets: c } = w, k = w.cases ??= new Uint8Array(N * N), twig = [w.plants, w.heather, w.bush, w.trees, w.thorn].filter(Boolean);
    for (let i = 0; i < N * N; i++) {
      if (k[i]) { if (sea[i]) k[i] = 0; else { k[i]--; if (!m[i] && c[i] >= 1.5 && hash(i, age, SEED + 20721) < 0.1) { m[i] = 0.5; k[i] = 0; } } }
      if (m[i] >= 0.5) near(i, 3, j => { if (!k[j] && !m[j] && !sea[j] && hash(j, age, SEED + 20720) < 0.1 && twig.some(q => q[j] > 0.3)) k[j] = 40; });
    }
  }

  // Rule 92, sod cutters: rich soil ends heather. As on real heaths, the top is cut off where heather stands near by or stood in the last 100 ages, and its old seed wakes.
  // The robots do ten cells an age, never under trees, and lay each sod on the nearest bare ground.
  const SODS = 1250;
  function pare(w, age) {
    const { s: sea, h, soil, film, heather: e } = w, z = w.seeds ??= new Uint8Array(N * N), to = drain(h, sea).to, soft = [w.plants, w.moss, w.stonecrop, w.lichen, w.bush, w.thorn].filter(Boolean), can = [];
    for (let i = 0; i < N * N; i++) { if (sea[i]) z[i] = 0; else if (e[i] >= 0.5) near(i, 2, j => { if (!sea[j]) z[j] = 100; }); else if (z[i]) z[i]--; }
    for (let i = 0; i < N * N; i++) if (z[i] && soil[i] > 0.65 && h[i] > 5 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 3 && !(w.trees && w.trees[i] >= 0.5) && !(w.ponds && w.ponds[i])) can.push(i);
    can.sort((a, b) => hash(a, age, SEED + 20730) - hash(b, age, SEED + 20730));
    const empty = bare(w, true), poor = []; for (let i = 0; i < N * N; i++) if (empty[i] && soil[i] < 0.3) poor.push(i);
    w.cut = can.slice(0, 10);
    for (const i of w.cut) {
      const sod = soil[i] - 0.35; soil[i] = 0.35; film[i] = 1; for (const c of soft) c[i] = 0; e[i] = Math.max(e[i], 0.5);
      let best = -1, d = 1e9; poor.forEach((j, n) => { const x = i % N - j % N, y = (i - i % N - j + j % N) / N, q = x * x + y * y; if (q < d) { d = q; best = n; } });
      if (best >= 0) { soil[poor[best]] = Math.min(1, soil[poor[best]] + sod); poor.splice(best, 1); }
    }
  }

  // One age of the world w with the first so many rules. The order of the lines matters.
  // The slim island (28 December 2026): 14 rules that nothing misses are left out. w.without holds the rules that are left out.
  const SLIM = [49, 50, 53, 63, 64, 65, 66, 67, 69, 70, 71, 72, 73, 81];
  const SMALL = [...SLIM, 19, 26, 28, 41, 43, 45, 55, 57];   // 29 December 2026: also without butterflies, tortoises, mussels, seagrass, the Sun's beat, foxes and goats. The main island since then
  function live(w, rules) {
    const on = n => rules >= n && !(w.without && w.without.includes(n));
    if (w.without) for (const [n, k] of [[50, 'beetles'], [54, 'cats'], [60, 'bats'], [58, 'dormice'], [59, 'squirrels']]) if (!on(n)) w[k] ??= new Uint8Array(N * N);   // an empty layer, since other rules look into it
    const a = ++w.age, { h, s, soil, rock } = w; clouds = on(34); mist = null; made = !!w.made; if (on(85) && a >= FOG) mist = w.fog = comb(w);
    const before = on(43) ? GREEN.map(k => w[k] && w[k].slice()) : null;
    const were = on(44) ? [...GROW, ...MOVE].map(k => w[k] && w[k].slice()) : null;
    if (on(6)) creep(w.film, soil, h, s, on(36) ? rock : undefined);
    if (on(8) && a >= SPORES) moisten(w.moss ??= new Float32Array(N * N), soil, h, s);
    if (on(3) && a >= ARRIVE) { if (!w.plants) { w.plants = land(s); if (on(4)) birds(w.plants, s); } spread(w.plants, h, s, soil); }
    if (on(7) && a >= CROP) roll(w.stonecrop ??= stonecrop(s), h, s, w.plants);
    if (on(9) && a >= HEATH) blow(w.heather ??= heather(s), h, s, w.plants, w.film, soil);
    if (on(92) && a >= SODS && w.heather) pare(w, a);
    if (on(11) && a >= BUSH) thicket(w.bush ??= new Float32Array(N * N), h, s, soil, a);
    if (on(51) && a >= THORN) tangle(w, a);
    if (on(53) && a >= THYME) carpet(w, a);
    const home = w.thorn ? w.bush.map((v, i) => Math.max(v, w.thorn[i])) : w.bush;   // crickets and fire take thorns for bushes
    if (on(23) && a >= TREE) forest(w.trees ??= new Float32Array(N * N), h, s, soil, w.heather, w.bush, a, on(30) ? w.roots ??= new Float32Array(N * N) : undefined);
    if (on(48) && a >= THREADS) feed(w);
    if (on(50) && a >= BEETLE) bore(w, a);
    if (on(12) && a >= BUSH) hop(w.crickets ??= new Float32Array(N * N), home, s);
    if (on(15) && w.crickets) fly(w.crickets, home, s, a, on(16));
    if (on(17) && a >= BEE) buzz(w.bees ??= new Uint8Array(N * N), h, s, soil, w.plants, w.moss, w.heather, w.bush, a, w.thyme);
    if (on(19) && a >= BEE) flutter(w.butterflies ??= new Uint8Array(N * N), s, w.plants, w.heather, w.bush, a, w.thyme);
    if (on(20) && a >= HUNT) hunt(w.mantises ??= new Float32Array(N * N), w.crickets, a);
    if (on(91) && a >= CASE) wait(w, a);
    if (on(24) && a >= LIZARD) bask(w.lizards ??= new Float32Array(N * N), w.crickets, w.mantises, h, s, w.heather, w.bush, w.trees, a);
    if (on(25) && a >= SNAIL) graze(w.snails ??= new Uint8Array(N * N), h, s, soil, w.plants, w.moss, w.heather, w.trees, a);
    if (on(26) && a >= TORTOISE) plod(w.tortoises ??= new Uint8Array(N * N), h, s, w.plants, w.heather, w.bush, w.trees, a);
    if (on(42) && a >= RABBIT) nibble(w, a, on(93) && a >= WARREN && w.heather);
    if (on(77) && a >= REFUGE) fence(w, a);
    const out = on(77) && a >= REFUGE ? (kind, act) => shut(w, kind, act) : (kind, act) => act();   // rule 77: what lives in a refuge is out of reach
    if (on(55) && a >= GOAT) out('goats', () => climb(w, a, on(57) && a >= HUNGER));
    if (on(46) && a >= RAT) out('rats', () => gnaw(w, a));
    if (on(45) && a >= FOX) out('foxes', () => prowl(w, a));
    if (on(47) && a >= OWL) hoot(w, a);
    if (on(54) && a >= CAT) out('cats', () => stalk(w, a, on(61) && a >= ROAM));
    if (on(94) && a >= EAGLE && w.owls && w.cats) soar(w, a, on(95) && a >= THICKET);
    if (on(56) && a >= THRUSH) nest(w, a);
    if (on(78) && a >= NUT) bear(w, a);
    if (on(84) && a >= STEWARD) guide(w, a);
    const crew = (n, act) => { const p = w.steward ? w.steward.pick === n ? 2 + (a % 2 === 0) : +(a % 2 === 0) : 1; for (let k = 0; k < p; k++) act(a + 4000 * k); };   // rule 84: the crew that the steward picked works two and a half times as much, the others half
    if (on(79) && a >= GRAFT) crew(3, t => graft(w, t));
    if (on(58) && a >= DORMOUSE) doze(w, a);
    if (on(59) && a >= SQUIRREL) bury(w, a);
    singing = on(89) && a >= TOWER; if (on(60) && a >= BAT) flit(w, a);
    if (on(74) && a >= DAM) crew(0, t => dam(w, t, on(75) && a >= BASIN));
    if (on(31)) w.ponds = ponds(h, s, drought(a));
    if (on(37) && a >= AGAVE) store(w, a);
    if (on(87) && a >= MAST) speak(w, a);
    const kept = on(86) && a >= ANTENNA ? wake(w, a) : null;
    if (on(27) && drought(a)) {
      const held = on(78) && w.nuts ? [...w.nuts.keys()].filter(i => w.nuts[i]).map(i => [i, w.trees[i]]) : null;   // rule 78: nut trees stand a drought
      parch(h, s, soil, [w.plants, w.moss, w.heather, w.bush, w.trees, ...(w.thorn ? [w.thorn] : [])], w.snails, w.trees, a, w.ponds);
      if (kept) stand(w, kept);
      if (held) held.forEach(([i, v]) => { w.trees[i] = v; });
      w.burnt = burn(s, soil, w.heather, home, w.trees, [w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees, ...(w.agave ? [w.agave] : []), ...(w.thorn ? [w.thorn] : []), ...(w.thyme ? [w.thyme] : [])], [w.crickets, w.bees, w.butterflies, w.mantises, w.lizards, w.snails, w.tortoises, w.frogs, w.salamanders, w.snakes, w.rabbits, w.rats, w.owls, w.beetles, w.cats, w.goats, w.thrushes, w.dormice, w.squirrels, w.bats, w.programs], a);
    }
    if (on(10) && a >= CRUST) crust(w.lichen ??= new Float32Array(N * N), soil, s, rock, [w.plants, w.stonecrop, w.moss, w.heather, w.bush, ...(w.thorn ? [w.thorn] : []), ...(w.thyme ? [w.thyme] : [])]);
    if (w.ponds) for (const c of [w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees, w.agave, w.thorn, w.thyme]) if (c) for (let i = 0; i < N * N; i++) if (w.ponds[i]) c[i] = 0;
    if (on(40) && a >= TREE) topple(w, a);
    if (on(96) && a >= BEARD) drape(w, a);
    if (on(39)) shade(w);
    if (on(67) && a >= WIRED) steer(w, a);
    if (on(68) && a >= MEMORY) crew(1, t => remember(w, t));
    if (on(90) && a >= SAUNA && w.ponds && w.crickets) stack(w, a);
    if (on(32) && a >= FROG) { w.frogs ??= new Float32Array(N * N); w.tadpoles ??= new Uint8Array(N * N); croak(w, a); }
    if (on(33) && a >= SALAMANDER) { w.salamanders ??= new Float32Array(N * N); w.larvae ??= new Uint8Array(N * N); lurk(w, a); }
    if (on(65) && a >= FLATWORM) regrow(w, a);
    if (on(38) && a >= SNAKE) slither(w, a);
    if (on(63) && a >= PROGRAM) compute(w, a, on(69) && a >= WAGE ? hire(w, a, on(71) && a >= SCALE ? 2 : on(70) && a >= CONTRACT ? 1 : 0, on(72) && a >= BRANCH, on(73) && a >= PURSE) : null);
    if (on(76) && a >= ARK && !(on(81) && a >= BEACON)) keep(w, a);
    if (on(64) && a >= SLIME) ooze(w, a);
    if (on(14)) decay(soil, w.film, s, [w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, ...(w.thorn ? [w.thorn] : [])], w.crickets);
    if (on(22) && a >= WORM) burrow(w.worms ??= new Uint8Array(N * N), h, s, soil, [w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees, ...(w.thorn ? [w.thorn] : []), ...(w.thyme ? [w.thyme] : [])], a);
    if (on(35)) dust(s, soil, bare(w), drought(a), on(36) ? rock : undefined);
    rain(h, s, on(2) ? rock : undefined, w.plants, w.stonecrop, w.moss, w.heather, on(52) ? home : w.bush, w.trees);   // rule 52: the roots of sea buckthorn hold the ground
    if (on(13)) slide(h, s, rock);
    if (on(28) && a >= MUSSEL) cling(w.mussels ??= new Float32Array(N * N), s, a);
    if (on(29) && a >= DUNE) bind(w.dune ??= new Float32Array(N * N), h, s, a);
    if (on(41) && a >= GRASS) meadow(w, a);
    if (on(83) && a >= KELP) sway(w, a);
    shield = null; if (on(88) && a >= REEF) accrete(w, a);
    let cut = on(5) ? waves(h, s, rock, w.plants, w.mussels, w.dune, w.seagrass, w.calm) : 0;
    if (on(27) && storm(a)) { for (let k = 0; k < 4; k++) cut += waves(h, s, rock, w.plants, w.mussels, w.dune, w.seagrass, w.calm); if (w.kelp) wrack(w, a); if (w.seagrass) tear(w); if (w.dune) for (let i = 0; i < N * N; i++) w.dune[i] *= 0.8; if (w.mussels) for (let i = 0; i < N * N && !made; i++) w.mussels[i] *= 0.7; for (let i = 0; i < N * N; i++) if (h[i] > 15) w.trees[i] *= 0.8; }
    if (on(21)) settleSand(w.sand ??= new Float32Array(N * N), cut, h, s, rock, [soil, w.film, w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees, w.worms, w.crickets, w.bees, w.butterflies, w.mantises, w.lizards, w.snails, w.tortoises, w.frogs, w.salamanders, w.mussels, w.dune, w.crabs, w.agave, w.thorn, w.thyme, w.snakes, w.rabbits, w.rats, w.owls, w.beetles, w.cats, w.goats, w.thrushes, w.dormice, w.squirrels, w.bats]);
    if (on(66) && a >= XENOBOT) gather(w, a, [soil, w.film, w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees, w.worms, w.crickets, w.bees, w.butterflies, w.mantises, w.lizards, w.snails, w.tortoises, w.frogs, w.salamanders, w.mussels, w.dune, w.crabs, w.agave, w.thorn, w.thyme, w.snakes, w.rabbits, w.rats, w.owls, w.beetles, w.cats, w.goats, w.thrushes, w.dormice, w.squirrels, w.bats]);
    if (on(62) && a >= DRIFT) strand(w, a);
    if (on(82) && a >= WHALE) swim(w, a);
    if (on(18) && a >= CRAB) scuttle(w.crabs ??= new Uint8Array(N * N), h, s, rock, soil, w.plants, a);
    if (on(36)) shallow(h, s, soil, rock);
    if (before) warm(w, before, a);
    if (were) stray(w, were, a);
    if (on(49) && a === STONE) strike(w);
  }

  // Rule 36, own soils: heavy red soil stays on hard rock (see creep and dust), pale soft rock and beaches never get deep soil.
  function shallow(h, sea, soil, soft) {
    const sandy = beach(h, sea, soft);
    for (let i = 0; i < N * N; i++) { const most = sandy[i] ? 0.5 : soft[i] > 1.2 ? 0.7 : 1; if (soil[i] > most) soil[i] = most; }
  }

  // Rule 35, dust: the west wind lifts soil from bare ground, more in a drought, and plants to the east catch it.
  function bare(w) {
    const b = new Uint8Array(N * N), covers = [w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees, w.dune, w.agave, w.thorn, w.thyme].filter(Boolean);
    for (let i = 0; i < N * N; i++) if (!w.s[i]) { let sum = 0; for (const c of covers) sum += c[i]; if (sum < 0.3) b[i] = 1; }
    return b;
  }
  function dust(sea, soil, open, dry, soft) {
    for (let y = 0; y < N; y++) for (let x = 0, air = 0; x < N; x++) {
      const i = y * N + x;
      if (sea[i]) { air *= 0.9; continue; }
      const kept = Math.min(1 - soil[i], air * (open[i] ? 0.02 : 0.1)), lifted = open[i] ? soil[i] * (dry ? 0.15 : 0.05) * (soft && soft[i] < 0.7 ? 0.5 : 1) : 0;
      soil[i] += kept - lifted; air += lifted - kept;
    }
  }

  // Rule 37, agave: keeps water in its leaves, so it lives on dry ground and drought does not hurt it. It flowers once, then dies.
  const AGAVE = 220;
  function store(w, age) {
    const { h, s: sea, soil } = w, { flow, to } = drain(h, sea), fit = new Uint8Array(N * N);
    const others = [w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees, w.dune, w.thorn, w.thyme].filter(Boolean);
    for (let i = 0; i < N * N; i++) if (!sea[i] && flow[i] < 8 && soil[i] >= 0.2 && soil[i] <= 0.7 && h[i] > 2 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 4) {
      let sum = 0; for (const c of others) sum += c[i]; if (sum < 0.5) fit[i] = 1;
    }
    if (!w.agave) {
      w.agave = new Float32Array(N * N); const place = [];
      for (let i = 0; i < N * N; i++) if (fit[i]) place.push(i);
      for (let k = 0; k < 5 && place.length; k++) w.agave[place.splice(Math.floor(hash(k, 7, SEED + 20110) * place.length), 1)[0]] = 0.05;
    }
    const g = w.agave, old = Float32Array.from(g), seed = j => { if (fit[j] && g[j] < 0.05) g[j] = 0.05; };
    for (let i = 0; i < N * N; i++) g[i] = sea[i] ? 0 : fit[i] ? old[i] + 0.06 * old[i] * (1 - old[i]) : old[i] * 0.95;
    for (let i = 0; i < N * N; i++) if (old[i] > 0.5 && !sea[i]) {
      for (let k = 0; k < 8; k++) seed(i + DY[k] * N + DX[k]);
      if (hash(i, age, SEED + 20111) >= 0.005) continue;
      for (let k = 0; k < 10; k++) {
        const turn = 2 * Math.PI * hash(i, age * 10 + k, SEED + 20112), far = 15 * Math.sqrt(hash(i, age * 10 + k, SEED + 20113));
        const x = Math.round(i % N + far * Math.cos(turn)), y = Math.round(((i / N) | 0) + far * Math.sin(turn));
        if (x >= 0 && y >= 0 && x < N && y < N && y * N + x !== i) seed(y * N + x);
      }
      if (!made) g[i] = 0;
    }
  }

  // Rule 45, foxes: a pair has a den and hunts rabbits up to 10 cells around it. One pair to a den.
  const FOX = 300;
  function prowl(w, age) {
    const { s: sea, rabbits: r, rats } = w, k = w.foxes ??= new Uint8Array(N * N), dens = [];   // rats: rule 46; a rat's nest is written as its cell + N * N
    const prey = i => { const all = r[i] ? [i] : []; near(i, 10, j => { if (j !== i && r[j]) all.push(j); if (rats && rats[j]) all.push(j + N * N); }); return all; };
    const apart = i => dens.every(d => Math.max(Math.abs(d % N - i % N), Math.abs(Math.floor(d / N) - Math.floor(i / N))) >= 8);
    for (let i = 0; i < N * N; i++) if (k[i]) { if (sea[i]) k[i] = 0; else dens.push(i); }
    if (!dens.length && (age - FOX) % 100 === 0) {
      let best = -1, most = 0; for (let i = 0; i < N * N; i++) if (r[i] || rats && rats[i]) { const n = prey(i).length; if (n > most) { most = n; best = i; } }
      if (best >= 0) { k[best] = 1; dens.push(best); }
    }
    for (const i of [...dens]) {
      const all = prey(i).sort((a, b) => hash(a, age, SEED + 20160) - hash(b, age, SEED + 20160)), eaten = all.slice(0, made ? 1 : 3);
      for (const j of eaten) if (j < N * N) r[j] = 0; else rats[j - N * N] = 0;
      if ((!made && eaten.length < 3 && hash(i, age, SEED + 20161) < 0.5) || hash(i, age, SEED + 20162) < 0.1) { k[i] = 0; dens.splice(dens.indexOf(i), 1); continue; }
      if (!made && all.length - eaten.length >= 15 && hash(i, age, SEED + 20163) < 0.3) {
        const free = []; near(i, 20, j => { if (!sea[j]) free.push(j); });
        let best = -1, most = 0; for (let n = 0; n < 12; n++) { const j = free[Math.floor(hash(i, age, SEED + 20164 + n) * free.length)], v = prey(j).length; if (v > most && apart(j)) { most = v; best = j; } }
        if (best >= 0) { k[best] = 1; dens.push(best); }
      }
    }
  }
  // Rule 38, snake: hunts lizards and frogs. Counted one by one, one to a cell.
  const SNAKE = 240;
  function slither(w, age) {
    const { s: sea, lizards: z, frogs: f } = w, k = w.snakes ??= new Uint8Array(N * N);
    const prey = i => { let sum = z[i] + f[i]; near(i, 5, j => { if (j !== i) sum += z[j] + f[j]; }); return sum; };
    const all = []; for (let i = 0; i < N * N; i++) if (k[i]) { if (sea[i]) k[i] = 0; else all.push(i); }
    if (!all.length && (age - SNAKE) % 100 === 0) {
      let best = -1, most = 0; for (let i = 0; i < N * N; i++) if (!sea[i] && (z[i] || f[i])) { const v = prey(i); if (v > most) { most = v; best = i; } }
      if (best >= 0) { k[best] = 1; all.push(best); let mate = -1; near(best, 1, j => { if (mate < 0 && j !== best && !sea[j]) mate = j; }); if (mate >= 0) { k[mate] = 1; all.push(mate); } }
    }
    for (const i of all) {
      const food = prey(i);
      if (food >= 2) { const left = 1 - 0.3 / food; z[i] *= left; f[i] *= left; near(i, 5, j => { if (j !== i) { z[j] *= left; f[j] *= left; } }); }
      if (hash(i, age, SEED + 20120) < (food < 2 ? made ? 0.1 : 0.3 : 0) || hash(i, age, SEED + 20121) < 0.03) { k[i] = 0; continue; }
      if (food >= 4 && hash(i, age, SEED + 20122) < (made ? 0.05 : 0.1)) {
        const free = []; near(i, 8, j => { if (!sea[j] && !k[j]) free.push(j); });
        if (free.length) k[free[Math.floor(hash(i, age, SEED + 20123) * free.length)]] = 1;
      }
      let to = i, most = prey(i); near(i, 3, j => { if (!sea[j] && !k[j]) { const v = prey(j); if (v > most) { most = v; to = j; } } });
      if (to !== i) { k[i] = 0; k[to] = 1; }
    }
  }

  // Rule 39, light: one rule for all plants. The taller ones take the light first; what has too little of it thins out.
  function shade(w) {
    const layers = [w.trees, w.thorn, w.bush, w.heather, w.agave, w.dune, w.plants, w.thyme, w.stonecrop, w.moss, w.lichen];
    for (let i = 0; i < N * N; i++) if (!w.s[i]) {
      let light = 1;
      for (const g of layers) if (g && g[i]) {
        const v = g[i], most = g === w.trees ? 1 : g === w.moss ? 0.5 + light / 2 : light;
        if (v > most) g[i] = v - 0.2 * (v - most);
        light = Math.max(0, light - v);
      }
    }
  }

  // Rule 40, old trees fall: a gap of nine cells opens, the dead wood rots, and the forest comes back from seed.
  function topple(w, age) {
    const { trees: t, roots, soil, s: sea } = w, down = new Set();
    for (let i = 0; i < N * N; i++) if (t[i] > 0.5 && hash(i, age, SEED + 20130) < 1 / 2000) { down.add(i); for (let k = 0; k < 8; k++) down.add(i + DY[k] * N + DX[k]); }
    for (const i of down) if (!sea[i]) { t[i] = roots[i] = 0; soil[i] += 0.1 * (1 - soil[i]); }
  }

  // Rule 41, seagrass: creeps along the sandy sea floor by the shore and calms the waves. Storms tear some out and wash it up.
  const GRASS = 60;
  function meadow(w, age) {
    const { s: sea, rock, mussels } = w, g = w.seagrass ??= new Float32Array(N * N), fit = new Uint8Array(N * N), places = [], old = [];
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = y * N + x; if (!sea[i] || rock[i] < 0.7 || (mussels && mussels[i] > 0.5)) continue;
      let shore = 0; for (let k = 0; k < 8; k++) shore += sea[i + DY[k] * N + DX[k]] ? 0 : 1;
      if (shore >= 3) { fit[i] = 1; places.push(i); }
    }
    for (let i = 0; i < N * N; i++) if (g[i]) { if (fit[i]) { if (g[i] > 0.5) old.push(i); g[i] += 0.1 * (1 - g[i]); } else g[i] = 0; }
    if (places.length && !g.some(v => v > 0)) g[places[Math.floor(hash(age, 3, SEED + 20140) * places.length)]] = 0.1;
    for (const i of old) near(i, 2, j => { if (fit[j] && g[j] < 0.1) g[j] = 0.1; });
  }
  function tear(w) {
    const { s: sea, soil, seagrass: g } = w, fed = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) if (g[i]) {
      for (let k = 0; k < 8; k++) fed[i + DY[k] * N + DX[k]] = 1;
      g[i] *= made ? 0.85 : 0.7;
    }
    for (let i = 0; i < N * N; i++) if (fed[i] && !sea[i]) soil[i] += 0.05 * (1 - soil[i]);
  }

  // Rule 83, kelp: a forest in the sea on hard rock, 2 to 8 cells from land. Urchins graze it bare and starve, so forest and bare floor take turns.
  // It calms the waves on the shore within 5 cells. A storm tears some out, which feeds that shore. In a weak magnetic field its spores stray farther.
  const KELP = 980;
  function sway(w, age) {
    const { s: sea, rock, mussels } = w, k = w.kelp ??= new Float32Array(N * N), u = w.urchins ??= new Uint8Array(N * N), d = new Float32Array(N * N), fit = new Uint8Array(N * N), full = [], places = [];
    for (let i = 0; i < N * N; i++) d[i] = sea[i] ? 99 : 0;   // d: steps to land, found in two sweeps
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = y * N + x; d[i] = Math.min(d[i], d[i - 1] + 1, d[i - N] + 1, d[i - N - 1] + 1.4, d[i - N + 1] + 1.4); }
    for (let y = N - 2; y > 0; y--) for (let x = N - 2; x > 0; x--) { const i = y * N + x; d[i] = Math.min(d[i], d[i + 1] + 1, d[i + N] + 1, d[i + N + 1] + 1.4, d[i + N - 1] + 1.4); if (d[i] >= 2 && d[i] <= 8 && rock[i] <= 0.7 && !(mussels && mussels[i] > 0.5)) { fit[i] = 1; places.push(i); } }
    for (let i = 0; i < N * N; i++) if (k[i]) { if (!fit[i]) k[i] = 0; else { k[i] += 0.15 * (1 - k[i]); if (k[i] > 0.5) full.push(i); } }
    if (places.length && !k.some(v => v > 0)) k[places[Math.floor(hash(age, 5, SEED + 20500) * places.length)]] = 0.2;
    const far = Math.round(6 + 4 * (1 - field(age)));
    for (const i of full) if (hash(i, age, SEED + 20501) < 0.1) {
      const j = away(i, far, age, SEED + 20502); if (j < 0 || !fit[j] || k[j]) continue;
      let all = 0, grown = 0; near(j, 3, q => { if (fit[q]) { all++; grown += k[q] > 0.5; } }); if (grown < 0.6 * all) k[j] = 0.1;
    }
    const old = []; for (let i = 0; i < N * N; i++) if (u[i]) old.push(i);
    if (!old.length && full.length > 40 && age % 20 === 0) u[full[Math.floor(hash(age, 6, SEED + 20503) * full.length)]] = 1;
    for (const i of old) {
      if (!sea[i]) { u[i] = 0; continue; }
      if (k[i] > 0.1) { k[i] = Math.max(0, k[i] - 0.5); if (hash(i, age, SEED + 20504) < 1 / 4) { const j = away(i, 2, age, SEED + 20505); if (j >= 0 && k[j] > 0.3) u[j] = 1; } continue; }
      k[i] = 0; const next = []; near(i, 2, j => { if (k[j] > 0.3 && !u[j]) next.push(j); });
      if (next.length) { u[i] = 0; u[next[Math.floor(hash(i, age, SEED + 20506) * next.length)]] = 1; } else if (hash(i, age, SEED + 20507) < 1 / 5) u[i] = 0;
    }
    const calm = w.calm = new Uint8Array(N * N); for (const i of full) if (k[i] > 0.5) near(i, 5, j => { if (d[j] === 0) calm[j] = 1; });
  }
  function wrack(w, age) {   // after a storm
    const { h, s: sea, soil, rock, kelp: k, calm, crabs } = w, sandy = beach(h, sea, rock);
    for (let i = 0; i < N * N; i++) { k[i] *= 0.8; if (calm[i] && !sea[i]) { soil[i] += 0.05 * (1 - soil[i]); if (sandy[i] && crabs && !crabs[i] && hash(i, age, SEED + 20508) < 1 / 10) crabs[i] = 1; } }
  }

  // Rule 46, rats: they come ashore, nest where bushes, trees or shore plants feed them, gnaw seedlings and eat slow small animals.
  const RAT = 320;
  function gnaw(w, age) {
    const { s: sea, soil, plants, bush, trees, snails, bees, crabs } = w, k = w.rats ??= new Uint8Array(N * N), old = [];
    const ok = i => !sea[i] && soil[i] >= 0.3 && (bush[i] >= 0.3 || trees[i] >= 0.3 || plants[i] >= 0.5);
    const apart = i => { let free = true; near(i, 2, j => { if (k[j]) free = false; }); return free; };
    for (let i = 0; i < N * N; i++) if (k[i]) old.push(i);
    if (!old.length && (age - RAT) % 100 === 0) {
      let best = -1, least = 1e9;
      for (let i = 0; i < N * N; i++) if (ok(i)) { let d = 11; near(i, 10, j => { if (sea[j]) d = Math.min(d, Math.hypot(j % N - i % N, Math.floor(j / N) - Math.floor(i / N))); }); d += 0.5 * hash(i, age, SEED + 20180); if (d < least) { least = d; best = i; } }
      if (best >= 0) { k[best] = 1; old.push(best); }
    }
    for (const i of old) {
      if (!ok(i) || hash(i, age, SEED + 20181) < 0.2) { k[i] = 0; continue; }
      near(i, 1, j => { if (bush[j] < 0.3) bush[j] *= 0.8; if (trees[j] < 0.3) trees[j] *= 0.8; });
      near(i, 2, j => { [snails, bees, crabs].forEach((g, n) => { if (g && g[j] && hash(j, age, SEED + 20182 + n) < 0.25) g[j] = 0; }); });
      if (hash(i, age, SEED + 20185) < (made ? 0.28 : 0.4)) {
        const free = []; near(i, 6, j => { if (ok(j) && apart(j)) free.push(j); });
        if (free.length) k[free[Math.floor(hash(i, age, SEED + 20186) * free.length)]] = 1;
      }
    }
  }

  // Rule 51, sea buckthorn: a thorny shrub of low, poor ground. Its roots make soil, and where the soil gets deep it gives way.
  const THORN = 90;
  function tangle(w, age) {
    const { h, s: sea, soil } = w, t = w.thorn ??= new Float32Array(N * N), to = drain(h, sea).to;
    if (age % 10 === 0) { const seeds = birds(new Float32Array(N * N), sea, SEED + 40000 + age); for (let i = 0; i < N * N; i++) if (seeds[i] > t[i]) t[i] = seeds[i]; }
    const old = Float32Array.from(t);
    for (let i = 0; i < N * N; i++) {
      if (sea[i]) { t[i] = old[i] = 0; continue; }
      const v = old[i]; if (!v) continue;
      t[i] = soil[i] >= 0.3 && (made || soil[i] <= 0.85) && h[i] >= 1 && h[i] <= 15 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 4 ? v + 0.1 * v * (1 - v) : v * 0.9;
    }
    for (let i = 0; i < N * N; i++) if (old[i] > 0.5) near(i, 2, j => { if (!sea[j] && t[j] < 0.05) t[j] = 0.05; });
    for (let i = 0; i < N * N; i++) if (t[i]) soil[i] += 0.02 * t[i] * (1 - soil[i]);
  }

  // Rule 53, wild thyme: a low carpet of flowers on stony, open ground. Bees and butterflies use it. It makes no soil and does not hold the ground.
  const THYME = 95;
  function carpet(w, age) {
    const { h, s: sea, soil } = w, t = w.thyme ??= new Float32Array(N * N), to = drain(h, sea).to;
    if (age % 10 === 0) { const seeds = birds(new Float32Array(N * N), sea, SEED + 50000 + age); for (let i = 0; i < N * N; i++) if (seeds[i] > t[i]) t[i] = seeds[i]; }
    const old = Float32Array.from(t);
    for (let i = 0; i < N * N; i++) {
      if (sea[i]) { t[i] = old[i] = 0; continue; }
      const v = old[i]; if (!v) continue;
      t[i] = soil[i] >= 0.1 && soil[i] <= 0.7 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 4 ? v + 0.1 * v * (1 - v) : v * 0.9;
    }
    for (let i = 0; i < N * N; i++) if (old[i] > 0.5) for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; if (sea[j] === 0 && t[j] < 0.05) t[j] = 0.05; }
  }

  // Rule 50, bark beetles: they hatch in a drought where the wood is densest, fly to grown trees up to 3 cells away and kill the tree they sat in.
  const BEETLE = 380;
  function bore(w, age) {
    const { s: sea, trees, soil, roots } = w, k = w.beetles ??= new Uint8Array(N * N), dry = drought(age), wood = i => !sea[i] && trees[i] >= 0.5, there = [];
    for (let i = 0; i < N * N; i++) if (k[i]) { k[i] = 0; if (wood(i)) there.push(i); }
    if (!there.length && dry) {
      let best = -1, most = 0; for (let i = 0; i < N * N; i++) if (wood(i)) { let n = hash(i, age, SEED + 20210); near(i, 3, j => { n += wood(j); }); if (n > most) { most = n; best = i; } }
      if (best >= 0) k[best] = 1;
      return;
    }
    const old = new Set(there);
    for (const i of there) near(i, 3, j => { if (!old.has(j) && wood(j) && hash(j, age * 7 + i, SEED + 20211) < (dry ? 1 / 5 : 1 / 16) * (made ? 0.5 : 1)) k[j] = 1; });
    for (const i of there) { if (w.nuts && w.nuts[i]) continue; trees[i] = 0; if (roots) roots[i] = 0; soil[i] = Math.min(1, soil[i] + 0.1); }
  }

  // Rule 62, drifters: an artificial being like the Orbium of Lenia glides over the sea, one in every age, and ends where it meets land.
  // What is left of it feeds the shore, and a shore crab may start there. A weak magnetic field bends its way (an assumption of this island).
  const DRIFT = 560;
  function strand(w, age) {
    const { h, s: sea, rock, soil } = w, r = n => hash(age, n, SEED + 20330), far = Math.floor(r(1) * (N - 3)) + 1, side = Math.floor(r(2) * 4);
    let x = side === 0 ? 1 : side === 1 ? N - 2 : far, y = side === 2 ? 1 : side === 3 ? N - 2 : far;
    const way = Math.atan2(N / 2 - y, N / 2 - x) + (2 * r(3) - 1) * Math.PI / 6 + (2 * r(4) - 1) * Math.PI / 3 * (1 - field(age));
    while (x >= 1 && y >= 1 && x < N - 1 && y < N - 1) {
      const i = Math.round(y) * N + Math.round(x);
      if (!sea[i]) {
        const fit = beach(h, sea, rock), shore = []; w.stranded = (w.stranded || 0) + 1;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const j = i + b * N + a; if (sea[j]) continue; soil[j] += 0.1 * (1 - soil[j]); if (fit[j]) shore.push(j); }
        if (shore.length && w.crabs) w.crabs[shore[Math.floor(r(5) * shore.length)]] = 1;
        return;
      }
      x += 0.5 * Math.cos(way); y += 0.5 * Math.sin(way);
    }
  }

  // Rule 63, programs that evolve, after an idea from Avida: a list of eight commands that lives in a cell, carries them all out in every age and copies itself with mistakes.
  // w.programs holds the lists, four bits for a command, and 0 where there is none; w.power holds their energy.
  const PROGRAM = 580, COMMANDS = ['sun', 'dig', 'mend', 'step', 'copy', 'steal', 'guard', 'share', 'rest'], FIRST = 0x59991111;
  const command = (list, n) => list >>> 4 * n & 15, carries = (list, c) => { for (let n = 0; n < 8; n++) if (command(list, n) === c) return true; return false; };
  function compute(w, age, wage) {
    const { s: sea, soil } = w, p = w.programs ??= new Uint32Array(N * N), e = w.power ??= new Float32Array(N * N);
    const slip = (2 - field(age)) / 40, dark = i => w.trees[i] > 0.5 || w.bush[i] > 0.5 || (w.thorn && w.thorn[i] > 0.5), free = i => !sea[i] && !p[i] && !(w.ponds && w.ponds[i]);
    let there = []; for (let i = 0; i < N * N; i++) if (p[i]) { if (sea[i] || (w.ponds && w.ponds[i])) p[i] = e[i] = 0; else there.push(i); }
    if (!there.length && (age - PROGRAM) % 100 === 0) {
      const open = []; for (let i = 0; i < N * N; i++) if (free(i) && !dark(i)) open.push(i);
      for (let n = 0; n < 20 && open.length; n++) { const i = open[Math.floor(hash(n, age, SEED + 20340) * open.length)]; if (!p[i]) { p[i] = FIRST; e[i] = 4; there.push(i); } }
    }
    const turn = new Map(there.map(i => [i, hash(i, age, SEED + 20341)])), moved = new Set();
    there.sort((a, b) => turn.get(a) - turn.get(b));
    for (const start of there) {
      if (!p[start] || moved.has(start)) continue;   // robbed of everything, or a program that came here in this age
      let i = start, draw = 0; const list = p[i], roll = () => hash(start * 32 + draw++, age, SEED + 20342);
      const beside = ok => { const all = []; for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; if (ok(j)) all.push(j); } return all; }, one = all => all[Math.floor(roll() * all.length)];
      e[i] -= 1;
      for (let n = 0; n < 8; n++) {
        const c = command(list, n); if (c === 9) continue;
        e[i] -= 0.1;
        if (c === 1) e[i] += (dark(i) ? 0.2 : 1) / (1 + 0.5 * beside(j => p[j]).length);
        else if (c === 2) { e[i] += 0.5 * soil[i]; soil[i] *= 0.995; }
        else if (c === 3) { if (e[i] >= 1) { e[i] -= 1; soil[i] += 0.02 * (1 - soil[i]); if (wage) e[i] += wage(i); } }
        else if (c === 4) { const all = beside(free); if (all.length) { const j = one(all); p[j] = list; e[j] = e[i]; p[i] = e[i] = 0; moved.delete(i); i = j; moved.add(i); } }
        else if (c === 5) {
          const all = e[i] >= 8 ? beside(free) : []; if (!all.length) continue;
          const j = one(all); let next = 0;
          for (let m = 0; m < 8; m++) next = (next | (roll() < slip ? 1 + Math.floor(roll() * 9) : command(list, m)) << 4 * m) >>> 0;
          p[j] = next; e[j] = e[i] /= 2; moved.add(j);
        }
        else if (c === 6) { const all = beside(j => p[j]); if (!all.length) continue; const j = one(all); if (carries(p[j], 7)) e[i] -= 0.5; else { const got = Math.max(0, Math.min(1, e[j])); e[j] -= got; e[i] += got; } }
        else if (c === 8) { const all = beside(j => p[j] === list && e[j] < e[i] - 1); if (all.length && e[i] >= 1) { e[i] -= 1; e[one(all)] += 1; } }
      }
      if (e[i] <= 0 || roll() < 1 / 30) p[i] = e[i] = 0;
    }
  }

  // Rule 64, slime mould: a single large cell without a brain. It creeps over damp ground, eats programs, keeps the strands that carry food and gives up the rest.
  const SLIME = 600;
  function ooze(w, age) {
    const { h, s: sea, soil, programs: p, trees, moss, ponds } = w, z = w.slime ??= new Float32Array(N * N), spores = w.spores ??= new Uint8Array(N * N), { flow } = drain(h, sea), wet = new Uint8Array(N * N), ate = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) if (!sea[i] && flow[i] > 45 || ponds && ponds[i]) near(i, 2, j => { wet[j] = 1; });
    const damp = i => !sea[i] && !(ponds && ponds[i]) && (wet[i] || trees[i] > 0.5 || moss[i] > 0.5), food = i => { let n = 0; near(i, 2, j => { if (p[j]) n++; }); return n; };
    let there = []; for (let i = 0; i < N * N; i++) if (z[i]) { if (damp(i)) there.push(i); else { z[i] = 0; if (!sea[i]) spores[i] = 1; } }
    for (let i = 0; i < N * N; i++) if (spores[i]) {   // where slime ends it leaves spores, which sleep until there is food
      if (sea[i] || hash(i, age, SEED + 20354) < 1 / 50) spores[i] = 0;
      else if (!z[i] && damp(i) && hash(i, age, SEED + 20355) < 1 / 10 && food(i) >= 2) { spores[i] = 0; z[i] = 0.5; there.push(i); }
    }
    if (!there.length && (age - SLIME) % 100 === 0) {
      let at = -1, best = -1; for (let i = 0; i < N * N; i++) if (damp(i) && food(i)) { const v = hash(i, age, SEED + 20350); if (v > best) { best = v; at = i; } }
      if (at >= 0) { z[at] = 0.5; there.push(at); }
    }
    for (const i of there) near(i, 1, j => {
      if (!p[j] || hash(i, age * 7 + (j - i), SEED + 20351) >= 0.5) return;
      p[j] = w.power[j] = 0; soil[j] += 0.02 * (1 - soil[j]); z[i] = Math.min(1, z[i] + 0.5); ate[i] = 1;
    });
    const was = z.slice();
    for (const i of there) { let sum = was[i], n = 1; for (let k = 0; k < 8; k++) { const v = was[i + DY[k] * N + DX[k]]; if (v) { sum += v; n++; } } z[i] = sum / n; }
    for (const i of there) {
      if (!ate[i]) z[i] *= [1, N, N + 1, N - 1].some(d => was[i + d] && was[i - d]) ? 0.95 : 0.8;
      if (drought(age)) z[i] *= 0.5;
      if (z[i] < 0.05) { z[i] = 0; spores[i] = 1; }
    }
    for (const i of there) if (z[i] >= 0.5) {
      const all = []; for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; if (!z[j] && damp(j)) all.push(j); }
      if (!all.length) continue;
      const j = hash(i, age, SEED + 20352) < 0.5 * (1 - field(age)) ? all[Math.floor(hash(i, age, SEED + 20353) * all.length)] : all.reduce((a, b) => food(b) > food(a) ? b : a);
      z[j] = z[i] /= 2;
    }
  }

  // Rule 65, flatworms: up to 20 in a pond cell. What cuts them makes more of them, and in a weak magnetic field some grow back with two heads (an assumption of this island).
  const FLATWORM = 620;
  function regrow(w, age) {
    const p = w.ponds, one = w.flatworms ??= new Uint8Array(N * N), two = w.twoheads ??= new Uint8Array(N * N), slip = 0.3 * (1 - field(age)), feet = [w.goats, w.rabbits, w.frogs, w.salamanders].filter(Boolean);
    const pools = []; let any = false;
    for (let i = 0; i < N * N; i++) if (p[i]) { pools.push(i); if (one[i] + two[i]) any = true; } else one[i] = two[i] = 0;
    if (!any && pools.length && (age - FLATWORM) % 100 === 0) one[pools[Math.floor(hash(0, age, SEED + 20360) * pools.length)]] = 2;
    const move = (i, j, roll) => { if (one[j] + two[j] >= 20) return; const from = roll * (one[i] + two[i]) < two[i] ? two : one; from[i]--; from[j]++; };
    for (const i of pools) {
      let n = one[i] + two[i], more = 0, draw = 0; if (!n) continue;
      const roll = () => hash(i * 128 + draw++, age, SEED + 20361);
      for (const young of [w.tadpoles, w.larvae]) if (young && young[i] && roll() < n / (n + 10)) { young[i] = 0; more++; }
      near(i, 2, j => { for (const f of feet) if (f[j] && roll() < 0.5) more++; });
      for (; more > 0 && one[i] + two[i] < 20; more--) if (roll() * (one[i] + two[i]) < two[i] || roll() < slip) two[i]++; else one[i]++;
      for (let k = one[i]; k > 0; k--) if (roll() < 0.1) one[i]--;
      for (let k = two[i]; k > 0; k--) if (roll() < 0.2) two[i]--;
      n = one[i] + two[i];
      if (n >= 4) { const all = []; for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; if (p[j]) all.push(j); } if (all.length) move(i, all[Math.floor(roll() * all.length)], roll()); }
      if (n >= 10 && roll() < 1 / 20) { const all = pools.filter(j => j !== i && Math.hypot(j % N - i % N, Math.floor(j / N) - Math.floor(i / N)) <= 20); if (all.length) move(i, all[Math.floor(roll() * all.length)], roll()); }
    }
  }

  // Rule 66, xenobots: clumps of living cells that gather loose sand near the shore. From what they gather come new ones, and full piles beside the land become land.
  // bare: every layer that must start empty on new land, as in settleSand.
  const XENOBOT = 640;
  function gather(w, age, bare) {
    const { h, s: sea, rock, sand } = w, b = w.xenobots ??= new Uint8Array(N * N), coast = new Uint8Array(N * N), grip = 0.05 * (1 - (1 - field(age)) / 3), wild = storm(age);
    const around = (i, f) => { for (let k = 0; k < 8; k++) f(i + DY[k] * N + DX[k]); }, touching = i => { let n = 0; around(i, j => { if (!sea[j]) n++; }); return n; };
    for (let i = 0; i < N * N; i++) if (!sea[i]) near(i, 3, j => { const x = j % N, y = (j - x) / N; if (sea[j] && x > 1 && y > 1 && x < N - 2 && y < N - 2) coast[j] = 1; });
    if (wild) for (let i = 0; i < N * N; i++) if (coast[i] && sand[i] >= 1) { const all = []; around(i, j => { if (sea[j]) all.push(j); }); for (const j of all) sand[j] += sand[i] / 2 / all.length; if (all.length) sand[i] /= 2; }
    let there = []; for (let i = 0; i < N * N; i++) if (b[i]) {
      if (!coast[i]) { b[i] = 0; continue; }
      if (wild) for (let k = b[i]; k > 0; k--) if (hash(i * 8 + k, age, SEED + 20370) < 0.8) b[i]--;
      if (b[i]) there.push(i);
    }
    if (!there.length && (age - XENOBOT) % 100 === 0) {
      let at = -1, most = 0; for (let i = 0; i < N * N; i++) if (coast[i] && touching(i)) { let sum = 0; around(i, j => { if (sea[j] && sand[j] < 1) sum += sand[j]; }); if (sum > most) { most = sum; at = i; } }
      if (at >= 0) { b[at] = 5; there.push(at); }
    }
    const young = [];
    for (const i of there) {
      let got = 0, draw = 0; const roll = () => hash(i * 32 + draw++, age, SEED + 20371), from = Math.floor(roll() * 8);
      const want = Math.max(0, Math.min(grip * b[i], 1 - sand[i]));
      for (let k = 0; k < 8 && got < want; k++) { const j = i + DY[k + from & 7] * N + DX[k + from & 7]; if (!sea[j] || sand[j] >= 1) continue; const take = Math.min(sand[j], want - got); sand[j] -= take; got += take; }
      if (want - got < 1e-6 && sand[i] + got > 1 - 1e-6) sand[i] = 1; else sand[i] += got;
      for (let k = b[i]; k > 0; k--) if (roll() < 0.5) b[i]--;
      for (let k = Math.floor(got / grip + 1e-4); k > 0; k--) { const all = [i]; around(i, j => { if (coast[j]) all.push(j); }); young.push(all[Math.floor(roll() * all.length)]); }
    }
    for (const j of young) if (b[j] < 5) b[j]++;
    let made = 0;
    for (const i of there) if (sea[i] && sand[i] >= 1 && touching(i) >= 2) { sea[i] = 0; h[i] = 1; rock[i] = 1.5; sand[i] = 0; b[i] = 0; made++; for (const c of bare) if (c) c[i] = 0; }
    if (made) last = null;
    w.gathered = (w.gathered || 0) + made;
  }

  // Rule 67, robots with the wiring of a worm: touched in front they back away, and when a smell gets weaker they turn about. The smell is that of deep soil, and there they plant trees.
  // w.wired is a grid with 1 + the seeds a robot carries, and w.ways the direction of each.
  const WIRED = 660, ROUND = [0, 4, 2, 6, 1, 7, 3, 5];   // the 8 directions of DX and DY in a circle
  function steer(w, age) {
    const { h, s: sea, soil, rock, trees, ponds } = w, b = w.wired ??= new Uint8Array(N * N), ways = w.ways ??= new Uint8Array(N * N), dull = (1 - field(age)) / 3;
    let there = []; for (let i = 0; i < N * N; i++) if (b[i]) { if (sea[i] || hash(i, age, SEED + 20380) < 1 / 200) b[i] = 0; else there.push(i); }
    if (there.length < 12 && age % 20 === 0) {
      const sandy = beach(h, sea, rock), all = []; for (let i = 0; i < N * N; i++) if (sandy[i] && !b[i]) all.push(i);
      if (all.length) { const i = all[Math.floor(hash(0, age, SEED + 20381) * all.length)]; b[i] = 1; ways[i] = Math.floor(hash(1, age, SEED + 20381) * 8); there.push(i); }
    }
    for (const start of there) {
      let i = start, way = ways[i], seeds = b[i] - 1, smell = soil[i], draw = 0; const roll = () => hash(start * 128 + draw++, age, SEED + 20382); b[i] = 0;
      for (let n = 0; n < 40; n++) {
        const j = i + DY[ROUND[way]] * N + DX[ROUND[way]];
        if (sea[j] || (ponds && ponds[j]) || b[j] || Math.abs(h[j] - h[i]) > 4) { way = way + 3 + Math.floor(roll() * 3) & 7; continue; }
        i = j;
        const stronger = roll() < dull ? roll() < 0.5 : soil[i] > smell; smell = soil[i];
        if (!stronger && roll() < 0.5) way = Math.floor(roll() * 8);
        if (trees[i] > 0.5) seeds = 5;
        else if (seeds && soil[i] >= 0.8 && [trees, w.bush, w.thorn].every(c => !c || c[i] <= 0.3)) { trees[i] = Math.max(trees[i], 0.15); seeds--; w.seedlings = (w.seedlings || 0) + 1; }
      }
      b[i] = seeds + 1; ways[i] = way;
    }
  }

  // Rule 68, rememberers: standing stones that know which plants they have seen, tell each other, and plant again what is missing.
  // w.memory: 1 << 15 for a rememberer, and one bit for each kind that it knows.
  const MEMORY = 680, KNOWN = ['plants', 'stonecrop', 'moss', 'heather', 'lichen', 'bush', 'trees', 'agave', 'thorn', 'thyme'];
  function remember(w, age) {
    const { s: sea, ponds } = w, m = w.memory ??= new Uint16Array(N * N), kinds = KNOWN.map(k => w[k]), wrong = (1 - field(age)) / 3, apart = (i, j) => Math.hypot(i % N - j % N, Math.floor(i / N) - Math.floor(j / N));
    const there = []; for (let i = 0; i < N * N; i++) if (m[i]) { if (sea[i] || hash(i, age, SEED + 20390) < 1 / 1000) m[i] = 0; else there.push(i); }
    if (there.length < 24 && (age - MEMORY) % 25 === 0) {
      const all = []; for (let i = 0; i < N * N; i++) if (!sea[i] && !(ponds && ponds[i]) && there.every(j => apart(i, j) >= 12)) all.push(i);
      if (all.length) { const i = all[Math.floor(hash(0, age, SEED + 20391) * all.length)]; m[i] = 1 << 15; there.push(i); }
    }
    for (const i of there) {
      let draw = 0; const roll = () => hash(i * 128 + draw++, age, SEED + 20392), seen = kinds.map(() => false), open = [];
      near(i, 5, j => { if (sea[j]) return; let sum = 0; kinds.forEach((c, k) => { if (c) { sum += c[j]; if (c[j] > 0.3) seen[k] = true; } }); if (sum < 0.3 && !(ponds && ponds[j])) open.push(j); });
      kinds.forEach((c, k) => {
        if (seen[k]) m[i] |= 1 << k;
        else if (m[i] >> k & 1) {
          if (roll() < 1 / 300) m[i] &= ~(1 << k);
          else if (c && open.length && roll() < 1 / 5) { const j = open[Math.floor(roll() * open.length)]; c[j] = Math.max(c[j], 0.1); w.recalled = (w.recalled || 0) + 1; }
        }
      });
      if (roll() < 1 / 20) {
        let to = -1; for (const j of there) if (j !== i && apart(i, j) <= 60 && (to < 0 || apart(i, j) < apart(i, to))) to = j;
        const news = to < 0 ? [] : KNOWN.map((_, k) => k).filter(k => m[i] >> k & 1 && !(m[to] >> k & 1));
        if (news.length) m[to] |= 1 << (roll() < wrong ? Math.floor(roll() * KNOWN.length) : news[Math.floor(roll() * news.length)]);
      }
    }
  }

  // Rule 74, damkeepers: robots after the beaver. They lay ground from the river bed on a dam, so that water stands behind it.
  // w.keepers: 1 where one stands. w.dammed counts the ground they have moved.
  // Rule 75, basins: they look for the flattest stretch and dig a basin with a level floor, half a measure below the cell that the water leaves by. The ground goes on the bank.
  const DAM = 800, BASIN = 820;
  function dam(w, age, basin) {
    const { h, s: sea } = w, m = w.keepers ??= new Uint8Array(N * N), miss = (1 - field(age)) / 3, { flow, to } = drain(h, sea), there = [];
    for (let i = 0; i < N * N; i++) if (m[i]) { if (sea[i] || hash(i, age, SEED + 20410) < 1 / 300) m[i] = 0; else there.push(i); }
    const site = n => {   // a river cell by chance, far enough from the other robots
      const all = []; for (let i = 0; i < N * N; i++) if (!sea[i] && flow[i] >= 40 && there.every(j => Math.hypot(i % N - j % N, Math.floor(i / N) - Math.floor(j / N)) >= 10)) all.push(i);
      if (basin) {   // the flattest place that is no pond yet and not right at the sea
        let best = -1, least = Infinity;
        for (const i of all) { const drop = h[i] - h[to[i]]; if (!sea[to[i]] && !(w.ponds && w.ponds[i]) && h[to[i]] > 1 && drop < least) { least = drop; best = i; } }
        return best;
      }
      return all.length ? all[Math.floor(hash(n, age, SEED + 20411) * all.length)] : -1;
    };
    if (there.length < 24 && age % 20 === 0) { const i = site(0); if (i >= 0) { m[i] = 1; there.push(i); } }
    there.forEach((i, n) => {
      if (flow[i] < 20) { const j = site(i + 1); if (j >= 0) { m[i] = 0; m[j] = 1; there[n] = j; } return; }
      if (hash(i, age, SEED + 20412) < miss) return;
      let at = i;
      if (basin) {
        if (sea[to[i]]) return;
        const floor = Math.max(0.5, h[to[i]] - 0.5);
        for (let k = 0; k < 4; k++) {
          if (h[at] - floor > 3) break;
          let up = -1, bank = -1; for (let d = 0; d < 8; d++) { const j = at + DY[d] * N + DX[d]; if (sea[j]) continue; if (to[j] === at && (up < 0 || flow[j] > flow[up])) up = j; if (j !== to[at] && (bank < 0 || flow[j] < flow[bank])) bank = j; }
          const dig = Math.min(1, h[at] - floor); if (dig > 0 && bank >= 0) { h[at] -= dig; h[bank] += dig; w.dammed = (w.dammed || 0) + dig; }
          if (up < 0 || flow[up] < 20) break;
          at = up;
        }
        return;
      }
      for (let k = 0; k < 3; k++) {
        let up = -1; for (let d = 0; d < 8; d++) { const j = at + DY[d] * N + DX[d]; if (!sea[j] && to[j] === at && (up < 0 || flow[j] > flow[up])) up = j; }
        if (up < 0) break;
        if (h[i] - h[up] < 1 && h[up] > 1) { h[up] -= 0.1; h[i] += 0.1; w.dammed = (w.dammed || 0) + 0.1; }
        at = up;
      }
    });
    last = null;
  }

  // Rule 76, the ark keeper: a robot that remembers where each kind of animal last lived and sets 12 down there again when the kind is gone.
  // w.ark: its money, the last places of each kind, since when each is gone, and the number of releases. w.freed: the age of the last release into each cell.
  const ARK = 840, SAVED = ['mantises', 'snails', 'tortoises', 'frogs', 'snakes', 'rabbits', 'foxes', 'owls', 'cats', 'goats', 'thrushes', 'squirrels', 'bats'];
  function keep(w, age) {
    const { s: sea, ponds } = w, ark = w.ark ??= { money: 0, last: {}, gone: {}, count: 0, of: {} }, freed = w.freed ??= new Uint16Array(N * N); let draw = 0;
    const roll = () => hash(draw++, age, SEED + 20420), any = all => all[Math.floor(roll() * all.length)];
    ark.money = Math.min(400, ark.money + (w.steward ? w.steward.pick === 2 ? 25 : 5 : 10));
    for (const k of SAVED) if (w[k]) {
      const at = []; for (let i = 0; i < N * N; i++) if (w[k][i] > 0) at.push(i);
      if (at.length) { ark.last[k] = at; ark.gone[k] = 0; } else ark.gone[k] ||= age;
    }
    if (age % 20 !== 10) return;
    const missing = SAVED.filter(k => ark.gone[k] && ark.last[k]).sort((a, b) => ark.gone[a] - ark.gone[b]);
    for (const k of missing) {
      if (ark.money < 100) break;
      ark.money -= 100; ark.count++; ark.of[k] = (ark.of[k] || 0) + 1; ark.gone[k] = age;   // whether it works or not, the others come first next time
      if (roll() < (1 - field(age)) / 3) continue;
      for (let n = 0; n < 12; n++) {
        const i = any(ark.last[k]), all = []; near(i, 8, j => { if (!sea[j] && !(ponds && ponds[j]) && !w[k][j]) all.push(j); });
        if (all.length) { const j = any(all); w[k][j] = 1; freed[j] = age; }
      }
    }
  }

  // Rule 77, refuges: fenced ground that foxes, cats, rats and goats cannot enter. Small animals slip through, birds and snakes come over or under.
  // w.refuge: 1 + the number of the refuge a cell belongs to. w.fences: the middle of each.
  const REFUGE = 860;
  function fence(w, age) {
    const { s: sea } = w, at = w.fences = (w.fences ?? []).filter(i => !sea[i] && hash(i, age, SEED + 20430) >= 1 / 1000), g = w.refuge = new Uint8Array(N * N);
    if (at.length < 6 && age % 40 === 20) {   // of 200 places by chance, the one with the most kinds of animals and plants around it
      const kinds = [...GREEN, ...SAVED, 'salamanders', 'lizards', 'bees', 'butterflies', 'dormice', 'flatworms'].map(k => w[k]).filter(Boolean), land = [];
      for (let i = 0; i < N * N; i++) if (!sea[i] && at.every(j => Math.hypot(i % N - j % N, Math.floor(i / N) - Math.floor(j / N)) >= 24)) land.push(i);
      let best = -1, most = 0;
      for (let n = 0; n < 200 && land.length; n++) {
        const i = land[Math.floor(hash(n, age, SEED + 20431) * land.length)]; let ground = 0, sum = 0; near(i, 8, j => { ground += !sea[j]; });
        for (const c of kinds) { let there = false; near(i, 8, j => { if (!sea[j] && c[j] > 0.1) there = true; }); sum += there; }
        if (ground >= 150 && sum > most) { most = sum; best = i; }
      }
      if (best >= 0) at.push(best);
    }
    at.forEach((i, n) => near(i, 8, j => { if (!sea[j]) g[j] = n + 1; }));
  }
  function shut(w, kind, act) {   // while they act, nothing in a refuge is there for them, and they are not in it themselves
    const g = w.refuge, inside = []; for (let i = 0; i < N * N; i++) if (g[i]) inside.push(i);
    const hidden = [...GREEN, 'rabbits', 'rats', 'dormice', 'squirrels', 'bats', 'snails', 'crickets', 'tortoises', 'bees', 'beetles'].filter(k => k !== kind && w[k]).map(k => [w[k], inside.map(i => w[k][i])]);
    if (w[kind]) for (const i of inside) w[kind][i] = 0;
    for (const [c] of hidden) for (const i of inside) c[i] = 0;
    act();
    for (const [c, old] of hidden) inside.forEach((i, n) => { c[i] = old[n]; });
    for (const i of inside) w[kind][i] = 0;
  }

  // Rule 69, paymasters: robots that pay the programs around them for mending the soil. They change no program; what spreads is up to evolution.
  // w.paymasters: 1 + the ages that one has stood in its place. hire() returns the wage for one mending in cell i.
  const WAGE = 700;
  // Rule 70, a better contract: strict paymasters read a program first, pay none that digs, and stay where they are.
  const CONTRACT = 720;
  // Rule 71, a growing wage: strict = 2 pays more, the larger the share of mend among a program's commands to dig and to mend.
  const SCALE = 740;
  function share(list) { let dig = 0, mend = 0; for (let n = 0; n < 8; n++) { const c = command(list, n); if (c === 2) dig++; else if (c === 3) mend++; } return mend ? mend / (mend + dig) : 0; }
  // Rule 72, branches: where half of the programs around a paymaster mend and do not dig, it founds a second one and sends one of them along.
  const BRANCH = 760;
  // Rule 73, the purse: a paymaster can pay only what its solar panel and a tax on the programs around it bring in.
  const PURSE = 780;
  function hire(w, age, strict, branches, purse) {
    const { s: sea, ponds } = w, m = w.paymasters ??= new Uint8Array(N * N), miss = (1 - field(age)) / 3, firm = i => !sea[i] && !(ponds && ponds[i]) && !m[i];
    const apart = (i, j) => Math.hypot(i % N - j % N, Math.floor(i / N) - Math.floor(j / N)), there = [];
    for (let i = 0; i < N * N; i++) if (m[i]) { if (sea[i] || hash(i, age, SEED + 20400) < 1 / 500) m[i] = 0; else there.push(i); }
    there.forEach((i, n) => {
      if (strict || ++m[i] <= 100) return;
      const all = []; near(i, 15, j => { if (firm(j)) all.push(j); });
      m[i] = 1; if (all.length) { const j = all[Math.floor(hash(i, age, SEED + 20401) * all.length)]; m[i] = 0; m[j] = 1; there[n] = j; }
    });
    if (there.length < 16 && (age - WAGE) % 20 === 0) {
      const all = []; for (let i = 0; i < N * N; i++) if (firm(i) && there.every(j => apart(i, j) >= 12)) all.push(i);
      if (all.length) { const i = all[Math.floor(hash(0, age, SEED + 20402) * all.length)]; m[i] = 1; there.push(i); }
    }
    if (branches && age % 20 === 0) for (const i of there.slice()) {
      const p = w.programs, good = []; let all = 0; near(i, 5, j => { if (p[j]) { all++; if (carries(p[j], 3) && !carries(p[j], 2)) good.push(j); } });
      if (all < 8 || good.length * 2 < all) continue;
      const open = []; near(i, 15, j => { if (firm(j) && there.every(k => apart(k, j) >= 8)) open.push(j); });
      if (!open.length) continue;
      const j = open[Math.floor(hash(i, age, SEED + 20404) * open.length)], room = []; m[j] = 1; there.push(j); if (purse && w.purse) w.purse[j] = w.purse[i] /= 2;
      near(j, 1, k => { if (firm(k) && !p[k]) room.push(k); });
      if (room.length) { const k = room[Math.floor(hash(i, age, SEED + 20405) * room.length)]; p[k] = p[good[Math.floor(hash(i, age, SEED + 20406) * good.length)]]; (w.power ??= new Float32Array(N * N))[k] = 4; }
    }
    let money = null;
    if (purse) {
      money = w.purse ??= new Float32Array(N * N).fill(-1);
      for (let i = 0; i < N * N; i++) if (!m[i]) money[i] = -1; else if (money[i] < 0) money[i] = 20;
      for (const i of there) {
        money[i] += w.trees[i] > 0.5 || w.bush[i] > 0.5 || (w.thorn && w.thorn[i] > 0.5) ? 2 : 10;
        near(i, 5, j => { if (w.programs[j] && w.power[j] > 0) { const tax = w.power[j] / 10; w.power[j] -= tax; money[i] += tax; } });
      }
    }
    const boss = new Int16Array(N * N).fill(-1), left = there.map(() => 60); let calls = 0;
    there.forEach((i, n) => near(i, 5, j => { boss[j] = n; }));
    return i => { const n = boss[i]; if (n < 0 || !left[n] || (strict === 1 && carries(w.programs[i], 2)) || hash(i, age * 64 + calls++ % 64, SEED + 20403) < miss) return 0; const pay = strict === 2 ? 1.2 + 2 * share(w.programs[i]) : 2; if (money) { if (money[there[n]] < pay) return 0; money[there[n]] -= pay; } left[n]--; w.wages = (w.wages || 0) + 1; return pay; };
  }

  // Rule 49, a stone from the sky: once it leaves a bowl with a rim, bare rock around it and a burnt ring. The old rules do the rest.
  const STONE = 3000;
  function strike(w) {
    const { h, s: sea } = w, inland = i => { let ok = h[i] >= 5 && h[i] <= 30, n = 0; near(i, 8, j => { n++; if (sea[j]) ok = false; }); return ok && n === 197; };
    let at = -1, best = -1; for (let i = 0; i < N * N; i++) if (!sea[i] && inland(i)) { const v = hash(i, STONE, SEED + 20200); if (v > best) { best = v; at = i; } }
    if (at < 0) return;
    w.stone = at;
    const kinds = Object.keys(w).filter(k => w[k] && w[k].length === N * N && !['h', 's', 'rock', 'ponds', 'burnt', 'mussels', 'seagrass'].includes(k)), green = kinds.filter(k => GREEN.includes(k)), ground = ['soil', 'film', 'sand', 'roots', 'worms'], beasts = kinds.filter(k => !GREEN.includes(k) && !ground.includes(k));
    near(at, 16, j => {
      const d = Math.hypot(j % N - at % N, Math.floor(j / N) - Math.floor(at / N)); if (d > 16 || sea[j]) return;
      if (d < 6) h[j] = Math.max(0.5, h[j] - 6 * (1 - d * d / 36)); else if (d <= 8) h[j] += 2;
      if (d <= 8) for (const k of kinds) w[k][j] = 0;
      else { for (const k of green) w[k][j] *= 0.1; if (hash(j, STONE, SEED + 20201) >= 0.25) for (const k of beasts) w[k][j] = 0; }
    });
  }
  // How far the middle of the bowl lies below its rim.
  function bowl(w) { if (!(w.stone >= 0)) return ''; let n = 0, t = 0; near(w.stone, 8, j => { const d = Math.hypot(j % N - w.stone % N, Math.floor(j / N) - Math.floor(w.stone / N)); if (d >= 6 && d <= 8) { n++; t += w.h[j]; } }); return t / n - w.h[w.stone]; }

  // Rule 48, threads under the wood: fungi join the roots, and grown trees feed young ones at most 2 cells away until they are out of reach.
  const THREADS = 360;
  function feed(w) {
    const { h, s: sea, soil, trees } = w, to = drain(h, sea).to, grown = [];
    for (let i = 0; i < N * N; i++) if (!sea[i] && trees[i] >= 0.5) grown.push(i);
    const fed = new Uint8Array(N * N); for (const i of grown) near(i, 2, j => { fed[j] = 1; });
    for (let i = 0; i < N * N; i++) if (fed[i] && !sea[i] && trees[i] > 0 && trees[i] < 0.3 && soil[i] >= 0.8 && h[i] >= 3 && h[i] <= 35 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 3) trees[i] = Math.min(0.3, trees[i] + 0.02);
  }

  // Rules 58 to 60, small mammals. lodge keeps the places that are still good, brings six pairs every 100 ages while there is none, and lists them.
  function lodge(k, ok, since, age, salt) {
    const old = []; for (let i = 0; i < N * N; i++) if (k[i]) { if (ok(i)) old.push(i); else k[i] = 0; }
    if (!old.length && (age - since) % 100 === 0) {
      let from = -1, low = 2; for (let i = 0; i < N * N; i++) { const v = hash(i, age, SEED + salt); if (v < low && ok(i)) { low = v; from = i; } }
      const free = []; if (from >= 0) near(from, 8, j => { if (ok(j)) free.push([hash(j, age, SEED + salt), j]); });
      for (const [, j] of free.sort((p, q) => p[0] - q[0]).slice(0, 6)) { k[j] = 1; old.push(j); }
    }
    return old;
  }
  function split(k, ok, i, reach, apart, at) {   // a young pair looks at 12 places in reach and takes the first that is good and free
    const start = Math.floor(at * 1e6), free = []; near(i, reach, j => { free.push(j); });
    for (let n = 0; n < 12; n++) { const j = free[(start + n * 97) % free.length]; if (!ok(j)) continue; let alone = true; near(j, apart, q => { if (k[q]) alone = false; }); if (alone) { k[j] = 1; return; } }
  }
  // Rule 78, nut trees with helpful genes: bark beetles cannot kill them and they stand a drought. Near their nuts squirrels and dormice live longer, and squirrels need less wood and bury the nuts.
  // w.nuts: 1 where the tree is a nut tree.
  const NUT = 880;
  const fed = (w, i) => { let food = false; if (w.nuts) near(i, 5, j => { if (w.nuts[j] && w.trees[j] > 0.5) food = true; }); return food; };
  function bear(w, age) {
    const { s: sea, trees } = w, k = w.nuts;
    if (!k) {
      w.nuts = new Uint8Array(N * N); const wood = []; for (let i = 0; i < N * N; i++) if (!sea[i] && trees[i] > 0.5) wood.push(i);
      for (let n = 0; n < 200 && wood.length; n++) w.nuts[wood[Math.floor(hash(n, age, SEED + 20440) * wood.length)]] = 1;
      return;
    }
    for (let i = 0; i < N * N; i++) if (k[i]) {
      if (sea[i] || trees[i] < 0.03) { k[i] = 0; continue; }
      if (hash(i, age, SEED + 20441) < 1 / 300) { k[i] = 0; trees[i] = 0; continue; }   // old age
      if (trees[i] > 0.5 && hash(i, age, SEED + 20442) < 1 / 20) { const j = away(i, 3, age, SEED + 20443); if (j >= 0 && !sea[j] && trees[j] < 0.3 && !(w.rats && w.rats[j])) { trees[j] = Math.max(trees[j], 0.05); k[j] = 1; } }
    }
  }

  // Rule 79, nut planters: 20 robots walk the woods with nuts and look before they plant. A nut goes only on ground where a tree can grow,
  // and only while fewer than 2 nut trees stand on such ground within 6 cells. In a weak magnetic field they work less.
  const GRAFT = 900;
  function graft(w, age) {
    const { h, s: sea, soil, trees } = w, k = w.nuts, to = drain(h, sea).to;
    const good = i => !sea[i] && soil[i] >= 0.8 && h[i] >= 3 && h[i] <= 35 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 3;
    if (!w.planters) { const wood = [...k.keys()].filter(i => k[i] && good(i)); w.planters = []; for (let n = 0; n < 20 && wood.length; n++) w.planters.push(wood[Math.floor(hash(n, age, SEED + 20450) * wood.length)]); }
    w.planters = w.planters.map((i, n) => {
      const j = away(i, 12, age * 32 + n, SEED + 20451); if (j >= 0 && !sea[j]) i = j;
      if (hash(n, age, SEED + 20453) > field(age)) return i;
      let nuts = 0; const free = []; near(i, 6, c => { if (!good(c)) return; if (k[c]) nuts++; else if (trees[c] < 0.3 && !(w.rats && w.rats[c])) free.push(c); });
      if (nuts < 2 && free.length) { const c = free[Math.floor(hash(n, age, SEED + 20454) * free.length)]; k[c] = 1; trees[c] = Math.max(trees[c], 0.05); w.planted = (w.planted || 0) + 1; }
      return i;
    });
  }

  // Rule 84, the steward: a small AI. Every 40 ages it reads five senses (green ground, water, kinds alive, forest, few rats) and finds the worst one.
  // Then it sends one of four crews to work harder: damkeepers, rememberers, the ark keeper or the nut planters. The work of all four together stays the same.
  // It is told nothing about what they do. It learns from how the five senses change: a table of 5 needs by 4 crews, one time in seven it tries something else.
  // w.stewardry: 'chance' lets it choose blindly, to see what learning is worth.
  const STEWARD = 940;
  function senses(w) {
    const { s: sea } = w; let land = 0, green = 0, water = 0, wood = 0, rats = 0; const covers = GREEN.map(k => w[k]).filter(Boolean);
    for (let i = 0; i < N * N; i++) { if (sea[i]) continue; land++; if (w.ponds && w.ponds[i]) water++; if (w.trees && w.trees[i] > 0.5) wood++; if (w.rats && w.rats[i]) rats++; let sum = 0; for (const c of covers) sum += c[i]; if (sum >= 0.3) green++; }
    const alive = SAVED.filter(k => w[k] && w[k].some(v => v > 0)).length, cap = v => Math.max(0, Math.min(1, v));
    return [cap(1 - (1 - green / land) / 0.4), cap(water / 100), alive / SAVED.length, cap(wood / land / 0.35), cap(1 - rats / 300)];
  }
  function guide(w, age) {
    const o = w.steward ??= { table: Array.from({ length: 5 }, () => [0, 0, 0, 0]), pick: -1, need: -1, health: 0, turns: 0, chosen: [0, 0, 0, 0], log: [] };
    if (age % 40 !== 0) return;
    const now = senses(w), health = now.reduce((x, y) => x + y) / 5;
    if (o.pick >= 0) { const row = o.table[o.need].slice(); row[o.pick] += 0.25 * (100 * (health - o.health + now[o.need] - o.now[o.need]) - row[o.pick]); o.table = o.table.map((x, n) => n === o.need ? row : x); }
    const need = now.indexOf(Math.min(...now)), roll = n => hash(n, age * 16 + (w.place ?? 0), SEED + 20520), row = o.table[need];
    let pick = Math.floor(4 * roll(1)); if (w.stewardry !== 'chance' && roll(0) > 1 / 7) { const best = Math.max(...row), tops = row.map((v, n) => v === best ? n : -1).filter(n => n >= 0); pick = tops[Math.floor(roll(2) * tops.length)]; }
    w.steward = { ...o, need, pick, health, now, turns: o.turns + 1, chosen: o.chosen.map((v, n) => v + (n === pick)) };
  }

  function agree(w, tables) { const o = w.steward; w.steward = { ...o, table: o.table.map((row, n) => row.map((v, k) => v + 0.2 * (tables.reduce((x, t) => x + t[n][k], 0) / tables.length - v))) }; }   // what the stewards of all islands have learned, a fifth of the way

  // Rule 80, neighbours: the 13 rock patterns are 13 islands in a ring in one sea. After a storm driftwood carries small animals from a wooded shore
  // to one of the two islands next door, and the wind carries fliers. Half of it is lost at sea. Frogs and salamanders cannot stand salt water.
  // leave() takes them off one island; come() sets them down on the next. Whoever runs the islands carries the list across.
  const RING = 920, RAFTERS = ['mantises', 'snails', 'tortoises', 'lizards', 'snakes', 'rats', 'dormice', 'squirrels'], FLIERS = ['bees', 'butterflies', 'owls', 'thrushes', 'bats'];
  function leave(w) {   // gives [side, 'raft' or 'wind', kinds]: side -1 is the island before, 1 the one after
    const { s: sea, age } = w, out = [], shore = [], land = []; if (age < RING || !storm(age)) return out;
    for (let i = 0; i < N * N; i++) if (!sea[i]) { land.push(i); let wet = false, wood = false; near(i, 1, j => { if (sea[j]) wet = true; }); if (wet) { near(i, 3, j => { if (w.trees[j] > 0.5 || w.bush[j] > 0.5) wood = true; }); if (wood) shore.push(i); } }
    for (let n = 0; n < 16; n++) {
      const raft = n < 8, from = raft ? shore : land; if (!from.length) continue;
      const i = from[Math.floor(hash(n, age, SEED + 20460) * from.length)], kinds = [];
      for (const k of raft ? RAFTERS : FLIERS) if (w[k]) { let at = -1; near(i, raft ? 3 : 8, j => { if (at < 0 && w[k][j] > 0) at = j; }); if (at >= 0) { w[k][at] = 0; kinds.push(k); } }
      if (kinds.length && hash(n, age, SEED + 20461) < 0.5) out.push([hash(n, age, SEED + 20462) < 0.5 ? -1 : 1, raft ? 'raft' : 'wind', kinds]);
    }
    return out;
  }
  function come(w, cargo) {   // cargo: [[how, kinds], ...], always in the same order
    const { s: sea, age } = w, shore = []; let draw = 0; const roll = () => hash(draw++, age, SEED + 20463);
    for (let i = 0; i < N * N; i++) if (!sea[i]) { let wet = false; near(i, 1, j => { if (sea[j]) wet = true; }); if (wet) shore.push(i); }
    w.landed ??= {}; w.landfall = []; w.came = age; if (!shore.length) return;
    for (const [how, kinds] of cargo) {
      const i = shore[Math.floor(roll() * shore.length)]; w.landfall.push(i);
      for (const k of kinds) { const all = []; near(i, how === 'raft' ? 3 : 12, j => { if (!sea[j] && !(w.ponds && w.ponds[j]) && !w[k]?.[j]) all.push(j); }); if (all.length && w[k]) { w[k][all[Math.floor(roll() * all.length)]] = 1; w.landed[k] = (w.landed[k] || 0) + 1; } }
    }
  }

  // Rule 81, beacons: the ark keeper retires, and nothing is made from nothing any more. Every 20 ages each island in turn calls for the kind of animal
  // it has missed longest. The nearest island up to 4 places round the ring that has at least 2 sends half of them, at most 6. In a weak magnetic field a call can be misheard.
  // want() says what an island has and misses; match() pairs callers and givers; take() and put() move the animals. Whoever runs the islands carries the lists.
  const BEACON = 940, calling = age => age >= BEACON && age % 20 === 10;
  function want(w) {
    const gone = w.gone ??= {}, last = w.lastseen ??= {}, has = {};
    for (const k of SAVED) { const at = []; if (w[k]) for (let i = 0; i < N * N; i++) if (w[k][i] > 0) at.push(i); has[k] = at.length; if (at.length) { last[k] = at; gone[k] = 0; } else gone[k] ||= w.age; }
    return { has, gone: { ...gone } };
  }
  function match(all, age) {   // all: what want() said on every island, in order. Gives [from, to, kind, number]
    const out = [], M = all.length, have = all.map(o => ({ ...o.has }));
    for (let p = 0; p < M; p++) {
      const gone = all[p].gone, missing = SAVED.filter(k => gone[k]).sort((a, b) => gone[a] - gone[b]), side = hash(p, age, SEED + 20470) < 0.5 ? 1 : -1;
      search: for (const k of missing) for (let d = 1; d <= 4; d++) for (const s of [side, -side]) {
        const q = (p + s * d + M) % M; if (have[q][k] < 2) continue;
        let kind = k; if (hash(p, age, SEED + 20471) < (1 - field(age)) / 3) { const others = SAVED.filter(v => have[q][v] >= 2); kind = others[Math.floor(hash(p, age, SEED + 20472) * others.length)]; }
        const n = Math.min(6, Math.floor(have[q][kind] / 2)); have[q][kind] -= n; out.push([q, p, kind, n]); break search;
      }
    }
    return out;
  }
  function take(w, kind, n) { const at = []; for (let i = 0; i < N * N; i++) if (w[kind][i] > 0) at.push([hash(i, w.age, SEED + 20473), i]); at.sort((a, b) => a[0] - b[0]).slice(0, n).forEach(([, i]) => { w[kind][i] = 0; }); }
  function put(w, kind, n) {   // near a place where the kind once lived here; if it never did, anywhere on land
    const { s: sea } = w, free = j => !sea[j] && !(w.ponds && w.ponds[j]) && !w[kind][j], freed = w.freed ??= new Uint16Array(N * N); let draw = 0;
    const any = all => all[Math.floor(hash(draw++, w.age, SEED + 20474) * all.length)], land = [...sea.keys()].filter(i => !sea[i]); if (!w[kind] || !land.length) return;
    for (let m = 0; m < n; m++) { const i = any(w.lastseen[kind] || land), all = []; near(i, 8, j => { if (free(j)) all.push(j); }); if (all.length) { const j = any(all); w[kind][j] = 1; freed[j] = w.age; w.sent = (w.sent || 0) + 1; } }
  }

  // Rule 82, whales: 20 humpbacks swim round the ring of islands, 500 ages one way and 500 back. Every island works out the same 20 from the age alone.
  // Off the island where one is, its dung feeds seagrass, mussels and the shore, and young crabs settle. Now and then one strands and feeds the ground around it for 30 ages,
  // up to 4.3 times as often in the weakest magnetic field. w.place is the number of this island, 0 to 12.
  const WHALE = 960, PODS = 20;
  function offshore(w, turn) {   // the sea 6 cells off the coast in this direction, and the shore cell there
    const { s: sea } = w, dx = Math.cos(turn), dy = Math.sin(turn); let x = N / 2, y = N / 2, shore = -1, far = 0;
    for (let d = 0; ; d++) { const X = Math.round(x + d * dx), Y = Math.round(y + d * dy); if (X < 1 || Y < 1 || X > N - 2 || Y > N - 2) break; if (!sea[Y * N + X]) { shore = Y * N + X; far = d; } }
    if (shore < 0) return [-1, -1];
    const X = Math.min(N - 2, Math.max(1, Math.round(x + (far + 6) * dx))), Y = Math.min(N - 2, Math.max(1, Math.round(y + (far + 6) * dy))); return [Y * N + X, shore];
  }
  function swim(w, age) {
    const { s: sea, soil, seagrass: grass, mussels, crabs, plants } = w, place = w.place ?? 0, roll = (v, n) => hash(v, age, SEED + 20480 + n);
    const all = w.whales = (w.whales || Array.from({ length: PODS }, (_, v) => ({ at: v % 13, turn: 2 * Math.PI * roll(v, 9), dead: 0 }))).map(o => ({ ...o }));
    w.bones = (w.bones || []).filter(([i]) => !sea[i]); let sandy = null;
    all.forEach((o, v) => {
      if (o.dead) { if (age - o.dead >= 40) { o.dead = 0; o.at = Math.floor(13 * roll(v, 1)); } return; }   // a calf takes its place
      o.turn += 0.5 * (roll(v, 2) - 0.5); if (roll(v, 3) < 0.1) o.at = (o.at + (Math.floor(age / 500) % 2 ? 1 : 12)) % 13;
      const lost = roll(v, 4) < (1 + 3.3 * (1 - field(age)) / 0.9) / 500; if (lost) o.dead = age;
      if (o.at !== place) return;
      const [c, shore] = offshore(w, o.turn); if (c < 0) return; w.songs = (w.songs || 0) + 1;
      if (lost) { w.bones.push([shore, age]); return; }
      sandy ||= beach(w.h, sea, w.rock);
      near(c, 10, j => {
        if (sea[j]) for (const g of [grass, mussels, w.kelp]) { if (g && g[j]) g[j] += 0.1 * (1 - g[j]); }
        else { soil[j] += 0.02 * (1 - soil[j]); if (sandy[j] && crabs && !crabs[j] && hash(j, age * 32 + v, SEED + 20490) < 1 / 30) crabs[j] = 1; }
      });
    });
    for (const [i, since] of w.bones) if (age - since < 30) near(i, 5, j => { if (sea[j]) return; soil[j] += 0.05 * (1 - soil[j]); if (plants && plants[j] < 0.05 && soil[j] > 0.2) plants[j] = 0.05; });
  }

  // Rule 58, dormice: nest in thick shrubs and trees. Rats rob their nests, cats and owls hunt them.
  const DORMOUSE = 480;
  function doze(w, age) {
    const { s: sea, bush, thorn, trees, rats } = w, k = w.dormice ??= new Uint8Array(N * N), up = i => !sea[i] && (bush[i] > 0.5 || thorn[i] > 0.5 || trees[i] > 0.5);
    const ok = i => { if (!up(i)) return false; let n = -1; near(i, 2, j => { n += up(j); }); return n >= 6; };
    for (const i of lodge(k, ok, DORMOUSE, age, 20280)) {
      let end = (made ? 1 / 10 : 3 / 20) / (fed(w, i) ? 2 : 1); near(i, 2, j => { if (rats[j]) end += 1 / 40; });
      if (hash(i, age, SEED + 20281) < end) { k[i] = 0; continue; }
      if (hash(i, age, SEED + 20282) < 2 / 5) split(k, ok, i, 6, 2, hash(i, age, SEED + 20283));
    }
  }
  // Rule 59, squirrels: live in thick wood, bury nuts and forget some of them, so young trees start there.
  const SQUIRREL = 500;
  function bury(w, age) {
    const { s: sea, trees } = w, k = w.squirrels ??= new Uint8Array(N * N), wood = i => !sea[i] && trees[i] > 0.5;
    const ok = i => { if (!wood(i)) return false; let n = -1; near(i, 3, j => { n += wood(j); }); return n >= ((fed(w, i) || bearded(w, i)) ? 5 : 10); };
    for (const i of lodge(k, ok, SQUIRREL, age, 20290)) {
      for (let n = 0; n < (made ? 3 : 1); n++) { const j = away(i, 12, age, SEED + 20291 + 40 * n); if (j >= 0 && !sea[j] && trees[j] < 0.05) { trees[j] = 0.05; if (w.nuts && fed(w, i) && !(w.rats && w.rats[j])) w.nuts[j] = 1; } }
      if (hash(i, age, SEED + 20293) < ((fed(w, i) || bearded(w, i)) ? 1 / 10 : 1 / 5)) { k[i] = 0; continue; }
      if (hash(i, age, SEED + 20294) < 2 / 5) split(k, ok, i, 8, 3, hash(i, age, SEED + 20295));
    }
  }
  // Rule 60, bats: a colony roosts in a tree, eats crickets and tree beetles around it, and its droppings feed the ground below.
  const BAT = 520;
  function flit(w, age) {
    const { s: sea, soil, trees, crickets, beetles } = w, k = w.bats ??= new Uint8Array(N * N);
    const tower = singing ? raise(w, age) : null;   // rule 89
    const ok = i => { if (sea[i] || !(trees[i] > 0.5 || tower && tower.has(i))) return false; let n = 0; near(i, 8, j => { n += crickets[j]; }); return n >= (made ? 10 : 30); };
    for (const i of lodge(k, ok, BAT, age, 20300)) {
      near(i, 8, j => { crickets[j] *= 0.98; if (beetles?.[j] && hash(j, age * 7 + i, SEED + 20301) < 1 / 2) beetles[j] = 0; });
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const j = i + y * N + x; if (sea[j] === 0) soil[j] += 0.05 * (1 - soil[j]); }
      if (hash(i, age, SEED + 20302) < 1 / 20) { k[i] = 0; continue; }
      if (hash(i, age, SEED + 20303) < 1 / 10) {
        const call = tower && [...tower].filter(j => !k[j] && Math.hypot(j % N - i % N, Math.floor(j / N) - Math.floor(i / N)) <= 40);   // the young follow the call of the nearest empty tower
        if (call && call.length) k[call.reduce((a, b) => Math.hypot(b % N - i % N, Math.floor(b / N) - Math.floor(i / N)) < Math.hypot(a % N - i % N, Math.floor(a / N) - Math.floor(i / N)) ? b : a)] = 1; else split(k, ok, i, 15, 6, hash(i, age, SEED + 20304));
      }
    }
    if (tower) w.indoors = [...tower].filter(i => k[i]);
  }

  // Rule 89, singing bat towers: robots raise wooden towers where many crickets are and no tree is needed. A tower plays the calls of bats, and young colonies
  // come to it from up to 40 cells away. Neither cats nor owls get in. Bat towers are real (Campbell, Texas 1911), and so is calling bats with recordings.
  // At most 8 stand on an island, 25 cells apart. When the crickets around one are gone, the robots take it down and look for a better place.
  const TOWER = 1120; let singing = false;
  function raise(w, age) {
    const { s: sea, crickets, trees, ponds, bats: k } = w, food = i => { let n = 0; near(i, 8, j => { n += crickets[j]; }); return n; };
    for (const i of w.indoors ?? []) if (!sea[i]) k[i] = 1;   // whatever hunted last age did not get in
    w.towers = (w.towers ?? []).filter(i => !sea[i] && !(age % 10 === 0 && food(i) < 30));
    if (age % 10 === 0 && w.towers.length < 8) {
      let best = -1, most = 60; for (let i = 0; i < N * N; i++) if (!sea[i] && !(trees[i] > 0.5) && !(ponds && ponds[i]) && crickets[i] && !w.towers.some(j => Math.hypot(j % N - i % N, Math.floor(j / N) - Math.floor(i / N)) < 25)) { const n = food(i); if (n > most) { most = n; best = i; } }
      if (best >= 0) w.towers.push(best);
    }
    return new Set(w.towers);
  }

  // Rule 56, song thrushes: nest in shrubs and trees near berries, eat snails, crickets and beetles, and plant shrubs where they rest.
  const THRUSH = 440;
  function nest(w, age) {
    const { s: sea, bush, thorn, trees, snails, crickets, beetles, rats, cats } = w, k = w.thrushes ??= new Uint8Array(N * N), old = [];
    const berry = i => bush[i] > 0.5 || thorn[i] > 0.5, ok = i => { if (sea[i] || !berry(i) && !(trees[i] > 0.5)) return false; let n = 0; near(i, 4, j => { n += berry(j); }); return n >= 5; };
    for (let i = 0; i < N * N; i++) if (k[i]) { if (ok(i)) old.push(i); else k[i] = 0; }
    if (!old.length && (age - THRUSH) % 100 === 0) {
      let best = -1, low = 2; for (let i = 0; i < N * N; i++) { const v = hash(i, age, SEED + 20260); if (v < low && ok(i)) { low = v; best = i; } }
      if (best >= 0) { k[best] = 1; old.push(best); }
    }
    for (const i of old) {
      const shrubs = []; let end = 3 / 20;
      near(i, 4, j => {
        if (berry(j) && !sea[j]) shrubs.push(j);
        if (made) return;
        if (snails[j] && hash(j, age * 7 + i, SEED + 20261) < 1 / 10) snails[j] = 0;
        if (beetles?.[j] && hash(j, age * 7 + i, SEED + 20262) < 1 / 2) beetles[j] = 0;
      });
      near(i, 3, j => { if (!made) crickets[j] *= 0.95; if (rats[j]) end += 1 / 40; }); near(i, 7, j => { if (cats[j]) end += 1 / 10; });
      for (let n = 0; n < (made ? 3 : 1); n++) {
        const from = shrubs[Math.floor(hash(i, age, SEED + 20263 + 60 * n) * shrubs.length)], to = away(i, 25, age, SEED + 20264 + 60 * n), seed = bush[from] > thorn[from] ? bush : thorn;
        if (to >= 0 && !sea[to] && seed[to] < 0.05) seed[to] = 0.05;
      }
      if (hash(i, age, SEED + 20266) < end) { k[i] = 0; continue; }
      if (hash(i, age, SEED + 20267) < 2 / 5) {
        const start = Math.floor(hash(i, age, SEED + 20268) * 1e6), free = []; near(i, 12, j => { free.push(j); });
        for (let n = 0; n < 12; n++) { const j = free[(start + n * 97) % free.length]; if (!ok(j)) continue; let alone = true; near(j, 2, q => { if (k[q]) alone = false; }); if (alone) { k[j] = 1; break; } }
      }
    }
  }

  // Rule 55, mountain goats: herds climb where no other animal can, eat soft plants and young trees, leave dung and carry seeds.
  const GOAT = 420;
  const HUNGER = 460;   // Rule 57, hungry herds: a herd dies out sooner where it has eaten the ground bare, and splits only where enough is left.
  function climb(w, age, hungry) {
    const { h, s: sea, soil, plants, moss, heather, lichen, thyme, bush, trees, thorn } = w, k = w.goats ??= new Uint8Array(N * N), to = drain(h, sea).to, old = [];
    const soft = [plants, moss, heather, lichen, thyme].filter(Boolean), sown = [bush, trees, heather, thyme, thorn, plants].filter(Boolean);
    const food = i => { let sum = 0; for (const c of soft) sum += c[i]; return sum; };
    const ok = i => i >= 0 && !sea[i] && h[i] > 12 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 6 && food(i) >= 0.3;
    const around = (i, f) => { for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const j = i + y * N + x; if (sea[j] === 0) f(j); } };
    for (let i = 0; i < N * N; i++) if (k[i]) old.push(i);
    if (!old.length && (age - GOAT) % 100 === 0) {
      let best = -1, most = 0; for (let i = 0; i < N * N; i++) if (ok(i)) { const v = food(i) + hash(i, age, SEED + 20230); if (v > most) { most = v; best = i; } }
      if (best >= 0) { k[best] = 1; old.push(best); }
    }
    for (let i of old) {
      let next = ok(i) ? i : -1, most = next < 0 ? 0 : food(i);
      for (let n = 0; n < 6; n++) { const j = away(i, 6, age, SEED + 20231 + 2 * n); if (ok(j) && !k[j] && food(j) > most) { most = food(j); next = j; } }
      k[i] = 0; if (next < 0 || hash(i, age, SEED + 20243) < 1 / 20) continue;
      if (next !== i) sown.forEach((t, n) => { if (t[i] > 0.5) around(next, j => { if (t[j] < 0.05 && hash(j, age, SEED + 20250 + n) < 1 / 4) t[j] = 0.05; }); });
      i = next; k[i] = 1;
      around(i, j => { const left = made ? 0.95 : 0.9; for (const c of soft) c[j] *= left; for (const c of [bush, trees]) if (c[j] > 0.05 && c[j] < 0.3) c[j] *= left; soil[j] += 0.06 * (1 - soil[j]); });
      let left = 9; if (hungry) { left = 0; around(i, j => { left += food(j); }); if (left < 2 && hash(i, age, SEED + 20246) < 1 / 5) { k[i] = 0; continue; } }
      if (left >= 2.6 && hash(i, age, SEED + 20244) < 3 / 20) {
        const free = []; near(i, 8, j => { if (ok(j)) { let alone = true; near(j, 4, q => { if (k[q]) alone = false; }); if (alone) free.push(j); } });
        if (free.length) k[free[Math.floor(hash(i, age, SEED + 20245) * free.length)]] = 1;
      }
    }
  }

  // Rule 54, forest cats: each lives alone under a grown tree and hunts rats, and some rabbits, up to 7 cells around. It is patient and needs little.
  const CAT = 400;
  const ROAM = 540;   // Rule 61, cats walk on: a cat that caught nothing moves to the best hunting ground it finds within 20 cells.
  function stalk(w, age, roams) {
    const { s: sea, trees, rats, rabbits } = w, small = [[w.dormice, 1 / 8, 20273], [w.squirrels, 1 / 10, 20274], [w.bats, 1 / 20, 20275]].filter(g => g[0]), k = w.cats ??= new Uint8Array(N * N), homes = [], there = [], wood = i => !sea[i] && trees[i] >= 0.5;
    const nests = i => { let n = 0; near(i, 7, j => { n += rats[j]; }); return n; };
    const apart = i => homes.every(d => Math.hypot(d % N - i % N, Math.floor(d / N) - Math.floor(i / N)) >= 7);
    for (let i = 0; i < N * N; i++) if (k[i]) { there.push(i); k[i] = 0; }
    for (const i of there) {   // a cat whose tree has fallen moves to the nearest free one
      let at = wood(i) && apart(i) ? i : -1, least = 99;
      if (at < 0) near(i, 7, j => { const d = Math.hypot(j % N - i % N, Math.floor(j / N) - Math.floor(i / N)); if (d < least && wood(j) && apart(j)) { least = d; at = j; } });
      if (at >= 0) { k[at] = 1; homes.push(at); }
    }
    if (!there.length && (age - CAT) % 100 === 0) {
      let best = -1, most = 0; for (let i = 0; i < N * N; i++) if (wood(i)) { const n = nests(i); if (n > most) { most = n; best = i; } }
      if (best >= 0) { k[best] = 1; homes.push(best); }
    }
    for (const i of [...homes]) {
      let caught = 0;
      near(i, 7, j => {
        if (rats[j] && hash(j, age * 7 + i, SEED + 20220) < 1 / 4) { rats[j] = 0; caught++; }
        if (rabbits[j] && hash(j, age * 7 + i, SEED + 20221) < (made ? 1 / 4 : 1 / 12)) { rabbits[j] = 0; caught++; }
        for (const [g, p, n] of small) if (g[j] && hash(j, age * 7 + i, SEED + n) < p) { g[j] = 0; caught++; }
      });
      if ((!caught && hash(i, age, SEED + 20222) < 1 / 10) || hash(i, age, SEED + 20223) < 1 / 20) { k[i] = 0; homes.splice(homes.indexOf(i), 1); continue; }
      if (!caught && roams) {
        const game = i => { let n = nests(i); near(i, 7, j => { n += rabbits[j]; for (const [g] of small) n += g[j]; }); return n; };
        homes.splice(homes.indexOf(i), 1); let to = i, most = 2;
        for (let n = 0; n < 12; n++) { const j = away(i, 20, age, SEED + 20310 + 2 * n); if (j < 0 || !wood(j) || !apart(j)) continue; const g = game(j); if (g > most) { most = g; to = j; } }
        k[i] = 0; k[to] = 1; homes.push(to);
      }
      if (caught >= 2 && hash(i, age, SEED + 20224) < (made ? 2 / 5 : 1 / 5)) {
        const free = []; near(i, 20, j => { if (wood(j) && apart(j)) free.push(j); });
        if (free.length) { const j = free[Math.floor(hash(i, age, SEED + 20225) * free.length)]; k[j] = 1; homes.push(j); }
      }
    }
  }

  // Rule 47, owls: a pair roosts in an old tree and hunts rats up to 8 cells around it. It often misses, so it seldom empties its range.
  const OWL = 340;
  function hoot(w, age) {
    const { s: sea, trees, rats } = w, small = [[w.dormice, 1 / 10, 20270], [w.squirrels, 1 / 20, 20271], [w.bats, 1 / 20, 20272]].filter(g => g[0]), k = w.owls ??= new Uint8Array(N * N), roosts = [], wood = i => !sea[i] && trees[i] >= 0.5;
    const prey = i => { const all = []; near(i, 8, j => { if (rats[j]) all.push(j); }); return all; };
    const others = i => { let all = 0, eaten = 0; for (const [g, p, n] of small) near(i, 8, j => { if (g[j]) { if (hash(j, age * 7 + i, SEED + n) < p) { g[j] = 0; eaten++; } else all++; } }); return [all, eaten]; };
    const apart = i => roosts.every(d => Math.max(Math.abs(d % N - i % N), Math.abs(Math.floor(d / N) - Math.floor(i / N))) >= 8);
    const there = []; for (let i = 0; i < N * N; i++) if (k[i]) { there.push(i); k[i] = 0; }
    for (const i of there) {   // a pair whose tree has fallen moves to the nearest tree that is free
      let at = wood(i) ? i : -1, least = 99;
      if (at < 0) near(i, 8, j => { const d = Math.hypot(j % N - i % N, Math.floor(j / N) - Math.floor(i / N)); if (d < least && wood(j) && !k[j]) { least = d; at = j; } });
      if (at >= 0) { k[at] = 1; roosts.push(at); }
    }
    if (!there.length && (age - OWL) % 100 === 0) {
      let best = -1, most = 0; for (let i = 0; i < N * N; i++) if (wood(i)) { const n = prey(i).length; if (n > most) { most = n; best = i; } }
      if (best >= 0) { k[best] = 1; roosts.push(best); }
    }
    for (const i of [...roosts]) {
      const all = prey(i), eaten = all.filter(j => hash(j, age * 7 + i, SEED + 20190) < 1 / 8); for (const j of eaten) rats[j] = 0;
      const [more, bites] = others(i);
      if ((!made && !eaten.length && !bites && hash(i, age, SEED + 20191) < 0.3) || hash(i, age, SEED + 20192) < 0.05) { k[i] = 0; roosts.splice(roosts.indexOf(i), 1); continue; }
      if (all.length - eaten.length + more >= 8 && hash(i, age, SEED + 20193) < (made ? 0.1 : 0.2)) {
        const free = []; near(i, 20, j => { if (wood(j) && apart(j)) free.push(j); });
        if (free.length) { const j = free[Math.floor(hash(i, age, SEED + 20194) * free.length)]; k[j] = 1; roosts.push(j); }
      }
    }
  }

  // Rule 94, eagle owls: a pair of very large owls nests on open steep ground. It lives on rabbits, and it also takes cats and smaller owls, as real ones do.
  const EAGLE = 1350;
  // Rule 95, thickets: eagle owls hunt over open ground. Where trees stand on at least 6 in 10 cells within 2 cells, cats, squirrels and smaller owls are safe from them.
  const THICKET = 1400;
  function soar(w, age, thicket) {
    const { s: sea, h, trees, rabbits, cats, owls, squirrels } = w, k = w.eagles ??= new Uint8Array(N * N), homes = [], there = [];
    const steep = i => { let d = 0; near(i, 1, j => { d = Math.max(d, h[i] - h[j]); }); return d; }, cliff = i => !sea[i] && trees[i] < 0.5 && steep(i) >= 1.5;
    const deep = i => { if (!thicket) return false; let n = 0, all = 0; near(i, 2, j => { all++; if (trees[j] >= 0.5) n++; }); return n >= 0.6 * all; };
    const apart = i => homes.every(d => Math.hypot(d % N - i % N, Math.floor(d / N) - Math.floor(i / N)) >= 18), game = i => { let n = 0; near(i, 16, j => { n += rabbits[j]; }); return n; };
    for (let i = 0; i < N * N; i++) if (k[i]) { there.push(i); k[i] = 0; }
    for (const i of there) {   // a pair whose ledge is gone moves to the nearest one
      let at = cliff(i) && apart(i) ? i : -1, least = 99;
      if (at < 0) near(i, 16, j => { const d = Math.hypot(j % N - i % N, Math.floor(j / N) - Math.floor(i / N)); if (d < least && cliff(j) && apart(j)) { least = d; at = j; } });
      if (at >= 0) { k[at] = 1; homes.push(at); }
    }
    if (!there.length && (age - EAGLE) % 50 === 0) {   // one pair comes over the sea when there is enough to eat
      let best = -1, most = 19; for (let i = 0; i < N * N; i++) if (cliff(i)) { const n = game(i); if (n > most) { most = n; best = i; } }
      if (best >= 0) { k[best] = 1; homes.push(best); }
    }
    for (const i of [...homes]) {
      let caught = 0;
      near(i, 16, j => {
        if (rabbits[j] && hash(j, age * 7 + i, SEED + 20940) < 1 / 25) { rabbits[j] = 0; caught++; }
        if (cats[j] && hash(j, age * 7 + i, SEED + 20941) < 1 / 10 && !deep(j)) { cats[j] = 0; caught++; }
        if (owls[j] && hash(j, age * 7 + i, SEED + 20942) < 1 / 100 && !deep(j)) { owls[j] = 0; caught++; }
        if (squirrels && squirrels[j] && hash(j, age * 7 + i, SEED + 20943) < 1 / 40 && !deep(j)) { squirrels[j] = 0; caught++; }
      });
      if ((!caught && hash(i, age, SEED + 20944) < 1 / 10) || hash(i, age, SEED + 20945) < 1 / 25) { k[i] = 0; homes.splice(homes.indexOf(i), 1); continue; }
      if (!caught) {   // nothing to eat here: fly to the best hunting ground of 12 ledges within 40 cells
        homes.splice(homes.indexOf(i), 1); let to = i, most = game(i);
        for (let n = 0; n < 12; n++) { const j = away(i, 40, age, SEED + 20950 + 2 * n); if (j < 0 || !cliff(j) || !apart(j)) continue; const g = game(j); if (g > most) { most = g; to = j; } }
        k[i] = 0; k[to] = 1; homes.push(to);
      }
      if (caught >= 2 && hash(i, age, SEED + 20946) < 1 / 4) {
        const free = []; near(i, 40, j => { if (cliff(j) && apart(j)) free.push(j); });
        if (free.length) { const j = free[Math.floor(hash(i, age, SEED + 20947) * free.length)]; k[j] = 1; homes.push(j); }
      }
    }
  }

  // Rule 42, rabbits: families that dig in soft ground, eat shore plants and moss, and bite off young trees.
  const RABBIT = 260;
  // Rule 93, rabbits of the heath: they also eat heather and dig in its poor soil, and where they do so the soil stays poor. No tree seedling grows up there.
  const WARREN = 1300;
  function nibble(w, age, heath) {
    const { h, s: sea, soil, plants, moss, trees, ponds, heather: e } = w, wild = i => heath && e[i] >= 0.3, k = w.rabbits ??= new Uint8Array(N * N), to = drain(h, sea).to, old = [];
    const ok = i => !sea[i] && plants[i] + moss[i] + (wild(i) ? e[i] : 0) >= 0.4 && soil[i] >= (wild(i) ? 0.3 : 0.5) && h[i] > 2 && h[i] - (sea[to[i]] ? 0 : h[to[i]]) <= 2 && !(ponds && ponds[i]);
    for (let i = 0; i < N * N; i++) if (k[i]) old.push(i);
    if (!old.length && (age - RABBIT) % 100 === 0) {
      const place = []; for (let i = 0; i < N * N; i++) if (ok(i)) place.push(i);
      if (place.length) { const i = place[Math.floor(hash(age, 3, SEED + 20150) * place.length)]; k[i] = 1; old.push(i); }
    }
    for (const i of old) {
      if (!ok(i) || hash(i, age, SEED + 20151) < 0.05) { k[i] = 0; continue; }
      if (wild(i)) { e[i] *= 0.97; if (soil[i] > 0.4) soil[i] -= 0.03; }
      plants[i] *= 0.95; moss[i] *= 0.95; if (trees[i] < 0.3) trees[i] *= 0.5;
      if (hash(i, age, SEED + 20152) < 0.2) {
        const free = []; near(i, 5, j => { if (!k[j] && ok(j)) free.push(j); });
        if (free.length) k[free[Math.floor(hash(i, age, SEED + 20153) * free.length)]] = 1;
      }
    }
  }

  // Rule 43, the Sun's beat: 1 at its peak, -1 at its lowest. Age 0 is 26 December 2026, 2.2 years after the real peak.
  // It moves the warmth by 0.05 degrees, and a degree gives plants a tenth more growth (an assumption). w.sunny makes the Sun stronger, for tests.
  const GREEN = ['plants', 'stonecrop', 'moss', 'heather', 'lichen', 'bush', 'trees', 'dune', 'agave', 'seagrass', 'thorn', 'thyme'];
  const sun = age => { const p = (2.2 + age) % 10.9; return p < 6.7 ? Math.cos(Math.PI * p / 6.7) : -Math.cos(Math.PI * (p - 6.7) / 4.2); };
  function warm(w, before, age) {
    const more = 1 + 0.1 * 0.05 * (w.sunny ?? 1) * sun(age);
    GREEN.forEach((k, n) => { const g = w[k], old = before[n]; if (g) for (let i = 0; i < N * N; i++) { const o = old ? old[i] : 0; if (g[i] > o) g[i] = Math.min(1, o + (g[i] - o) * more); } });
  }

  // Rule 44, the magnetic field: 1 today. It falls to 0.1 by age 1800, stays there for 400 ages, is back at age 4000, and begins again.
  // A weak field leads the living astray (an assumption of this island): part of what plants gain is lost, and some animals that move or are born.
  const GROW = [...GREEN, 'mussels'], MOVE = ['film', 'crickets', 'mantises', 'lizards', 'frogs', 'salamanders', 'snakes', 'bees', 'crabs', 'butterflies', 'worms', 'snails', 'tortoises', 'rabbits', 'foxes', 'rats', 'owls', 'beetles', 'cats', 'goats', 'thrushes', 'dormice', 'squirrels', 'bats'];
  const field = age => { const t = age % 4000; return Math.max(0.1, 1 - 0.0005 * Math.min(t, 4000 - t)); };
  function stray(w, were, age) {   // the film of fungi is there or not, so it is counted with those that move
    const lost = 0.1 * (1 - field(age));
    GROW.forEach((k, n) => { const g = w[k], old = were[n]; if (g) for (let i = 0; i < N * N; i++) { const o = old ? old[i] : 0; if (g[i] > o) g[i] -= (g[i] - o) * lost; } });
    MOVE.forEach((k, n) => { const g = w[k], old = were[GROW.length + n]; if (g) for (let i = 0; i < N * N; i++) if (g[i] > 0 && !(old && old[i] > 0) && hash(i, age, SEED + 44000 + n) < lost) g[i] = 0; });
  }

  // Rule 88, reef growers: small robots of the island that mine stone out of sea water. A steel frame under a weak current from the Sun gathers lime, and a
  // reef grows on it. This is real: Wolf Hilbertz made such stone in the 1970s, and it mends itself while the current flows. The robots set a frame two cells
  // out, where the waves take most, and charge it for 40 ages. They can feed 12 at once. Then they move on, and each storm takes a tenth of an old reef.
  // Behind a reef the waves take half as much.
  const REEF = 1080; let shield = null;
  function accrete(w, age) {
    const { s: sea, rock } = w, r = w.reef ??= new Float32Array(N * N), coast = i => { let n = 0; for (let k = 0; k < 8; k++) n += sea[i + DY[k] * N + DX[k]]; return n; };
    w.frames = (w.frames ?? []).filter(([i, since]) => sea[i] && age - since < 40);
    const live = new Set(w.frames.map(f => f[0])), wild = storm(age);
    for (let i = 0; i < N * N; i++) if (r[i]) { if (!sea[i]) r[i] = 0; else if (live.has(i)) r[i] += 0.05 * (1 + 0.3 * sun(age)) * (1 - r[i]); else if (wild && (r[i] *= 0.9) < 0.1) r[i] = 0; }
    const cover = () => { shield = w.shield = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) if (r[i] > 0.4) near(i, 4, j => { if (!sea[j]) shield[j] = 1; }); };
    cover(); if (w.frames.length >= 12 || age % 3) return;
    const need = new Float32Array(N * N), out = [];
    for (let i = N; i < N * N - N; i++) if (!sea[i]) { const n = coast(i); if (n && !shield[i] && !w.frames.some(([f]) => Math.hypot(f % N - i % N, Math.floor(f / N) - Math.floor(i / N)) < 5)) need[i] = n * rock[i]; }
    for (let i = 3 * N; i < N * N - 3 * N; i++) { const x = i % N; if (!sea[i] || r[i] || x < 3 || x > N - 4 || coast(i) < 8) continue; let sum = 0; near(i, 3, j => { sum += need[j]; }); if (sum) out.push([sum, i]); }
    if (!out.length) return; const [, i] = out.reduce((a, b) => b[0] > a[0] ? b : a); w.frames.push([i, age]); r[i] = 0.02;
  }

  // Rule 5, waves: the sea wears down every cell it touches, faster in soft rock. Changes h, sea and plants in place.
  function waves(h, sea, soft, plants, banks, dune, grass, calm) {
    const drowned = []; let cut = 0;   // cut: how much ground the waves took, for rule 21
    for (let i = N; i < N * N - N; i++) {
      if (sea[i]) continue;
      let open = 0;
      for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; open += sea[j] * (banks ? 1 - 0.7 * banks[j] : 1) * (grass ? 1 - 0.4 * grass[j] : 1); }
      if (!open) continue;
      if (calm && calm[i]) open *= 0.7;
      if (shield && shield[i]) open *= 0.5;
      if (dune) open *= 1 - (made ? 0.75 : 0.6) * dune[i];
      cut += Math.min(h[i], 0.6 * (open / 8) * soft[i]);
      h[i] -= 0.6 * (open / 8) * soft[i];
      if (h[i] <= 0.02) drowned.push(i);
    }
    for (const i of drowned) { sea[i] = 1; h[i] = 0; if (plants) plants[i] = 0; }
    last = null;
    return cut;
  }

  // Rule 22, earthworms: they need soil and dead leaves, make more soil, and level the ground.
  const WORM = 40;
  function burrow(b, h, sea, soil, covers, age) {
    const fit = new Uint8Array(N * N), old = [];
    for (let i = 0; i < N * N; i++) if (!sea[i] && soil[i] >= 0.3) { let sum = 0; for (const c of covers) if (c) sum += c[i]; if (sum >= 0.3) fit[i] = 1; }
    for (let i = 0; i < N * N; i++) if (b[i]) { b[i] = fit[i]; if (b[i]) old.push(i); }
    if (!old.length && age % 10 === 0) {
      let best = -1; for (let i = 0; i < N * N; i++) if (fit[i] && (best < 0 || soil[i] > soil[best])) best = i;
      if (best >= 0) b[best] = 1;
    }
    for (const i of old) for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; if (fit[j]) b[j] = 1; }
    const c = Float32Array.from(h);
    for (let i = 0; i < N * N; i++) if (b[i]) {
      soil[i] += 0.02 * (1 - soil[i]);
      let s = 0; for (const o of [1, -1, N, -N]) s += (sea[i + o] ? 0 : c[i + o]) - c[i];
      h[i] = Math.max(0.02, h[i] + (made ? 0.01 : 0.03) * s);
    }
    last = null;
  }

  // Rule 23, trees: slow, deep-rooted, on steeper ground than bushes, and their shade thins what grows below.
  const TREE = 80;
  // Rule 30, living roots: roots remembers the thickest trees a cell has had, and thinned trees grow back from them.
  function forest(t, h, sea, soil, heath, bush, age, roots) {
    if (age % 10 === 0) {
      const seeds = birds(new Float32Array(N * N), sea, SEED + 30000 + age);
      for (let i = 0; i < N * N; i++) if (seeds[i] > t[i]) t[i] = seeds[i];
    }
    if (roots) for (let i = 0; i < N * N; i++) roots[i] = sea[i] || soil[i] < 0.3 ? 0 : Math.max(t[i], 0.98 * roots[i]);
    const w = drain(h, sea), old = Float32Array.from(t);
    for (let i = 0; i < N * N; i++) if (sea[i]) t[i] = old[i] = 0;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n], j = w.to[i], v = old[i];
      t[i] = soil[i] >= 0.8 && h[i] >= 3 && h[i] <= 35 && h[i] - (sea[j] ? 0 : h[j]) <= 3 ? v + (made ? 0.08 : 0.05) * v * (1 - v) + (roots ? 0.1 * Math.max(0, roots[i] - v) : 0) : v * 0.95;
    }
    for (let n = 0; n < w.count; n++) if (old[w.order[n]] > 0.5) near(w.order[n], 2, j => { if (!sea[j] && t[j] < 0.05) t[j] = 0.05; });
    for (let i = 0; i < N * N; i++) if (t[i]) { soil[i] += 0.02 * t[i] * (1 - soil[i]); heath[i] *= 1 - 0.05 * t[i]; bush[i] *= 1 - 0.05 * t[i]; }
  }

  // Rule 24, lizard: hunts crickets and mantises, and needs warm, open ground for its eggs.
  const LIZARD = 150;
  function bask(z, c, m, h, sea, heath, bush, trees, age) {
    const known = new Int8Array(N * N), strong = []; let any = false;
    const open = j => !sea[j] && h[j] <= 20 && heath[j] + bush[j] + trees[j] <= 0.3;
    const eggs = i => { if (made) return true; if (!known[i]) { known[i] = -1; near(i, 4, j => { if (known[i] < 0 && open(j)) known[i] = 1; }); } return known[i] > 0; };
    for (let i = 0; i < N * N; i++) if (z[i]) {
      z[i] = c[i] >= 1.5 && eggs(i) ? Math.min(c[i] / 3, 1.2 * z[i]) : 0.8 * z[i];
      if (z[i] < 0.1) z[i] = 0; else { any = true; if (z[i] >= 0.5) strong.push(i); }
    }
    if (!any && (age - LIZARD) % 100 === 0) {
      let best = -1, cells = 0; for (let i = 0; i < N * N; i++) if (c[i]) { cells++; if ((best < 0 || c[i] > c[best]) && eggs(i)) best = i; }
      if (cells >= 25 && best >= 0) z[best] = 0.5;
    }
    for (const i of strong) near(i, 3, j => { if (c[j] && !z[j]) z[j] = 0.2; });
    for (let i = 0; i < N * N; i++) if (z[i]) {
      if (m[i]) { m[i] = Math.max(0, m[i] - 0.5 * z[i]); c[i] -= 0.5 * z[i]; } else c[i] -= z[i];
      if (c[i] < 0.5) c[i] = 0;
    }
  }

  // Rule 90, frog saunas: robots stack bricks with holes in the sun beside a pond. Real ones, warmed by the sun, have been shown to help frogs in Australia shake off
  // a deadly skin fungus. Here a frog within 4 cells of a sauna gets over a lean year far more easily, and does with half as many crickets.
  const SAUNA = 1160;
  function stack(w, age) {
    const { s: sea, ponds: p, crickets: c } = w, list = w.saunas ??= [], hot = w.warm ??= new Uint8Array(N * N);
    const wet = i => { let n = 0; near(i, 3, j => { if (p[j]) n++; }); return n; };
    w.saunas = list.filter(i => !sea[i] && !p[i] && wet(i));
    if (age % 10 === 0 && w.saunas.length < 12) {
      let best = -1, most = 0;
      for (let i = 0; i < N * N; i++) if (!sea[i] && !p[i] && !(w.trees?.[i] > 0.5) && wet(i)) {
        if (w.saunas.some(j => Math.hypot(i % N - j % N, Math.floor(i / N) - Math.floor(j / N)) < 12)) continue;
        let food = 0; near(i, 4, j => { if (c[j] >= 0.5) food += c[j]; }); if (food > most) { most = food; best = i; }
      }
      if (best >= 0) w.saunas.push(best);
    }
    hot.fill(0); for (const i of w.saunas) near(i, 4, j => { hot[j] = 1; });
    // A robot carries spawn in a bucket from a pond that has some to one sauna a year whose frogs are gone.
    const t = w.tadpoles, f = w.frogs; if (!t || !t.some(v => v)) return;
    const empty = w.saunas.filter(i => { let n = f[i] || t[i]; near(i, 4, j => { n += f[j] + t[j]; }); return !n; });
    if (empty.length) near(empty[age % empty.length], 3, j => { if (p[j]) t[j] = 1; });
  }

  // Rule 32, frogs: tadpoles need a pond, grown frogs need green ground with crickets close to one.
  const FROG = 160;
  function croak(w, age) {
    const { sea, ponds: p, crickets: c, frogs: f, tadpoles: t } = { ...w, sea: w.s }, covers = [w.plants, w.stonecrop, w.moss, w.heather, w.lichen, w.bush, w.trees];
    const close = new Uint8Array(N * N), strong = []; let any = false;
    for (let i = 0; i < N * N; i++) if (p[i]) { close[i] = 1; near(i, 4, j => { close[j] = 1; }); }
    const hot = w.warm, suits = i => { if (!close[i] || sea[i] || p[i] || c[i] < (hot?.[i] ? 0.5 : 1)) return false; let sum = 0; for (const k of covers) if (k) sum += k[i]; return sum > 0.5; };
    for (let i = 0; i < N * N; i++) if (f[i]) {
      f[i] = suits(i) ? Math.min(c[i] / 2, (made ? 1.8 : 1.3) * f[i]) : (hot?.[i] ? 0.9 : made ? 0.5 : 0.7) * f[i];
      if (f[i] < 0.1 || sea[i]) f[i] = 0; else any = true;
    }
    for (let i = 0; i < N * N; i++) if (t[i]) { if (p[i]) near(i, 4, j => { if (!f[j] && suits(j)) { f[j] = 0.2; any = true; } }); t[i] = 0; }
    if (!any && (age - FROG) % 100 === 0) {
      let best = -1; for (let i = 0; i < N * N; i++) if (suits(i) && (best < 0 || c[i] > c[best])) best = i;
      if (best >= 0) f[best] = 0.5;
    }
    for (let i = 0; i < N * N; i++) if (f[i]) {
      if (f[i] >= 0.5) strong.push(i);
      c[i] -= (made ? 0.5 : 1) * f[i]; if (c[i] < 0.5) c[i] = 0;
    }
    for (const i of strong) near(i, 8, j => { if (p[j]) t[j] = 1; });
  }

  // Rule 33, yellow-black salamander: damp shade under trees, worms and snails to eat, and lasting ponds for its larvae.
  const SALAMANDER = 200;
  function lurk(w, age) {
    const { s: sea, ponds: p, trees, worms, snails, salamanders: z, larvae: t } = w, close = new Uint8Array(N * N), strong = []; let any = false;
    for (let i = 0; i < N * N; i++) if (p[i] === 2 || made && p[i]) near(i, 10, j => { close[j] = 1; });
    const suits = i => close[i] && !sea[i] && !p[i] && trees[i] >= 0.3 && (worms[i] || snails[i]);
    for (let i = 0; i < N * N; i++) if (z[i]) {
      z[i] = suits(i) ? Math.min(1, 1.1 * z[i]) : (made ? 0.97 : 0.9) * z[i];
      if (z[i] < 0.1 || sea[i]) z[i] = 0; else any = true;
    }
    for (let i = 0; i < N * N; i++) if (t[i]) { if (p[i]) near(i, 4, j => { if (!z[j] && suits(j)) { z[j] = 0.2; any = true; } }); t[i] = 0; }
    if (!any && (age - SALAMANDER) % 100 === 0) {
      let best = -1; for (let i = 0; i < N * N; i++) if (suits(i) && (best < 0 || trees[i] > trees[best])) best = i;
      if (best >= 0) z[best] = 0.5;
    }
    for (let i = 0; i < N * N; i++) if (z[i] >= 0.5) { strong.push(i); snails[i] = 0; }
    if (age % 10 === 0) for (const i of strong) near(i, 10, j => { if (p[j] === 2 || made && p[j]) t[j] = 1; });
  }

  // Rule 25, garden snail: slow, on soft plants in damp places; its empty shells feed the soil.
  const SNAIL = 90;
  function graze(b, h, sea, soil, plants, moss, heath, trees, age) {
    const flow = drain(h, sea).flow, old = [], food = i => plants[i] + moss[i] + heath[i];
    const ok = i => !sea[i] && food(i) >= 0.4 && (flow[i] >= 5 || trees && trees[i] >= 0.3);
    for (let i = 0; i < N * N; i++) if (b[i]) { b[i] = ok(i) ? 1 : 0; if (b[i]) old.push(i); }
    if (!old.length && age % 10 === 0) {
      let best = -1; for (let i = 0; i < N * N; i++) if (ok(i) && (best < 0 || food(i) > food(best))) best = i;
      if (best >= 0) b[best] = 1;
    }
    for (const i of old) if (hash(i, age, SEED + 20040) < 0.25) for (let k = 0; k < 8; k++) { const j = i + DY[k] * N + DX[k]; if (ok(j)) b[j] = 1; }
    for (let i = 0; i < N * N; i++) if (b[i]) { const left = made ? 0.985 : 0.97; plants[i] *= left; moss[i] *= left; heath[i] *= left; soil[i] += 0.01 * (1 - soil[i]); }
  }

  // Rule 26, tortoise: walks slowly and carries the seeds of bushes and trees in its dung; its young need open ground.
  const TORTOISE = 160;
  function plod(b, h, sea, plants, heath, bush, trees, age) {
    const w = drain(h, sea), old = [];
    const ok = i => !sea[i] && h[i] <= 25 && h[i] - (sea[w.to[i]] ? 0 : h[w.to[i]]) <= 2 && plants[i] + heath[i] + bush[i] >= 0.4;
    for (let i = 0; i < N * N; i++) if (b[i]) old.push(i);
    if (!old.length && (age - TORTOISE) % 100 === 0) {
      let best = -1, low = 2; for (let i = 0; i < N * N; i++) if (ok(i) && hash(i, age, SEED + 20050) < low) { low = hash(i, age, SEED + 20050); best = i; }
      if (best >= 0) b[best] = 1;
    }
    for (let i of old) {
      const j = away(i, 5, age, SEED + 20051);
      if (j >= 0 && !b[j] && ok(j)) {
        b[i] = 0; b[j] = 1;
        for (const t of [bush, trees]) if (t[i] > 0.5 && t[j] < 0.05) t[j] = 0.05;
        i = j;
      }
      if (!ok(i) || hash(i, age, SEED + 20053) < (made ? 0.01 : 0.02)) { b[i] = 0; continue; }
      if (hash(i, age, SEED + 20054) < 0.1) {
        const y = away(i, 6, age, SEED + 20055);
        if (y >= 0 && !sea[y] && ok(y) && heath[y] + bush[y] + trees[y] <= 0.3) {
          let free = true; near(y, 3, k => { if (b[k] && k !== i) free = false; }); if (y !== i && free) b[y] = 1;
        }
      }
      plants[i] *= 0.98; heath[i] *= 0.98; bush[i] *= 0.98;
    }
  }

  // Rule 27, bad weather: which kind an age has, and what drought, fire and the wind of a storm do. The waves of a storm are in step().
  const WEATHER = 200;
  const drought = age => age >= WEATHER && hash(age, 7, SEED + 20060) < 0.05;
  const storm = age => age >= WEATHER && hash(age, 7, SEED + 20061) < 0.05;
  // Rule 31, ponds: where a river hardly drops, fresh water stands still. 1 dries out in a drought, 2 keeps its water.
  function ponds(h, sea, dry) {
    const { flow, to, order, count } = drain(h, sea), p = new Uint8Array(N * N);
    for (let n = 0; n < count; n++) {
      const i = order[n], j = to[i];
      if (flow[i] >= (dry ? 40 : 20) && !sea[j] && h[i] - h[j] <= 0.4) p[i] = flow[i] >= 40 ? 2 : 1;
    }
    return p;
  }
  function parch(h, sea, soil, wet, snails, trees, age, ponds) {
    const flow = drain(h, sea).flow, damp = new Uint8Array(N * N);
    if (ponds) for (let i = 0; i < N * N; i++) if (ponds[i]) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) damp[i + y * N + x] = 1;
    if (mist) for (let i = 0; i < N * N; i++) if (mist[i] > 0.2) damp[i] = 1;   // rule 85: fog comes in dry years too
    for (let i = 0; i < N * N; i++) if (!sea[i]) {
      if (snails[i] && trees[i] < 0.5 && flow[i] < 20) snails[i] = 0;
      for (const t of wet) t[i] *= soil[i] < 0.6 ? (damp[i] ? 0.8 : 0.6) : (damp[i] ? 0.9 : 0.8);
    }
  }
  function burn(sea, soil, heath, bush, trees, covers, animals, age) {
    const ground = []; for (let i = 0; i < N * N; i++) if (!sea[i]) ground.push(i);
    const fuel = i => !sea[i] && heath[i] + bush[i] + trees[i] > 0.5, seen = new Uint8Array(N * N), fire = [];
    for (let k = 0; k < 3; k++) { const i = ground[Math.floor(hash(k, age, SEED + 20062) * ground.length)]; if (fuel(i) && !seen[i]) { seen[i] = 1; fire.push(i); } }
    for (let n = 0; n < fire.length; n++) for (let k = 0; k < 8; k++) {
      const j = fire[n] + DY[k] * N + DX[k];
      if (!seen[j] && fuel(j) && hash(fire[n] * 8 + k, age, SEED + 20063) < 0.3) { seen[j] = 1; fire.push(j); }
    }
    for (const i of fire) { for (const t of covers) t[i] *= 0.1; for (const a of animals) if (a) a[i] = 0; soil[i] += 0.05 * (1 - soil[i]); }
    return fire.length;
  }

  // Rule 28, mussels: banks in the shallow sea along the coast; waves() lets them break the waves.
  const MUSSEL = 100;
  function cling(b, sea, age) {
    const fit = new Uint8Array(N * N), places = [], old = [];
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = y * N + x; if (!sea[i]) continue;
      for (let k = 0; k < 8; k++) if (!sea[i + DY[k] * N + DX[k]]) { fit[i] = 1; places.push(i); break; }
    }
    for (let i = 0; i < N * N; i++) if (b[i]) { if (fit[i]) { b[i] += 0.1 * (1 - b[i]); old.push(i); } else b[i] = 0; }
    if (!old.length && places.length) b[places[Math.floor(hash(age, 3, SEED + 20070) * places.length)]] = 0.1;
    for (const i of old) if (b[i] > 0.5 && hash(i, age, SEED + 20071) < 0.2) { const j = away(i, 10, age, SEED + 20072); if (j >= 0 && fit[j] && !b[j]) b[j] = 0.1; }
  }

  // Rule 29, dune grass: follows the shore from neighbour to neighbour; waves() lets its roots hold the ground.
  const DUNE = 60;
  function bind(g, h, sea, age) {
    const fit = new Uint8Array(N * N), places = [], old = [];
    for (let i = N; i < N * N - N; i++) if (!sea[i] && h[i] <= 4)
      for (let k = 0; k < 8; k++) if (sea[i + DY[k] * N + DX[k]]) { fit[i] = 1; places.push(i); break; }
    for (let i = 0; i < N * N; i++) if (g[i]) {
      if (g[i] > 0.5 && !sea[i]) old.push(i);
      g[i] = sea[i] ? 0 : fit[i] ? g[i] + 0.15 * (1 - g[i]) : 0.8 * g[i]; if (g[i] < 0.01) g[i] = 0;
    }
    if (places.length && !g.some(v => v > 0)) g[places[Math.floor(hash(age, 3, SEED + 20080) * places.length)]] = 0.1;
    for (const i of old) near(i, 2, j => { if (fit[j] && g[j] < 0.1) g[j] = 0.1; });
  }

  // Rule 21, sand: half of what the waves cut settles in sheltered water and at river mouths, and builds low, soft land.
  // bare: every layer that must start empty there (soil and living things).
  function settleSand(sand, cut, h, sea, soft, bare) {
    const flow = drain(h, sea).flow, calm = [];
    for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) {
      const i = y * N + x; if (!sea[i]) { sand[i] = 0; continue; }
      let shore = 0; for (let k = 0; k < 8; k++) shore += sea[i + DY[k] * N + DX[k]] ? 0 : 1;
      if (shore >= 4 || flow[i] >= 100) calm.push(i);
    }
    let made = 0;
    for (const i of calm) {
      sand[i] += 0.5 * cut / calm.length;
      if (sand[i] < 1) continue;
      sea[i] = 0; h[i] = 1; soft[i] = 1.5; sand[i] = 0; made++;
      for (const b of bare) if (b) b[i] = 0;
    }
    if (made) last = null;
    return made;
  }
  const cover = (p, sea) => p.reduce((s, v, i) => s + (!sea[i] && v > 0.5), 0) / sea.reduce((s, v) => s + !v, 0);

  function measure(h, sea) {
    const w = drain(h, sea), mouths = []; let top = 0;
    for (let n = 0; n < w.count; n++) {
      const i = w.order[n]; if (h[i] > h[top] || sea[top]) top = i;
      if (sea[w.to[i]]) mouths.push(w.flow[i] / w.count);
    }
    mouths.sort((a, b) => b - a);
    return { land: w.count, rivers: mouths.filter(m => m >= 0.02).length, largest: mouths[0], top: [top % N, (top / N) | 0], height: h[top] };
  }

  root.Island = { pool, wake, speak, falls, drought, loud, month, GLOW, ANTENNA, MAST, senses, agree, sway, SLIM, SMALL, swim, offshore, leave, come, calling, want, match, take, put, N, STEPS, bowl, strike, birth, drain, shower, bare, dust, AGAVE, store, SNAKE, slither, shade, topple, meadow, tear, nibble, prowl, gnaw, hoot, sun, warm, field, stray, rain, rock, ARRIVE, land, birds, spread, waves, film, creep, CROP, stonecrop, roll, SPORES, moisten, HEATH, heather, blow, CRUST, crust, BUSH, thicket, HOME, thickets, hop, slide, decay, fly, BEE, buzz, CRAB, beach, scuttle, settleSand, WORM, burrow, TREE, forest, LIZARD, bask, ooze, regrow, gather, steer, remember, KNOWN, hire, COMMANDS, command, carries, compute, SNAIL, graze, TORTOISE, plod, drought, storm, parch, burn, MUSSEL, cling, DUNE, bind, live, flutter, HUNT, hunt, cover, measure, coast: h => Uint8Array.from(h, v => v <= 0 ? 1 : 0) };
})(typeof self !== 'undefined' ? self : globalThis);
