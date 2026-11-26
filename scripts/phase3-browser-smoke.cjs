// Public-screen browser checks in an isolated static export; never contact live services.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const { createServer } = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve('dist');
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  let filename = path.resolve(root, '.' + decodeURIComponent(pathname));
  if (!filename.startsWith(root + path.sep) && filename !== root) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
    if (path.extname(pathname)) { res.writeHead(404); return res.end(); }
    filename = path.join(root, 'index.html');
  }
  res.setHeader('Content-Type', mime[path.extname(filename)] || 'application/octet-stream');
  fs.createReadStream(filename).pipe(res);
});
async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  fs.mkdirSync('phase3-browser-evidence', { recursive: true });
  try {
    for (const viewport of [{ width: 360, height: 800 }, { width: 1440, height: 900 }]) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
      await context.route('**/*', async route => {
        if (route.request().url().startsWith(origin + '/')) return route.continue();
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      async function capture(name) {
        await page.screenshot({ path: 'phase3-browser-evidence/' + viewport.width + '-' + name + '.png' });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'horizontal page overflow');
      }
      try {
        await page.goto(origin + '/onboarding');
        await page.getByRole('button', { name: 'Skip onboarding', exact: true }).waitFor({ state: 'visible' });
        await capture('onboarding');
        const meta = await page.locator('meta[name=viewport]').getAttribute('content');
        assert.ok(!/user-scalable=no|maximum-scale=1(?:[, ]|$)/.test(meta), 'browser zoom disabled');
        await page.goto(origin + '/location-search');
        const pickup = page.getByRole('textbox', { name: 'Pickup location', exact: true });
        await pickup.waitFor({ state: 'visible' });
        await pickup.fill('Bengaluru');
        await page.getByRole('button', { name: 'Clear pickup location', exact: true }).click();
        assert.equal(await pickup.inputValue(), '');
        await page.getByRole('textbox', { name: 'Drop location', exact: true }).waitFor({ state: 'visible' });
        await capture('location-search');
        await page.goto(origin + '/carpool-results?origin=Bengaluru&destination=Chennai&seats=2');
        await page.getByText('Unable to load rides.', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Try again', exact: true }).click();
        await page.getByText('Unable to load rides.', { exact: true }).waitFor({ state: 'visible' });
        await capture('results-outage');
        assert.deepEqual(errors, [], 'Uncaught browser exceptions');
        console.log('PASS public browser smoke at ' + viewport.width + 'px (onboarding, search clearing, zoom, outage retry)');
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
