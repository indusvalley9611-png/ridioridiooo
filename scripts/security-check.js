// Dependency-free, redacted secret-pattern and Expo public environment guard.
// A clean result is not a history scan or proof that no credentials exist.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const issues = [];
const add = (where, kind) => issues.push({ where, kind });
const args = process.argv.slice(2);
const patterns = [
  ['Brevo private credential', /\b(?:xsmtpsib|xkeysib)-[A-Za-z0-9-]{20,}/g],
  ['Supabase private key', /\bsb_secret_[A-Za-z0-9_-]{15,}/g],
  ['Stripe private key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}/g],
  ['Stripe webhook credential', /\bwhsec_[A-Za-z0-9]{24,}/g],
  ['GitHub credential', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g],
  ['AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['Private key material', /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/g],
];
function jwtRole(value) {
  try { return JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString('utf8')).role; }
  catch { return undefined; }
}
function scan(text, where) {
  for (const [kind, re] of patterns) {
    re.lastIndex = 0;
    if (re.test(text)) add(where, kind);
  }
  for (const match of text.matchAll(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)) {
    const role = jwtRole(match[0]);
    if (role === 'service_role' || role === 'authenticated') add(where, 'Privileged JWT/session token');
  }
}
function checkPublic(key, value, where) {
  if (!key.startsWith('EXPO_PUBLIC_') || !value) return;
  if (/(?:SECRET|PRIVATE_KEY|SERVICE_ROLE|PASSWORD|AUTH_TOKEN|ACCESS_TOKEN|WEBHOOK)/i.test(key)) add(where + ':' + key, 'Private credential variable must not be public');
  scan(value, where + ':' + key);
  if (key === 'EXPO_PUBLIC_SUPABASE_ANON_KEY' &&
      !value.startsWith('sb_publishable_') && jwtRole(value) !== 'anon' &&
      !/^YOUR_(?:SUPABASE_)?(?:ANON_KEY|PUBLISHABLE_KEY)$/.test(value)) {
    add(where + ':' + key, 'Expected a publishable or legacy anon key');
  }
}
if (args.includes('--source')) {
  const names = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  let count = 0;
  for (const file of names) {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    const base = path.basename(file);
    if ((/^\.env(?:\.|$)/.test(base) && base !== '.env.example') || /\.(pem|pfx|p12|key|jks|keystore)$/i.test(base)) add(file, 'Tracked private configuration or key file');
    const buffer = fs.readFileSync(file);
    if (buffer.includes(0)) continue;
    scan(buffer.toString('utf8'), file);
    count += 1;
  }
  console.log('Scanned tracked text files: ' + count);
}
// Hosted Phase 2 builds must fail closed before Expo embeds public settings.
// Keep production and ordinary local/CI builds on their existing path.
function checkStagingBuild(env) {
  const phase2 = env.EXPO_PUBLIC_APP_ENV === 'staging' ||
    (env.VERCEL_ENV === 'preview' &&
      ['codex/india-phase1-security', 'codex/phase2-staging', 'codex/phase3-ui-ux', 'codex/phase4-e2e', 'codex/phase5-launch-readiness', 'codex/phase6-performance', 'codex/phase7-privacy-release', 'codex/phase7-integrated-release', 'codex/yana-transparent-logo', 'codex/yana-direct-home', 'codex/yana-france-localization', 'codex/yana-geoapify', 'codex/yana-launch-security'].includes(env.VERCEL_GIT_COMMIT_REF));
  if (!phase2) return;
  const expectedSupabase = 'https://sgbcfaeibbnrujoreapp.supabase.co';
  if (env.EXPO_PUBLIC_APP_ENV !== 'staging') add('staging build', 'Expected explicit staging environment');
  if (env.EXPO_PUBLIC_SUPABASE_URL !== expectedSupabase) add('staging build', 'Expected isolated staging Supabase origin');
  const publicKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!publicKey.startsWith('sb_publishable_')) {
    try {
      const claims = JSON.parse(Buffer.from(publicKey.split('.')[1], 'base64url').toString('utf8'));
      if (claims.role !== 'anon' || claims.ref !== 'sgbcfaeibbnrujoreapp') throw Error();
    } catch {
      add('staging build', 'Expected staging publishable or staging legacy anon key');
    }
  }
  try {
    const backend = new URL(env.EXPO_PUBLIC_BACKEND_URL || '');
    const expected = new URL(env.NEXORA_STAGING_BACKEND_URL || '');
    if (backend.protocol !== 'https:' || backend.origin !== expected.origin ||
        backend.href !== backend.origin + '/' || expected.href !== expected.origin + '/' ||
        backend.hostname === 'nexora-ride-api.onrender.com' ||
        backend.hostname === 'ridioridiooo.onrender.com') throw Error();
  } catch {
    add('staging build', 'Expected explicitly configured HTTPS staging backend origin');
  }
}
if (args.includes('--client-env')) {
  checkStagingBuild(process.env);
  for (const [key, value] of Object.entries(process.env)) checkPublic(key, value, 'process environment');
  for (const file of fs.readdirSync('.').filter(name => /^\.env(?:\.|$)/.test(name) && !/\.example$/.test(name))) {
    if (!fs.statSync(file).isFile()) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?(EXPO_PUBLIC_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
      if (!m) continue;
      let value = m[2].replace(/\s+#.*$/, '').trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      checkPublic(m[1], value, file);
    }
  }
}
if (issues.length) {
  for (const issue of issues) console.error(issue.where + ': ' + issue.kind + ' (value withheld)');
  process.exitCode = 1;
} else console.log('Security guard: no matching private credential patterns found in checked inputs.');
