import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const migration=readFileSync(new URL('../migrations/167_crm_checkin_notifications.sql',import.meta.url),'utf8');
const routes=readFileSync(new URL('../src/modules/backoffice/checkin-alerts.routes.mjs',import.meta.url),'utf8');
const worker=readFileSync(new URL('../src/modules/backoffice/checkin-alerts.worker.mjs',import.meta.url),'utf8');
const shell=readFileSync(new URL('../../frontend/src/features/backoffice/BackOfficeShell.js',import.meta.url),'utf8');

test('notification objects use durable storage with RLS and service-only access',()=>{
 for(const table of [
  'crm_checkin_dirty_bookings','crm_checkin_schedules','crm_checkin_notifications',
  'crm_checkin_notification_user_state','crm_checkin_worker_runs','crm_checkin_airline_policies'
 ])assert.ok(migration.includes("'"+table+"'"),'missing RLS table '+table);
 assert.match(migration,/enable row level security/);
 assert.match(migration,/revoke all on public\.\%I from public,anon,authenticated/);
 assert.match(migration,/unique\(booking_id,segment_slot\)/);
 assert.match(migration,/schedule_id uuid not null unique/);
 assert.match(migration,/primary key\(notification_id,user_key\)/);
});
test('check-in cron starts disabled and uses one-time token',()=>{
 assert.match(migration,/cron\.schedule\('crm-checkin-alerts-minute'/);
 assert.match(migration,/active:=false/);
 assert.match(migration,/ft_claim_crm_checkin_tick/);
 assert.match(migration,/token_hash/);
 assert.match(routes,/ft_claim_crm_checkin_tick/);
 assert.match(routes,/\/api\/internal\/checkin-alerts\/run/);
});
test('check-in event processor never calls the passenger email sender',()=>{
 assert.match(worker,/ft_emit_due_crm_checkin_notifications/);
 assert.doesNotMatch(worker,/resend\.com|deliverServiceEmail|sendEmail/);
});
test('staff notification routes are protected by bookings permissions',()=>{
 assert.match(routes,/requirePermission\('bookings\.flights\.view'\)/);
 assert.match(routes,/scopeFor\(staff,'bookings\.flights\.view'\)/);
 assert.match(routes,/ft_crm_checkin_set_state/);
 assert.match(routes,/ft_crm_checkin_bulk_state/);
});
test('bell is placed in the shared CRM header',()=>{
 assert.match(shell,/import CheckinNotificationBell/);
 assert.match(shell,/hasPermission\('bookings\.flights\.view'\) && <CheckinNotificationBell\/>/);
});
