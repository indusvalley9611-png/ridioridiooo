// Regression tests for the actual country boundary service (not a mocked geocoder).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/countryService.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
}).outputText;

const asyncStorage = {
  getItem: async () => null,
  setItem: async () => undefined,
};
const moduleStub = { exports: {} };
vm.runInNewContext(compiled, {
  module: moduleStub,
  exports: moduleStub.exports,
  require: (id) => {
    if (id === '@react-native-async-storage/async-storage') {
      return { __esModule: true, default: asyncStorage };
    }
    if (id === './supabaseClient') {
      return {
        supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
        isSupabaseConfigured: () => false,
      };
    }
    throw new Error('Unexpected country-service dependency: ' + id);
  },
  console,
}, { filename: 'countryService.ts' });

const service = moduleStub.exports.countryService;
const cases = [
  ['Bengaluru', { latitude: 12.9716, longitude: 77.5946 }, 'IN', true],
  ['Srinagar, Kashmir Valley', { latitude: 34.0837, longitude: 74.7973 }, 'IN', true],
  ['Jammu', { latitude: 32.7266, longitude: 74.8570 }, 'IN', true],
  ['Leh, Ladakh', { latitude: 34.1526, longitude: 77.5771 }, 'IN', true],
  ['Kargil, Ladakh', { latitude: 34.5539, longitude: 76.1349 }, 'IN', true],
  ['Port Blair, Andaman and Nicobar', { latitude: 11.6234, longitude: 92.7265 }, 'IN', true],
  ['Kavaratti, Lakshadweep', { latitude: 10.5667, longitude: 72.6417 }, 'IN', true],
  ['Colombo, Sri Lanka', { latitude: 6.9271, longitude: 79.8612 }, 'IN', false],
  ['Sialkot, Pakistan', { latitude: 32.4945, longitude: 74.5220 }, 'IN', false],
  ['Paris', { latitude: 48.8566, longitude: 2.3522 }, 'FR', true],
  ['Ajaccio, Corsica', { latitude: 41.9192, longitude: 8.7386 }, 'FR', true],
  ['Bastia, Corsica', { latitude: 42.6977, longitude: 9.4500 }, 'FR', true],
  ['Pointe-a-Pitre, Guadeloupe', { latitude: 16.2410, longitude: -61.5330 }, 'FR', true],
  ['Cayenne, French Guiana', { latitude: 4.9224, longitude: -52.3135 }, 'FR', true],
  ['Saint-Denis, Reunion', { latitude: -20.8789, longitude: 55.4481 }, 'FR', true],
  ['Mamoudzou, Mayotte', { latitude: -12.7806, longitude: 45.2278 }, 'FR', true],
  ['Marigot, Saint-Martin', { latitude: 18.0670, longitude: -63.0830 }, 'FR', true],
  ['Gustavia, Saint-Barthelemy', { latitude: 17.8960, longitude: -62.8500 }, 'FR', true],
  ['Noumea, New Caledonia', { latitude: -22.2558, longitude: 166.4505 }, 'FR', true],
  ['Papeete, French Polynesia', { latitude: -17.5516, longitude: -149.5585 }, 'FR', true],
  ['Mata-Utu, Wallis and Futuna', { latitude: -13.2825, longitude: -176.1760 }, 'FR', true],
  ['Saint-Pierre, Saint-Pierre and Miquelon', { latitude: 46.7810, longitude: -56.1770 }, 'FR', true],
  ['Brussels, Belgium', { latitude: 50.8503, longitude: 4.3517 }, 'FR', false],
  ['Geneva, Switzerland', { latitude: 46.2044, longitude: 6.1432 }, 'FR', false],
  ['Port Vila, Vanuatu', { latitude: -17.7330, longitude: 168.3270 }, 'FR', false],
  ['Apia, Samoa', { latitude: -13.8330, longitude: -171.7500 }, 'FR', false],
];

for (const [name, coords, country, expected] of cases) {
  assert.equal(
    service.isCoordinatesInCountry(coords, country),
    expected,
    name + ' should be ' + (expected ? 'inside' : 'outside') + ' ' + country
  );
}

console.log('PASS country boundary coverage: ' + cases.length + ' cases');
