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
  const accessibilityFailures = [];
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
        if (process.env.AXE_SCRIPT) {
          await page.addScriptTag({ path: process.env.AXE_SCRIPT });
          const report = await page.evaluate(async () => {
            const result = await window.axe.run(document, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
            });
            return { violations: result.violations, incomplete: result.incomplete.map(({ id, impact, description, nodes }) => ({
              id, impact, description, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary }))
            })), passes: result.passes.map(({ id }) => id) };
          });
          const label = viewport.width + '-' + name;
          fs.writeFileSync('phase3-browser-evidence/' + label + '-accessibility.json', JSON.stringify(report, null, 2));
          for (const violation of report.violations) {
            const description = label + ': ' + violation.id + ' (' + violation.impact + '), ' + violation.nodes.length + ' node(s)';
            accessibilityFailures.push(description);
            console.log('ACCESSIBILITY VIOLATION ' + description);
          }
          console.log('ACCESSIBILITY SCAN ' + label + ': ' + report.passes.length + ' rules passed; ' + report.violations.length + ' failed; ' + report.incomplete.length + ' require manual review');
        }
      }
        async function assertRoundedFocus(field) {
          const focus = await field.evaluate(el => {
            const shell = el.closest('[data-testid="rounded-input-shell"]');
            if (!shell) throw new Error('Missing input shell');
            const inner = getComputedStyle(el);
            const outer = getComputedStyle(shell);
            return { focused: document.activeElement === el, inner: inner.outlineStyle,
              outer: outer.outlineStyle, outerWidth: parseFloat(outer.outlineWidth),
              radius: parseFloat(outer.borderTopLeftRadius) };
          });
          assert.ok(focus.focused, 'Editable field must retain focus');
          assert.equal(focus.inner, 'none', 'Unexpected duplicate rectangular input outline');
          assert.equal(focus.outer, 'solid', 'Missing accessible outer focus indicator');
          assert.ok(focus.outerWidth >= 2 && focus.radius > 0, 'Outer focus must be visible and rounded');
        }
      try {
        // Public legal pages: direct unauthenticated URLs and market separation.
        for (const route of ['privacy-policy', 'terms-of-service']) {
          await page.goto(origin + '/' + route + '?country=FR');
          await page.getByText('Document non publié', { exact: true }).waitFor({ state: 'visible' });
          assert.equal(await page.getByText('Document not published', { exact: true }).count(), 0);
          await page.getByRole('button', { name: 'India · English', exact: true }).click();
          await page.waitForURL(url => url.searchParams.get('country') === 'IN');
          await page.getByText('Document not published', { exact: true }).waitFor({ state: 'visible' });
          assert.equal(await page.getByText('Document non publié', { exact: true }).count(), 0);
        }
        await page.goto(origin + '/support?country=FR');
        await page.getByText('Assistance et sécurité', { exact: true }).waitFor({ state: 'visible' });
        assert.equal(await page.getByText('Help and safety', { exact: true }).count(), 0);
        await page.getByRole('button', { name: 'India · English', exact: true }).click();
        await page.getByText('Help and safety', { exact: true }).waitFor({ state: 'visible' });
        assert.equal(await page.getByText('Assistance et sécurité', { exact: true }).count(), 0);
        console.log('PUBLIC LEGAL ROUTES: guest access, country switching and draft suppression passed');
        // Approved homepage: exercise actual controls, not a flattened mockup.
        await context.grantPermissions(['geolocation'], { origin });
        await context.setGeolocation({ latitude: 12.9716, longitude: 77.5946 });
        await context.route('https://nominatim.openstreetmap.org/reverse?**', route => route.fulfill({
          status: 200, contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({ address: { city: 'Bengaluru', country_code: 'in' }, display_name: 'Synthetic Bengaluru, India' })
        }));
        const welcomeStarted = Date.now();
        await page.goto(origin + '/');
        const guestEntry = page.getByText('Explore as guest', { exact: true }).first();
        await guestEntry.waitFor({ state: 'visible' });
        await page.waitForURL(url => url.pathname === '/welcome');
        const welcomeReadyMs = Date.now() - welcomeStarted;
        const pickupButton = page.getByRole('button', { name: 'Choose pickup location', exact: true });
        const destinationButton = page.getByRole('button', { name: 'Choose destination location', exact: true });
        assert.equal(await pickupButton.count(), 0, 'Signed-out users should see registration first');
        assert.equal(await page.getByRole('button', { name: 'Skip onboarding', exact: true }).count(), 0);
        await page.reload();
        await guestEntry.waitFor({ state: 'visible' });
        await page.getByRole('heading', { name: 'Welcome to YANA', exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('img', { name: 'YANA', exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Send verification code', exact: true }).waitFor({ state: 'visible' });
        assert.equal(await page.getByRole('textbox', { name: 'Invite code (optional)', exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Add invite code (optional)', exact: true }).click();
        const invite = page.getByRole('textbox', { name: 'Invite code (optional)', exact: true });
        await invite.fill('TEST');
        assert.equal(await invite.inputValue(), 'TEST');
        await invite.fill('');
        await page.reload();
        await guestEntry.waitFor({ state: 'visible' });
        await capture('entry-login');
        console.log('PASS branded registration and optional invite expansion at ' + viewport.width + 'px');
        const guestStarted = Date.now();
        await guestEntry.click();
        await pickupButton.waitFor({ state: 'visible' });
        console.log('PHASE6_BROWSER_BASELINE ' + JSON.stringify({ viewport: viewport.width, welcomeReadyMs, guestHomeReadyMs: Date.now() - guestStarted }));
        console.log('PASS login-first launch and explicit guest access at ' + viewport.width + 'px');
        await page.getByText('Shared Journeys', { exact: true }).waitFor({ state: 'visible' });
        if (process.env.EXPECT_YANA === '1') {
          await page.getByRole('img', { name: 'YANA', exact: true }).waitFor({ state: 'visible' });
          const emblem = page.getByTestId('yana-round-emblem').first();
          await emblem.waitFor({ state: 'visible' });
          const geometry = await emblem.evaluate(el => {
            const rect = el.getBoundingClientRect();
            const css = getComputedStyle(el);
            return { width: rect.width, height: rect.height, radius: parseFloat(css.borderTopLeftRadius), background: css.backgroundColor };
          });
          assert.ok(Math.abs(geometry.width - geometry.height) <= 1, 'YANA emblem must be square before rounding');
          assert.ok(geometry.radius >= geometry.width / 2 - 1, 'YANA emblem must be circular');
          assert.equal(geometry.background, 'rgba(0, 0, 0, 0)', 'YANA emblem must not have a pasted-on backing');
          console.log('PASS circular transparent YANA emblem at ' + viewport.width + 'px');
        }
        assert.equal(await page.getByText('Reliable, affordable and sustainable', { exact: false }).count(), 0);
        await capture('approved-home');
        if (process.env.AXE_SCRIPT) {
          await page.getByRole('heading', { name: 'Shared Journeys', exact: true }).waitFor({ state: 'visible' });
          await pickupButton.focus();
          assert.ok(await pickupButton.evaluate(el => el === document.activeElement), 'Pickup control must accept keyboard focus');
          console.log('PASS keyboard focus on pickup control at ' + viewport.width + 'px');
        }
        await pickupButton.click();
        await page.getByText('Leaving from', { exact: true }).waitFor({ state: 'visible' });
        const leavingSearch = page.getByRole('textbox', { name: 'Search locations', exact: true });
        await leavingSearch.focus();
        await assertRoundedFocus(leavingSearch);
        // All external requests are blocked by the browser fixture: verify the
        // exact reported uppercase query works without a geocoding connection.
        await page.evaluate(() => {
          // No microphone recording: simulate browser speech events deterministically.
          window.SpeechRecognition = class {
            start() {
              this.onstart?.();
              this.onresult?.({results:[[{transcript:'PRESIDENCY UNIVERSITY'}]]});
              this.onend?.();
            }
            abort() { this.onend?.(); }
          };
        });
        await page.getByRole('button', { name: 'Voice search', exact: true }).click();
        assert.equal(await leavingSearch.inputValue(), 'PRESIDENCY UNIVERSITY');
        console.log('PASS voice transcript reaches location search at ' + viewport.width + 'px');
        await page.evaluate(() => {
          window.SpeechRecognition = class {
            start() { this.onerror?.({error:'not-allowed'}); this.onend?.(); }
            abort() {}
          };
        });
        await page.getByRole('button', { name: 'Voice search', exact: true }).click();
        await page.getByText('Allow microphone access in your browser site settings, then try again.', {exact:true}).waitFor({state:'visible'});
        console.log('PASS microphone denial guidance at ' + viewport.width + 'px');
        await leavingSearch.fill('PRESIDENCY UNIVERSITY');
        await page.getByRole('button', { name: 'Select Presidency University (campus)', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
        await page.getByRole('button', { name: 'Select Presidency University Hostel', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
        await page.getByRole('button', { name: 'Choose exact location on map', exact: true }).waitFor({ state: 'visible' });
        console.log('PASS reported PRESIDENCY UNIVERSITY homepage query with external network blocked at ' + viewport.width + 'px');
        await leavingSearch.fill('Bengaluru');
        assert.equal(await leavingSearch.inputValue(), 'Bengaluru');
        await leavingSearch.fill('');
        await page.getByRole('button', { name: 'Close location search', exact: true }).click();
        await leavingSearch.waitFor({ state: 'hidden' });
        // Defer the browser GPS callback so the loader remains mounted during both checks.
        await page.evaluate(() => {
          const gps = navigator.geolocation;
          const original = gps.getCurrentPosition;
          let pending;
          gps.getCurrentPosition = (...args) => { pending = args; };
          window.releaseTestLocation = () => {
            gps.getCurrentPosition = original;
            if (pending) original.apply(gps, pending);
            delete window.releaseTestLocation;
          };
        });
        const loadingRing = page.getByTestId('yana-loading-ring-shell');
        try {
          await page.getByRole('button', { name: 'Use current location for pickup' }).click();
          await loadingRing.waitFor({ state: 'visible', timeout: 5000 });
          assert.equal(await loadingRing.evaluate(el => getComputedStyle(el).transform), 'none');
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await page.waitForFunction(() => {
            const ring = document.querySelector('[data-testid="yana-loading-ring-shell"]');
            if (!ring) return false;
            const transform = getComputedStyle(ring).transform;
            const lift = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
            return lift < -0.1 && lift >= -2.01;
          }, undefined, { timeout: 5000 });
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.waitForFunction(() => {
            const ring = document.querySelector('[data-testid="yana-loading-ring-shell"]');
            return ring && getComputedStyle(ring).transform === 'none';
          }, undefined, { timeout: 5000 });
          console.log('PASS subtle loading motion and reduced-motion preference at ' + viewport.width + 'px');
        } finally {
          await page.evaluate(() => window.releaseTestLocation?.());
        }
        await pickupButton.getByText('Bengaluru', { exact: true }).waitFor({ state: 'visible' });
        await loadingRing.waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'Open destination search', exact: true }).click();
        await page.getByText('Going to', { exact: true }).waitFor({ state: 'visible' });
        const goingSearch = page.getByRole('textbox', { name: 'Search locations', exact: true });
        await goingSearch.focus();
        await assertRoundedFocus(goingSearch);
        console.log('PASS rounded homepage pickup and destination search at ' + viewport.width + 'px');
        await page.getByRole('button', { name: 'Select Chennai', exact: true }).click();
        await destinationButton.getByText('Chennai', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Swap pickup and destination', exact: true }).click();
        await pickupButton.getByText('Chennai', { exact: true }).waitFor({ state: 'visible' });
        await destinationButton.getByText('Bengaluru', { exact: true }).waitFor({ state: 'visible' });
        // The browser context requests reduced motion.
        assert.ok(await page.getByTestId('motion-swap').evaluate(el => {
          const transform = getComputedStyle(el).transform;
          return transform === 'none' || new DOMMatrixReadOnly(transform).isIdentity;
        }), 'Reduced motion must suppress swap animation');
        assert.ok(await page.getByTestId('motion-brand-artwork').evaluate(el => Number(getComputedStyle(el).opacity) === 1), 'Reduced motion must keep logo visible');
        console.log('PASS reduced-motion icon and logo at ' + viewport.width + 'px');
        await page.getByRole('button', { name: 'Choose departure date', exact: true }).click();
        await page.getByText('Select Departure Date', { exact: true }).waitFor({ state: 'visible' });
        if (process.env.AXE_SCRIPT) await capture('departure-calendar');
        await page.getByRole('button', { name: 'Close date picker', exact: true }).click();
        await page.getByRole('button', { name: 'Choose optional return date', exact: true }).click();
        await page.getByText('Select Return Date', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Close date picker', exact: true }).click();
        await page.getByRole('button', { name: 'Choose number of passengers', exact: true }).click();
        await page.getByText('2 passengers', { exact: true }).click();
        await page.getByRole('button', { name: 'Choose number of passengers', exact: true }).getByText('2 passengers', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Close passenger picker', exact: true }).waitFor({ state: 'hidden' });
        await capture('approved-home-filled');
        await page.getByRole('button', { name: 'Find a Ride', exact: true }).click();
        await page.waitForURL(url => url.pathname === '/carpool-results' && url.searchParams.get('origin') === 'Chennai' && url.searchParams.get('destination') === 'Bengaluru' && url.searchParams.get('seats') === '2');
        console.log('PASS approved home GPS fixture, destination picker, swap, calendar, passenger count and route at ' + viewport.width + 'px');
        await page.goto(origin + '/carpool-results?origin=Chennai&destination=Bengaluru&seats=2&returnDate=2099-12-20');
        await page.getByRole('button', { name: 'Find return rides', exact: true }).click();
        await page.waitForURL(url => url.pathname === '/carpool-results'
          && url.searchParams.get('origin') === 'Bengaluru'
          && url.searchParams.get('destination') === 'Chennai'
          && url.searchParams.get('date') === '2099-12-20'
          && url.searchParams.get('seats') === '2'
          && !url.searchParams.has('returnDate'));
        console.log('PASS return route and selected return date at ' + viewport.width + 'px');
        await page.goto(origin + '/onboarding');
        await guestEntry.waitFor({ state: 'visible' });
        await page.waitForURL(url => url.pathname === '/welcome');
        assert.equal(await page.getByRole('button', { name: 'Skip onboarding', exact: true }).count(), 0);
        console.log('PASS legacy onboarding URL redirects to login at ' + viewport.width + 'px');
        await page.goto(origin + '/profile');
        await page.getByText('Exploring as Guest', { exact: true }).waitFor({ state: 'visible' });
        await page.getByText('Sign in / Register', { exact: true }).click();
        const nameInput = page.getByRole('textbox', { name: 'Full name', exact: true });
        await nameInput.waitFor({ state: 'visible' });
        await nameInput.click();
        await assertRoundedFocus(nameInput);
        await nameInput.fill('Synthetic Test');
        assert.equal(await nameInput.inputValue(), 'Synthetic Test');
        await nameInput.fill('');
        const mobileInput = page.getByRole('textbox', { name: 'Mobile contact number', exact: true });
        await mobileInput.focus();
        await assertRoundedFocus(mobileInput);
        await nameInput.focus();
        await assertRoundedFocus(nameInput);
        console.log('PASS rounded registration focus and typing at ' + viewport.width + 'px');
        await page.getByRole('button', { name: 'Country, India', exact: true }).click();
        await page.getByRole('button', { name: 'France, +33', exact: true }).waitFor({ state: 'visible' });
        if (process.env.AXE_SCRIPT) await capture('country-picker');
        await page.getByRole('button', { name: 'France, +33', exact: true }).click();
        await page.getByRole('button', { name: 'Pays, France', exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Fermer la sélection du pays', exact: true }).waitFor({ state: 'hidden' });
        await capture('registration-france');
        const meta = await page.locator('meta[name=viewport]').getAttribute('content');
        assert.ok(!/user-scalable=no|maximum-scale=1(?:[, ]|$)/.test(meta), 'browser zoom disabled');
        // The home flow above intentionally saved Chennai. Verify persistence, then reset only synthetic history to exercise a genuinely empty state.
        const history = await page.evaluate(() => JSON.parse(localStorage.getItem('@nexoraride/recent_searches') || '[]'));
        assert.ok(history.some(item => item.location?.name === 'Chennai'), 'Selected destination must persist in recent history');
        await page.evaluate(() => localStorage.removeItem('@nexoraride/recent_searches'));
        await page.goto(origin + '/location-search');
        const pickup = page.getByRole('textbox', { name: 'Pickup location', exact: true });
        await pickup.waitFor({ state: 'visible' });
        await pickup.focus();
        await assertRoundedFocus(pickup);
        await pickup.fill('Bengaluru');
        await page.getByRole('button', { name: 'Clear pickup location', exact: true }).click();
        assert.equal(await pickup.inputValue(), '');
        await page.getByRole('textbox', { name: 'Drop location', exact: true }).waitFor({ state: 'visible' });
        await page.getByText('Search for a location', { exact: true }).waitFor({ state: 'visible' });
        assert.equal(await page.getByText('Rajanukunte Bus Station', { exact: true }).count(), 0, 'fabricated history');
        await capture('location-search');
        await page.goto(origin + '/carpool-results?origin=Bengaluru&destination=Chennai&seats=2');
        await page.getByText('Unable to load rides.', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Try again', exact: true }).click();
        await page.getByText('Unable to load rides.', { exact: true }).waitFor({ state: 'visible' });
        await capture('results-outage');
        await page.goto(origin + '/carpool-results');
        await page.getByText('Choose a pickup and destination', { exact: true }).waitFor({ state: 'visible' });
        await page.goto(origin + '/carpool-detail');
        await page.getByText('This ride is no longer available.', { exact: true }).waitFor({ state: 'visible' });
        await page.goto(origin + '/publish');
        await page.getByText('Driver Verification Required', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Sign In to Verify Driver Account', exact: true }).waitFor({ state: 'visible' });
        await capture('publish-guest');
        await page.goto(origin + '/profile');
        await page.getByText('Exploring as Guest', { exact: true }).waitFor({ state: 'visible' });
        await capture('profile-guest');
        if (process.env.AXE_SCRIPT) {
          const preference = page.getByRole('radio', { name: 'Bla - Quiet', exact: true });
          await preference.focus();
          assert.ok(await preference.evaluate(el => el === document.activeElement), 'Radio control must accept keyboard focus');
          assert.notEqual(await preference.getAttribute('aria-checked'), null, 'Radio must expose checked state');
        }
        await page.goto(origin + '/rides');
        await page.getByRole('button', { name: 'Past', exact: true }).click();
        await page.getByRole('button', { name: 'Published', exact: true }).click();
        await capture('rides-guest');
        // Regression: selecting France must persist through guest profile, languages and reload.
        await page.goto(origin + '/welcome');
        await page.getByRole('button', { name: 'Country, India', exact: true }).click();
        await page.getByRole('button', { name: 'France, +33', exact: true }).click();
        await page.getByText('Explorer en mode invité', { exact: true }).first().click();
        await page.waitForURL(url => url.pathname !== '/welcome');
        await page.getByRole('heading', { name: 'Des trajets partagés', exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Rechercher un trajet', exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Pays d’utilisation, France', exact: true }).waitFor({ state: 'visible' });
        assert.equal(await page.getByRole('button', { name: 'Find a Ride', exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Choisir la date de départ', exact: true }).click();
        await page.getByRole('dialog').getByText('Date de départ', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Mois suivant', exact: true }).click();
        await page.getByRole('button', { name: 'Fermer le calendrier', exact: true }).click();
        await page.getByRole('button', { name: 'Choisir le nombre de passagers', exact: true }).click();
        await page.getByRole('dialog').getByText('Nombre de passagers', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('dialog').getByText('2 passagers', { exact: true }).click();
        await page.goto(origin + '/profile');
        await page.getByText('France • Covoiturage frais partagés (€)', { exact: true }).waitFor({ state: 'visible' });
        assert.equal(await page.getByText('India • 100% Free Community (₹)', { exact: true }).count(), 0);
        await page.getByText('Langue de l’application', { exact: true }).first().click();
        const french = page.getByRole('button', { name: 'Français, French', exact: true });
        const english = page.getByRole('button', { name: 'English, English', exact: true });
        await french.waitFor({ state: 'visible' });
        await english.waitFor({ state: 'visible' });
        assert.ok(await french.evaluate(el => Boolean(el.compareDocumentPosition(Array.from(document.querySelectorAll('[role=button],button')).find(b => b.getAttribute('aria-label') === 'English, English')) & Node.DOCUMENT_POSITION_FOLLOWING)), 'French should precede English');
        await capture('profile-france-language');
        await page.goto(origin + '/publish');
        await page.getByText('Vérification du conducteur requise', { exact: true }).waitFor({ state: 'visible' });
        await page.getByText('3. Certificat d’immatriculation (carte grise)', { exact: true }).waitFor({ state: 'visible' });
        await page.getByText('4. Justificatif d’assurance automobile adaptée au covoiturage', { exact: true }).waitFor({ state: 'visible' });
        await page.getByText('6. Contrôle technique valide, le cas échéant', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Se connecter pour vérifier mon profil', exact: true }).waitFor({ state: 'visible' });
        assert.equal(await page.getByText(/White-Plate|Aadhaar|Government Driving License/).count(), 0, 'Indian documents leaked into France publish screen');
        await capture('publish-france-guest');
        await page.goto(origin + '/profile');
        await page.reload();
        await page.getByText('France • Covoiturage frais partagés (€)', { exact: true }).waitFor({ state: 'visible' });
        console.log('PASS France guest profile, French-first languages and country persistence at ' + viewport.width + 'px');
        assert.deepEqual(errors, [], 'Uncaught browser exceptions');
        console.log('PASS public browser smoke at ' + viewport.width + 'px (login-first entry and legacy redirect, contextual sign-in, registration market, zoom, real recents, search clearing, outage retry, guest publish/profile/history)');
      } catch (error) {
        await page.screenshot({ path: 'phase3-browser-evidence/' + viewport.width + '-failure.png' }).catch(() => {});
        throw error;
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  assert.deepEqual(accessibilityFailures, [], 'WCAG automated public-screen violations');
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
