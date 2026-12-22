import test from 'node:test';
import assert from 'node:assert/strict';
import {primaryStatus} from '../../frontend/src/features/backoffice/primaryStatus.mjs';
for(const [status,ticket,payment,want] of [
 ['PENDING',null,'PAID','PENDING'],
 ['TICKETED',null,'PENDING','TICKETED'],
 ['TICKETED','TICKETED','REFUNDED','REFUNDED'],
 ['TICKETED','ISSUED','PARTIALLY_REFUNDED','TICKETED'],
 ['TICKETED','TICKETED','REFUND_REQUESTED','TICKETED'],
 ['TICKETED','TICKETED','REFUND_PENDING','TICKETED'],
 ['TICKETED','VOIDED','PAID','PENDING'],
 ['CANCELLED','TICKETED','PAID','PENDING'],
 ['CANCELLED',null,'REFUNDED','REFUNDED'],
 ['PENDING','PARTIALLY_TICKETED','PAID','PENDING']
])test([status,ticket,payment].join(' '),()=>assert.equal(primaryStatus(status,ticket,payment),want));
