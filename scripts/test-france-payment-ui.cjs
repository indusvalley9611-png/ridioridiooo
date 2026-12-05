const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const detail = read('src/app/carpool-detail.tsx');
const service = read('src/services/carpoolService.ts');
const ticket = read('src/app/carpool-ticket.tsx');
const model = read('src/models/carpool.ts');

assert.match(detail, /Paiement intégral via Nexora/);
assert.match(detail, /Frais de service Nexora \(10 %\)/);
assert.match(detail, /Part prévue pour le conducteur \(90 %\)/);
assert.match(detail, /Réservations France temporairement indisponibles/);
assert.doesNotMatch(detail, /Acompte de réservation \(10 %\)/);
assert.doesNotMatch(detail, /en mains propres/);

const bookingStart = service.indexOf('static async bookRide(');
const bookingEnd = service.indexOf('static async cancelBooking(', bookingStart);
assert.ok(bookingStart >= 0 && bookingEnd > bookingStart, 'bookRide method boundaries must exist');
const bookingMethod = service.slice(bookingStart, bookingEnd);
assert.match(bookingMethod, /if \(isFrance\)\s*\{\s*throw new Error\(/);
assert.doesNotMatch(bookingMethod, /\/api\/v1\/france\/carpool\/book/);
assert.doesNotMatch(bookingMethod, /advance_10_percent/);

assert.match(ticket, /ancien parcours d’acompte désormais désactivé/);
assert.doesNotMatch(ticket, /Finaliser le paiement Stripe/);
assert.match(ticket, /full_charge_10_percent/);
assert.match(model, /full_charge_10_percent/);

console.log('France full-charge UI and fail-closed booking checks passed.');
