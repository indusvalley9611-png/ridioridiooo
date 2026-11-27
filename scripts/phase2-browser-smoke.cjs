// Public-screen browser checks: isolated export or exact, allowlisted staging deployment.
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
  const hosted = process.env.PHASE2_HOSTED === '1';
  const expectedOrigin = 'https://ridioridiooo-qoq6u1zko-indusvalley9611-png.vercel.app';
  const stagingOrigins = new Set(['https://sgbcfaeibbnrujoreapp.supabase.co', 'https://nexora-ride-staging-api.onrender.com']);
  if (!hosted) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = hosted ? expectedOrigin : 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  fs.mkdirSync('phase2-browser-evidence', { recursive: true });
  try {
    for (const viewport of [{ width: 360, height: 800 }, { width: 1440, height: 900 }]) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
      await context.route('**/*', route => {
        const request = route.request();
        const target = new URL(request.url());
        if (target.origin === origin && ['GET', 'HEAD'].includes(request.method())) return route.continue();
        if (hosted && stagingOrigins.has(target.origin) && ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const visible = (label) => page.getByText(label, { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 });
      const click = (label) => page.getByText(label, { exact: true }).first().click();
      const capture = (name) => page.screenshot({ path: 'phase2-browser-evidence/' + (hosted ? 'hosted-' : 'isolated-') + viewport.width + '-' + name + '.png' });
      try {
        const response = await page.goto(origin + '/onboarding');
        assert.ok(response && response.ok(), 'Onboarding HTTP success required');
        assert.equal(new URL(page.url()).origin, origin, 'Unexpected redirect');
        await visible('Skip');
        await click('Skip');
        await visible('One last thing');
        await click('Save and continue');
        await visible('Please enter your full name (at least 2 characters)');
        await page.getByPlaceholder('e.g. Rahul Sharma').fill('Synthetic Passenger');
        await click('India');
        await visible('Select Country');
        await click('France (+33)');
        await page.getByPlaceholder('6 12 34 56 78').waitFor({ state: 'visible' });
        await page.getByPlaceholder('6 12 34 56 78').fill('123');
        await click('Save and continue');
        await visible('Veuillez saisir un numéro de mobile français valide (9 ou 10 chiffres)');
        await capture('registration-validation');
        await page.goto(origin + '/welcome');
        await visible('Explore without sign in instead');
        await click('Explore without sign in instead');
        await page.waitForURL(url => url.pathname === '/', { timeout: 20000 });
        await page.goto(origin + '/publish');
        await visible('Driver Verification Required');
        await visible('Sign In to Verify Driver Account');
        await capture('publish-guest');
        await page.goto(origin + '/profile');
        await visible('Exploring as Guest');
        await capture('profile-guest');
        await page.goto(origin + '/rides');
        await visible('Your Rides');
        await click('Past');
        await visible('No past trips yet');
        await click('Published');
        await visible('No published rides');
        await capture('ride-history-guest');
        assert.deepEqual(errors, [], 'Uncaught browser exceptions');
        console.log('PASS Phase 2 ' + (hosted ? 'hosted' : 'isolated') + ' browser smoke at ' + viewport.width + 'px: registration validation, country selection, guest navigation, driver gate and history');
      } catch (error) {
        await capture('failure').catch(() => {});
        throw error;
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { if (server.listening) server.close(); });
