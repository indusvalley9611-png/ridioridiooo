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
  const tables = [
    'profiles',
    'users',
    'vehicles',
    'rides',
    'bookings',
    'carpool_bookings',
    'drivers',
    'driver_profiles',
    'reviews',
    'legal_documents',
    'driver_consents'
  ];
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

  // Check profiles columns
  const { data: policies, error: polErr } = await supabase.rpc('get_policies');
  if (polErr) console.log('RPC get_policies not available');

  // Check bookings columns
  const { data: bData, error: bErr } = await supabase.from('bookings').select('*').limit(1);
  console.log('Bookings table check:', bErr ? bErr.message : 'OK', bData);

  // Check driver_profiles columns
  const { data: dData, error: dErr } = await supabase.from('driver_profiles').select('*').limit(1);
  console.log('Driver_profiles check:', dErr ? dErr.message : 'OK', dData);
}

check();
