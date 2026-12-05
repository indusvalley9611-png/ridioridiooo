// Deterministic integration checks for the real search pipeline and provider mapping.
// All requests are mocked; CI never depends on a public geocoding demo server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/geocoding.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;

const calls = [];
let providerDown = false;
const feature = (name, countrycode, osm_key, osm_value, longitude, latitude, city) => ({
  type: 'Feature',
  geometry: { coordinates: [longitude, latitude] },
  properties: { name, countrycode, osm_key, osm_value, city, state: countrycode === 'IN' ? 'Karnataka' : 'Île-de-France' },
});
const answers = {
  'presidency university girls and boys hostel': [],
  'presidency university hostel': [feature('Presidency University Hostel', 'IN', 'amenity', 'college', 77.5435354, 13.1835283, 'Ittagalapura')],
  'dbms english school': [feature('Unrelated English School', 'IN', 'amenity', 'school', 77.0, 12.0, 'Other City')],
  'dbms english': [],
  dbms: [feature('D.B.M.S. KADMA HIGH SCHOOL', 'IN', 'amenity', 'school', 86.18, 22.8, 'Jamshedpur')],
  'hopital necker paris': [feature('Hôpital Necker Enfants Malades', 'FR', 'amenity', 'hospital', 2.313, 48.846, 'Paris')],
  'rue de rivoli paris': [feature('Rue de Rivoli', 'FR', 'highway', 'residential', 2.35, 48.857, 'Paris')],
  '12 main road indiranagar': [{ ...feature('12', 'IN', 'building', 'yes', 77.6401, 12.9781, 'Bengaluru'), properties: { ...feature('12', 'IN', 'building', 'yes', 77.6401, 12.9781, 'Bengaluru').properties, housenumber: '12', street: 'Main Road', locality: 'Indiranagar', type: 'house' } }],
  'main road': [
    feature('Main Road', 'IN', 'highway', 'residential', 77.6000, 12.9500, 'Bengaluru'),
    feature('Main Road', 'IN', 'highway', 'residential', 77.6005, 12.9500, 'Bengaluru'),
    feature('Wrong-country Main Road', 'FR', 'highway', 'residential', 2.35, 48.857, 'Paris'),
  ],
};
const fetchMock = async (url) => {
  if (providerDown) return { ok: false, status: 503 };
  const parsed = new URL(url);
  calls.push(parsed);
  if (parsed.hostname === 'nominatim.openstreetmap.org') {
    if (parsed.pathname !== '/reverse') throw Error('Public Nominatim must never be called by autocomplete');
    const lat = Number(parsed.searchParams.get('lat'));
    return { ok: true, json: async () => ({ display_name: '12 Main Road, Indiranagar, Bengaluru, Karnataka, India', address: { house_number: '12', road: 'Main Road', suburb: 'Indiranagar', city: 'Bengaluru', state: 'Karnataka', postcode: '560038', country_code: lat === 12.99 ? 'fr' : 'in' } }) };
  }
  if (parsed.hostname === 'data.geopf.fr') {
    assert.equal(parsed.pathname, '/geocodage/search');
    assert.equal(parsed.searchParams.get('index'), 'address');
    return { ok: true, json: async () => ({ features: Array.from({ length: 10 }, (_, i) => ({
      geometry: { coordinates: [2.30 + i / 1000, 48.84] },
      properties: { id: `street-${i}`, name: 'Necker Street', city: 'Paris', label: 'Necker Street, Paris', type: 'street' },
    })) }) };
  }
  assert.equal(parsed.hostname, 'photon.komoot.io');
  assert.ok(['IN', 'FR'].includes(parsed.searchParams.get('countrycode')));
  const query = parsed.searchParams.get('q').toLowerCase();
  return { ok: true, json: async () => ({ features: answers[query] || [] }) };
};
const moduleStub = { exports: {} };
vm.runInNewContext(compiled, {
  module: moduleStub,
  exports: moduleStub.exports,
  require: (id) => {
    if (id.includes('countryService')) return { countryService: {
      getActiveCountry: async () => 'IN',
      isCoordinatesInCountry: (p, c) => c === 'IN' ? p.latitude > 6 && p.latitude < 37 : p.latitude > 41 && p.latitude < 52,
    } };
    return {};
  },
  fetch: fetchMock,
  URL,
  AbortController,
  setTimeout,
  clearTimeout,
  console,
  process: { env: {} },
}, { filename: 'geocoding.ts' });

