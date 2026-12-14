// Controlled synthetic smoke. No database writes, real booking, or usable authorization token.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildCarAuthorizationEmail, carAuthorizationEmailProviderStatus, sendCarAuthorizationEmail } from '../src/modules/reservations/car-authorization-email.service.mjs';

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--send')) {
  console.error('Usage: node scripts/smoke-car-authorization-email.mjs [--send]');
  process.exit(1);
}
const fixture = {
  bookingReference: 'SMOKE-NOT-A-BOOKING',
  authorization: { total_amount: 0, currency: 'USD' },
  token: 'synthetic-invalid-' + randomUUID(),
  subject: '[TEST ONLY] FareTransit car authorization email smoke',
  message: 'Internal delivery test only. No reservation or payment exists. The authorization link is intentionally invalid. Do not enter any information.',
  rentalCompanyName: 'Synthetic test fixture'
};
async function main() {
  const preview = buildCarAuthorizationEmail(fixture);
  assert.match(preview.subject, /TEST ONLY/);
  assert.match(preview.html, /SMOKE-NOT-A-BOOKING/);
  assert.match(preview.html, /intentionally invalid/);
  assert.match(preview.url, /synthetic-invalid-/);
  console.log('PASS: synthetic car authorization template rendered.');
  if (!args.includes('--send')) {
    console.log('Dry run: no email sent.');
    return;
  }
  const recipient = String(process.env.CAR_AUTH_SMOKE_RECIPIENT || '').trim();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient)) {
    throw new Error('An approved internal test address is required.');
  }
  if (!carAuthorizationEmailProviderStatus().configured) throw new Error('No real provider configured.');
  const result = await sendCarAuthorizationEmail({ ...fixture, recipient });
  if (result.simulated || !['resend', 'smtp'].includes(result.provider) || !result.id) throw new Error('No real provider acceptance.');
  console.log('PASS: provider accepted synthetic authorization email (' + result.provider + ').');
  console.log('Confirm receipt in the approved test mailbox before recording delivery as verified.');
}
main().catch(() => {
  console.error('Car authorization smoke failed. Check configuration and approved recipient; reconcile uncertain sends before retrying.');
  process.exitCode = 1;
});
