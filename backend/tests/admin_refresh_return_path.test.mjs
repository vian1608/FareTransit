import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../../frontend/src/shared/utils/adminReturnPath.js', import.meta.url), 'utf8');
const { safeAdminReturnPath, adminLoginUrl } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
test('flight booking deep link survives sign-in handoff', () => {
  const path = '/admin/bookings/new/flight';
  assert.equal(safeAdminReturnPath(path), path);
  assert.equal(safeAdminReturnPath(null), '/admin');
  assert.equal(safeAdminReturnPath('/admin'), '/admin');
  assert.equal(new URL(adminLoginUrl(path), 'https://example.com').searchParams.get('returnTo'), path);
});
test('reject external, traversal, login-loop and arbitrary redirects', () => {
  for (const path of ['https://evil.test', '//evil.test', '/admin/../', '/admin/login', '/admin/%2e%2e', '/admin\\evil.test', '/admin?token=x', '/']) assert.equal(safeAdminReturnPath(path), '/admin');
});
