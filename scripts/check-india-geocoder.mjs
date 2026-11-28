// Run only against an owner-controlled dedicated India geocoder.
import assert from 'node:assert/strict';
const base = process.env.INDIA_GEOCODER_URL;
assert.ok(base && /^https:\/\//.test(base), 'Set INDIA_GEOCODER_URL to the dedicated HTTPS gateway');
const endpoint = new URL(base);
assert.ok(endpoint.hostname !== 'photon.komoot.io' && !endpoint.username && !endpoint.password, 'Do not run bulk probes against public demo or embed credentials');
const queries = [
  ['Presidency University Bengaluru', /presidency/i],
  ['Indian Institute of Technology Madras', /iit|indian institute of technology/i],
  ['Lal Bahadur Shastri National Academy of Administration Mussoorie', /shastri|academy/i],
  ['DBMS Kadma High School Jamshedpur', /d\.?b\.?m\.?s\.?|dbms/i],
  ['MG Road Bengaluru', /mg road|m\.? g\.? road|mahatma gandhi/i],
  ['Anna Salai Chennai', /anna salai|mount road/i],
  ['Chandni Chowk Delhi', /chandni/i],
  ['Hazratganj Lucknow', /hazratganj/i],
  ['Banjara Hills Hyderabad', /banjara/i],
  ['Pan Bazaar Guwahati', /pan bazar|pan bazaar/i],
  ['Jadavpur University Kolkata', /jadavpur/i],
  ['Kochi Marine Drive', /marine drive/i],
  ['560038', /560038|indiranagar/i],
];
let failed = 0;
for (const [query, expected] of queries) {
  try {
    const url = new URL(endpoint.href.replace(/\/$/, '') + '/api/');
    url.search = new URLSearchParams({q:query,countrycode:'IN',limit:'20',lang:'en',dedupe:'0'});
    const start = Date.now();
    const response = await fetch(url,{signal:AbortSignal.timeout(10000)});
    assert.ok(response.ok, 'HTTP ' + response.status);
    const {features} = await response.json();
    assert.ok(Array.isArray(features) && features.length, 'No results');
    assert.ok(features.every(f => String(f.properties?.countrycode ?? '').toUpperCase()==='IN' && f.geometry?.coordinates?.length>=2 && f.geometry.coordinates.slice(0,2).every(Number.isFinite)), 'Invalid country or coordinates');
    assert.ok(features.some(f=>expected.test([f.properties?.name,f.properties?.street,f.properties?.city,f.properties?.postcode].join(' '))), 'Expected name not found');
    console.log('PASS', query, Date.now()-start+'ms');
  } catch(error) { failed++; console.error('FAIL',query,error.message); }
}
console.log('Live probe:', queries.length-failed, '/', queries.length, 'passed; representative sample only, not nationwide completeness');
process.exitCode = failed ? 1 : 0;
