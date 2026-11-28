// Test the staging build isolation gate without accessing any real environment.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const scratch = mkdtempSync(join(tmpdir(), 'nexora-staging-guard-'));
const script = resolve(__dirname, 'security-check.js');
const base = {
  VERCEL_ENV: 'preview',
  VERCEL_GIT_COMMIT_REF: 'codex/india-phase1-security',
  EXPO_PUBLIC_APP_ENV: 'staging',
  EXPO_PUBLIC_SUPABASE_URL: 'https://sgbcfaeibbnrujoreapp.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_synthetic_fixture',
  EXPO_PUBLIC_BACKEND_URL: 'https://staging.example.invalid',
  NEXORA_STAGING_BACKEND_URL: 'https://staging.example.invalid',
};
function check(overrides, expected) {
  const result = spawnSync(process.execPath, [script, '--client-env'], {
    cwd: scratch,
    env: { ...base, ...overrides },
    encoding: 'utf8',
  });
  assert.equal(result.status, expected, result.stderr || result.error?.message);
}
try {
  check({}, 0);
  check({ EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  check({ EXPO_PUBLIC_SUPABASE_URL: 'https://lfwxqepehebkzsnrdfkw.supabase.co' }, 1);
  check({ EXPO_PUBLIC_SUPABASE_ANON_KEY: '' }, 1);
  check({ EXPO_PUBLIC_BACKEND_URL: 'https://nexora-ride-api.onrender.com',
          NEXORA_STAGING_BACKEND_URL: 'https://nexora-ride-api.onrender.com' }, 1);
  check({ EXPO_PUBLIC_BACKEND_URL: 'https://other.example.invalid' }, 1);
  check({ EXPO_PUBLIC_BACKEND_URL: 'http://staging.example.invalid' }, 1);
  check({ NEXORA_STAGING_BACKEND_URL: '' }, 1);
  check({ VERCEL_ENV: '', VERCEL_GIT_COMMIT_REF: '', EXPO_PUBLIC_APP_ENV: 'development',
          EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_ANON_KEY: '',
          EXPO_PUBLIC_BACKEND_URL: '', NEXORA_STAGING_BACKEND_URL: '' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase4-e2e' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase4-e2e', EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase5-launch-readiness' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase5-launch-readiness', EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase6-performance' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase6-performance', EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase7-privacy-release' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase7-privacy-release', EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase7-integrated-release' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/phase7-integrated-release', EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/yana-transparent-logo' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/yana-transparent-logo', EXPO_PUBLIC_APP_ENV: '' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/yana-transparent-logo', EXPO_PUBLIC_SUPABASE_URL: '' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/yana-transparent-logo', EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/yana-direct-home' }, 0);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/yana-direct-home', EXPO_PUBLIC_APP_ENV: '' }, 1);
  check({ VERCEL_GIT_COMMIT_REF: 'codex/yana-direct-home', EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  for (const branch of ['codex/yana-france-localization', 'codex/yana-geoapify', 'codex/yana-launch-security']) {
    check({ VERCEL_GIT_COMMIT_REF: branch }, 0);
    check({ VERCEL_GIT_COMMIT_REF: branch, EXPO_PUBLIC_APP_ENV: '' }, 1);
    check({ VERCEL_GIT_COMMIT_REF: branch, EXPO_PUBLIC_APP_ENV: 'production' }, 1);
  }
  console.log('Staging build isolation: all checks passed (synthetic settings only)');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