async function main() {
  const geocoder = new moduleStub.exports.RealGeocodingProvider();
  const instant = geocoder.getInstantMatches('PRESIDENCY UNIVERSITY', 'IN');
  assert.ok(instant.some(p => p.name === 'Presidency University (campus)'));
  assert.ok(instant.some(p => p.name === 'Presidency University Hostel'));
  assert.ok(instant.every(p => p.countryCode === 'IN' && p.coordinates));
  assert.equal(geocoder.getInstantMatches('PRESIDENCY UNIVERSITY', 'FR').length, 0);
  const indiaPlace = instant[0].placeId;
  assert.equal((await geocoder.getPlaceDetails(indiaPlace, 'IN')).countryCode, 'IN');
  assert.equal(await geocoder.getPlaceDetails(indiaPlace, 'FR'), null);
  const francePlace = geocoder.getInstantMatches('Paris', 'FR')[0].placeId;
  assert.equal((await geocoder.getPlaceDetails(francePlace, 'FR')).countryCode, 'FR');
  assert.equal(await geocoder.getPlaceDetails(francePlace, 'IN'), null);
  assert.equal(await geocoder.getPlaceDetails('in-pin-560038-Indiranagar', 'FR'), null);
  // Exercise bounded, country-scoped detail caching directly in this isolated VM.
  const now = Date.now();
  for (let index = 0; index < 600; index++) {
    geocoder.rememberPlace({placeId: 'synthetic-' + index, countryCode: 'IN', name: 'Synthetic', address: 'Synthetic', coordinates: {latitude: 12.9, longitude: 77.6}, isDemo: false});
  }
  assert.equal(geocoder.placeCache.size, 512);
  assert.equal(geocoder.cachedPlace('synthetic-0', 'IN'), null);
  assert.equal(geocoder.cachedPlace('synthetic-599', 'FR'), null);
  assert.ok(geocoder.cachedPlace('synthetic-599', 'IN'));
  geocoder.placeCache.set('IN:synthetic-599', {value: geocoder.cachedPlace('synthetic-599', 'IN'), expiresAt: now - 1});
  assert.equal(geocoder.cachedPlace('synthetic-599', 'IN'), null);
  assert.equal((await geocoder.getPlaceDetails(indiaPlace, 'IN')).countryCode, 'IN');
  console.log('PASS detail cache country isolation, eviction, expiry and seed recovery');
  providerDown = true;
  await assert.rejects(geocoder.searchPlaces('Unseeded synthetic place', 'IN'), /temporarily unavailable/);
  const offline = await geocoder.searchPlaces('PRESIDENCY', 'IN');
  assert.ok(offline.some(p => p.name === 'Presidency University (campus)' && p.coordinates.latitude === 13.1713814));
  assert.ok(offline.some(p => p.name === 'Presidency University Hostel' && p.coordinates.longitude === 77.54354));
  providerDown = false;
  const recovered = await geocoder.searchPlaces('Presidency University Hostel', 'IN');
  assert.equal(recovered[0].name, 'Presidency University Hostel', 'Provider failures must not be cached as empty results');
  const hostel = await geocoder.searchPlaces('presidency university girls and boys hostel', 'IN');
  assert.equal(hostel[0].name, 'Presidency University Hostel');
  assert.equal(hostel[0].category, 'amenity');
  assert.ok(hostel.some(p => p.coordinates.latitude === 13.1835283 && p.coordinates.longitude === 77.5435354) || hostel.some(p => p.name === 'Presidency University Hostel' && p.coordinates.latitude === 13.18353));

  const school = await geocoder.searchPlaces('DBMS English School', 'IN');
  assert.equal(school[0].name, 'D.B.M.S. KADMA HIGH SCHOOL');
  assert.ok(calls.some((u) => u.searchParams.get('q') === 'dbms'));

  const hospital = await geocoder.searchPlaces('Hopital Necker Paris', 'FR');
  assert.equal(hospital[0].name, 'Hôpital Necker Enfants Malades');
  assert.equal(hospital[0].countryCode, 'FR');

  const road = await geocoder.searchPlaces('Rue de Rivoli Paris', 'FR');
  assert.ok(road.some((p) => p.name === 'Rue de Rivoli' && p.category === 'street'));

  const nearby = await geocoder.searchPlaces('Main Road', 'IN');
  assert.equal(nearby.filter((p) => p.name === 'Main Road').length, 2);
  assert.ok(nearby.every((p) => p.countryCode === 'IN'));
  const exact = await geocoder.searchPlaces('12 Main Road Indiranagar', 'IN');
  assert.equal(exact[0].name, '12 Main Road');
  assert.ok(exact[0].address.includes('Indiranagar'));
  assert.equal(exact[0].coordinates.longitude, 77.6401);
  const gps = { latitude: 12.978123, longitude: 77.640123 };
  const street = await geocoder.reverseGeocode(gps, 'IN');
  assert.equal(street.name, '12 Main Road');
  assert.ok(street.address.includes('Indiranagar'));
  assert.equal(street.coordinates.latitude, gps.latitude);
  assert.equal(street.coordinates.longitude, gps.longitude);
  const adjacent = await geocoder.reverseGeocode({ latitude: 12.978124, longitude: 77.640124 }, 'IN');
  assert.equal(adjacent.coordinates.latitude, 12.978124);
  assert.equal(await geocoder.reverseGeocode({ latitude: 12.99, longitude: 77.64 }, 'IN'), null);
  console.log('PASS India street address, house number, locality, exact pin coordinates and reverse-country rejection');
  console.log('PASS location search: hostel, school alias, hospital, road, nearby POIs, country isolation, no autocomplete Nominatim');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
