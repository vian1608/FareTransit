import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { requireEmailAcceptance } from '../src/modules/reservations/car-authorization-email.service.mjs';

assert.equal(requireEmailAcceptance('provider-id'), 'provider-id');
for (const missing of [undefined, null, '', '   ']) {
  assert.throws(() => requireEmailAcceptance(missing), { code: 'EMAIL_ACCEPTANCE_UNCONFIRMED' });
}
assert.throws(() => requireEmailAcceptance('smtp-id', { accepted: false }), { code: 'EMAIL_ACCEPTANCE_UNCONFIRMED' });
const email = fs.readFileSync(new URL('../src/modules/reservations/car-authorization-email.service.mjs', import.meta.url), 'utf8');
assert.match(email, /requireEmailAcceptance\(data\?\.id\)/);
assert.match(email, /requireEmailAcceptance\(info\.messageId/);
const reservation = fs.readFileSync(new URL('../src/modules/reservations/reservation.service.mjs', import.meta.url), 'utf8');
assert.match(reservation, /money\(payment\.totalAmount \?\? reservation\.total_amount\)/);
assert.doesNotMatch(reservation, /money\(payment\.totalAmount \|\| reservation\.total_amount\)/);
const dry = spawnSync(process.execPath, ['scripts/smoke-car-authorization-email.mjs'], { encoding: 'utf8' });
assert.equal(dry.status, 0, dry.stderr);
assert.match(dry.stdout, /Dry run: no email sent/);
console.log('Issue 101 authorization email and financial default contract passed');
