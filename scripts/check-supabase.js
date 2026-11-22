const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');

const envContent = fs.readFileSync('.env', 'utf-8');
const env = {};
envContent.split('\n').forEach(line => {
  const match = line.match(/^\s*([\w.-]+)\s*=\s*["']?(.*?)["']?\s*$/);
  if (match) env[match[1]] = match[2];
});

const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

console.log('--- SUPABASE LIVE DIAGNOSTIC ---');
console.log('Project URL:', url);
console.log('Anon Key:', key ? key.substring(0, 20) + '...' : 'NONE');

const supabase = createClient(url, key);

async function check() {
  const tables = ['users', 'drivers', 'rides', 'carpool_bookings', 'legal_documents', 'driver_consents'];
  for (const t of tables) {
    try {
      const { data, error } = await supabase.from(t).select('*');
      if (error) {
        console.log(`❌ Table '${t}':`, error.message, '| code:', error.code, '| details:', error.details);
      } else {
        console.log(`✅ Table '${t}': Accessible | Row count: ${data ? data.length : 0}`);
        if (data && data.length > 0) {
          console.log(`   Sample row:`, JSON.stringify(data[0]));
        }
      }
    } catch (err) {
      console.log(`❌ Table '${t}': Exception ->`, err.message, err.cause ? err.cause : '');
    }
  }

  // Also check auth settings
  console.log('\n--- AUTH TEST ---');
  try {
    const { data, error } = await supabase.auth.getSession();
    console.log('getSession status:', error ? error.message : 'OK');
  } catch (err) {
    console.log('auth exception:', err.message);
  }
}

check();
