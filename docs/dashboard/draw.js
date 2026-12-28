// Draws the islands that island.js saved, with the island page's own painter. node draw.js <folder> <R> ...   writes maps/R.webp
const fs = require('fs'), path = require('path'), v8 = require('v8'), { execSync } = require('child_process');
const { chromium } = require(execSync('npm root -g').toString().trim() + '/playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage(), [dir, ...rules] = process.argv.slice(2); fs.mkdirSync(path.join(__dirname, 'maps'), { recursive: true });
  await p.goto('file://' + path.join(__dirname, '..', 'index.html'));
  for (const R of rules) {
    const o = v8.deserialize(Buffer.from(Uint8Array.from(fs.readFileSync(`${dir}/${R}.bin`)).buffer)), w = {};
    for (const [k, v] of Object.entries(o.w)) if (ArrayBuffer.isView(v)) w[k] = [v.constructor.name, Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64')];
    const u = await p.evaluate(w => {
      const W = {}; for (const k in w) W[k] = new globalThis[w[k][0]](Uint8Array.from(atob(w[k][1]), c => c.charCodeAt(0)).buffer);
      paintIsland(W); return document.getElementById('map').toDataURL('image/webp', 0.85);
    }, w);
    fs.writeFileSync(path.join(__dirname, 'maps', R + '.webp'), Buffer.from(u.split(',')[1], 'base64')); console.log(R);
  }
  await b.close();
})();
