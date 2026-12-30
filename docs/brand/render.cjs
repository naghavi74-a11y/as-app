// Renders docs/brand/jobs.json (made by make_brand.py) to PNG (or JPEG) files. Run: node docs/brand/render.cjs
const { chromium } = require('playwright'); const jobs = require(require('path').join(__dirname, 'jobs.json'));
(async () => { const b = await chromium.launch(); const p = await b.newPage();
  for (const j of jobs) { await p.setViewportSize({ width: j.w, height: j.h });
    await p.setContent(`<html><body style="margin:0;background:transparent">${j.svg}</body></html>`);
    const jpeg = /\.jpg$/.test(j.path);
    await p.screenshot({ path: j.path, omitBackground: !j.opaque, type: jpeg ? 'jpeg' : 'png', ...(jpeg ? { quality: 88 } : {}) }); }
  await b.close(); console.log('rendered', jobs.length); require('fs').unlinkSync(require('path').join(__dirname, 'jobs.json')); })();
