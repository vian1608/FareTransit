import test from 'node:test';
import assert from 'node:assert/strict';
import {inventory} from '../src/modules/backoffice/reconcile.mjs';
import {positions,summarize} from '../../frontend/src/features/backoffice/distribution.mjs';
test('current inventory, source isolation and exact balances',()=>{
 const b={id:1,currency:'USD',total_amount:'100',collected:'90',refunded:'5',allocated:'0'};
 const e={entity:'CUSTOMER',booking_id:1,currency:'USD',amount:'90',kind:'receipt',state:'settled'};
 const snapshot={bookings:[b,{...b,id:2,deleted_at:'2026-01-01'}],events:[e,{...e,booking_id:2},{...e,booking_id:3},{...e,kind:'refund',amount:'5'}],documents:[e,e,{...e,booking_id:null}]};
 const view=inventory(snapshot,true);
 assert.equal(view.exceptions.length,3);assert.equal(view.documents.length,2);
 assert.equal(inventory(snapshot).documents.length,0);
 const s=summarize(view,{currency:'USD'});
 assert.equal(s.total.received-s.total.refunds,8500n);
 assert.equal(positions(s.balances)[0].outstanding,1500n);
});